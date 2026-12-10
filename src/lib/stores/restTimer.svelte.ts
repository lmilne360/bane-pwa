/**
 * Between-sets rest countdown, ported from Bane's `RestTimerController`.
 *
 * Tracks an absolute `endsAt` so the countdown stays accurate however often it
 * is ticked. The timer owns its clock: while a countdown is running it keeps a
 * single interval (started by `start`/`resume`/`extend`, stopped on
 * completion, pause or clear) and resyncs immediately when the app returns to
 * the foreground. It therefore keeps counting — and fires its completion cue —
 * on any route, not only while the active-workout page is mounted.
 *
 * Ports, injected at construction (browser adapters by default):
 * - `Scheduler` — wall clock, interval and wake-up (`$lib/platform/scheduler`).
 * - `RestNotifier` — the completion cue (vibration + system notification).
 *
 * Known gap: completion fires from this in-process interval, not an
 * OS-scheduled notification trigger — a plain web/PWA tab has no reliable
 * background-timer primitive, and a backgrounded tab's interval can be
 * throttled (the wake-up resync catches up on return). Revisit via a service
 * worker if/when this app gains one.
 *
 * A single instance (`restTimer`) is shared app-wide — only one rest runs at once.
 */

import { browserScheduler, type Scheduler } from '$lib/platform/scheduler';

/** How the user is told a rest is over. */
export interface RestNotifier {
	/** Asks for permission to notify, if that is still undecided. */
	requestPermission(): void;
	/** Signals that the rest for `exerciseName` (if known) is complete. */
	restComplete(exerciseName: string | null): void;
}

/** Browser adapter: `navigator.vibrate` + the Notifications API where granted. */
export const browserRestNotifier: RestNotifier = {
	requestPermission() {
		if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
			Notification.requestPermission().catch(() => {});
		}
	},
	restComplete(exerciseName) {
		if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
			navigator.vibrate?.([120, 60, 120]);
		}
		if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
			const body = exerciseName
				? `Time for your next set of ${exerciseName}.`
				: 'Time for your next set.';
			new Notification('Rest complete', { body });
		}
	}
};

/** Interval while counting down; fine enough for a smooth progress bar. */
const TICK_MS = 250;

export interface RestTimerPorts {
	scheduler?: Scheduler;
	notifier?: RestNotifier;
}

export class RestTimer {
	exerciseName = $state<string | null>(null);
	totalSeconds = $state(0);
	endsAt = $state<number | null>(null);
	/** Re-read from the scheduler every tick so `remaining`/`progress` stay reactive. */
	now = $state(0);

	readonly #scheduler: Scheduler;
	readonly #notifier: RestNotifier;
	#hasSignalled = false;
	/** Remaining ms captured at the moment of `pause()`; null when not paused. */
	#pausedRemainingMs: number | null = null;
	/** Stops the running interval + wake subscription; null while not ticking. */
	#stopTicking: (() => void) | null = null;

	constructor({ scheduler = browserScheduler, notifier = browserRestNotifier }: RestTimerPorts = {}) {
		this.#scheduler = scheduler;
		this.#notifier = notifier;
		this.now = scheduler.now();
	}

	/** A rest is showing (counting down, or finished and awaiting dismissal). */
	get isRunning(): boolean {
		return this.endsAt !== null;
	}

	/** `pause()` froze a countdown that `resume()` can restore. */
	get isPaused(): boolean {
		return this.#pausedRemainingMs !== null;
	}

	/** `true` while the timer holds a live interval (exposed for tests/diagnostics). */
	get isTicking(): boolean {
		return this.#stopTicking !== null;
	}

	get remaining(): number {
		if (this.endsAt === null) return 0;
		return Math.max(0, Math.ceil((this.endsAt - this.now) / 1000));
	}

	get progress(): number {
		if (this.totalSeconds <= 0) return 1;
		const done = this.totalSeconds - (this.endsAt !== null ? (this.endsAt - this.now) / 1000 : 0);
		return Math.min(1, Math.max(0, done / this.totalSeconds));
	}

