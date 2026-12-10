import type { Scheduler } from '$lib/platform/scheduler';

/** Manually advanced Scheduler for tests. */
export class FakeScheduler implements Scheduler {
	time: number;
	#intervals = new Map<number, { ms: number; next: number; fn: () => void }>();
	#wakers = new Set<() => void>();
	#nextId = 1;

	constructor(start = 1_000_000) {
		this.time = start;
	}

	now = () => this.time;

	every(ms: number, fn: () => void): () => void {
		const id = this.#nextId++;
		this.#intervals.set(id, { ms, next: this.time + ms, fn });
		return () => this.#intervals.delete(id);
	}

	onWake(fn: () => void): () => void {
		this.#wakers.add(fn);
		return () => this.#wakers.delete(fn);
	}

	get activeIntervals(): number {
		return this.#intervals.size;
	}

	get activeWakers(): number {
		return this.#wakers.size;
	}

	/** Advances time, firing due interval callbacks in order. */
	advance(ms: number) {
		const end = this.time + ms;
		for (;;) {
			let due: { ms: number; next: number; fn: () => void } | undefined;
			for (const entry of this.#intervals.values()) {
				if (entry.next <= end && (!due || entry.next < due.next)) due = entry;
			}
			if (!due) break;
			this.time = due.next;
			due.next += due.ms;
			due.fn();
		}
		this.time = end;
	}

	/** Jumps time without firing intervals (a throttled background tab), then wakes. */
	sleepThenWake(ms: number) {
		this.time += ms;
		for (const fn of [...this.#wakers]) fn();
	}
}
