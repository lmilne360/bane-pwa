/**
 * Between-sets rest countdown, ported from Bane's `RestTimerController`.
 *
 * Tracks an absolute `endsAt` so the countdown stays accurate across ticks. On
 * the web the "background/locked" notification uses the Notifications API where
 * granted; the in-app cue is a short vibration (where supported).
 *
 * `now` is driven externally via `tick()` — this store owns no timer of its
 * own. The active-workout page ticks it alongside the session clock so both
 * share a single interval.
 *
 * Known gap: completion still fires from this in-process tick, not an
 * OS-scheduled notification trigger — a plain web/PWA tab has no reliable
 * background-timer primitive beyond the Notifications API used here, and a
 * backgrounded/inactive tab can have its interval throttled. Revisit via a
 * service worker if/when this app gains one.
 *
 * A single controller instance is shared app-wide — only one rest runs at once.
 */
class RestTimer {
	exerciseName = $state<string | null>(null);
	totalSeconds = $state(0);
	endsAt = $state<number | null>(null);
	/** Re-derived every tick so `remaining`/`progress` stay reactive. */
	now = $state(Date.now());

	#hasSignalled = false;
	/** Remaining ms captured at the moment of `pause()`; null when not paused. */
	#pausedRemainingMs: number | null = null;

	get isRunning(): boolean {
		return this.endsAt !== null;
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
		this.now = Date.now();
		this.endsAt = this.now + seconds * 1000;
		this.#hasSignalled = false;
		this.#pausedRemainingMs = null;
		this.#requestNotificationPermission();
	}

	/**
	 * Adds (or subtracts) time from the running rest. The new end is floored at
	 * "now" — a negative adjustment can never push the countdown below zero —
	 * and crossing zero here runs the same completion routine a natural expiry
	 * would, immediately, rather than leaving the display sitting at zero for
	 * up to one tick.
	 */
	extend(seconds: number) {
		if (this.endsAt === null) return;
		this.now = Date.now();
		const flooredEnd = Math.max(this.now, this.endsAt + seconds * 1000);
		this.endsAt = flooredEnd;
		this.totalSeconds = Math.max(0, this.totalSeconds + seconds);
		if (flooredEnd <= this.now) {
			this.#complete();
		} else {
			this.#hasSignalled = false;
		}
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
	pause(nowMs: number = Date.now()) {
		if (this.endsAt === null) return;
		this.now = nowMs;
		this.#pausedRemainingMs = Math.max(0, this.endsAt - nowMs);
		this.endsAt = null;
	}

	/** Restores a countdown frozen by `pause()`. No-op if not paused, or if it had already reached zero. */
	resume(nowMs: number = Date.now()) {
		if (this.#pausedRemainingMs === null) return;
		const remainingMs = this.#pausedRemainingMs;
		this.#pausedRemainingMs = null;
		if (remainingMs <= 0) return;
		this.now = nowMs;
		this.endsAt = nowMs + remainingMs;
		this.#hasSignalled = false;
	}

	/** Called on each shared tick; runs the completion routine once as the rest naturally reaches zero. */
	tick(nowMs: number) {
		this.now = nowMs;
		if (this.endsAt !== null && !this.#hasSignalled && this.remaining === 0) {
			this.#complete();
		}
	}

	/**
	 * The single completion routine, run exactly once per rest regardless of
	 * which path (natural expiry, `extend` crossing zero, `skip`) triggers it.
	 */
	#complete() {
		if (this.#hasSignalled) return;
		this.#hasSignalled = true;
		if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
			navigator.vibrate?.([120, 60, 120]);
		}
		if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
			const body = this.exerciseName
				? `Time for your next set of ${this.exerciseName}.`
				: 'Time for your next set.';
			new Notification('Rest complete', { body });
		}
	}

	#clear() {
		this.endsAt = null;
		this.exerciseName = null;
		this.totalSeconds = 0;
		this.#hasSignalled = false;
		this.#pausedRemainingMs = null;
	}

	#requestNotificationPermission() {
		if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
			Notification.requestPermission().catch(() => {});
		}
	}
}

export const restTimer = new RestTimer();
