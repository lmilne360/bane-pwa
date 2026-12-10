/**
 * Ordered children: the exercises of a workout, the sets of an exercise, the
 * items and sets of a routine. One invariant for all of them, kept by every
 * operation here: the array is sorted by `order`, and `order` equals the
 * array index (0, 1, 2, … with no gaps or duplicates).
 *
 * All operations mutate in place, so they work directly on Svelte `$state`
 * proxies.
 */

export interface Ordered {
	id: string;
	order: number;
}

/** A sorted copy, without touching `items`. */
export function sortedByOrder<T extends { order: number }>(items: readonly T[]): T[] {
	return [...items].sort((a, b) => a.order - b.order);
}

/** Restores the invariant: sorts by current `order` (stable), then renumbers 0…n-1. */
export function normalizeOrder<T extends Ordered>(items: T[]): void {
	const sorted = sortedByOrder(items);
	sorted.forEach((item, i) => {
		items[i] = item;
		if (item.order !== i) item.order = i;
	});
}

/** Appends `item` at the end. */
export function appendOrdered<T extends Ordered>(items: T[], item: T): void {
	normalizeOrder(items);
	item.order = items.length;
	items.push(item);
}

/** Removes the item with `id`; returns false if absent. */
export function removeOrdered<T extends Ordered>(items: T[], id: string): boolean {
	normalizeOrder(items);
	const index = items.findIndex((x) => x.id === id);
	if (index === -1) return false;
	items.splice(index, 1);
	normalizeOrder(items);
	return true;
}

/** Moves the item with `id` one place up (-1) or down (1); returns false if it can't move. */
export function moveOrdered<T extends Ordered>(items: T[], id: string, direction: -1 | 1): boolean {
	normalizeOrder(items);
	const index = items.findIndex((x) => x.id === id);
	const target = index + direction;
	if (index === -1 || target < 0 || target >= items.length) return false;
	const [moved] = items.splice(index, 1);
	items.splice(target, 0, moved);
	items.forEach((x, i) => (x.order = i));
	return true;
}

/** The last item in order, if any. */
export function lastOrdered<T extends Ordered>(items: readonly T[]): T | undefined {
	return sortedByOrder(items).at(-1);
}
