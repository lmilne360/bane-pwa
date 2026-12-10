/** Small builders for test data. Test-only; not imported by app code. */
import type { Exercise, Routine, RoutineItem, SetEntry, Workout, WorkoutExercise } from '$lib/types';

let seq = 0;
const id = (prefix: string) => `${prefix}-${++seq}`;

export function set(partial: Partial<SetEntry> = {}): SetEntry {
	return {
		id: id('set'),
		order: 0,
		reps: 0,
		weight: 0,
		completed: false,
		isWarmup: false,
		rpe: null,
		completedAt: null,
		...partial
	};
}

export function workoutExercise(
	exerciseId: string | null,
	sets: Partial<SetEntry>[] = [],
	partial: Partial<WorkoutExercise> = {}
): WorkoutExercise {
	return {
		id: id('we'),
		order: 0,
		notes: '',
		exerciseId,
		supersetGroup: null,
		sets: sets.map((s, i) => set({ order: i, ...s })),
		...partial
	};
}

export function workout(partial: Partial<Workout> = {}): Workout {
	const date = partial.date ?? '2026-01-01T10:00:00.000Z';
	return {
		id: id('w'),
		date,
		startedAt: date,
		finishedAt: null,
		pausedAt: null,
		pausedTotal: 0,
		exercises: [],
		...partial
	};
}

export function routineItem(
	exerciseId: string | null,
	targets: { reps: number; weight: number }[],
	partial: Partial<RoutineItem> = {}
): RoutineItem {
	return {
		id: id('item'),
		order: 0,
		exerciseId,
		repRangeMin: null,
		repRangeMax: null,
		weightIncrement: null,
		sets: targets.map((t, i) => ({
			id: id('rs'),
			order: i,
			targetReps: t.reps,
			targetWeight: t.weight
		})),
		...partial
	};
}

export function routine(items: RoutineItem[], partial: Partial<Routine> = {}): Routine {
	return {
		id: id('r'),
		name: 'Routine',
		createdAt: '2026-01-01T00:00:00.000Z',
		progressiveOverloadEnabled: false,
		items,
		...partial
	};
}

export function exercise(name: string, partial: Partial<Exercise> = {}): Exercise {
	return {
		id: id('ex'),
		name,
		category: 'chest',
		primaryMuscle: 'chest',
		equipment: 'barbell',
		isCustom: false,
		restDuration: null,
		...partial
	};
}
