// Snap to grid, for the boards you arrange by hand: the evolution board and
// the battle code block board. One setting for both, kept on this device.
// On, a dragged card or block lands on the nearest grid point.

import { notify } from '../app/store.ts';

const KEY = 'woogidex-snap-grid';
/** The grid step in board pixels: the evolution board's dot grid. */
export const GRID = 20;

export function snapOn(): boolean {
    try { return localStorage.getItem(KEY) === 'true'; } catch { return false; }
}

export function setSnap(on: boolean): void {
    try { localStorage.setItem(KEY, on ? 'true' : 'false'); } catch { /* not kept, still on for now */ }
    notify();
}

/** A board coordinate on the grid when snapping is on, else as it is. */
export const snapTo = (v: number): number => (snapOn() ? Math.round(v / GRID) * GRID : v);
