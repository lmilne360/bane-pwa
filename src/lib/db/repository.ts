import { db } from './db';
import type { BodyMeasurement, Exercise, Routine, Workout } from '$lib/types';

/**
 * Plain document persistence. Lifecycle rules for the active workout (start,
 * finish, discard) live in `./workoutLifecycle`; workout construction in
 * `$lib/services/workoutBuilder`.
 */

// MARK: - Persistence helpers

/**
 * Callers often pass Svelte 5 `$state` proxies straight from component state.
 * `structuredClone` throws `DataCloneError` on those (internal reactivity
 * metadata isn't structured-cloneable), so round-trip through JSON instead —
 * safe here since every persisted type is plain JSON-serializable data.
 */
export function toPlain<T>(value: T): T {
	return JSON.parse(JSON.stringify(value));
}

// MARK: - Exercises

export async function saveExercise(exercise: Exercise): Promise<void> {
	await db.exercises.put(toPlain(exercise));
}

export async function deleteExercise(id: string): Promise<void> {
	await db.exercises.delete(id);
}

// MARK: - Workouts

export async function saveWorkout(workout: Workout): Promise<void> {
	await db.workouts.put(toPlain(workout));
}

export async function deleteWorkout(id: string): Promise<void> {
	await db.workouts.delete(id);
}

// MARK: - Routines

export async function saveRoutine(routine: Routine): Promise<void> {
	await db.routines.put(toPlain(routine));
}

export async function deleteRoutine(id: string): Promise<void> {
	await db.routines.delete(id);
}

// MARK: - Measurements

export async function saveMeasurement(m: BodyMeasurement): Promise<void> {
	await db.measurements.put(toPlain(m));
}

export async function deleteMeasurement(id: string): Promise<void> {
	await db.measurements.delete(id);
}
