// The move editor's Modifiers, the first tab of "Battle effect" beside Blocks
// and Code (BattleEffect.tsx): what the move does, as a list. Each row is one
// modifier with a line on what it does. A click on a row edits it in the
// modifier dialog (js/app/dialogs/moveModifier.tsx). "Add modifier" opens the
// same dialog. The move's flags are their own field (FlagsField.tsx).
//
// The rows are read from the move's modifiers each time
// (js/features/move-modifiers.ts).

import { useEffect } from 'react';
import { api, state } from '../../../core/app.ts';
import { useStore } from '../../store.ts';
import { Icon } from '../Icon.tsx';
import { HelpTip } from '../HelpTip.tsx';
import { openDialog } from '../../dialogs.tsx';
import '../../dialogs/moveModifier.tsx';
import { DAMAGING_ONLY, GROUPS, KIND_LABEL, hasKind, withoutKind, type Kind } from '../../dialogs/moveModifier.tsx';
import { STATUSES, VOLATILES, emptyModifiers, modifierSummary, type ModEffect, type MoveModifiers } from '../../../features/move-modifiers.ts';

type Flags = Record<string, boolean>;
export interface ModifiersChange { modifiers?: MoveModifiers; flags?: Flags }
interface Row { kind: Kind; index?: number }

/** An effect row's name: the status or condition it gives, or "Stat change". */
const effectName = (e: ModEffect) => (e.kind === 'status' ? STATUSES.find(s => s[0] === e.status)?.[1]
    : e.kind === 'volatile' ? VOLATILES.find(v => v[0] === e.volatile)?.[1] : 'Stat change') || 'Effect';

/** One modifier alone, for its row's line. */
function only(value: MoveModifiers, row: Row): MoveModifiers {
    const m = emptyModifiers();
    if (row.kind === 'effect') return { ...m, effects: [value.effects[row.index!]] };
    if (row.kind === 'crit') return { ...m, crit: value.crit };
    if (row.kind === 'behavesLike') return { ...m, behavesLike: value.behavesLike };
    return { ...m, [row.kind]: value[row.kind as keyof MoveModifiers] } as MoveModifiers;
}

export function ModifiersField({ value, flags, category, onChange }: { value: MoveModifiers; flags: Flags; category: string; onChange: (next: ModifiersChange) => void }) {
    useStore();
    // the main-game moves (for "Runs a main-game move's code") load lazily
    useEffect(() => { api.fetchShowdownData?.(); }, []);
    const statusMove = category === 'Status';
    const sdMoves = (state.sdMoves || {}) as Record<string, any>;
    const rows: Row[] = [
        ...value.effects.map((_, index) => ({ kind: 'effect' as Kind, index })),
        ...GROUPS.flatMap(([, list]) => list.map(([kind]) => kind)).filter(k => k !== 'effect' && hasKind(value, k)).map(kind => ({ kind }))
    ];
    const apply = (mods: MoveModifiers, pivot?: boolean) => onChange({ modifiers: mods, ...(pivot ? { flags: { ...flags, pivot: true } } : {}) });
    const open = (row?: Row) => openDialog('move-modifier', { value, category, kind: row?.kind, index: row?.index, onApply: apply });
    const lineOf = (row: Row) => modifierSummary(only(value, row), category, sdMoves[value.behavesLike]?.name || value.behavesLike).join(' ');

    return (
        <div className="mod-panel">
            <div className="mod-head">
                <span className="mod-title">Modifiers</span>
                <HelpTip label="How modifiers run">
                    <p>Add what the move does in a battle.</p>
                    <p>Only one of Modifiers and Blocks runs: the tab you picked last. Code from the Code tab always runs too.</p>
                </HelpTip>
            </div>
            {rows.length ? (
                <ul className="mod-list" aria-label="Modifiers">
                    {rows.map(row => {
                        const label = row.kind === 'effect' ? effectName(value.effects[row.index!]) : KIND_LABEL.get(row.kind) || row.kind;
                        const off = statusMove && DAMAGING_ONLY.has(row.kind);
                        return (
                            <li key={row.kind === 'effect' ? `effect:${row.index}` : row.kind} className={`mod-item${off ? ' is-off' : ''}`}>
                                <button type="button" className="mod-item-main" onClick={() => open(row)} aria-label={`Edit ${label}`}>
                                    <span className="mod-item-name">{label}</span>
                                    <span className="mod-item-line">{off ? 'Works on Physical and Special moves only.' : lineOf(row)}</span>
                                    <Icon name="pencil" size={14} className="mod-item-edit" />
                                </button>
                                <button type="button" className="mod-remove" aria-label={`Remove ${label}`} onClick={() => onChange({ modifiers: withoutKind(value, row.kind, row.index) })}><Icon name="x" size={14} /></button>
                            </li>
                        );
                    })}
                </ul>
            ) : <p className="mod-empty">{statusMove ? 'No modifiers yet.' : 'No modifiers yet. The move only does damage.'}</p>}
            <button type="button" className="btn btn-secondary btn-sm mod-add" onClick={() => open()}><Icon name="plus" size={14} /> Add modifier</button>
        </div>
    );
}
