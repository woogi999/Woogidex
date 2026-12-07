// The move editor's Modifiers, the first tab of "Battle effect" beside Blocks
// and Code (BattleEffect.tsx): everything the move is and does, as one list.
// "Add a modifier" adds a row. Each row picks what it is (a flag, an effect
// with a chance, drain, recoil, Knock Off, Pursuit, "not twice in a row" ...)
// and then its own numbers.
//
// The rows are read from the move's data each time: its flags
// (js/features/move-flags.ts) and its modifiers (js/features/move-modifiers.ts).
// A new row starts with a value, so it shows at once. The Pivot flag is the
// only switch-out (the old selfSwitch modifier became it).

import { useEffect, useMemo, useState } from 'react';
import { api, state } from '../../../core/app.ts';
import { useStore } from '../../store.ts';
import { Icon } from '../Icon.tsx';
import { HelpTip } from '../HelpTip.tsx';
import { confirmDialog } from '../../../core/confirm-dialog.ts';
import {
    CRITS, STATS, STATUSES, TOGGLES, VOLATILES, modifierSummary, modifiersFromShowdown,
    type CritLevel, type ModEffect, type MoveModifiers, type StatId
} from '../../../features/move-modifiers.ts';
import { FLAG_COLORS, allFlags, createCustomFlag, deleteCustomFlag, flagUsage, updateCustomFlag, type FlagDef } from '../../../features/move-flags.ts';

type Flags = Record<string, boolean>;
export interface ModifiersChange { modifiers?: MoveModifiers; flags?: Flags }

/** A new effect row: you pick the effect and type the chance. */
const NEW_EFFECT: ModEffect = { kind: 'status', who: 'target', status: 'brn', chance: 100 };
// only a status move can be bounced back or snatched; the Multi-hit field sets multihit
const STATUS_ONLY_FLAGS = new Set(['reflectable', 'snatch']);
const HIDDEN_FLAGS = new Set(['multihit']);

type Toggle = typeof TOGGLES[number][0];
type Kind = 'flag' | 'effect' | 'drain' | 'recoil' | 'heal' | 'crit' | 'knockOff' | 'pursuit' | 'noRepeat' | 'behavesLike' | Toggle;
interface Row { kind: Kind; flag?: string; index?: number }

// what each kind is called in the "what it is" list, in groups
const SINGLE_KINDS: Array<[string, Array<[Kind, string]>]> = [
    ['Damage and healing', [['drain', 'Drains HP'], ['recoil', 'Recoil'], ['heal', 'Heals the user'], ['crit', 'Critical hits']]],
    ['Like a main-game move', [['knockOff', 'Like Knock Off'], ['pursuit', 'Like Pursuit'], ['noRepeat', 'Like Gigaton Hammer'], ['behavesLike', 'Behaves like a move...']]],
    ['More', TOGGLES.map(([key, label]) => [key, label] as [Kind, string])]
];
const KIND_LABEL = new Map<Kind, string>([['flag', 'Flag'], ['effect', 'Effect'], ...SINGLE_KINDS.flatMap(([, list]) => list)]);
// these need a damaging move: Showdown runs them on a hit
const DAMAGING_ONLY = new Set<Kind>(['drain', 'recoil', 'crit', 'knockOff', 'pursuit', 'ohko', 'ignoreDefensive', 'ignoreEvasion', 'thawsTarget']);

/**
 * A number typed freely (a chance, a percent, a multiplier): the field keeps
 * what you type (even empty while you change it) and the value takes each
 * number from min to max. Leaving the field puts back the value it holds.
 */
function NumberInput({ value, min, max, step = 1, label, onChange }: { value: number; min: number; max: number; step?: number; label: string; onChange: (n: number) => void }) {
    const [text, setText] = useState(String(value));
    useEffect(() => { setText(t => (Number(t) === value ? t : String(value))); }, [value]);
    return (
        <input type="number" inputMode="decimal" min={min} max={max} step={step} value={text} aria-label={label}
            onChange={e => {
                setText(e.target.value);
                const n = Number(e.target.value);
                if (e.target.value !== '' && n >= min && n <= max) onChange(step < 1 ? Math.round(n * 10) / 10 : Math.round(n));
            }}
            onBlur={() => setText(String(value))} />
    );
}

type Choice = `status:${string}` | `volatile:${string}` | 'boost';
const choiceOf = (e: ModEffect): Choice => (e.kind === 'status' ? `status:${e.status}` : e.kind === 'volatile' ? `volatile:${e.volatile}` : 'boost');

