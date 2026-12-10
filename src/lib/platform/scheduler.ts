/**
 * Scheduler port: the wall clock plus the two ways time-driven UI gets woken
 * up — a repeating interval, and the tab returning to the foreground (when
 * throttled intervals need an immediate resync). Injected so timer logic can
 * be tested with a fake clock.
 */
export interface Scheduler {
	/** Current time, epoch ms. */
	now(): number;
	/** Calls `fn` every `ms` until the returned stop function is called. */
	every(ms: number, fn: () => void): () => void;
	/** Calls `fn` whenever the app becomes visible again; returns an unsubscribe. */
	onWake(fn: () => void): () => void;
}

/** Browser adapter: `setInterval` + `visibilitychange`. Safe to construct without a DOM. */
export const browserScheduler: Scheduler = {
	now: () => Date.now(),
	every(ms, fn) {
		const handle = setInterval(fn, ms);
		return () => clearInterval(handle);
	},
	onWake(fn) {
		if (typeof document === 'undefined') return () => {};
		const listener = () => {
			if (document.visibilityState === 'visible') fn();
		};
		document.addEventListener('visibilitychange', listener);
		return () => document.removeEventListener('visibilitychange', listener);
	}
};
