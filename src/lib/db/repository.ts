import { db } from './db';
import type { BodyMeasurement, Exercise, Routine, Workout } from '$lib/types';

/**
 * Plain document persistence. Lifecycle rules for the active workout (start,
 * finish, discard) live in `./workoutLifecycle`; workout construction in
 * `$lib/services/workoutBuilder`.
 */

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
