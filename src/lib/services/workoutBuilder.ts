/**
 * Pure construction of workouts: blank factories and routine → workout
 * building (with optional double-progression targets). No I/O — callers pass
 * in whatever workout history they have; `$lib/db/repository` fetches it.
 */

import type { Routine, RoutineItem, SetEntry, Workout, WorkoutExercise } from '$lib/types';
import {
	DEFAULT_INCREMENT_POUNDS,
	DEFAULT_MAX_REPS,
	DEFAULT_MIN_REPS,
	nextTargets,
	type PreviousSet,
	type SetTarget
} from '$lib/services/progressiveOverload';

// MARK: - Factories

export function newSet(order: number, reps = 0, weight = 0): SetEntry {
	return {
		id: crypto.randomUUID(),
		order,
		reps,
		weight,
		completed: false,
		isWarmup: false,
		rpe: null,
		completedAt: null
	};
}

export function newWorkoutExercise(order: number, exerciseId: string | null): WorkoutExercise {
	return { id: crypto.randomUUID(), order, notes: '', exerciseId, supersetGroup: null, sets: [] };
}

export function newEmptyWorkout(now: Date = new Date()): Workout {
	const iso = now.toISOString();
	return {
		id: crypto.randomUUID(),
		date: iso,
		startedAt: iso,
		finishedAt: null,
		pausedAt: null,
		pausedTotal: 0,
		exercises: []
	};
}

// MARK: - Routine → workout

function orderedItems(routine: Routine): RoutineItem[] {
	return [...routine.items].sort((a, b) => a.order - b.order);
}

/** The routine item's configured targets, in set order. */
function configuredTargets(item: RoutineItem): SetTarget[] {
	return [...item.sets]
		.sort((a, b) => a.order - b.order)
		.map((s) => ({ reps: s.targetReps, weight: s.targetWeight }));
}

/**
 * Working sets (warm-ups excluded) of the exercise's most recent *finished*
 * session in `history`, in set order; null when there is none.
 */
export function latestWorkingSets(exerciseId: string, history: Workout[]): PreviousSet[] | null {
	const finished = history
		.filter(
			(w) =>
				w.finishedAt &&
				w.exercises.some(
					(we) => we.exerciseId === exerciseId && we.sets.some((s) => !s.isWarmup)
				)
		)
		.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

	const mostRecent = finished[0];
	if (!mostRecent) return null;

	const sets = mostRecent.exercises
		.filter((we) => we.exerciseId === exerciseId)
		.flatMap((we) => [...we.sets].sort((a, b) => a.order - b.order))
		.filter((s) => !s.isWarmup)
		.map((s) => ({ reps: s.reps, weight: s.weight }));

	return sets.length > 0 ? sets : null;
}

/** Assembles an in-progress workout from a routine using per-item set targets. */
function build(routine: Routine, targetsFor: (item: RoutineItem) => SetTarget[]): Workout {
	const workout = newEmptyWorkout();
	let order = 0;
	for (const item of orderedItems(routine)) {
		if (!item.exerciseId) continue;
		const we = newWorkoutExercise(order, item.exerciseId);
		targetsFor(item).forEach((t, i) => we.sets.push(newSet(i, t.reps, t.weight)));
		workout.exercises.push(we);
		order++;
	}
	return workout;
}

/**
 * Builds a workout pre-filled from a routine. With progressive overload
 * enabled, each exercise's targets come from double progression over its
 * latest finished session in `history`; otherwise (or with no history for an
 * exercise) the routine's configured targets are used.
 */
export function workoutFromRoutine(routine: Routine, history: Workout[] = []): Workout {
	if (!routine.progressiveOverloadEnabled) return build(routine, configuredTargets);

	return build(routine, (item) => {
		const fallback = configuredTargets(item);
		if (!item.exerciseId) return fallback;
		const previous = latestWorkingSets(item.exerciseId, history);
		if (!previous) return fallback;
		return nextTargets(
			previous,
			item.repRangeMin ?? DEFAULT_MIN_REPS,
			item.repRangeMax ?? DEFAULT_MAX_REPS,
			item.weightIncrement ?? DEFAULT_INCREMENT_POUNDS,
			fallback
		);
	});
}
