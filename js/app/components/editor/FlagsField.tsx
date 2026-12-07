// The custom move editor's Flags field: the move's flags as chips, and
// "Edit flags" for the Flags dialog (js/app/dialogs/moveFlags.tsx). The flags
// count for both Modifiers and Blocks. A save writes them into the move's
// flag blocks too (js/editor/code-to-blocks.ts syncFlagBlocks), and the block
// editor writes its flag blocks back here.

import { useStore } from '../../store.ts';
import { Icon } from '../Icon.tsx';
import { HelpTip } from '../HelpTip.tsx';
import { openDialog } from '../../dialogs.tsx';
import '../../dialogs/moveFlags.tsx';
import { HIDDEN_FLAGS, STATUS_ONLY_FLAGS } from '../../dialogs/moveFlags.tsx';
import { allFlags } from '../../../features/move-flags.ts';

type Flags = Record<string, boolean>;

export function FlagsField({ flags, category, onChange }: { flags: Flags; category: string; onChange: (flags: Flags) => void }) {
    useStore();
    const statusMove = category === 'Status';
    const shown = allFlags().filter(f => flags[f.key] && !HIDDEN_FLAGS.has(f.key) && (statusMove || !STATUS_ONLY_FLAGS.has(f.key)));
    const drop = (key: string) => { const { [key]: _, ...rest } = flags; onChange(rest); };
    return (
        <div className="form-group flags-field">
            <div className="flags-field-head">
                <label>Flags</label>
                <HelpTip label="What flags do">
                    <p>A flag tells the game what kind of move this is, for example a punch or a sound move.</p>
                    <p>Abilities and items look for flags. Iron Fist makes moves with the Punch flag stronger.</p>
                    <p>The flags are the same as the flag blocks in the block editor. A change in one place changes the other.</p>
                </HelpTip>
                <button type="button" className="btn btn-secondary btn-sm flags-field-edit" onClick={() => openDialog('move-flags', { flags, category, onApply: onChange })}>
                    <Icon name="pencil" size={14} /> Edit flags
                </button>
            </div>
            {shown.length ? (
                <ul className="mod-flags" aria-label="Flags">
                    {shown.map(f => (
                        <li key={f.key} className="mod-flag">
                            {f.custom && <span className="flag-dot" style={{ background: f.color }} aria-hidden="true" />}
                            {f.label}
                            <button type="button" aria-label={`Remove the ${f.label} flag`} onClick={() => drop(f.key)}><Icon name="x" size={12} /></button>
                        </li>
                    ))}
                </ul>
            ) : <p className="flags-field-empty">No flags.</p>}
        </div>
    );
}
