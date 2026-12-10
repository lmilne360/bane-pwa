/**
 * Active session: the in-progress workout being edited on the active-workout
 * page, and every edit a lifter can make to it, expressed as user intents
 * (add an exercise, move a set, complete a set, pause…).
 *
 * Rules enforced here rather than in the page:
 * - Exercises and each exercise's sets stay contiguously ordered
 *   (`$lib/services/orderedChildren`).
 * - Supersets stay groups of two or more consecutive exercises
 *   (`$lib/services/supersets`), re-normalized after any reorder or removal.
 * - Typed weights/reps are parsed, unit-converted and clamped
 *   (`$lib/services/setFields`).
 * - Completing a set starts the rest (exercise override, else the default);
 *   un-completing it stops the rest. Pausing pauses the session clock and the
 *   rest together.
 * - Every edit is persisted through the injected `save` port.
 *
 * Starting, finishing and discarding the session belong to
 * `$lib/db/workoutLifecycle`; this module only edits a live session.
 */

import type { Exercise, SetEntry, WeightUnit, Workout, WorkoutExercise } from '$lib/types';
import { newSet, newWorkoutExercise } from '$lib/services/workoutBuilder';
import {
	appendOrdered,
	lastOrdered,
	moveOrdered,
	normalizeOrder,
	removeOrdered
} from '$lib/services/orderedChildren';
import { leaveSuperset, normalizeSupersets, supersetWithNext } from '$lib/services/supersets';
import { parseRepsInput, parseWeightInput } from '$lib/services/setFields';
import { pauseWorkout, resumeWorkout } from '$lib/services/sessionClock';

/** The slice of the rest timer a session drives. */
export interface RestPort {
	start(seconds: number, exerciseName: string | null): void;
	stop(): void;
	pause(nowMs: number): void;
	resume(nowMs: number): void;
}

export interface ActiveSessionPorts {
	/** Persists the workout (receives a plain snapshot, not a reactive proxy). */
	save: (workout: Workout) => Promise<void> | void;
	rest: RestPort;
	/** Resolves an exercise for its name and rest override. */
	exercise: (id: string) => Exercise | undefined;
	/** App-wide default rest, read when a set is completed. */
	defaultRestSeconds: () => number;
	/** Current time, epoch ms. */
	now?: () => number;
}

export class ActiveSession {
	workout: Workout;
	/** Exercises in display order (the array itself is kept sorted). */
	readonly ordered: WorkoutExercise[];
	readonly isPaused: boolean;

	readonly #ports: Required<ActiveSessionPorts>;

	constructor(workout: Workout, ports: ActiveSessionPorts) {
		this.workout = $state(workout);
		this.ordered = $derived([...this.workout.exercises]);
		this.isPaused = $derived(this.workout.pausedAt != null);
		this.#ports = { now: () => Date.now(), ...ports };
		// Repair ordering in sessions stored before ordering was enforced.
		normalizeOrder(this.workout.exercises);
		for (const we of this.workout.exercises) normalizeOrder(we.sets);
	}

	/** A plain (non-reactive) deep copy of the workout. */
	snapshot(): Workout {
		return $state.snapshot(this.workout) as Workout;
	}

