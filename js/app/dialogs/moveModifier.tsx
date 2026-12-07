// The "Add modifier" and "Edit modifier" dialog of the custom move editor
// (js/app/components/editor/ModifiersField.tsx opens it). Pick the modifier,
// then set its numbers in fixed fields. The line under the fields shows the
// description the modifier gives the move.

import { useEffect, useMemo, useState } from 'react';
import { api, state } from '../../core/app.ts';
import { registerDialog, type DialogProps } from '../dialogs.tsx';
import { Modal } from '../components/Modal.tsx';
import { Icon } from '../components/Icon.tsx';
import { HelpTip } from '../components/HelpTip.tsx';
import {
    CRITS, STATS, STATUSES, TOGGLES, VOLATILES, emptyModifiers, modifierSummary, modifiersFromShowdown,
    type CritLevel, type ModEffect, type MoveModifiers, type StatId
} from '../../features/move-modifiers.ts';

export type Toggle = typeof TOGGLES[number][0];
export type Kind = 'effect' | 'drain' | 'recoil' | 'heal' | 'crit' | 'knockOff' | 'pursuit' | 'noRepeat' | 'behavesLike' | Toggle;

/** The modifiers, in groups: [kind, its name]. Each name says what the modifier does. */
export const GROUPS: Array<[string, Array<[Kind, string]>]> = [
    ['Effects on the target or the user', [['effect', 'Status, condition or stat change']]],
    ['Damage and healing', [['drain', 'Drains HP'], ['recoil', 'Recoil'], ['heal', 'Heals the user'], ['crit', 'Critical hits']]],
    ['Other effects', [
        ['knockOff', 'Knocks off the target\'s item'], ['pursuit', 'Hits a target that switches out'], ['noRepeat', 'Cannot be used in a row'],
        ...TOGGLES.map(([key, label]) => [key, label] as [Kind, string])
    ]],
    ['Copy', [['behavesLike', 'Runs a main-game move\'s code']]]
];
export const KIND_LABEL = new Map<Kind, string>(GROUPS.flatMap(([, list]) => list));
/** These need a damaging move: Showdown runs them on a hit. */
export const DAMAGING_ONLY = new Set<Kind>(['drain', 'recoil', 'crit', 'knockOff', 'pursuit', 'ohko', 'ignoreDefensive', 'ignoreEvasion', 'thawsTarget']);
/** The kinds with one number. */
const NUMBER_KINDS = new Set<Kind>(['drain', 'recoil', 'heal', 'knockOff', 'pursuit', 'noRepeat']);

/** What each modifier does, for its (?). */
const HELP: Partial<Record<Kind, string>> = {
    effect: 'The move can burn, poison, confuse or change a stat. A damaging move has a chance to do it when it hits. A Status move always does it.',
    drain: 'The user gets back this percent of the damage it does. Giga Drain uses 50.',
    recoil: 'The user takes this percent of the damage it does. Double-Edge uses 33.',
    heal: 'The user gets back this percent of its max HP. Recover uses 50. A damaging move heals after it hits.',
    crit: 'Sets the chance of a critical hit. High is like Slash. Always is like Wicked Blow.',
    knockOff: 'If the target holds an item, the power goes up by this number. Then the target loses its item. Knock Off uses 1.5.',
    pursuit: 'If the target switches out, the move hits it before it goes. The power goes up by this number. Pursuit uses 2.',
    noRepeat: 'The user cannot use the move this many times in a row. Gigaton Hammer uses 2: never two times in a row.',
    behavesLike: 'The move runs the code of a main-game move. You can also copy that move\'s effects into your modifiers.'
};
export function helpFor(kind: Kind, statusMove: boolean): string {
    const base = HELP[kind] || `Works like ${TOGGLES.find(([k]) => k === kind)?.[2]?.replace(/^Like /, '') || 'the main-game move'}.`;
    return statusMove && DAMAGING_ONLY.has(kind) ? `${base} It works on Physical and Special moves only.` : base;
}

/** Whether the move has this modifier now. */
export function hasKind(value: MoveModifiers, kind: Kind): boolean {
    switch (kind) {
        case 'drain': case 'recoil': case 'heal': case 'knockOff': case 'pursuit': case 'noRepeat': return !!value[kind];
        case 'crit': return value.crit !== 'normal';
        case 'behavesLike': return !!value.behavesLike;
        case 'effect': return value.effects.length > 0;
        default: return !!value[kind as Toggle];
    }
}

