// The editor's smaller dialogs: Import / Export Moves, the Generated Learnset
// summary (from Browse Moves' Recommended view), and the popups that explain a
// move or an ability. The logic is js/editor/editor.ts.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, state } from '../../core/app.ts';
import { registerDialog, type DialogProps } from '../dialogs.tsx';
import { Modal } from '../components/Modal.tsx';
import { Icon } from '../components/Icon.tsx';
import { CategoryBadge } from '../components/MoveCategory.tsx';

const selectStyle: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, fontFamily: 'var(--font-sans)', fontSize: 13 };

// ---- Import / Export Moves ----

function MoveImportExportDialog({ close }: DialogProps) {
    const [sort, setSort] = useState('name');
    const [order, setOrder] = useState('asc');
    const [text, setText] = useState(() => api.getExportableMovesText('name', 'asc'));
    const box = useRef<HTMLTextAreaElement>(null);
    const exportNow = (s = sort, o = order, announce = false) => {
        setText(api.getExportableMovesText(s, o));
        if (!announce) return;
        requestAnimationFrame(() => { box.current?.focus(); box.current?.select(); });
        const count = state.learnset.filter(m => m && m.name).length;
        api.showToast(`Exported ${count} move${count === 1 ? '' : 's'} to the text box.`, 'success');
    };
    return (
        <Modal onClose={close} title="Import / Export Moves" className="move-import-export-dialog" labelledBy="move-io-title">
            <p className="dialog-hint">Import and export your moves here. The selected order is used for both operations.</p>
            <div className="dialog-sort-row">
                <label>Learnset sort</label>
                <select style={{ ...selectStyle, width: 145 }} value={sort} onChange={e => { setSort(e.target.value); exportNow(e.target.value, order); }}>
                    <option value="name">Alphabetical</option>
                    <option value="type">Type</option>
                    <option value="power">Power</option>
                    <option value="category">Category</option>
                    <option value="default">Default</option>
                </select>
                <select style={{ ...selectStyle, width: 105 }} value={order} onChange={e => { setOrder(e.target.value); exportNow(sort, e.target.value); }} aria-label="Order">
                    <option value="asc">Ascending</option>
                    <option value="desc">Descending</option>
                </select>
            </div>
            <textarea ref={box} className="move-import-export-text" spellCheck={false} autoFocus value={text} placeholder={'Absorb\nAcid Armor\nAerial Ace\n...'} onChange={e => setText(e.target.value)} />
            <div className="dialog-actions">
                <button className="btn btn-secondary btn-sm" type="button" onClick={() => exportNow(sort, order, true)}>Export Current Moves</button>
                <button className="btn btn-primary btn-sm" type="button" onClick={() => { const next = api.importMovesFromText(text, { sort, order }); if (next != null) setText(next); }}>Import Moves</button>
                <button className="btn btn-secondary btn-sm" type="button" onClick={close}>Cancel</button>
            </div>
        </Modal>
    );
}

function methodLabel(method: string, level: number | null) {
    if (method === 'level') return `Lv.${level ?? '?'}`;
    if (method === 'tm') return 'TM';
    if (method === 'egg') return 'Egg';
    return method || '-';
}

/**
 * Levels for the n level-up moves you keep, read off the generated curve
 * (every generated level, low to high). With all of them kept nothing
 * changes. With fewer, the kept moves stretch over the same curve, from its
 * first level to its last. Each is at least one level after the one before.
 */
export function spreadLevels(curve: number[], n: number): number[] {
    if (!curve.length || n <= 0) return [];
    if (n === 1) return [curve[0]];
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
        const at = (i * (curve.length - 1)) / (n - 1);
        const a = Math.floor(at), b = Math.min(curve.length - 1, a + 1);
        let lvl = Math.round(curve[a] + (curve[b] - curve[a]) * (at - a));
        if (i > 0 && lvl <= out[i - 1]) lvl = Math.min(100, out[i - 1] + 1);
        out.push(lvl);
    }
    return out;
}

type Placement = { move: any; learnMethod: string; level: number | null };
const GL_SECTIONS: Array<[string, string]> = [['level', 'Level-up'], ['egg', 'Egg moves'], ['tm', 'TMs and tutors']];

/**
 * A generated learnset, before it goes in: every move is picked to start
 * with. Untick the ones you do not want, and the level-up moves you keep
 * spread their levels over the curve again.
 */