	/** Persists the current state. Every intent below calls this itself. */
	persist(): Promise<void> {
		return Promise.resolve(this.#ports.save(this.snapshot()));
	}

	// MARK: - Queries

	indexOf(exerciseId: string): number {
		return this.ordered.findIndex((x) => x.id === exerciseId);
	}

	/** Whether the exercise has one below it to superset with. */
	hasNext(exerciseId: string): boolean {
		const index = this.indexOf(exerciseId);
		return index !== -1 && index + 1 < this.ordered.length;
	}

	// MARK: - Exercises

	/** Appends an exercise with one empty set. */
	addExercise(exerciseId: string): Promise<void> {
		const we = newWorkoutExercise(0, exerciseId);
		we.sets.push(newSet(0));
		appendOrdered(this.workout.exercises, we);
		return this.persist();
	}

	removeExercise(exerciseId: string): Promise<void> {
		if (!removeOrdered(this.workout.exercises, exerciseId)) return Promise.resolve();
		normalizeSupersets(this.workout.exercises);
		return this.persist();
	}

	moveExercise(exerciseId: string, direction: -1 | 1): Promise<void> {
		if (!moveOrdered(this.workout.exercises, exerciseId, direction)) return Promise.resolve();
		normalizeSupersets(this.workout.exercises);
		return this.persist();
	}

	/** Supersets the exercise with the one directly below it. */
	linkWithNext(exerciseId: string): Promise<void> {
		const we = this.#exercise(exerciseId);
		if (!we || !this.hasNext(exerciseId)) return Promise.resolve();
		supersetWithNext(this.workout.exercises, we);
		return this.persist();
	}

	/** Takes the exercise out of its superset (dissolving a group left with one member). */
	unlink(exerciseId: string): Promise<void> {
		const we = this.#exercise(exerciseId);
		if (!we) return Promise.resolve();
		leaveSuperset(this.workout.exercises, we);
		return this.persist();
	}

	// MARK: - Sets

	/** Appends a set pre-filled from the exercise's last set. */
	addSet(exerciseId: string): Promise<void> {
		const we = this.#exercise(exerciseId);
		if (!we) return Promise.resolve();
		const last = lastOrdered(we.sets);
		appendOrdered(we.sets, newSet(0, last?.reps ?? 0, last?.weight ?? 0));
		return this.persist();
	}

	removeSet(exerciseId: string, setId: string): Promise<void> {
		const we = this.#exercise(exerciseId);
		if (!we || !removeOrdered(we.sets, setId)) return Promise.resolve();
		return this.persist();
	}

	moveSet(exerciseId: string, setId: string, direction: -1 | 1): Promise<void> {
		const we = this.#exercise(exerciseId);
		if (!we || !moveOrdered(we.sets, setId, direction)) return Promise.resolve();
		return this.persist();
	}

	/** Sets the weight from what the user typed in `unit`. */
	setWeight(exerciseId: string, setId: string, value: string, unit: WeightUnit): Promise<void> {
		const set = this.#set(exerciseId, setId);
		if (!set) return Promise.resolve();
		set.weight = parseWeightInput(value, unit);
		return this.persist();
	}

	setReps(exerciseId: string, setId: string, value: string): Promise<void> {
		const set = this.#set(exerciseId, setId);
		if (!set) return Promise.resolve();
		set.reps = parseRepsInput(value);
		return this.persist();
	}

	toggleWarmup(exerciseId: string, setId: string): Promise<void> {
		const set = this.#set(exerciseId, setId);
		if (!set) return Promise.resolve();
		set.isWarmup = !set.isWarmup;
		return this.persist();
	}

	/** Completing a set stamps it and starts the rest; un-completing clears both. */
	toggleComplete(exerciseId: string, setId: string): Promise<void> {
		const we = this.#exercise(exerciseId);
		const set = we && this.#set(exerciseId, setId);
		if (!we || !set) return Promise.resolve();
		set.completed = !set.completed;
		if (set.completed) {
			set.completedAt = new Date(this.#ports.now()).toISOString();
			const ex = we.exerciseId ? this.#ports.exercise(we.exerciseId) : undefined;
			this.#ports.rest.start(ex?.restDuration ?? this.#ports.defaultRestSeconds(), ex?.name ?? null);
		} else {
			set.completedAt = null;
			this.#ports.rest.stop();
		}
		return this.persist();
	}

	// MARK: - Clock

	/** Pauses or resumes the session clock and the rest countdown together. */
	togglePause(): Promise<void> {
		const now = this.#ports.now();
		if (this.isPaused) {
			resumeWorkout(this.workout, now);
			this.#ports.rest.resume(now);
		} else {
			pauseWorkout(this.workout, now);
			this.#ports.rest.pause(now);
		}
		return this.persist();
	}

	// MARK: - Lookup

	#exercise(exerciseId: string): WorkoutExercise | undefined {
		return this.workout.exercises.find((x) => x.id === exerciseId);
	}

	#set(exerciseId: string, setId: string): SetEntry | undefined {
		return this.#exercise(exerciseId)?.sets.find((s) => s.id === setId);
	}
}
