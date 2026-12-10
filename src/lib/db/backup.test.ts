import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { BackupFormatError, createBackup, parseBackup } from './backup';
import { exercise, routine, routineItem, workout, workoutExercise } from '$lib/testing/fixtures';
import type { BodyMeasurement } from '$lib/types';

const backup = createBackup({ db });

const bench = exercise('Bench');
const measurement: BodyMeasurement = {
	id: 'm1',
	date: '2026-01-01T00:00:00.000Z',
	weight: 180,
	bodyFatPercentage: null,
	neck: null,
	shoulders: null,
	chest: null,
	waist: 32,
	hips: null,
	leftArm: null,
	rightArm: null,
	leftThigh: null,
	rightThigh: null,
	leftCalf: null,
	rightCalf: null,
	notes: 'morning'
};
const session = workout({
	finishedAt: '2026-01-01T11:00:00.000Z',
	exercises: [workoutExercise(bench.id, [{ reps: 5, weight: 135, completed: true, rpe: 8 }])]
});
const plan = routine([routineItem(bench.id, [{ reps: 8, weight: 100 }])]);

async function seed() {
	await db.exercises.put(bench);
	await db.workouts.put(session);
	await db.routines.put(plan);
	await db.measurements.put(measurement);
}

async function snapshot() {
	return {
		exercises: await db.exercises.toArray(),
		workouts: await db.workouts.toArray(),
		routines: await db.routines.toArray(),
		measurements: await db.measurements.toArray()
	};
}

beforeEach(async () => {
	await backup.eraseAll();
});

describe('backup', () => {
	it('round-trips every table through JSON export/import', async () => {
		await seed();
		const before = await snapshot();
		const json = await backup.exportJSON(new Date('2026-02-02T00:00:00.000Z'));
		expect(JSON.parse(json)).toMatchObject({ version: 1, exportedAt: '2026-02-02T00:00:00.000Z' });

		await backup.eraseAll();
		expect((await snapshot()).workouts).toEqual([]);

		const counts = await backup.importJSON(json);
		expect(counts).toEqual({ exercises: 1, workouts: 1, routines: 1, measurements: 1 });
		expect(await snapshot()).toEqual(before);
	});

	it('merges by id, leaving records absent from the file alone', async () => {
		await seed();
		const other = workout({ finishedAt: '2026-03-01T00:00:00.000Z' });
		const renamed = { ...bench, name: 'Bench Press' };
		await backup.importJSON(JSON.stringify({ version: 1, exercises: [renamed], workouts: [other] }));
		expect((await db.exercises.get(bench.id))?.name).toBe('Bench Press');
		expect(await db.workouts.count()).toBe(2);
		expect(await db.routines.count()).toBe(1);
	});

	it('malformed JSON writes nothing', async () => {
		await seed();
		const before = await snapshot();
		await expect(backup.importJSON('{"version":1, "workouts": [')).rejects.toBeInstanceOf(BackupFormatError);
		expect(await snapshot()).toEqual(before);
	});

	it('a partially invalid file writes nothing', async () => {
		const good = workout({ finishedAt: '2026-03-01T00:00:00.000Z' });
		const bad = { ...workout(), exercises: [{ id: 'x', order: 0, exerciseId: null, sets: [{ id: 's', reps: 'five' }] }] };
		const file = JSON.stringify({ version: 1, exercises: [bench], workouts: [good, bad] });

		await expect(backup.importJSON(file)).rejects.toThrow(/workouts\[1\]\.exercises\[0\]\.sets\[0\]/);
		expect(await snapshot()).toEqual({ exercises: [], workouts: [], routines: [], measurements: [] });
	});

	it('rejects unknown versions and non-object input', () => {
		expect(() => parseBackup('{"version":2}')).toThrow(BackupFormatError);
		expect(() => parseBackup('[]')).toThrow(BackupFormatError);
		expect(() => parseBackup('{"version":1,"routines":{}}')).toThrow('$.routines: expected array');
	});

	it('defaults fields newer than the format for older backups', () => {
		const legacy = {
			id: 'w',
			date: '2026-01-01',
			startedAt: '2026-01-01',
			finishedAt: '2026-01-01',
			exercises: [
				{
					id: 'we',
					order: 0,
					exerciseId: null,
					sets: [{ id: 's', order: 0, reps: 5, weight: 100, completed: true, isWarmup: false }]
				}
			]
		};
		const [w] = parseBackup(JSON.stringify({ version: 1, workouts: [legacy] })).workouts;
		expect(w).toMatchObject({ pausedAt: null, pausedTotal: 0 });
		expect(w.exercises[0]).toMatchObject({ notes: '', supersetGroup: null });
		expect(w.exercises[0].sets[0]).toMatchObject({ rpe: null, completedAt: null });
	});

	it('CSV export/import adds workouts', async () => {
		await seed();
		const csv = await backup.exportCSV();
		await db.workouts.clear();
		expect(await backup.importCSV(csv)).toBe(1);
		const [w] = await db.workouts.toArray();
		expect(w.exercises[0].exerciseId).toBe(bench.id);
	});

	it('an invalid CSV writes nothing', async () => {
		await seed();
		const before = await snapshot();
		await expect(backup.importCSV('nope,nope\n1,2')).rejects.toThrow();
		expect(await snapshot()).toEqual(before);
	});

	it('eraseAll empties every table', async () => {
		await seed();
		await backup.eraseAll();
		expect(await snapshot()).toEqual({ exercises: [], workouts: [], routines: [], measurements: [] });
	});
});
