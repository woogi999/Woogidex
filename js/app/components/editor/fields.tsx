// Small editor widgets: the type picker, the Pokédex colour swatches, a
// dice button for the rollers, and a click-away hook they share.

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { POKEMON_COLORS, SELECTABLE_TYPES } from '../../../core/data.ts';
import { Icon } from '../Icon.tsx';
import { ColorInput } from '../ColorInput.tsx';

/** Closes something when a click lands outside `ref`. */
export function useClickAway(open: boolean, close: () => void) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        // the path, not target.contains: a re-render can detach the clicked node (the
        // click that opened it, say) before the event reaches the document
        const away = (e: MouseEvent) => { if (ref.current && !e.composedPath().includes(ref.current)) close(); };
        document.addEventListener('click', away);
        return () => document.removeEventListener('click', away);
    }, [open, close]);
    return ref;
}

/**
 * Type to jump, as in a native <select>: letters typed on a pick list find the
 * first option that starts with them ("fly" finds Flying; a pause starts a new
 * search). Returns a keydown handler; it calls onMatch with the option found.
 */
export function useTypeahead(options: string[], onMatch: (option: string) => void) {
    const typed = useRef('');
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    return (e: ReactKeyboardEvent): boolean => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || (e.key === ' ' && !typed.current)) return false;
        typed.current += e.key.toLowerCase();
        clearTimeout(timer.current);
        timer.current = setTimeout(() => { typed.current = ''; }, 800);
        const q = typed.current;
        const hit = options.find(o => o.toLowerCase().startsWith(q)) || options.find(o => o.toLowerCase().includes(q));
        if (hit) onMatch(hit);
        e.preventDefault();
        return true;
    };
}

/** Keys for a pick list: type to jump, arrows to move, Enter to choose, Escape to close. */
export function usePickListKeys({ options, open, setOpen, value, onPick }: { options: string[]; open: boolean; setOpen: (v: boolean) => void; value: string; onPick: (o: string) => void }) {
    const [active, setActive] = useState('');
    useEffect(() => { if (open) setActive(value || options[0] || ''); }, [open]);
    const jump = useTypeahead(options, hit => { setOpen(true); setActive(hit); });
    const onKeyDown = (e: ReactKeyboardEvent) => {
        if (jump(e)) return;
        const at = Math.max(0, options.indexOf(active));
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) { setOpen(true); return; }
            setActive(options[Math.min(options.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))]);
        } else if (e.key === 'Enter' && open) { e.preventDefault(); onPick(active); }
        else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    };
    return { active, onKeyDown };
}

export function TypePill({ type }: { type: string }) {
    return <span className={`type-pill type-${type.toLowerCase()}`}>{type}</span>;
}

/** Type 1 / Type 2: a pill menu of every selectable type, custom ones included. */
export function TypeDropdown({ id, value, placeholder, allowNone, onPick }: {
    id: string; value: string; placeholder: string; allowNone?: boolean; onPick: (type: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const ref = useClickAway(open, () => setOpen(false));
    const pick = (type: string) => { setOpen(false); onPick(type); };
    const types = SELECTABLE_TYPES as string[];
    const keys = usePickListKeys({ options: types, open, setOpen, value, onPick: pick });
    // the option the keys are on stays in view
    useEffect(() => { if (open) ref.current?.querySelector('.type-dropdown-option.is-active')?.scrollIntoView({ block: 'nearest' }); }, [keys.active, open]);
    return (
        <div className={`type-dropdown${open ? ' open' : ''}`} id={`${id}-dropdown`} ref={ref} onKeyDown={keys.onKeyDown}>
            <button className="type-dropdown-trigger" type="button" onClick={() => setOpen(v => !v)} aria-haspopup="listbox" aria-expanded={open}>
                <span className="type-dropdown-value">{value ? <TypePill type={value} /> : placeholder}</span>
                <span className="type-dropdown-arrow"><Icon name="chevron-down" size={12} /></span>
            </button>
            <div className="type-dropdown-menu" role="listbox">
                {allowNone !== false && <div className="type-dropdown-option" role="option" aria-selected={!value} onClick={() => pick('')}><span>None</span></div>}
                {types.map(t => (
                    <div key={t} className={`type-dropdown-option${open && t === keys.active ? ' is-active' : ''}`} role="option" aria-selected={t === value} onClick={() => pick(t)}><TypePill type={t} /></div>
                ))}
            </div>
        </div>
    );
}

/** The Pokédex colour, as the games' ten swatches. */
/**
 * The Pokédex colour swatches. With `custom`, your own colours follow the
 * main-game ones, and "+ Custom" adds one (js/features/custom-fields.ts).
 */
export function ColorSwatchPicker({ value, onPick, custom }: { value: string; onPick: (name: string) => void; custom?: { colors: Array<{ name: string; hex: string }>; add: (name: string, hex: string) => string; remove: (name: string) => void } }) {
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState('');
    const [hex, setHex] = useState('#8b5cf6');
    const swatch = (c: { name: string; hex: string }, own = false) => (
        <div key={c.name} className={`color-option${c.name === value ? ' selected' : ''}`} style={{ backgroundColor: c.hex }} title={own ? `${c.name} (yours, right-click to remove)` : c.name}
            role="button" tabIndex={0} aria-pressed={c.name === value} aria-label={c.name}
            onContextMenu={own ? e => { e.preventDefault(); custom!.remove(c.name); } : undefined}
            onClick={() => onPick(c.name)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(c.name); } }} />
    );
    const add = () => {
        const kept = custom?.add(name, hex);
        if (!kept) return;
        onPick(kept);
        setName('');
        setAdding(false);
    };
    return (
        <>
            <div className="color-options" id="color-options">
                {(POKEMON_COLORS as Array<{ name: string; hex: string }>).map(c => swatch(c))}
                {custom?.colors.map(c => swatch(c, true))}
                {custom && (
                    <button type="button" className={`color-option color-option-add${adding ? ' selected' : ''}`} title="Add your own colour" aria-label="Add your own colour"
                        aria-expanded={adding} onClick={() => setAdding(v => !v)}>
                        <Icon name="plus" size={14} />
                    </button>
                )}
            </div>
            {custom && adding && (
                <div className="custom-field-adder">
                    <ColorInput value={hex} aria-label="Colour" onChange={c => setHex(c)} />
                    <input type="text" value={name} maxLength={24} placeholder="Colour name, like Teal" aria-label="Colour name" autoFocus
                        onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') setAdding(false); }} />
                    <button type="button" className="btn btn-primary btn-sm" disabled={!name.trim()} onClick={add}>Add</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(false)}>Cancel</button>
                </div>
            )}
        </>
    );
}

/** The dice button that opens one of the name/type/size rollers (js/tools). */
export function RollButton({ id, title, onRoll, small }: { id: string; title: string; onRoll: (e: React.MouseEvent) => void; small?: boolean }) {
    return (
        <button type="button" id={id} className="name-roll-btn" style={small ? { width: 32, height: 32 } : undefined} title={title} aria-label={title} onClick={onRoll}>
            <Icon name="dices" />
        </button>
    );
}

/** A small heading with a roller on the right, as the Typing and Egg Groups rows have. */
export function RowHeading({ children, roll }: { children: ReactNode; roll?: ReactNode }) {
    return (
        <div className="editor-row-heading">
            <span>{children}</span>
            {roll}
        </div>
    );
}
