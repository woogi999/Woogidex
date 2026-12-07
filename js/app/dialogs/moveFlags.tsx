// The Flags dialog of the custom move editor (ModifiersField.tsx opens it).
// A checklist of every flag: the game's own first, then your own flags,
// which you can make, change and delete here. "Done" gives the checked
// flags back to the move editor. Cancel keeps the flags the move had.

import { useState } from 'react';
import { registerDialog, type DialogProps } from '../dialogs.tsx';
import { Modal } from '../components/Modal.tsx';
import { Icon } from '../components/Icon.tsx';
import { HelpTip } from '../components/HelpTip.tsx';
import { useStore } from '../store.ts';
import { confirmDialog } from '../../core/confirm-dialog.ts';
import {
    FLAG_COLORS, builtInFlags, createCustomFlag, customFlags, deleteCustomFlag, flagUsage, updateCustomFlag, type FlagDef
} from '../../features/move-flags.ts';

type Flags = Record<string, boolean>;
// only a Status move can be bounced back or snatched. The Multi-hit field sets multihit.
export const STATUS_ONLY_FLAGS = new Set(['reflectable', 'snatch']);
export const HIDDEN_FLAGS = new Set(['multihit']);

function FlagsDialog({ flags, category, onApply, close }: DialogProps<{ flags: Flags; category: string; onApply: (flags: Flags) => void }>) {
    useStore();
    const [picked, setPicked] = useState<Flags>(() => ({ ...flags }));
    // the form: 'new', the key of a flag you edit, or closed
    const [form, setForm] = useState<string | null>(null);
    const statusMove = category === 'Status';
    const builtIn = builtInFlags().filter(f => !HIDDEN_FLAGS.has(f.key));
    const mine = customFlags();
    const usage = flagUsage();
    const editing = form && form !== 'new' ? mine.find(f => f.key === form) : undefined;

    const toggle = (key: string, on: boolean) => setPicked(p => {
        const { [key]: _, ...rest } = p;
        return on ? { ...rest, [key]: true } : rest;
    });
    const remove = async (f: FlagDef) => {
        const n = usage.get(f.key) || 0;
        const yes = await confirmDialog({
            title: `Delete "${f.label}"?`,
            message: n ? `The flag comes off ${n} custom move${n === 1 ? '' : 's'}.` : 'No saved move has this flag.'
        });
        if (!yes) return;
        deleteCustomFlag(f.key);
        toggle(f.key, false);
    };
    const done = () => { onApply(picked); close(); };

    const row = (f: FlagDef) => {
        const usable = statusMove || !STATUS_ONLY_FLAGS.has(f.key);
        return (
            <li key={f.key} className={`flag-pick${usable ? '' : ' is-off'}`}>
                <label title={usable ? undefined : 'Only a Status move can have this flag.'}>
                    <input type="checkbox" checked={!!picked[f.key]} disabled={!usable && !picked[f.key]} onChange={e => toggle(f.key, e.target.checked)} />
                    {f.custom && <span className="flag-dot" style={{ background: f.color }} aria-hidden="true" />}
                    <span className="flag-pick-text">
                        <strong>{f.label}</strong>
                        {f.desc && <small>{f.desc}</small>}
                    </span>
                </label>
                {f.custom && (
                    <span className="flag-tools">
                        <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label={`Edit ${f.label}`} title="Edit this flag" onClick={() => setForm(f.key)}><Icon name="pencil" size={14} /></button>
                        <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label={`Delete ${f.label}`} title="Delete this flag" onClick={() => remove(f)}><Icon name="trash-2" size={14} /></button>
                    </span>
                )}
            </li>
        );
    };

    return (
        <Modal onClose={close} title={<>Flags <HelpTip label="What flags do"><p>A flag tells the game what kind of move this is. Abilities, items and other moves look for flags.</p><p>For example, Iron Fist makes moves with the Punch flag stronger.</p><p>Make your own flag for a rule of your region. The block editor and the learnset search can find it.</p></HelpTip></>}
            className="flags-dialog" labelledBy="flags-dialog-title">
            <div className="flags-dialog-body">
                <h4 className="flags-dialog-group">From the games</h4>
                <ul className="flag-picks">{builtIn.map(row)}</ul>
                <h4 className="flags-dialog-group">Your flags</h4>
                {mine.length ? <ul className="flag-picks">{mine.map(row)}</ul> : !form && <p className="flags-dialog-empty">You have no flags of your own.</p>}
                {form ? (
                    <FlagForm flag={editing} onCancel={() => setForm(null)} onSave={(label, desc, color) => {
                        if (editing) { updateCustomFlag(editing.key, { label, desc, color }); setForm(null); return; }
                        const flag = createCustomFlag(label, desc, color);
                        if (!flag) return;
                        setForm(null);
                        toggle(flag.key, true);
                    }} />
                ) : (
                    <button type="button" className="btn btn-secondary btn-sm flags-dialog-new" onClick={() => setForm('new')}><Icon name="plus" size={14} /> New flag</button>
                )}
            </div>
            <div className="library-editor-actions">
                <button className="btn btn-secondary" type="button" onClick={close}>Cancel</button>
                <button className="btn btn-primary" type="button" onClick={done}>Done</button>
            </div>
        </Modal>
    );
}

/** Make or change one of your own flags: a name, what it means, a colour. */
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
            <div className="flag-colors" role="radiogroup" aria-label="Colour">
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

registerDialog('move-flags', FlagsDialog);