	start(seconds: number, exerciseName: string | null) {
		if (seconds <= 0) return;
		this.totalSeconds = seconds;
		this.exerciseName = exerciseName;
		this.now = this.#scheduler.now();
		this.endsAt = this.now + seconds * 1000;
		this.#hasSignalled = false;
		this.#pausedRemainingMs = null;
		this.#notifier.requestPermission();
		this.#syncTicking();
	}

	/**
	 * Adds (or subtracts) time from the running rest. The new end is floored at
	 * "now" — a negative adjustment can never push the countdown below zero —
	 * and crossing zero here runs the same completion routine a natural expiry
	 * would, immediately.
	 */
	extend(seconds: number) {
		if (this.endsAt === null) return;
		this.now = this.#scheduler.now();
		const flooredEnd = Math.max(this.now, this.endsAt + seconds * 1000);
		this.endsAt = flooredEnd;
		this.totalSeconds = Math.max(0, this.totalSeconds + seconds);
		if (flooredEnd <= this.now) {
			this.#complete();
		} else {
			this.#hasSignalled = false;
		}
		this.#syncTicking();
	}

	/** Skips the rest early: runs the completion routine immediately, then clears. */
	skip() {
		if (this.endsAt === null) return;
		this.#complete();
		this.#clear();
	}

	/** Ends the rest immediately and silently — dismisses a completed rest, or cancels one outright. */
	stop() {
		this.#clear();
	}

	/** Freezes the countdown; `resume()` restores it exactly from where it left off. No-op while idle. */
	pause(nowMs: number = this.#scheduler.now()) {
		if (this.endsAt === null) return;
		this.now = nowMs;
		this.#pausedRemainingMs = Math.max(0, this.endsAt - nowMs);
		this.endsAt = null;
		this.#syncTicking();
	}

	/** Restores a countdown frozen by `pause()`. No-op if not paused, or if it had already reached zero. */
	resume(nowMs: number = this.#scheduler.now()) {
		if (this.#pausedRemainingMs === null) return;
		const remainingMs = this.#pausedRemainingMs;
		this.#pausedRemainingMs = null;
		if (remainingMs <= 0) return;
		this.now = nowMs;
		this.endsAt = nowMs + remainingMs;
		this.#hasSignalled = false;
		this.#syncTicking();
	}

	/** Re-reads the clock; runs the completion routine once as the rest naturally reaches zero. */
	#tick = () => {
		this.now = this.#scheduler.now();
		if (this.endsAt !== null && !this.#hasSignalled && this.remaining === 0) {
			this.#complete();
		}
		this.#syncTicking();
	};

	/** Keeps exactly one interval alive while a countdown is still heading for zero. */
	#syncTicking() {
		const shouldTick = this.endsAt !== null && !this.#hasSignalled;
		if (shouldTick && !this.#stopTicking) {
			const stopInterval = this.#scheduler.every(TICK_MS, this.#tick);
			const stopWake = this.#scheduler.onWake(this.#tick);
			this.#stopTicking = () => {
				stopInterval();
				stopWake();
			};
		} else if (!shouldTick && this.#stopTicking) {
			this.#stopTicking();
			this.#stopTicking = null;
		}
	}

	/**
	 * The single completion routine, run exactly once per rest regardless of
	 * which path (natural expiry, `extend` crossing zero, `skip`) triggers it.
	 */
	#complete() {
		if (this.#hasSignalled) return;
		this.#hasSignalled = true;
		this.#notifier.restComplete(this.exerciseName);
	}

	#clear() {
		this.endsAt = null;
		this.exerciseName = null;
		this.totalSeconds = 0;
		this.#hasSignalled = false;
		this.#pausedRemainingMs = null;
		this.#syncTicking();
	}
}

export const restTimer = new RestTimer();
