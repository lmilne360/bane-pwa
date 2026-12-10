/**
 * Backup: whole-database JSON export/import, CSV workout export/import, and
 * erase-all. Owns the backup file format and its version, so the settings
 * page only deals with files, downloads and alerts.
 *
 * Imports are all-or-nothing: the whole input is parsed and validated before
 * anything is written, then every table is written in one Dexie transaction.
 * Merge semantics are kept — records are upserted by id (`bulkPut`), records
 * not in the file are left alone.
 */

import { db as defaultDb, type BaneDB } from './db';
import {
	EQUIPMENT,
	EXERCISE_CATEGORIES,
	MUSCLES,
	type BodyMeasurement,
	type Exercise,
	type Routine,
	type RoutineItem,
	type RoutineSet,
	type SetEntry,
	type Workout,
	type WorkoutExercise
} from '$lib/types';
import { workoutsFromCSV, workoutsToCSV } from '$lib/services/csv';

export const BACKUP_VERSION = 1;

export interface BackupFile {
	version: typeof BACKUP_VERSION;
	exportedAt: string;
	exercises: Exercise[];
	workouts: Workout[];
	routines: Routine[];
	measurements: BodyMeasurement[];
}

/** Rows written per table by an import. */
export interface ImportCounts {
	exercises: number;
	workouts: number;
	routines: number;
	measurements: number;
}

/** The input isn't a valid backup; nothing was written. `message` names the offending path. */
export class BackupFormatError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'BackupFormatError';
	}
}

// MARK: - Validation
//
// Core fields are required; fields added after the format shipped (session
// pause state, completion timestamps, RPE, …) are optional and defaulted, so
// older backups still import.

type Obj = Record<string, unknown>;

function fail(path: string, expected: string): never {
	throw new BackupFormatError(`${path}: expected ${expected}`);
}

function obj(v: unknown, path: string): Obj {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'object');
	return v as Obj;
}

function str(o: Obj, key: string, path: string): string {
	const v = o[key];
	if (typeof v !== 'string') fail(`${path}.${key}`, 'string');
	return v;
}

function id(o: Obj, path: string): string {
	const v = str(o, 'id', path);
	if (v.length === 0) fail(`${path}.id`, 'non-empty string');
	return v;
}

function num(o: Obj, key: string, path: string): number {
	const v = o[key];
	if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${path}.${key}`, 'number');
	return v;
}

function bool(o: Obj, key: string, path: string, fallback?: boolean): boolean {
	const v = o[key];
	if (v === undefined && fallback !== undefined) return fallback;
	if (typeof v !== 'boolean') fail(`${path}.${key}`, 'boolean');
	return v;
}

/** `string | null`; `undefined` reads as null when `optional`. */
function strOrNull(o: Obj, key: string, path: string, optional = false): string | null {
	const v = o[key];
	if (v === null || (optional && v === undefined)) return null;
	if (typeof v !== 'string') fail(`${path}.${key}`, 'string or null');
	return v;
}

/** `number | null`; `undefined` reads as null. */
function numOrNull(o: Obj, key: string, path: string): number | null {
	const v = o[key];
	if (v === null || v === undefined) return null;
	if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${path}.${key}`, 'number or null');
	return v;
}

function oneOf<T extends string>(o: Obj, key: string, path: string, allowed: readonly T[]): T {
	const v = o[key];
	if (typeof v !== 'string' || !allowed.includes(v as T)) fail(`${path}.${key}`, allowed.join(' | '));
	return v as T;
}

function list<T>(o: Obj, key: string, path: string, item: (v: unknown, path: string) => T): T[] {
	const v = o[key];
	if (!Array.isArray(v)) fail(`${path}.${key}`, 'array');
	return v.map((x, i) => item(x, `${path}.${key}[${i}]`));
}

function exercise(v: unknown, path: string): Exercise {
	const o = obj(v, path);
	return {
		id: id(o, path),
		name: str(o, 'name', path),
		category: oneOf(o, 'category', path, EXERCISE_CATEGORIES),
		primaryMuscle: oneOf(o, 'primaryMuscle', path, MUSCLES),
		equipment: oneOf(o, 'equipment', path, EQUIPMENT),
		isCustom: bool(o, 'isCustom', path),
		restDuration: numOrNull(o, 'restDuration', path)
	};
}

function setEntry(v: unknown, path: string): SetEntry {
	const o = obj(v, path);
	return {
		id: id(o, path),
		order: num(o, 'order', path),
		reps: num(o, 'reps', path),
		weight: num(o, 'weight', path),
		completed: bool(o, 'completed', path),
		isWarmup: bool(o, 'isWarmup', path),
		rpe: numOrNull(o, 'rpe', path),
		completedAt: strOrNull(o, 'completedAt', path, true)
	};
}

function workoutExercise(v: unknown, path: string): WorkoutExercise {
	const o = obj(v, path);
	return {
		id: id(o, path),
		order: num(o, 'order', path),
		notes: o.notes === undefined ? '' : str(o, 'notes', path),
		exerciseId: strOrNull(o, 'exerciseId', path),
		supersetGroup: strOrNull(o, 'supersetGroup', path, true),
		sets: list(o, 'sets', path, setEntry)
	};
}

function workout(v: unknown, path: string): Workout {
	const o = obj(v, path);
	return {
		id: id(o, path),
		date: str(o, 'date', path),
		startedAt: strOrNull(o, 'startedAt', path, true),
		finishedAt: strOrNull(o, 'finishedAt', path, true),
		pausedAt: strOrNull(o, 'pausedAt', path, true),
		pausedTotal: o.pausedTotal === undefined ? 0 : num(o, 'pausedTotal', path),
		exercises: list(o, 'exercises', path, workoutExercise)
	};
}