/** An effect's own parameters: chance, then what it does. */
function EffectParams({ effect, statusMove, onChange }: { effect: ModEffect; statusMove: boolean; onChange: (e: ModEffect) => void }) {
    const pick = (value: string) => {
        if (value === 'boost') onChange({ kind: 'boost', who: effect.who, stat: effect.stat || 'atk', stages: effect.stages || -1, chance: effect.chance });
        else if (value.startsWith('status:')) onChange({ kind: 'status', who: 'target', status: value.slice(7) as any, chance: effect.chance });
        else onChange({ kind: 'volatile', who: 'target', volatile: value.slice(9) as any, chance: effect.chance });
    };
    return (
        <>
            {statusMove ? (
                <label className="mod-chance is-off" title="A Status move does its effects every time">
                    <input type="number" value={100} disabled aria-label="Chance in percent" /><span>%</span>
                </label>
            ) : (
                <label className="mod-chance" title="The chance it happens on a hit">
                    <NumberInput value={effect.chance} min={1} max={100} label="Chance in percent" onChange={chance => onChange({ ...effect, chance })} /><span>%</span>
                </label>
            )}
            <select value={choiceOf(effect)} aria-label="Effect" onChange={e => pick(e.target.value)}>
                <optgroup label="Status">{STATUSES.map(([id, label]) => <option key={id} value={`status:${id}`}>{label}</option>)}</optgroup>
                <optgroup label="Other conditions">{VOLATILES.map(([id, label]) => <option key={id} value={`volatile:${id}`}>{label}</option>)}</optgroup>
                <option value="boost">Stat change</option>
            </select>
            {effect.kind === 'boost' && (
                <>
                    <select value={effect.who} aria-label="Whose stat" onChange={e => onChange({ ...effect, who: e.target.value as any })}>
                        <option value="target">Target's</option>
                        <option value="self">User's</option>
                    </select>
                    <select value={effect.stat} aria-label="Stat" onChange={e => onChange({ ...effect, stat: e.target.value as StatId })}>
                        {STATS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                    <select value={effect.stages} aria-label="Stages" onChange={e => onChange({ ...effect, stages: Number(e.target.value) })}>
                        {[-6, -3, -2, -1, 1, 2, 3, 6].map(n => <option key={n} value={n}>{n > 0 ? `+${n}` : n}</option>)}
                    </select>
                </>
            )}
        </>
    );
}

/** "Behaves like": search the main-game moves, or the one picked. */
function BehavesLike({ id, onPick, onCopy }: { id: string; onPick: (id: string) => void; onCopy: () => void }) {
    const [query, setQuery] = useState('');
    const sdMoves = (state.sdMoves || {}) as Record<string, any>;
    const matches = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        return Object.entries(sdMoves).filter(([, m]) => String(m?.name || '').toLowerCase().includes(q)).slice(0, 8);
    }, [query, sdMoves]);
    if (id) {
        return (
            <span className="mod-like">
                <strong>{sdMoves[id]?.name || id}</strong>
                <button type="button" className="btn btn-secondary btn-sm" title="Fill the modifiers from this move's own effects" onClick={onCopy}>Copy its effects</button>
            </span>
        );
    }
    return (
        <span className="mod-like-search">
            <Icon name="search" size={14} />
            <input type="search" value={query} autoFocus placeholder={Object.keys(sdMoves).length ? 'Search the main-game moves...' : 'The main-game moves are loading...'}
                aria-label="Search the main-game moves" onChange={e => setQuery(e.target.value)} />
            {matches.length > 0 && (
                <span className="mod-like-results" role="listbox">
                    {matches.map(([mid, m]) => (
                        <button key={mid} type="button" role="option" aria-selected={false} onClick={() => { onPick(mid); setQuery(''); }}>
                            <span>{m.name}</span><small>{m.category} · {m.type}</small>
                        </button>
                    ))}
                </span>
            )}
        </span>
    );
}

