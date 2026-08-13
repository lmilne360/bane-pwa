/**
 * Active-workout session clock, ported from Bane's `Workout.elapsed(at:)` /
 * `StaleWorkoutCheck` (ba-84b).
 *
 * Elapsed time is derived fresh from timestamps on every call — never
 * accumulated — so it can't drift or stall when ticks are throttled in the
 * background. It freezes at the paused instant once `pausedAt` is set,
 * regardless of how far `now` has moved on.
 */

import type { Workout } from '$lib/types';

/** Sessions running longer than this without ever pausing prompt to confirm. */
export const STALE_THRESHOLD_SECONDS = 6 * 3600;

/** Elapsed session time at `nowMs` (epoch ms), in seconds. */
export function elapsedSeconds(workout: Workout, nowMs: number): number {
	if (!workout.startedAt) return 0;
	const startedAtMs = new Date(workout.startedAt).getTime();
	const referenceMs = workout.pausedAt ? new Date(workout.pausedAt).getTime() : nowMs;
	return Math.max(0, (referenceMs - startedAtMs) / 1000 - (workout.pausedTotal ?? 0));
}

/** Freezes the session clock. No-op if already paused. */
export function pauseWorkout(workout: Workout, nowMs: number): void {
	if (workout.pausedAt) return;
	workout.pausedAt = new Date(nowMs).toISOString();
}

/** Unfreezes the session clock, folding the pause's duration into `pausedTotal`. No-op if not paused. */
export function resumeWorkout(workout: Workout, nowMs: number): void {
	if (!workout.pausedAt) return;
	const pausedAtMs = new Date(workout.pausedAt).getTime();
	workout.pausedTotal = (workout.pausedTotal ?? 0) + Math.max(0, (nowMs - pausedAtMs) / 1000);
	workout.pausedAt = null;
}

/** `true` when `workout` has run past `STALE_THRESHOLD_SECONDS` and has never been paused. */
export function isStaleWorkout(workout: Workout, nowMs: number): boolean {
	if (!workout.startedAt) return false;
	if (workout.pausedAt !== null || (workout.pausedTotal ?? 0) !== 0) return false;
	const startedAtMs = new Date(workout.startedAt).getTime();
	return (nowMs - startedAtMs) / 1000 > STALE_THRESHOLD_SECONDS;
}

/** The most recent `completedAt` among `workout`'s sets, or null if none are completed. */
export function lastLoggedSetTimestamp(workout: Workout): string | null {
	let latest: string | null = null;
	for (const we of workout.exercises) {
		for (const set of we.sets) {
			if (set.completedAt && (!latest || set.completedAt > latest)) latest = set.completedAt;
		}
	}
	return latest;
}

/** Formats seconds as `M:SS`, or `H:MM:SS` once elapsed passes one hour. */
export function formatElapsed(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
	}
	return `${minutes}:${String(secs).padStart(2, '0')}`;
}
