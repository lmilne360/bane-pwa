import { beforeEach, describe, expect, it } from 'vitest';
import { RestTimer, type RestNotifier } from './restTimer.svelte';
import { FakeScheduler } from '$lib/testing/fakeScheduler';

class FakeNotifier implements RestNotifier {
	permissionRequests = 0;
	completions: (string | null)[] = [];
	requestPermission() {
		this.permissionRequests++;
	}
	restComplete(name: string | null) {
		this.completions.push(name);
	}
}

let scheduler: FakeScheduler;
let notifier: FakeNotifier;
let timer: RestTimer;

beforeEach(() => {
	scheduler = new FakeScheduler();
	notifier = new FakeNotifier();
	timer = new RestTimer({ scheduler, notifier });
});

describe('RestTimer', () => {
	it('is idle and holds no interval until started', () => {
		expect(timer.isRunning).toBe(false);
		expect(scheduler.activeIntervals).toBe(0);
	});

	it('counts itself down and completes exactly once', () => {
		timer.start(60, 'Bench');
		expect(notifier.permissionRequests).toBe(1);
		expect(timer.remaining).toBe(60);
		expect(scheduler.activeIntervals).toBe(1);

		scheduler.advance(30_000);
		expect(timer.remaining).toBe(30);
		expect(timer.progress).toBeCloseTo(0.5);
		expect(notifier.completions).toEqual([]);

		scheduler.advance(30_000);
		expect(timer.remaining).toBe(0);
		expect(notifier.completions).toEqual(['Bench']);

		scheduler.advance(60_000);
		expect(notifier.completions).toEqual(['Bench']);
		// Finished rest stays on screen until dismissed, but stops ticking.
		expect(timer.isRunning).toBe(true);
		expect(scheduler.activeIntervals).toBe(0);
	});

	it('catches up and completes on wake after a throttled background stretch', () => {
		timer.start(60, null);
		scheduler.sleepThenWake(90_000);
		expect(timer.remaining).toBe(0);
		expect(notifier.completions).toEqual([null]);
		expect(scheduler.activeWakers).toBe(0);
	});

	it('extend adds time and re-arms completion after it fired', () => {
		timer.start(10, 'Row');
		scheduler.advance(10_000);
		expect(notifier.completions).toHaveLength(1);

		timer.extend(15);
		expect(timer.remaining).toBe(15);
		expect(scheduler.activeIntervals).toBe(1);
		scheduler.advance(15_000);
		expect(notifier.completions).toHaveLength(2);
	});

	it('extend across zero completes immediately, once, and floors at zero', () => {
		timer.start(10, 'Row');
		scheduler.advance(5_000);
		timer.extend(-15);
		expect(timer.remaining).toBe(0);
		expect(notifier.completions).toEqual(['Row']);
		scheduler.advance(10_000);
		expect(notifier.completions).toEqual(['Row']);
	});

	it('skip completes once and clears', () => {
		timer.start(60, 'Squat');
		timer.skip();
		expect(notifier.completions).toEqual(['Squat']);
		expect(timer.isRunning).toBe(false);
		expect(scheduler.activeIntervals).toBe(0);
		expect(scheduler.activeWakers).toBe(0);
	});

	it('stop clears silently', () => {
		timer.start(60, 'Squat');
		timer.stop();
		scheduler.advance(120_000);
		expect(notifier.completions).toEqual([]);
		expect(timer.isRunning).toBe(false);
		expect(scheduler.activeIntervals).toBe(0);
	});

	it('pause freezes the countdown and resume restores it exactly', () => {
		timer.start(60, 'Press');
		scheduler.advance(20_000);
		timer.pause();
		expect(timer.isPaused).toBe(true);
		expect(scheduler.activeIntervals).toBe(0);

		scheduler.advance(300_000);
		expect(notifier.completions).toEqual([]);

		timer.resume();
		expect(timer.remaining).toBe(40);
		scheduler.advance(40_000);
		expect(notifier.completions).toEqual(['Press']);
	});

	it('resume is a no-op when not paused', () => {
		timer.resume();
		expect(timer.isRunning).toBe(false);
	});

	it('restarting a rest replaces the previous one with a single interval', () => {
		timer.start(60, 'A');
		timer.start(30, 'B');
		expect(scheduler.activeIntervals).toBe(1);
		scheduler.advance(30_000);
		expect(notifier.completions).toEqual(['B']);
	});

	it('ignores non-positive durations', () => {
		timer.start(0, 'A');
		expect(timer.isRunning).toBe(false);
		expect(scheduler.activeIntervals).toBe(0);
	});
});