export function ModifiersField({ value, flags, category, onChange }: { value: MoveModifiers; flags: Flags; category: string; onChange: (next: ModifiersChange) => void }) {
    useStore();
    // the main-game moves for "Behaves like" load lazily (Showdown's data)
    useEffect(() => { api.fetchShowdownData?.(); }, []);
    const statusMove = category === 'Status';
    // "Behaves like" holds no value until a move is picked: this keeps its row open meanwhile
    const [likeOpen, setLikeOpen] = useState(false);
    // the flag form: a new flag ('new'), a custom flag's key being edited, or closed
    const [flagForm, setFlagForm] = useState<string | null>(null);
    const sdMoves = (state.sdMoves || {}) as Record<string, any>;
    const usage = flagUsage();

    const flagList = allFlags().filter(f => !HIDDEN_FLAGS.has(f.key));
    const flagUsable = (f: FlagDef) => statusMove || !STATUS_ONLY_FLAGS.has(f.key);
    const freeFlag = flagList.find(f => !flags[f.key] && flagUsable(f));

    // the rows, read from the move: flags, effects, then the rest in the menu's order
    const has = (kind: Kind): boolean => {
        switch (kind) {
            case 'drain': case 'recoil': case 'heal': case 'knockOff': case 'pursuit': case 'noRepeat': return !!value[kind];
            case 'crit': return value.crit !== 'normal';
            case 'behavesLike': return !!value.behavesLike || likeOpen;
            case 'flag': case 'effect': return false;
            default: return !!value[kind as Toggle];
        }
    };
    const rows: Row[] = [
        ...flagList.filter(f => flags[f.key]).map(f => ({ kind: 'flag' as Kind, flag: f.key })),
        ...value.effects.map((_, index) => ({ kind: 'effect' as Kind, index })),
        ...SINGLE_KINDS.flatMap(([, list]) => list.map(([kind]) => kind)).filter(has).map(kind => ({ kind }))
    ];

    /** The data with one row's value taken off. */
    const without = (row: Row): ModifiersChange => {
        if (row.kind === 'flag') { const { [row.flag!]: _, ...rest } = flags; return { flags: rest }; }
        if (row.kind === 'effect') return { modifiers: { ...value, effects: value.effects.filter((_, j) => j !== row.index) } };
        if (row.kind === 'crit') return { modifiers: { ...value, crit: 'normal' } };
        if (row.kind === 'behavesLike') return { modifiers: { ...value, behavesLike: '' } };
        if (['drain', 'recoil', 'heal', 'knockOff', 'pursuit', 'noRepeat'].includes(row.kind)) return { modifiers: { ...value, [row.kind]: 0 } };
        return { modifiers: { ...value, [row.kind]: false } };
    };
    /** The data with a new row of this kind, at its starting value, on top of `base`. */
    const adding = (kind: Kind, base: ModifiersChange = {}): ModifiersChange => {
        const mods = base.modifiers || value;
        const fl = base.flags || flags;
        switch (kind) {
            case 'flag': {
                const f = flagList.find(x => !fl[x.key] && flagUsable(x));
                return f ? { ...base, flags: { ...fl, [f.key]: true } } : base;
            }
            case 'effect': return { ...base, modifiers: { ...mods, effects: [...mods.effects, { ...NEW_EFFECT }] } };
            case 'drain': return { ...base, modifiers: { ...mods, drain: 50 } };
            case 'recoil': return { ...base, modifiers: { ...mods, recoil: 33 } };
            case 'heal': return { ...base, modifiers: { ...mods, heal: 50 } };
            case 'crit': return { ...base, modifiers: { ...mods, crit: 'high' } };
            case 'knockOff': return { ...base, modifiers: { ...mods, knockOff: 1.5 } };
            case 'pursuit': return { ...base, modifiers: { ...mods, pursuit: 2 } };
            case 'noRepeat': return { ...base, modifiers: { ...mods, noRepeat: 2 } };
            case 'behavesLike': return base;
            default: return { ...base, modifiers: { ...mods, [kind]: true } };
        }
    };
    const add = (kind: Kind) => {
        if (kind === 'behavesLike') setLikeOpen(true);
        const next = adding(kind);
        if (next.modifiers || next.flags) onChange(next);
    };
    const remove = (row: Row) => { if (row.kind === 'behavesLike') setLikeOpen(false); onChange(without(row)); };
    const changeKind = (row: Row, kind: Kind) => {
        if (row.kind === 'behavesLike') setLikeOpen(false);
        if (kind === 'behavesLike') setLikeOpen(true);
        onChange(adding(kind, { modifiers: value, flags, ...without(row) }));
    };
    const setMods = (patch: Partial<MoveModifiers>) => onChange({ modifiers: { ...value, ...patch } });

    /** What a row can turn into: its own kind, a kind not in the list yet, or another flag or effect. */
    const kindOptions = (row: Row | null) => (
        <>
            <option value="flag" disabled={!freeFlag && row?.kind !== 'flag'}>Flag</option>
            <option value="effect" disabled={value.effects.length >= 8 && row?.kind !== 'effect'}>{statusMove ? 'Effect' : 'Effect on a hit'}</option>
            {SINGLE_KINDS.map(([group, list]) => (
                <optgroup key={group} label={group}>
                    {list.filter(([k]) => !statusMove || !DAMAGING_ONLY.has(k) || row?.kind === k).map(([k, label]) => (
                        <option key={k} value={k} disabled={k !== row?.kind && has(k)}>{label}</option>
                    ))}
                </optgroup>
            ))}
        </>
    );

    const flagParams = (row: Row) => {
        const f = flagList.find(x => x.key === row.flag);
        return (
            <>
                <select value={row.flag} aria-label="Flag" onChange={e => {
                    if (e.target.value === '__new') { setFlagForm('new'); return; }
                    const { [row.flag!]: _, ...rest } = flags;
                    onChange({ flags: { ...rest, [e.target.value]: true } });
                }}>
                    {flagList.filter(x => x.key === row.flag || (!flags[x.key] && flagUsable(x))).map(x => <option key={x.key} value={x.key}>{x.label}{x.custom ? ' (yours)' : ''}</option>)}
                    <option value="__new">New flag...</option>
                </select>
                {f?.custom && <span className="flag-dot" style={{ background: f.color }} aria-hidden="true" />}
                {f?.desc && <span className="mod-row-note">{f.desc}</span>}
                {f?.custom && (
                    <span className="flag-tools">
                        <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label={`Edit ${f.label}`} title="Edit this flag" onClick={() => setFlagForm(f.key)}><Icon name="pencil" size={14} /></button>
                        <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label={`Delete ${f.label}`} title="Delete this flag from every move" onClick={async () => {
                            const n = usage.get(f.key) || 0;
                            const yes = await confirmDialog({ title: `Delete "${f.label}"?`, message: n ? `It comes off the ${n} custom move${n === 1 ? '' : 's'} that ${n === 1 ? 'has' : 'have'} it.` : 'No saved move has it yet.' });
                            if (!yes) return;
                            deleteCustomFlag(f.key);
                            onChange(without(row));
                        }}><Icon name="trash-2" size={14} /></button>
                    </span>
                )}
            </>
        );
    };

    const params = (row: Row) => {
        const pctOf = (key: 'drain' | 'recoil' | 'heal', label: string, hint: string) => (
            <label className="mod-chance" title={hint}>
                <NumberInput value={value[key]} min={1} max={100} label={`${label} in percent`} onChange={n => setMods({ [key]: n } as any)} /><span>%</span>
                <span className="mod-row-note">{hint}</span>
            </label>
        );
        const times = (key: 'knockOff' | 'pursuit', hint: string) => (
            <label className="mod-chance" title={hint}>
                <NumberInput value={value[key]} min={1.1} max={4} step={0.1} label="Power multiplier" onChange={n => setMods({ [key]: n } as any)} /><span>x power</span>
                <span className="mod-row-note">{hint}</span>
            </label>
        );
        switch (row.kind) {
            case 'flag': return flagParams(row);
            case 'effect': return <EffectParams effect={value.effects[row.index!]} statusMove={statusMove} onChange={e => setMods({ effects: value.effects.map((x, j) => (j === row.index ? e : x)) })} />;
            case 'drain': return pctOf('drain', 'Drains', 'of the damage dealt, like Giga Drain (50)');
            case 'recoil': return pctOf('recoil', 'Recoil', 'of the damage dealt, like Double-Edge (33)');
            case 'heal': return pctOf('heal', 'Heals', 'of the user\'s max HP, like Recover (50). A damaging move heals after it hits');
            case 'crit': return (
                <select value={value.crit} aria-label="Critical hits" onChange={e => setMods({ crit: e.target.value as CritLevel })}>
                    {CRITS.filter(([id]) => id !== 'normal').map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
            );
            case 'knockOff': return times('knockOff', 'when the target holds an item. The item is then removed. Knock Off is 1.5.');
            case 'pursuit': return times('pursuit', 'on a target that switches out. It hits before the switch. Pursuit is 2.');
            case 'noRepeat': return (
                <label className="mod-chance" title="Gigaton Hammer is 2: it cannot be used twice in a row">
                    <span>Cannot be used</span>
                    <NumberInput value={value.noRepeat} min={2} max={10} label="Times in a row" onChange={n => setMods({ noRepeat: n })} />
                    <span>times in a row</span>
                    <span className="mod-row-note">{value.noRepeat <= 2 ? 'Like Gigaton Hammer: never twice in a row.' : `It can be used ${value.noRepeat - 1} times in a row, then not.`}</span>
                </label>
            );
            case 'behavesLike': return (
                <BehavesLike id={value.behavesLike} onPick={id => setMods({ behavesLike: id })}
                    onCopy={() => {
                        const copied = modifiersFromShowdown(sdMoves[value.behavesLike]);
                        // the Pivot flag is the switch-out
                        onChange({ modifiers: { ...copied, selfSwitch: false, behavesLike: value.behavesLike }, ...(copied.selfSwitch ? { flags: { ...flags, pivot: true } } : {}) });
                    }} />
            );
            default: return <span className="mod-row-note">{TOGGLES.find(([k]) => k === row.kind)?.[2]}</span>;
        }
    };

    const summary = modifierSummary(value, category, value.behavesLike ? sdMoves[value.behavesLike]?.name || value.behavesLike : '');
    const rowKey = (row: Row) => (row.kind === 'flag' ? `flag:${row.flag}` : row.kind === 'effect' ? `effect:${row.index}` : row.kind);
    const editing = flagForm && flagForm !== 'new' ? flagList.find(f => f.key === flagForm) : undefined;
    return (
        <div className="mod-panel">
            <div className="battle-effect-help">Add what the move is and does: flags, effects and the rest. <HelpTip><p>Only one of Modifiers and Blocks runs in battle: the one you picked last. Flags always count.</p><p>Code from the Code tab always runs on top of it.</p></HelpTip></div>

            <ul className="mod-rows" aria-label="Modifiers">
                {rows.map(row => {
                    const off = statusMove && DAMAGING_ONLY.has(row.kind);
                    return (
                        <li key={rowKey(row)} className={`mod-row${off ? ' is-off' : ''}`}>
                            <select className="mod-kind" value={row.kind} aria-label="What this modifier is" onChange={e => changeKind(row, e.target.value as Kind)}>
                                {kindOptions(row)}
                            </select>
                            <span className="mod-params">{params(row)}</span>
                            {off && <span className="mod-row-note">Works on Physical and Special moves.</span>}
                            <button type="button" className="mod-remove" aria-label={`Remove ${KIND_LABEL.get(row.kind) || 'this modifier'}`} onClick={() => remove(row)}><Icon name="x" size={14} /></button>
                        </li>
                    );
                })}
                {!rows.length && <li className="mod-empty">No modifiers yet. The move only deals its damage.</li>}
            </ul>

            {flagForm && (
                <FlagForm flag={editing} onCancel={() => setFlagForm(null)} onSave={(label, desc, color) => {
                    if (editing) { updateCustomFlag(editing.key, { label, desc, color }); setFlagForm(null); return; }
                    const flag = createCustomFlag(label, desc, color);
                    if (!flag) return;
                    setFlagForm(null);
                    onChange({ flags: { ...flags, [flag.key]: true } });
                }} />
            )}

            <div className="mod-add-bar">
                <label className="mod-add">
                    <Icon name="plus" size={14} />
                    <select value="" aria-label="Add a modifier" onChange={e => { if (e.target.value) add(e.target.value as Kind); }}>
                        <option value="" disabled>Add a modifier...</option>
                        {kindOptions(null)}
                    </select>
                </label>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFlagForm(flagForm === 'new' ? null : 'new')}>
                    <Icon name="plus" size={14} /> New flag
                </button>
            </div>

            {summary.length > 0 && (
                <ul className="mod-summary" aria-live="polite">{summary.map((line, i) => <li key={i}>{line}</li>)}</ul>
            )}
        </div>
    );
}

/** Make or edit one of your own flags: a name, what it means, a colour. */
function FlagForm({ flag, onSave, onCancel }: { flag?: FlagDef; onSave: (label: string, desc: string, color: string) => void; onCancel: () => void }) {
    const [label, setLabel] = useState(flag?.label || '');
    const [desc, setDesc] = useState(flag?.desc || '');
    const [color, setColor] = useState(flag?.color || FLAG_COLORS[0]);
    const save = () => { if (label.trim()) onSave(label, desc, color); };
    return (
        <div className="flag-form" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
            <input type="text" placeholder="Flag name, like Lunar" maxLength={32} value={label} autoFocus aria-label="Flag name"
                onChange={e => setLabel(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
            <input type="text" placeholder="What it means (optional)" maxLength={140} value={desc} aria-label="What the flag means" onChange={e => setDesc(e.target.value)} />
            <div className="flag-colors" role="radiogroup" aria-label="Color">
                {FLAG_COLORS.map(c => (
                    <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={c} className={`flag-color${c === color ? ' is-on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
                ))}
            </div>
            <div className="flag-form-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>Cancel</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={!label.trim()} onClick={save}>{flag ? 'Save' : 'Add flag'}</button>
            </div>
        </div>
    );
}
