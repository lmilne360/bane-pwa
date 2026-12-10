import { describe, expect, it } from 'vitest';
import { appendOrdered, moveOrdered, normalizeOrder, removeOrdered } from './orderedChildren';

const items = (...orders: number[]) => orders.map((order, i) => ({ id: `i${i}`, order }));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
const orders = (xs: { order: number }[]) => xs.map((x) => x.order);

describe('orderedChildren', () => {
	it('normalizeOrder sorts and renumbers stably', () => {
		const xs = items(4, 1, 4, 0);
		normalizeOrder(xs);
		expect(ids(xs)).toEqual(['i3', 'i1', 'i0', 'i2']);
		expect(orders(xs)).toEqual([0, 1, 2, 3]);
	});

	it('append, remove and move keep order equal to index', () => {
		const xs = items(0, 1, 2);
		expect(removeOrdered(xs, 'i0')).toBe(true);
		expect(orders(xs)).toEqual([0, 1]);
		appendOrdered(xs, { id: 'n', order: 99 });
		expect(ids(xs)).toEqual(['i1', 'i2', 'n']);
		expect(orders(xs)).toEqual([0, 1, 2]);
		expect(moveOrdered(xs, 'n', -1)).toBe(true);
		expect(ids(xs)).toEqual(['i1', 'n', 'i2']);
		expect(orders(xs)).toEqual([0, 1, 2]);
	});

	it('refuses moves past either end and unknown ids', () => {
		const xs = items(0, 1);
		expect(moveOrdered(xs, 'i0', -1)).toBe(false);
		expect(moveOrdered(xs, 'i1', 1)).toBe(false);
		expect(moveOrdered(xs, 'zz', 1)).toBe(false);
		expect(removeOrdered(xs, 'zz')).toBe(false);
	});
});