function routineSet(v: unknown, path: string): RoutineSet {
	const o = obj(v, path);
	return {
		id: id(o, path),
		order: num(o, 'order', path),
		targetReps: num(o, 'targetReps', path),
		targetWeight: num(o, 'targetWeight', path)
	};
}

function routineItem(v: unknown, path: string): RoutineItem {
	const o = obj(v, path);
	return {
		id: id(o, path),
		order: num(o, 'order', path),
		exerciseId: strOrNull(o, 'exerciseId', path),
		repRangeMin: numOrNull(o, 'repRangeMin', path),
		repRangeMax: numOrNull(o, 'repRangeMax', path),
		weightIncrement: numOrNull(o, 'weightIncrement', path),
		sets: list(o, 'sets', path, routineSet)
	};
}

function routine(v: unknown, path: string): Routine {
	const o = obj(v, path);
	return {
		id: id(o, path),
		name: str(o, 'name', path),
		createdAt: str(o, 'createdAt', path),
		progressiveOverloadEnabled: bool(o, 'progressiveOverloadEnabled', path, false),
		items: list(o, 'items', path, routineItem)
	};
}

const MEASUREMENT_METRICS = [
	'weight',
	'bodyFatPercentage',
	'neck',
	'shoulders',
	'chest',
	'waist',
	'hips',
	'leftArm',
	'rightArm',
	'leftThigh',
	'rightThigh',
	'leftCalf',
	'rightCalf'
] as const;

function measurement(v: unknown, path: string): BodyMeasurement {
	const o = obj(v, path);
	const metrics = Object.fromEntries(
		MEASUREMENT_METRICS.map((key) => [key, numOrNull(o, key, path)])
	) as Record<(typeof MEASUREMENT_METRICS)[number], number | null>;
	return {
		id: id(o, path),
		date: str(o, 'date', path),
		...metrics,
		notes: o.notes === undefined ? '' : str(o, 'notes', path)
	};
}

/** A table missing from the file imports nothing; a present one must be fully valid. */
function optionalList<T>(o: Obj, key: string, item: (v: unknown, path: string) => T): T[] {
	return o[key] === undefined ? [] : list(o, key, '$', item);
}

/**
 * Parses and validates backup JSON. Throws {@link BackupFormatError} on any
 * problem — unparseable text, an unknown version, or any invalid record.
 */
export function parseBackup(text: string): Omit<BackupFile, 'version' | 'exportedAt'> {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new BackupFormatError('Not valid JSON.');
	}
	const o = obj(data, '$');
	if (o.version !== BACKUP_VERSION) {
		throw new BackupFormatError(`Unsupported backup version: ${String(o.version)}`);
	}
	return {
		exercises: optionalList(o, 'exercises', exercise),
		workouts: optionalList(o, 'workouts', workout),
		routines: optionalList(o, 'routines', routine),
		measurements: optionalList(o, 'measurements', measurement)
	};
}

// MARK: - Operations

export function createBackup({ db = defaultDb }: { db?: BaneDB } = {}) {
	const allTables = [db.exercises, db.workouts, db.routines, db.measurements];

	return {
		/** A complete snapshot of every table, in the current backup format. */
		async exportJSON(now: Date = new Date()): Promise<string> {
			const file: BackupFile = await db.transaction('r', allTables, async () => ({
				version: BACKUP_VERSION,
				exportedAt: now.toISOString(),
				exercises: await db.exercises.toArray(),
				workouts: await db.workouts.toArray(),
				routines: await db.routines.toArray(),
				measurements: await db.measurements.toArray()
			}));
			return JSON.stringify(file, null, 2);
		},

		/**
		 * Merges a JSON backup into the database (upsert by id), all-or-nothing.
		 * Throws {@link BackupFormatError} before writing anything if invalid.
		 */
		async importJSON(text: string): Promise<ImportCounts> {
			const data = parseBackup(text);
			await db.transaction('rw', allTables, async () => {
				await db.exercises.bulkPut(data.exercises);
				await db.workouts.bulkPut(data.workouts);
				await db.routines.bulkPut(data.routines);
				await db.measurements.bulkPut(data.measurements);
			});
			return {
				exercises: data.exercises.length,
				workouts: data.workouts.length,
				routines: data.routines.length,
				measurements: data.measurements.length
			};
		},

		/** Workout history as CSV (one row per set; see `$lib/services/csv`). */
		async exportCSV(): Promise<string> {
			const [exercises, workouts] = await db.transaction('r', db.exercises, db.workouts, () =>
				Promise.all([db.exercises.toArray(), db.workouts.toArray()])
			);
			return workoutsToCSV(workouts, exercises);
		},

		/** Adds workouts parsed from CSV, all-or-nothing. Returns how many workouts were imported. */
		async importCSV(text: string): Promise<number> {
			return db.transaction('rw', db.exercises, db.workouts, async () => {
				const workouts = workoutsFromCSV(text, await db.exercises.toArray());
				await db.workouts.bulkPut(workouts);
				return workouts.length;
			});
		},

		/** Deletes every record in every table. */
		async eraseAll(): Promise<void> {
			await db.transaction('rw', allTables, async () => {
				await Promise.all(allTables.map((t) => t.clear()));
			});
		}
	};
}

export type Backup = ReturnType<typeof createBackup>;

export const backup = createBackup();
