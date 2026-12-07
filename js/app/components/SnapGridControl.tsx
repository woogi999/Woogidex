// The Snap to grid switch and its settings, for the evolution board and the
// battle code block board (js/core/snap-grid.ts holds the setting). The main
// button turns snapping on and off. The small arrow beside it opens the
// settings: the grid size, and whether the board draws the grid.

import { useCallback, useState } from 'react';
import { useStore } from '../store.ts';
import { Icon } from './Icon.tsx';
import { useClickAway } from './editor/fields.tsx';
import { GRID_SIZES, gridShown, gridSize, setGridShown, setGridSize, setSnap, snapOn } from '../../core/snap-grid.ts';

/**
 *   buttonClass: the class of the board's own buttons, so the control matches them
 *   label: text beside the icon ("Snap"), or none for an icon button
 *   up: open the settings above the button (a control at the bottom of a board)
 *   onChange: after any change, for a board that draws outside React
 */
export function SnapGridControl({ buttonClass, label, up = false, onChange }: { buttonClass: string; label?: string; up?: boolean; onChange?: () => void }) {
    useStore();
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const ref = useClickAway(open, close);
    const on = snapOn();
    const changed = (run: () => void) => { run(); onChange?.(); };
    return (
        <div className={`snap-control${up ? ' is-up' : ''}`} ref={ref} onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
            <button type="button" className={`${buttonClass} snap-toggle${on ? ' is-on' : ''}`} aria-pressed={on}
                title={on ? `Snap to grid is on (${gridSize()}px)` : 'Snap to grid'} aria-label={label ? undefined : 'Snap to grid'}
                onClick={() => changed(() => setSnap(!on))}>
                <Icon name="snap-grid" size={label ? 15 : 14} />{label && <span>{label}</span>}
            </button>
            <button type="button" className={`${buttonClass} snap-more`} aria-expanded={open} aria-haspopup="dialog" aria-label="Snap to grid settings" title="Snap to grid settings"
                onClick={() => setOpen(v => !v)}>
                <Icon name="chevron-down" size={12} />
            </button>
            {open && (
                <div className="snap-menu" role="dialog" aria-label="Snap to grid settings">
                    <label className="snap-menu-row">
                        <input type="checkbox" checked={on} onChange={e => changed(() => setSnap(e.target.checked))} />
                        Snap to grid
                    </label>
                    <label className="snap-menu-row snap-menu-size">
                        Grid size
                        <select value={gridSize()} onChange={e => changed(() => setGridSize(Number(e.target.value)))}>
                            {GRID_SIZES.map(n => <option key={n} value={n}>{n}px</option>)}
                        </select>
                    </label>
                    <label className="snap-menu-row">
                        <input type="checkbox" checked={gridShown()} onChange={e => changed(() => setGridShown(e.target.checked))} />
                        Show the grid while snapping
                    </label>
                </div>
            )}
        </div>
    );
}
