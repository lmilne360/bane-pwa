import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { ActiveSession } from './activeSession.svelte';
import { db } from '$lib/db/db';
import { saveWorkout } from '$lib/db/repository';
import { createWorkoutLifecycle } from '$lib/db/workoutLifecycle';

it('edits to the reactive session persist through the real repository', async () => {
	const lifecycle = createWorkoutLifecycle({ db });
	const stored = await lifecycle.startEmptyOrResume();
	const rest = { start() {}, stop() {}, pause() {}, resume() {} };
	const session = new ActiveSession(stored, {
		save: saveWorkout,
		rest,
		exercise: () => undefined,
		defaultRestSeconds: () => 60
	});

	await session.addExercise('bench');
	const we = session.ordered[0];
	await session.setReps(we.id, we.sets[0].id, '7');
	await session.addSet(we.id);

	const reloaded = await db.workouts.get(stored.id);
	expect(reloaded?.exercises[0].sets.map((s) => [s.order, s.reps])).toEqual([
		[0, 7],
		[1, 7]
	]);

	await lifecycle.finish(session.snapshot());
	expect((await db.workouts.get(stored.id))?.finishedAt).not.toBeNull();
	expect(await lifecycle.active()).toBeUndefined();
});