/** The modifiers without one of them (an effect by its index). */
export function withoutKind(value: MoveModifiers, kind: Kind, index?: number): MoveModifiers {
    if (kind === 'effect') return { ...value, effects: value.effects.filter((_, j) => j !== index) };
    if (kind === 'crit') return { ...value, crit: 'normal' };
    if (kind === 'behavesLike') return { ...value, behavesLike: '' };
    if (NUMBER_KINDS.has(kind)) return { ...value, [kind]: 0 };
    return { ...value, [kind]: false };
}

/** The settings of one modifier while you edit it. */
interface Work { effect: ModEffect; num: number; crit: CritLevel; like: string }
const START: Record<string, number> = { drain: 50, recoil: 33, heal: 50, knockOff: 1.5, pursuit: 2, noRepeat: 2 };
const NEW_EFFECT: ModEffect = { kind: 'status', who: 'target', status: 'brn', chance: 10 };

function workOf(value: MoveModifiers, kind: Kind, index?: number): Work {
    return {
        effect: (kind === 'effect' && index != null && value.effects[index]) || { ...NEW_EFFECT },
        num: NUMBER_KINDS.has(kind) && value[kind as 'drain'] ? Number(value[kind as 'drain']) : START[kind] || 0,
        crit: value.crit !== 'normal' ? value.crit : 'high',
        like: value.behavesLike || ''
    };
}

/** The modifiers with this one set (replacing the effect at `index`, or adding one). */
function applyWork(value: MoveModifiers, kind: Kind, work: Work, index?: number): MoveModifiers {
    if (kind === 'effect') {
        const effects = index != null ? value.effects.map((e, j) => (j === index ? work.effect : e)) : [...value.effects, work.effect];
        return { ...value, effects };
    }
    if (kind === 'crit') return { ...value, crit: work.crit };
    if (kind === 'behavesLike') return { ...value, behavesLike: work.like };
    if (NUMBER_KINDS.has(kind)) return { ...value, [kind]: work.num };
    return { ...value, [kind]: true };
}

/** A number field that keeps what you type, and gives the value inside min to max. */
function NumberField({ id, label, value, min, max, step = 1, unit, onChange }: { id: string; label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (n: number) => void }) {
    const [text, setText] = useState(String(value));
    useEffect(() => { setText(t => (Number(t) === value ? t : String(value))); }, [value]);
    return (
        <div className="form-group">
            <label htmlFor={id}>{label}</label>
            <div className="modifier-number">
                <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={text}
                    onChange={e => {
                        setText(e.target.value);
                        const n = Number(e.target.value);
                        if (e.target.value !== '' && n >= min && n <= max) onChange(step < 1 ? Math.round(n * 10) / 10 : Math.round(n));
                    }}
                    onBlur={() => setText(String(value))} />
                <span>{unit}</span>
            </div>
        </div>
    );
}

type Choice = `status:${string}` | `volatile:${string}` | 'boost';
const choiceOf = (e: ModEffect): Choice => (e.kind === 'status' ? `status:${e.status}` : e.kind === 'volatile' ? `volatile:${e.volatile}` : 'boost');

