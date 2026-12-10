import { describe, expect, it } from 'vitest';
import {
	latestWorkingSets,
	newEmptyWorkout,
	newSet,
	newWorkoutExercise,
	workoutFromRoutine
} from './workoutBuilder';
import { routine, routineItem, workout, workoutExercise } from '$lib/testing/fixtures';

const BENCH = 'bench';

function finishedSession(date: string, sets: { reps: number; weight: number; isWarmup?: boolean }[]) {
	return workout({
		date,
		finishedAt: date,
		exercises: [workoutExercise(BENCH, sets)]
	});
}

describe('factories', () => {
	it('newSet is an incomplete working set', () => {
		const s = newSet(2, 8, 135);
		expect(s).toMatchObject({ order: 2, reps: 8, weight: 135, completed: false, isWarmup: false });
		expect(s.completedAt).toBeNull();
	});

	it('newEmptyWorkout is unfinished and started now', () => {
		const now = new Date('2026-03-04T05:06:07.000Z');
		const w = newEmptyWorkout(now);
		expect(w.startedAt).toBe(now.toISOString());
		expect(w.finishedAt).toBeNull();
		expect(w.exercises).toEqual([]);
	});

	it('newWorkoutExercise has no sets and no superset', () => {
		expect(newWorkoutExercise(1, 'x')).toMatchObject({ order: 1, exerciseId: 'x', sets: [], supersetGroup: null });
	});
});

describe('latestWorkingSets', () => {
	it('ignores warm-ups', () => {
		const history = [
			finishedSession('2026-01-01', [
				{ reps: 5, weight: 45, isWarmup: true },
				{ reps: 10, weight: 135 }
			])
		];
		expect(latestWorkingSets(BENCH, history)).toEqual([{ reps: 10, weight: 135 }]);
	});

	it('ignores unfinished sessions and picks the most recent finished one', () => {
		const history = [
			finishedSession('2026-01-01', [{ reps: 8, weight: 100 }]),
			finishedSession('2026-01-05', [{ reps: 9, weight: 110 }]),
			workout({ date: '2026-01-09', exercises: [workoutExercise(BENCH, [{ reps: 1, weight: 999 }])] })
		];
		expect(latestWorkingSets(BENCH, history)).toEqual([{ reps: 9, weight: 110 }]);
	});

	it('skips sessions where the exercise had only warm-ups', () => {
		const history = [
			finishedSession('2026-01-01', [{ reps: 8, weight: 100 }]),
			finishedSession('2026-01-05', [{ reps: 5, weight: 45, isWarmup: true }])
		];
		expect(latestWorkingSets(BENCH, history)).toEqual([{ reps: 8, weight: 100 }]);
	});

	it('returns sets in set order', () => {
		const w = finishedSession('2026-01-01', []);
		w.exercises[0].sets = [
			{ ...newSet(1, 6, 100) },
			{ ...newSet(0, 8, 100) }
		];
		expect(latestWorkingSets(BENCH, [w])).toEqual([
			{ reps: 8, weight: 100 },
			{ reps: 6, weight: 100 }
		]);
	});

	it('is null without history', () => {
		expect(latestWorkingSets(BENCH, [])).toBeNull();
	});
});

describe('workoutFromRoutine', () => {
	const item = () =>
		routineItem(BENCH, [
			{ reps: 8, weight: 95 },
			{ reps: 8, weight: 95 }
		], { repRangeMin: 8, repRangeMax: 10, weightIncrement: 5 });

	it('uses configured targets when progression is off, even with history', () => {
		const r = routine([item()]);
		const history = [finishedSession('2026-01-01', [{ reps: 10, weight: 135 }])];
		const w = workoutFromRoutine(r, history);
		expect(w.finishedAt).toBeNull();
		expect(w.exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([
			[8, 95],
			[8, 95]
		]);
	});

	it('adds weight when every working set cleared the top of the range', () => {
		const r = routine([item()], { progressiveOverloadEnabled: true });
		const history = [
			finishedSession('2026-01-01', [
				{ reps: 5, weight: 45, isWarmup: true },
				{ reps: 10, weight: 135 },
				{ reps: 10, weight: 135 }
			])
		];
		const sets = workoutFromRoutine(r, history).exercises[0].sets;
		expect(sets.map((s) => [s.reps, s.weight])).toEqual([
			[8, 140],
			[8, 140]
		]);
	});

	it('adds a rep when within range', () => {
		const r = routine([item()], { progressiveOverloadEnabled: true });
		const history = [finishedSession('2026-01-01', [{ reps: 9, weight: 135 }])];
		expect(workoutFromRoutine(r, history).exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([
			[10, 135]
		]);
	});

	it('holds weight at the floor when a set fell short', () => {
		const r = routine([item()], { progressiveOverloadEnabled: true });
		const history = [
			finishedSession('2026-01-01', [
				{ reps: 10, weight: 135 },
				{ reps: 6, weight: 135 }
			])
		];
		expect(workoutFromRoutine(r, history).exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([
			[8, 135],
			[8, 135]
		]);
	});

	it('falls back to configured targets without finished history', () => {
		const r = routine([item()], { progressiveOverloadEnabled: true });
		const unfinished = workout({ exercises: [workoutExercise(BENCH, [{ reps: 12, weight: 200 }])] });
		expect(workoutFromRoutine(r, [unfinished]).exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([
			[8, 95],
			[8, 95]
		]);
	});

	it('uses default rep range and increment when the item leaves them unset', () => {
		const r = routine([routineItem(BENCH, [{ reps: 8, weight: 95 }])], { progressiveOverloadEnabled: true });
		const history = [finishedSession('2026-01-01', [{ reps: 12, weight: 100 }])];
		expect(workoutFromRoutine(r, history).exercises[0].sets.map((s) => [s.reps, s.weight])).toEqual([
			[8, 105]
		]);
	});

	it('follows item order, skips items without an exercise, and numbers exercises contiguously', () => {
		const a = routineItem('a', [{ reps: 5, weight: 0 }], { order: 2 });
		const gone = routineItem(null, [{ reps: 5, weight: 0 }], { order: 1 });
		const b = routineItem('b', [{ reps: 5, weight: 0 }], { order: 0 });
		const w = workoutFromRoutine(routine([a, gone, b]));
		expect(w.exercises.map((we) => [we.exerciseId, we.order])).toEqual([
			['b', 0],
			['a', 1]
		]);
	});
});
