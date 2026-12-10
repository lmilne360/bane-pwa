import { beforeEach, describe, expect, it } from 'vitest';
import { ActiveSession, type RestPort } from './activeSession.svelte';
import { exercise, workout, workoutExercise } from '$lib/testing/fixtures';
import type { Workout } from '$lib/types';
import { POUNDS_PER_KILOGRAM } from '$lib/services/weight';

class FakeRest implements RestPort {
	calls: string[] = [];
	started: [number, string | null][] = [];
	start(seconds: number, name: string | null) {
		this.calls.push('start');
		this.started.push([seconds, name]);
	}
	stop() {
		this.calls.push('stop');
	}
	pause(nowMs: number) {
		this.calls.push(`pause@${nowMs}`);
	}
	resume(nowMs: number) {
		this.calls.push(`resume@${nowMs}`);
	}
}

const bench = exercise('Bench', { restDuration: 90 });
const squat = exercise('Squat');
const library = new Map([bench, squat].map((e) => [e.id, e]));

let saves: Workout[];
let rest: FakeRest;
let time: number;

function session(w: Workout = workout()) {
	return new ActiveSession(w, {
		save: (snapshot) => {
			saves.push(snapshot);
		},
		rest,
		exercise: (id) => library.get(id),
		defaultRestSeconds: () => 120,
		now: () => time
	});
}

/** Every ordering and superset invariant the session promises. */
function expectInvariants(s: ActiveSession) {
	const ex = s.workout.exercises;
	expect(ex.map((e) => e.order)).toEqual(ex.map((_, i) => i));
	for (const we of ex) expect(we.sets.map((x) => x.order)).toEqual(we.sets.map((_, i) => i));

	// Superset groups: every non-null group is one contiguous run of ≥2.
	const runs = new Map<string, number>();
	let previous: string | null = null;
	let runLength = 0;
	const closeRun = () => {
		if (previous) {
			expect(runs.has(previous), `group ${previous} is split`).toBe(false);
			runs.set(previous, runLength);
		}
	};
	for (const we of ex) {
		if (we.supersetGroup !== previous) {
			closeRun();
			previous = we.supersetGroup;
			runLength = 0;
		}
		runLength++;
	}
	closeRun();
	for (const [, length] of runs) expect(length).toBeGreaterThanOrEqual(2);
}

beforeEach(() => {
	saves = [];
	rest = new FakeRest();
	time = Date.parse('2026-06-01T10:00:00.000Z');
});

