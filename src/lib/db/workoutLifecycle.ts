/**
 * Workout lifecycle: starting, resuming, finishing and discarding the
 * *active* workout. Owns the single-active-workout rule — at most one workout
 * without `finishedAt` exists at any time — so routes never check it themselves.
 *
 * Starts run inside one Dexie transaction, so "is there an active workout?"
 * and "create one" can't interleave. Routes keep their own UX (confirm
 * prompts, navigation); this module only reports outcomes.
 *
 * Ending a session (finish, end-stale, discard, replace) calls the injected
 * `onSessionEnded` hook — wired to reset the app-wide rest timer.
 */

import { db as defaultDb, type BaneDB } from './db';
import type { Routine, Workout } from '$lib/types';
import { toPlain } from './repository';
import { newEmptyWorkout, workoutFromRoutine } from '$lib/services/workoutBuilder';
import { lastLoggedSetTimestamp } from '$lib/services/sessionClock';
import { restTimer } from '$lib/stores/restTimer.svelte';

export interface WorkoutLifecyclePorts {
	db?: BaneDB;
	/** Called whenever the active session ends or is replaced (e.g. reset the rest timer). */
	onSessionEnded?: () => void;
	/** Current time; injectable for tests. */
	now?: () => Date;
}

export type StartFromRoutineResult =
	| { status: 'started'; workout: Workout }
	/** An active workout exists and `replace` was false; nothing changed. */
	| { status: 'conflict'; active: Workout };

/**
 * When a stale session (left running long past its end) should be recorded
 * as finished: at its last logged set, else when it started, else `now`.
 */
export function staleFinishTime(workout: Workout, now: Date): string {
	return lastLoggedSetTimestamp(workout) ?? workout.startedAt ?? now.toISOString();
}

export function createWorkoutLifecycle({
	db = defaultDb,
	onSessionEnded = () => {},
	now = () => new Date()
}: WorkoutLifecyclePorts = {}) {
	/** The single in-progress workout, if any. Stops at the first match rather than loading history. */
	function active(): Promise<Workout | undefined> {
		return db.workouts.filter((w) => !w.finishedAt).first();
	}

	async function save(workout: Workout): Promise<void> {
		await db.workouts.put(toPlain(workout));
	}

	return {
		active,

		/** Resumes the active workout, or starts an empty one if there is none. */
		startEmptyOrResume(): Promise<Workout> {
			return db.transaction('rw', db.workouts, async () => {
				const existing = await active();
				if (existing) return existing;
				const workout = newEmptyWorkout(now());
				await db.workouts.add(workout);
				return workout;
			});
		},

		/**
		 * Starts a workout from `routine` (with progressive-overload targets
		 * from history when the routine enables it). If a workout is already
		 * active it is discarded when `replace` is true; otherwise nothing
		 * changes and the active workout is returned as a conflict.
		 */
		async startFromRoutine(
			routine: Routine,
			{ replace }: { replace: boolean }
		): Promise<StartFromRoutineResult> {
			const result = await db.transaction('rw', db.workouts, async () => {
				const existing = await active();
				if (existing && !replace) return { status: 'conflict' as const, active: existing };
				if (existing) await db.workouts.delete(existing.id);
				const history = routine.progressiveOverloadEnabled ? await db.workouts.toArray() : [];
				const workout = workoutFromRoutine(routine, history);
				await db.workouts.add(workout);
				return { status: 'started' as const, workout, replaced: !!existing };
			});
			if (result.status === 'conflict') return result;
			if (result.replaced) onSessionEnded();
			return { status: 'started', workout: result.workout };
		},

		/** Finishes `workout` now, persisting its final state. Returns the stored copy. */
		async finish(workout: Workout): Promise<Workout> {
			const finished = { ...toPlain(workout), finishedAt: now().toISOString() };
			await save(finished);
			onSessionEnded();
			return finished;
		},

		/**
		 * Finishes a stale session at {@link staleFinishTime} rather than the
		 * moment it was reopened. Returns the stored copy.
		 */
		async endStale(workout: Workout): Promise<Workout> {
			const finished = { ...toPlain(workout), finishedAt: staleFinishTime(workout, now()) };
			await save(finished);
			onSessionEnded();
			return finished;
		},

		/** Deletes the workout outright. */
		async discard(workout: Workout): Promise<void> {
			await db.workouts.delete(workout.id);
			onSessionEnded();
		}
	};
}

export type WorkoutLifecycle = ReturnType<typeof createWorkoutLifecycle>;

/** App-wide instance: ending a session resets the shared rest timer. */
export const workoutLifecycle = createWorkoutLifecycle({ onSessionEnded: () => restTimer.stop() });