function GeneratedLearnsetDialog({ placements, similar, inLearnset, close }: DialogProps<{ placements: Placement[]; similar: string; inLearnset: string[] }>) {
    const [off, setOff] = useState<Set<string>>(() => new Set());
    const has = new Set(inLearnset || []);
    const kept = placements.filter(p => !off.has(p.move.name));
    // the levels of the kept level-up moves, spread again
    const levelOf = new Map<string, number>();
    const keptLevels = kept.filter(p => p.learnMethod === 'level').sort((a, b) => (a.level || 0) - (b.level || 0));
    const curve = placements.filter(p => p.learnMethod === 'level').map(p => p.level || 1).sort((a, b) => a - b);
    spreadLevels(curve, keptLevels.length).forEach((lvl, i) => levelOf.set(keptLevels[i].move.name, lvl));
    const flip = (name: string) => setOff(s => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n; });
    const setAll = (on: boolean) => setOff(on ? new Set() : new Set(placements.map(p => p.move.name)));
    const apply = () => {
        api.applyGeneratedLearnset(kept.map(p => ({ ...p, level: p.learnMethod === 'level' ? levelOf.get(p.move.name) ?? p.level : null })), similar);
        close();
    };
    return (
        <Modal onClose={close} title="Generated Learnset" className="generated-learnset-dialog" labelledBy="generated-title">
            <p className="dialog-hint">Based on Pokémon like {similar}. Untick the moves you do not want. The levels spread again over the moves you keep.</p>
            <div className="gl-tools">
                <span>{kept.length} of {placements.length} picked</span>
                <button type="button" className="link-btn" onClick={() => setAll(true)} disabled={!off.size}>Pick all</button>
                <button type="button" className="link-btn" onClick={() => setAll(false)} disabled={!kept.length}>Pick none</button>
            </div>
            {GL_SECTIONS.map(([method, label]) => {
                const rows = placements.filter(p => p.learnMethod === method)
                    .sort((a, b) => (method === 'level' ? (a.level || 0) - (b.level || 0) : 0) || a.move.name.localeCompare(b.move.name));
                if (!rows.length) return null;
                return (
                    <section key={method}>
                        <div className="gl-section-label">{label} ({rows.filter(p => !off.has(p.move.name)).length} of {rows.length})</div>
                        <div className="gl-grid">
                            {rows.map(({ move }) => {
                                const on = !off.has(move.name);
                                const lvl = levelOf.get(move.name);
                                return (
                                    <label key={move.name} className={`gl-item gl-pick${on ? ' is-on' : ''}`}>
                                        <input type="checkbox" checked={on} onChange={() => flip(move.name)} />
                                        <span className={`type-pill type-${String(move.type || 'normal').toLowerCase()}`}>{move.type}</span>
                                        <span className="move-name">{move.name}{has.has(move.name) && <span className="gl-has" title="Already in the learnset. It takes this method and level.">In learnset</span>}</span>
                                        <div className="move-meta">
                                            <CategoryBadge category={move.category} />
                                            <span className="method-text">{on ? methodLabel(method, method === 'level' ? lvl ?? null : null) : 'Left out'}</span>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>
                    </section>
                );
            })}
            <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
                <button type="button" className="btn btn-primary" disabled={!kept.length} onClick={apply}>Add {kept.length === 1 ? '1 move' : `${kept.length} moves`}</button>
            </div>
        </Modal>
    );
}

// ---- move and ability popups ----

/** The small centred popup the old editor used for details, with its fade and scale. */
function DetailPopup({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
    const [shown, setShown] = useState(false);
    const closeRef = useRef(close);
    closeRef.current = close;
    const leave = () => { setShown(false); setTimeout(() => closeRef.current(), 150); };
    useEffect(() => {
        // two frames, so the hidden state paints first and the transition runs
        let b = 0;
        const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setShown(true)); });
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setShown(false); setTimeout(() => closeRef.current(), 150); } };
        document.addEventListener('keydown', key);
        return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); document.removeEventListener('keydown', key); };
    }, []);
    return createPortal(
        <>
            <div className={`overlay-dark${shown ? ' active' : ''}`} onClick={leave} />
            <div className={`move-detail-popup${shown ? ' active' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
                <div className="detail-popup-head">
                    <h3>{title}</h3>
                    <button className="modal-close" type="button" aria-label="Close" onClick={leave}><Icon name="x" size={20} /></button>
                </div>
                {children}
            </div>
        </>,
        document.getElementById('react-dialogs') || document.body
    );
}

function MoveDetailDialog({ name, editIndex, close }: DialogProps<{ name: string; editIndex?: number }>) {
    const d = api.moveDetail(name);
    if (!d) return null;
    const row = (label: string, value: ReactNode) => <div className="detail-row"><span className="detail-label">{label}</span><span className="detail-value">{value}</span></div>;
    return (
        <DetailPopup title={d.name} close={close}>
            {row('Type', <span className={`type-pill type-${d.type.toLowerCase()}`}>{d.type}</span>)}
            {row('Category', <CategoryBadge category={d.category} />)}
            {row('Base Power', d.basePower)}
            {row('Accuracy', d.accuracy)}
            {row('PP', d.pp)}
            {row('Priority', d.priority)}
            {d.flags.length > 0 && <div className="detail-flags">{d.flags.map((f: string) => <span key={f} className="flag-tidbit">{f}</span>)}</div>}
            <div className="desc-text">{d.desc}</div>
            {editIndex != null && <div className="detail-actions"><button type="button" className="btn btn-secondary btn-sm" onClick={() => { close(); api.openCustomMoveModal(editIndex); }}><Icon name="pencil-square" size={14} />Edit move</button></div>}
        </DetailPopup>
    );
}

function TextDetailDialog({ title, text, close }: DialogProps<{ title: string; text: string }>) {
    return <DetailPopup title={title} close={close}><div className="desc-text">{text}</div></DetailPopup>;
}

registerDialog('move-import-export', MoveImportExportDialog);
registerDialog('generated-learnset', GeneratedLearnsetDialog);
registerDialog('move-detail', MoveDetailDialog);
registerDialog('detail', TextDetailDialog);
