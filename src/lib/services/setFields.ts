/**
 * Parsing of the numeric set fields users type (workout sets and routine
 * targets alike). Blank or invalid input reads as 0; values never go negative.
 */

import type { WeightUnit } from '$lib/types';
import { toPounds } from './weight';

/** A weight typed in the display `unit`, as canonical pounds. */
export function parseWeightInput(value: string, unit: WeightUnit): number {
	const n = parseFloat(value);
	return Number.isFinite(n) ? Math.max(0, toPounds(n, unit)) : 0;
}

/** A whole rep count. */
export function parseRepsInput(value: string): number {
	const n = parseInt(value, 10);
	return Number.isFinite(n) ? Math.max(0, n) : 0;
}