function MoveSearch({ value, onPick }: { value: string; onPick: (id: string) => void }) {
    const [query, setQuery] = useState('');
    const sdMoves = (state.sdMoves || {}) as Record<string, any>;
    const matches = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? Object.entries(sdMoves).filter(([, m]) => String(m?.name || '').toLowerCase().includes(q)).slice(0, 6) : [];
    }, [query, sdMoves]);
    return (
        <div className="form-group modifier-wide">
            <label htmlFor="modifier-like">Main-game move</label>
            {value && <div className="modifier-like-picked"><strong>{sdMoves[value]?.name || value}</strong><button type="button" className="btn btn-secondary btn-sm" onClick={() => onPick('')}>Change</button></div>}
            {!value && (
                <div className="mod-like-search">
                    <Icon name="search" size={14} />
                    <input id="modifier-like" type="search" value={query} autoFocus placeholder={Object.keys(sdMoves).length ? 'Search the main-game moves...' : 'Loading the main-game moves...'}
                        onChange={e => setQuery(e.target.value)} />
                    {matches.length > 0 && (
                        <span className="mod-like-results" role="listbox">
                            {matches.map(([mid, m]) => (
                                <button key={mid} type="button" role="option" aria-selected={false} onClick={() => { onPick(mid); setQuery(''); }}>
                                    <span>{m.name}</span><small>{m.category} · {m.type}</small>
                                </button>
                            ))}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}

function ModifierDialog({ value, category, kind: startKind, index, onApply, close }: DialogProps<{
    value: MoveModifiers; category: string; kind?: Kind; index?: number;
    /** the new modifiers, and the Pivot flag when "Copy its effects" brings a switch-out */
    onApply: (mods: MoveModifiers, pivot?: boolean) => void;
}>) {
    const editing = startKind != null;
    const statusMove = category === 'Status';
    useEffect(() => { api.fetchShowdownData?.(); }, []);
    // a kind the move already has can only be edited, not added again (an effect can be added more than once)
    const free = (k: Kind) => k === 'effect' ? value.effects.length < 8 : !hasKind(value, k) && !(statusMove && DAMAGING_ONLY.has(k));
    const firstFree = GROUPS.flatMap(([, list]) => list.map(([k]) => k)).find(free) || 'effect';
    const [kind, setKind] = useState<Kind>(startKind || firstFree);
    const [work, setWork] = useState<Work>(() => workOf(value, startKind || firstFree, index));
    const [copy, setCopy] = useState(false);
    const pickKind = (k: Kind) => { setKind(k); setWork(workOf(value, k, k === startKind ? index : undefined)); };
    const e = work.effect;
    const setEffect = (patch: Partial<ModEffect>) => setWork(w => ({ ...w, effect: { ...w.effect, ...patch } }));
    const pickEffect = (v: string) => {
        if (v === 'boost') setEffect({ kind: 'boost', who: e.who, stat: e.stat || 'atk', stages: e.stages || -1 });
        else if (v.startsWith('status:')) setEffect({ kind: 'status', who: 'target', status: v.slice(7) as any });
        else setEffect({ kind: 'volatile', who: 'target', volatile: v.slice(9) as any });
    };

    // the modifiers after this dialog, for the preview and the save
    const base = editing ? withoutKind(value, startKind!, index) : value;
    const result = applyWork(kind === startKind ? value : base, kind, work, kind === startKind ? index : undefined);
    const sdMoves = (state.sdMoves || {}) as Record<string, any>;
    const preview = modifierSummary(applyWork(emptyModifiers(), kind, work), category, work.like ? sdMoves[work.like]?.name || work.like : '');
    const canSave = kind !== 'behavesLike' || !!work.like;
    const save = () => {
        if (!canSave) return;
        if (kind === 'behavesLike' && copy && sdMoves[work.like]) {
            const copied = modifiersFromShowdown(sdMoves[work.like]);
            onApply({ ...copied, selfSwitch: false, behavesLike: work.like }, !!copied.selfSwitch);
        } else onApply(result);
        close();
    };

    const fields = () => {
        if (kind === 'effect') return (
            <>
                <div className="form-group">
                    <label htmlFor="modifier-effect">Effect</label>
                    <select id="modifier-effect" value={choiceOf(e)} onChange={ev => pickEffect(ev.target.value)}>
                        <optgroup label="Status">{STATUSES.map(([id, label]) => <option key={id} value={`status:${id}`}>{label}</option>)}</optgroup>
                        <optgroup label="Other conditions">{VOLATILES.map(([id, label]) => <option key={id} value={`volatile:${id}`}>{label}</option>)}</optgroup>
                        <option value="boost">Stat change</option>
                    </select>
                </div>
                {statusMove
                    ? <div className="form-group"><label>Chance</label><p className="modifier-fixed">Always. A Status move always does its effect.</p></div>
                    : <NumberField id="modifier-chance" label="Chance" value={e.chance} min={1} max={100} unit="%" onChange={chance => setEffect({ chance })} />}
                {e.kind === 'boost' && (
                    <>
                        <div className="form-group">
                            <label htmlFor="modifier-who">Whose stat</label>
                            <select id="modifier-who" value={e.who} onChange={ev => setEffect({ who: ev.target.value as any })}>
                                <option value="target">The target's</option>
                                <option value="self">The user's</option>
                            </select>
                        </div>
                        <div className="form-group">
                            <label htmlFor="modifier-stat">Stat</label>
                            <select id="modifier-stat" value={e.stat} onChange={ev => setEffect({ stat: ev.target.value as StatId })}>
                                {STATS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            </select>
                        </div>
                        <div className="form-group">
                            <label htmlFor="modifier-stages">Stages</label>
                            <select id="modifier-stages" value={e.stages} onChange={ev => setEffect({ stages: Number(ev.target.value) })}>
                                {[-6, -3, -2, -1, 1, 2, 3, 6].map(n => <option key={n} value={n}>{n > 0 ? `+${n}` : n}</option>)}
                            </select>
                        </div>
                    </>
                )}
            </>
        );
        if (kind === 'drain') return <NumberField id="modifier-num" label="Part of the damage" value={work.num} min={1} max={100} unit="%" onChange={num => setWork(w => ({ ...w, num }))} />;
        if (kind === 'recoil') return <NumberField id="modifier-num" label="Part of the damage" value={work.num} min={1} max={100} unit="%" onChange={num => setWork(w => ({ ...w, num }))} />;
        if (kind === 'heal') return <NumberField id="modifier-num" label="Part of the max HP" value={work.num} min={1} max={100} unit="%" onChange={num => setWork(w => ({ ...w, num }))} />;
        if (kind === 'knockOff' || kind === 'pursuit') return <NumberField id="modifier-num" label="Power multiplier" value={work.num} min={1.1} max={4} step={0.1} unit="× power" onChange={num => setWork(w => ({ ...w, num }))} />;
        if (kind === 'noRepeat') return <NumberField id="modifier-num" label="Not this many times in a row" value={work.num} min={2} max={10} unit="times" onChange={num => setWork(w => ({ ...w, num }))} />;
        if (kind === 'crit') return (
            <div className="form-group">
                <label htmlFor="modifier-crit">Chance of a critical hit</label>
                <select id="modifier-crit" value={work.crit} onChange={ev => setWork(w => ({ ...w, crit: ev.target.value as CritLevel }))}>
                    {CRITS.filter(([id]) => id !== 'normal').map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
            </div>
        );
        if (kind === 'behavesLike') return (
            <>
                <MoveSearch value={work.like} onPick={like => setWork(w => ({ ...w, like }))} />
                <label className="pp-boost-toggle modifier-wide">
                    <input type="checkbox" checked={copy} onChange={ev => setCopy(ev.target.checked)} />
                    Also copy its effects into the modifiers
                </label>
            </>
        );
        return <p className="modifier-fixed modifier-wide">This modifier has no settings.</p>;
    };

    return (
        <Modal onClose={close} title={editing ? 'Edit modifier' : 'Add modifier'} className="modifier-dialog" labelledBy="modifier-dialog-title">
            <div className="modifier-body">
                <div className="form-group">
                    <div className="modifier-kind-head">
                        <label htmlFor="modifier-kind">Modifier</label>
                        <HelpTip label={`About ${KIND_LABEL.get(kind)}`}><p>{helpFor(kind, statusMove)}</p></HelpTip>
                    </div>
                    <select id="modifier-kind" value={kind} onChange={ev => pickKind(ev.target.value as Kind)}>
                        {GROUPS.map(([group, list]) => (
                            <optgroup key={group} label={group}>
                                {list.map(([k, label]) => <option key={k} value={k} disabled={k !== startKind && !free(k)}>{label}</option>)}
                            </optgroup>
                        ))}
                    </select>
                </div>
                <div className="modifier-fields">{fields()}</div>
                <div className="modifier-preview" aria-live="polite">
                    <span>Description</span>
                    <p>{preview.join(' ') || 'Pick a main-game move.'}</p>
                </div>
            </div>
            <div className="library-editor-actions">
                <button className="btn btn-secondary" type="button" onClick={close}>Cancel</button>
                <button className="btn btn-primary" type="button" disabled={!canSave} onClick={save}>{editing ? 'Save' : 'Add modifier'}</button>
            </div>
        </Modal>
    );
}

registerDialog('move-modifier', ModifierDialog);
