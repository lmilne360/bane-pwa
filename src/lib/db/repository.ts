import { db } from './db';
import type { BodyMeasurement, Exercise, Routine, Workout } from '$lib/types';
import { workoutFromRoutine } from '$lib/services/workoutBuilder';

// MARK: - Exercises

export async function saveExercise(exercise: Exercise): Promise<void> {
	await db.exercises.put(structuredClone(exercise));
}

export async function deleteExercise(id: string): Promise<void> {
	await db.exercises.delete(id);
}

// MARK: - Workouts

export async function saveWorkout(workout: Workout): Promise<void> {
	await db.workouts.put(structuredClone(workout));
}

export async function deleteWorkout(id: string): Promise<void> {
	await db.workouts.delete(id);
}

/** The single in-progress workout (no `finishedAt`), if any. */
export async function activeWorkout(): Promise<Workout | undefined> {
	const all = await db.workouts.toArray();
	return all.find((w) => !w.finishedAt);
}

// MARK: - Routines

export async function saveRoutine(routine: Routine): Promise<void> {
	await db.routines.put(structuredClone(routine));
}

export async function deleteRoutine(id: string): Promise<void> {
	await db.routines.delete(id);
}

// MARK: - Measurements

export async function saveMeasurement(m: BodyMeasurement): Promise<void> {
	await db.measurements.put(structuredClone(m));
}

export async function deleteMeasurement(id: string): Promise<void> {
	await db.measurements.delete(id);
}

// MARK: - Starting a workout from a routine

/**
 * Builds a workout from a routine, applying double-progression targets from
 * stored history when the routine has it enabled. Pure building lives in
 * `$lib/services/workoutBuilder`; this only fetches the history it needs.
 */
export async function workoutFromRoutineProgressive(routine: Routine): Promise<Workout> {
	if (!routine.progressiveOverloadEnabled) return workoutFromRoutine(routine);
	const history = await db.workouts.toArray();
	return workoutFromRoutine(routine, history);
}
