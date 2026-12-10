import type { Exercise, Workout } from '$lib/types';
import { newSet, newWorkoutExercise } from '$lib/services/workoutBuilder';

/**
 * CSV export (and import) of workout history, mirroring Bane's native
 * `CSVExporter`. One row per logged set: date, exercise, set #, reps, weight,
 * warmup flag, RPE.
 *
 * Weight is always canonical **pounds**, regardless of the app's display
 * unit, so exports stay stable and unambiguous (matches native convention).
 */

const CSV_HEADER = ['Date', 'Exercise', 'Set', 'Reps', 'Weight (lb)', 'Warmup', 'RPE'];

/** Encodes a single field per RFC 4180: quote and double-up embedded quotes
 * whenever the field contains a comma, quote, or newline. */
function escapeCsvField(field: string): string {
	if (!/[",\n\r]/.test(field)) return field;
	return `"${field.replace(/"/g, '""')}"`;
}

/** Whole numbers render without a decimal point; otherwise two fraction digits. */
function formatCsvNumber(value: number): string {
	return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function csvRow(fields: string[]): string {
	return fields.map(escapeCsvField).join(',');
}

/** Stable, sortable calendar-day stamp (`yyyy-MM-dd`) for the Date column. */
function csvDate(iso: string): string {
	return iso.slice(0, 10);
}

/** Serializes workout history into CSV text, one row per logged set. */
export function workoutsToCSV(workouts: Workout[], exercises: Exercise[]): string {
	const exerciseNames = new Map(exercises.map((e) => [e.id, e.name]));
	const lines = [csvRow(CSV_HEADER)];

	for (const workout of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
		const date = csvDate(workout.date);
		for (const workoutExercise of workout.exercises) {
			const name =
				(workoutExercise.exerciseId && exerciseNames.get(workoutExercise.exerciseId)) ||
				'(deleted)';
			for (const set of [...workoutExercise.sets].sort((a, b) => a.order - b.order)) {
				lines.push(
					csvRow([
						date,
						name,
						String(set.order + 1),
						String(set.reps),
						formatCsvNumber(set.weight),
						set.isWarmup ? 'Yes' : 'No',
						set.rpe != null ? formatCsvNumber(set.rpe) : ''
					])
				);
			}
		}
	}

	return lines.join('\n');
}

/** Parses RFC 4180 CSV text into rows of raw string fields. */
function parseCsvRows(text: string): string[][] {
	const rows: string[][] = [];
	let field = '';
	let row: string[] = [];
	let inQuotes = false;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (inQuotes) {
			if (char === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') {
				inQuotes = false;
			} else {
				field += char;
			}
			continue;
		}
		if (char === '"') {
			inQuotes = true;
		} else if (char === ',') {
			row.push(field);
			field = '';
		} else if (char === '\r') {
			// skip; paired \n below terminates the row
		} else if (char === '\n') {
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else {
			field += char;
		}
	}
	if (field.length > 0 || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

/**
 * Rebuilds workouts from CSV text produced by {@link workoutsToCSV}. Rows
 * sharing a date are merged into one workout (the flat CSV carries no
 * per-session id), and each distinct exercise name within a date becomes one
 * `WorkoutExercise`. Exercise names are matched case-insensitively against
 * `exercises`; unmatched names import with a `null` `exerciseId`, the same as
 * a dangling reference to a deleted exercise.
 */
export function workoutsFromCSV(text: string, exercises: Exercise[]): Workout[] {
	const rows = parseCsvRows(text).filter((fields) => fields.some((f) => f.length > 0));
	if (rows.length === 0) return [];

	const [header, ...body] = rows;
	if (header.join(',') !== CSV_HEADER.join(',')) {
		throw new Error('Unrecognized CSV format.');
	}

	const nameToId = new Map(exercises.map((e) => [e.name.toLowerCase(), e.id]));
	const workoutsByDate = new Map<string, Workout>();
	const exercisesByKey = new Map<string, ReturnType<typeof newWorkoutExercise>>();

	for (const [date, exerciseName, , reps, weight, warmup, rpe] of body) {
		if (!date) continue;

		let workout = workoutsByDate.get(date);
		if (!workout) {
			workout = {
				id: crypto.randomUUID(),
				date,
				startedAt: null,
				finishedAt: date,
				pausedAt: null,
				pausedTotal: 0,
				exercises: []
			};
			workoutsByDate.set(date, workout);
		}

		const key = `${date} ${exerciseName}`;
		let workoutExercise = exercisesByKey.get(key);
		if (!workoutExercise) {
			workoutExercise = newWorkoutExercise(
				workout.exercises.length,
				nameToId.get(exerciseName.toLowerCase()) ?? null
			);
			exercisesByKey.set(key, workoutExercise);
			workout.exercises.push(workoutExercise);
		}

		const set = newSet(workoutExercise.sets.length, Number(reps) || 0, Number(weight) || 0);
		set.completed = true;
		set.isWarmup = warmup?.toLowerCase() === 'yes';
		const parsedRpe = rpe ? Number(rpe) : NaN;
		set.rpe = Number.isNaN(parsedRpe) ? null : parsedRpe;
		workoutExercise.sets.push(set);
	}

	return [...workoutsByDate.values()];
}
