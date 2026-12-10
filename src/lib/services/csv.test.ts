import { describe, expect, it } from 'vitest';
import { workoutsFromCSV, workoutsToCSV } from './csv';
import { exercise, workout, workoutExercise } from '$lib/testing/fixtures';

describe('csv', () => {
	const bench = exercise('Bench, "Flat"');
	const squat = exercise('Squat');

	const history = [
		workout({
			date: '2026-02-01T09:00:00.000Z',
			finishedAt: '2026-02-01T10:00:00.000Z',
			exercises: [
				workoutExercise(bench.id, [
					{ reps: 5, weight: 45, isWarmup: true, completed: true },
					{ reps: 8, weight: 137.5, rpe: 8.5, completed: true }
				]),
				workoutExercise(squat.id, [{ reps: 5, weight: 225, completed: true }], { order: 1 })
			]
		})
	];

	it('round-trips sets through CSV', () => {
		const text = workoutsToCSV(history, [bench, squat]);
		const back = workoutsFromCSV(text, [bench, squat]);

		expect(back).toHaveLength(1);
		expect(back[0].date).toBe('2026-02-01');
		expect(back[0].finishedAt).toBe('2026-02-01');
		expect(back[0].exercises.map((we) => we.exerciseId)).toEqual([bench.id, squat.id]);
		expect(
			back[0].exercises.flatMap((we) => we.sets.map((s) => [s.order, s.reps, s.weight, s.isWarmup, s.rpe]))
		).toEqual([
			[0, 5, 45, true, null],
			[1, 8, 137.5, false, 8.5],
			[0, 5, 225, false, null]
		]);
	});

	it('escapes names with commas and quotes', () => {
		const text = workoutsToCSV(history, [bench, squat]);
		expect(text).toContain('"Bench, ""Flat"""');
	});

	it('imports unknown exercise names with a null exerciseId', () => {
		const text = workoutsToCSV(history, [bench, squat]);
		const back = workoutsFromCSV(text, [squat]);
		expect(back[0].exercises.map((we) => we.exerciseId)).toEqual([null, squat.id]);
	});

	it('rejects an unrecognized header', () => {
		expect(() => workoutsFromCSV('a,b,c\n1,2,3', [])).toThrow('Unrecognized CSV format.');
	});

	it('returns nothing for empty text', () => {
		expect(workoutsFromCSV('', [])).toEqual([]);
	});
});
