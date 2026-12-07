// Snap to grid, for the boards you arrange by hand: the evolution board and
// the battle code block board. One setting for both, kept on this device.
// On, a dragged card or block moves in grid steps while you drag it, and
// lands on the nearest grid point. The settings: the grid size, and whether
// the board draws the grid.

import { notify } from '../app/store.ts';

const KEY = 'woogidex-snap-grid';
const SIZE_KEY = 'woogidex-snap-grid-size';
const SHOW_KEY = 'woogidex-snap-grid-show';
/** The grid sizes on offer, in board pixels. 20 is the evolution board's dot grid. */
export const GRID_SIZES = [8, 10, 16, 20, 24, 32, 40];
const DEFAULT_SIZE = 20;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* not kept, still set for now */ } notify(); };

export function snapOn(): boolean {
    return read(KEY) === 'true';
}

export function setSnap(on: boolean): void {
    write(KEY, on ? 'true' : 'false');
}

/** The grid step in board pixels. Only the sizes on offer: anything else in storage is the default. */
export function gridSize(): number {
    const n = Number(read(SIZE_KEY));
    return GRID_SIZES.includes(n) ? n : DEFAULT_SIZE;
}

export function setGridSize(n: number): void {
    if (GRID_SIZES.includes(n)) write(SIZE_KEY, String(n));
}

/** Whether the boards draw the grid while snapping is on. On unless turned off. */
export function gridShown(): boolean {
    return read(SHOW_KEY) !== 'false';
}

export function setGridShown(on: boolean): void {
    write(SHOW_KEY, on ? 'true' : 'false');
}

/** A board coordinate on the grid when snapping is on, else as it is. */
export const snapTo = (v: number): number => {
    if (!snapOn()) return v;
    const g = gridSize();
    return Math.round(v / g) * g;
};
