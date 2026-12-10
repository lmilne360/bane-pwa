import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createWorkoutLifecycle, staleFinishTime } from './workoutLifecycle';
import { routine, routineItem, workout, workoutExercise } from '$lib/testing/fixtures';

const NOW = new Date('2026-05-01T12:00:00.000Z');
let ended: number;
let lifecycle: ReturnType<typeof createWorkoutLifecycle>;

async function unfinished() {
	return (await db.workouts.toArray()).filter((w) => !w.finishedAt);
}

beforeEach(async () => {
	await db.workouts.clear();
	ended = 0;
	lifecycle = createWorkoutLifecycle({ db, onSessionEnded: () => ended++, now: () => NOW });
});

describe('workout lifecycle', () => {
	it('startEmptyOrResume creates one workout, then resumes it', async () => {
		const first = await lifecycle.startEmptyOrResume();
		const second = await lifecycle.startEmptyOrResume();
		expect(second.id).toBe(first.id);
		expect(first.startedAt).toBe(NOW.toISOString());
		expect(await unfinished()).toHaveLength(1);
	});

	it('concurrent starts never create two active workouts', async () => {
		await Promise.all([
			lifecycle.startEmptyOrResume(),
			lifecycle.startEmptyOrResume(),
			lifecycle.startFromRoutine(routine([routineItem('a', [{ reps: 5, weight: 0 }])]), { replace: false })
		]);
		expect(await unfinished()).toHaveLength(1);
	});

	it('active ignores finished workouts', async () => {
		await db.workouts.put(workout({ finishedAt: '2026-01-01T00:00:00.000Z' }));
		expect(await lifecycle.active()).toBeUndefined();
	});

	it('startFromRoutine reports a conflict and changes nothing without replace', async () => {
		const existing = await lifecycle.startEmptyOrResume();
		const result = await lifecycle.startFromRoutine(routine([routineItem('a', [{ reps: 5, weight: 0 }])]), {
			replace: false
		});
		expect(result).toEqual({ status: 'conflict', active: existing });
		expect((await unfinished()).map((w) => w.id)).toEqual([existing.id]);
		expect(ended).toBe(0);
	});

	it('startFromRoutine with replace discards the active workout and resets the session', async () => {
		const existing = await lifecycle.startEmptyOrResume();
		const result = await lifecycle.startFromRoutine(routine([routineItem('a', [{ reps: 5, weight: 20 }])]), {
			replace: true
		});
		expect(result.status).toBe('started');
		const active = await unfinished();
		expect(active).toHaveLength(1);
		expect(active[0].id).not.toBe(existing.id);
		expect(active[0].exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([[5, 20]]);
		expect(await db.workouts.get(existing.id)).toBeUndefined();
		expect(ended).toBe(1);
	});

	it('startFromRoutine applies progression from stored history', async () => {
		await db.workouts.put(
			workout({
				finishedAt: '2026-04-01T00:00:00.000Z',
				exercises: [workoutExercise('a', [{ reps: 12, weight: 100 }])]
			})
		);
		const r = routine([routineItem('a', [{ reps: 8, weight: 50 }])], { progressiveOverloadEnabled: true });
		const result = await lifecycle.startFromRoutine(r, { replace: false });
		if (result.status !== 'started') throw new Error('expected start');
		expect(result.workout.exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([[8, 105]]);
	});

	it('finish records now, persists, and resets the session', async () => {
		const w = await lifecycle.startEmptyOrResume();
		w.exercises.push(workoutExercise('a', [{ reps: 3, weight: 10 }]));
		await lifecycle.finish(w);
		const stored = await db.workouts.get(w.id);
		expect(stored?.finishedAt).toBe(NOW.toISOString());
		expect(stored?.exercises).toHaveLength(1);
		expect(await unfinished()).toHaveLength(0);
		expect(ended).toBe(1);
	});

	it('endStale finishes at the last logged set', async () => {
		const w = await lifecycle.startEmptyOrResume();
		w.exercises.push(
			workoutExercise('a', [
				{ completedAt: '2026-05-01T08:10:00.000Z' },
				{ completedAt: '2026-05-01T08:40:00.000Z' },
				{ completedAt: null }
			])
		);
		await lifecycle.endStale(w);
		expect((await db.workouts.get(w.id))?.finishedAt).toBe('2026-05-01T08:40:00.000Z');
		expect(ended).toBe(1);
	});

	it('stale finish falls back to startedAt, then now', () => {
		expect(staleFinishTime(workout({ startedAt: '2026-05-01T07:00:00.000Z' }), NOW)).toBe(
			'2026-05-01T07:00:00.000Z'
		);
		expect(staleFinishTime(workout({ startedAt: null }), NOW)).toBe(NOW.toISOString());
	});

	it('discard deletes and resets the session', async () => {
		const w = await lifecycle.startEmptyOrResume();
		await lifecycle.discard(w);
		expect(await db.workouts.count()).toBe(0);
		expect(ended).toBe(1);
	});
});