describe('ActiveSession', () => {
	it('every edit persists a plain snapshot', async () => {
		const s = session();
		await s.addExercise(bench.id);
		await s.addExercise(squat.id);
		const [a, b] = s.ordered;
		const setA = a.sets[0];
		const edits = [
			() => s.addSet(a.id),
			() => s.moveSet(a.id, setA.id, 1),
			() => s.setWeight(a.id, setA.id, '100', 'pounds'),
			() => s.setReps(a.id, setA.id, '8'),
			() => s.toggleWarmup(a.id, setA.id),
			() => s.toggleComplete(a.id, setA.id),
			() => s.linkWithNext(a.id),
			() => s.unlink(a.id),
			() => s.moveExercise(b.id, -1),
			() => s.togglePause(),
			() => s.removeSet(a.id, setA.id),
			() => s.removeExercise(b.id)
		];
		for (const [i, edit] of edits.entries()) {
			await edit();
			expect(saves, `edit #${i}`).toHaveLength(i + 3);
		}
		// Snapshots are plain data and reflect the latest state.
		const last = saves.at(-1)!;
		expect(() => structuredClone(last)).not.toThrow();
		expect(last.exercises.map((e) => e.exerciseId)).toEqual([bench.id]);
	});

	it('no-op intents do not persist', async () => {
		const s = session();
		await s.addExercise(bench.id);
		const count = saves.length;
		const [only] = s.ordered;
		await s.moveExercise(only.id, -1);
		await s.moveExercise(only.id, 1);
		await s.linkWithNext(only.id);
		await s.removeSet(only.id, 'missing');
		await s.removeExercise('missing');
		expect(saves).toHaveLength(count);
	});

	it('order stays contiguous and supersets valid after any sequence of edits', async () => {
		const s = session();
		for (let i = 0; i < 5; i++) await s.addExercise(i % 2 ? bench.id : squat.id);
		// Deterministic pseudo-random walk over intents.
		let seed = 7;
		const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
		for (let step = 0; step < 400; step++) {
			const ex = s.ordered;
			if (ex.length === 0) {
				await s.addExercise(bench.id);
				continue;
			}
			const we = ex[rand(ex.length)];
			const set = we.sets[rand(Math.max(1, we.sets.length))];
			switch (rand(8)) {
				case 0: await s.addExercise(squat.id); break;
				case 1: await s.removeExercise(we.id); break;
				case 2: await s.moveExercise(we.id, rand(2) ? 1 : -1); break;
				case 3: await s.linkWithNext(we.id); break;
				case 4: await s.unlink(we.id); break;
				case 5: await s.addSet(we.id); break;
				case 6: if (set) await s.removeSet(we.id, set.id); break;
				case 7: if (set) await s.moveSet(we.id, set.id, rand(2) ? 1 : -1); break;
			}
			expectInvariants(s);
		}
	});

	it('repairs gapped or duplicate ordering from older stored sessions', () => {
		const a = workoutExercise(bench.id, [{ order: 3 }, { order: 1 }], { order: 5 });
		const b = workoutExercise(squat.id, [], { order: 5 });
		const c = workoutExercise(squat.id, [], { order: 0 });
		const s = session(workout({ exercises: [a, b, c] }));
		expect(s.ordered.map((e) => e.id)).toEqual([c.id, a.id, b.id]);
		expectInvariants(s);
	});

	it('removing or moving an exercise dissolves a broken superset', async () => {
		const s = session();
		await s.addExercise(bench.id);
		await s.addExercise(squat.id);
		await s.addExercise(bench.id);
		const [a, b, c] = s.ordered;
		await s.linkWithNext(a.id);
		expect(a.supersetGroup).not.toBeNull();
		expect(b.supersetGroup).toBe(a.supersetGroup);

		await s.moveExercise(c.id, -1); // splits a | c | b
		expect(s.ordered.map((e) => e.supersetGroup)).toEqual([null, null, null]);

		await s.linkWithNext(a.id);
		await s.removeExercise(s.ordered[1].id);
		expect(s.ordered.every((e) => e.supersetGroup === null)).toBe(true);
	});

	it('adding a set copies the last set and moving reorders the array', async () => {
		const s = session();
		await s.addExercise(bench.id);
		const we = s.ordered[0];
		await s.setWeight(we.id, we.sets[0].id, '135', 'pounds');
		await s.setReps(we.id, we.sets[0].id, '5');
		await s.addSet(we.id);
		expect(we.sets.map((x) => [x.order, x.reps, x.weight])).toEqual([
			[0, 5, 135],
			[1, 5, 135]
		]);
		const second = we.sets[1].id;
		await s.moveSet(we.id, second, -1);
		expect(we.sets[0].id).toBe(second);
	});

	it('weight converts from the display unit and inputs are clamped', async () => {
		const s = session();
		await s.addExercise(bench.id);
		const we = s.ordered[0];
		const set = we.sets[0];
		await s.setWeight(we.id, set.id, '100', 'kilograms');
		expect(set.weight).toBeCloseTo(100 * POUNDS_PER_KILOGRAM);
		await s.setWeight(we.id, set.id, '', 'pounds');
		expect(set.weight).toBe(0);
		await s.setWeight(we.id, set.id, '-5', 'pounds');
		expect(set.weight).toBe(0);
		await s.setReps(we.id, set.id, '-3');
		expect(set.reps).toBe(0);
		await s.setReps(we.id, set.id, 'abc');
		expect(set.reps).toBe(0);
	});

	it('completing a set starts the rest with the exercise override, else the default', async () => {
		const s = session();
		await s.addExercise(bench.id);
		await s.addExercise(squat.id);
		const [a, b] = s.ordered;
		await s.toggleComplete(a.id, a.sets[0].id);
		await s.toggleComplete(b.id, b.sets[0].id);
		expect(rest.started).toEqual([
			[90, 'Bench'],
			[120, 'Squat']
		]);
		expect(a.sets[0]).toMatchObject({ completed: true, completedAt: '2026-06-01T10:00:00.000Z' });

		await s.toggleComplete(a.id, a.sets[0].id);
		expect(rest.calls.at(-1)).toBe('stop');
		expect(a.sets[0]).toMatchObject({ completed: false, completedAt: null });
	});

	it('pause and resume drive the session clock and rest together', async () => {
		const s = session();
		await s.togglePause();
		expect(s.isPaused).toBe(true);
		expect(s.workout.pausedAt).toBe('2026-06-01T10:00:00.000Z');
		time += 60_000;
		await s.togglePause();
		expect(s.isPaused).toBe(false);
		expect(s.workout.pausedTotal).toBe(60);
		expect(rest.calls).toEqual([`pause@${time - 60_000}`, `resume@${time}`]);
	});
});
