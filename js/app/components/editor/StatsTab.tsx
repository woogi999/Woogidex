// The editor's Stats, Abilities & Evos tab: level, stat template, base stats
// (each bar is also a slider), BST, bulk comparison, abilities, and the
// evolution board.

import { useRef, useState } from 'react';
import { api } from '../../../core/app.ts';
import { STAT_KEYS, applyStatGuide, clampBaseStat, form, formBst, parseStatLine, setForm, setStat, setStatGuide, setStatLine, statLine, type StatKey } from '../../../editor/draft.ts';
import { BST_MAX, BST_MIN, MEGA_BST_BONUS, STAT_GUIDE_BSTS, STAT_GUIDE_RULES, bstCap, guideProblems, isGuideOn, statAllowed, type StatGuideRule } from '../../../features/stat-guide.ts';
import { Icon } from '../Icon.tsx';
import { HelpTip } from '../HelpTip.tsx';
import { CommitInput } from '../CommitInput.tsx';
import { AbilityList, AbilitySearch } from './lists.tsx';
import { EvolutionBoard, EvolutionStatus } from './EvolutionBoard.tsx';
import { BulkComparison } from '../BulkComparison.tsx';
import '../../dialogs/evolution.tsx';

const STAT_LABEL: Record<StatKey, string> = { hp: 'HP', atk: 'ATK', def: 'DEF', spa: 'SPA', spd: 'SPD', spe: 'SPE' };

/** One base stat: its bar doubles as a slider (drag, click, or arrow keys) next to a number field. */
function StatRow({ stat }: { stat: StatKey }) {
    const value = clampBaseStat(form.stats[stat]);
    const bar = useRef<HTMLDivElement>(null);
    const [dragging, setDragging] = useState(false);
    const pct = `${Math.min((value / 255) * 100, 100)}%`;
    const fromPointer = (clientX: number) => {
        const rect = bar.current!.getBoundingClientRect();
        const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
        setStat(stat, Math.round(Math.max(0, Math.min(1, ratio)) * 255));
    };
    const down = (event: React.PointerEvent) => {
        event.preventDefault();
        bar.current!.focus();   // preventDefault stops the usual focus move: a field typed in before must let go
        setDragging(true);
        fromPointer(event.clientX);
        const move = (e: PointerEvent) => fromPointer(e.clientX);
        const up = () => {
            setDragging(false);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    const key = (event: React.KeyboardEvent) => {
        const step = event.shiftKey ? 10 : 1;
        const next = ({
            ArrowRight: value + step, ArrowUp: value + step, ArrowLeft: value - step, ArrowDown: value - step,
            PageUp: value + 10, PageDown: value - 10, Home: 1, End: 255
        } as Record<string, number>)[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setStat(stat, next);
    };
    return (
        <div className="editor-stat-row" data-stat={stat}>
            <span className="editor-stat-label">{STAT_LABEL[stat]}</span>
            <div className="editor-stat-bar-wrap">
                <div ref={bar} className={`editor-stat-bar-bg${dragging ? ' dragging' : ''}`} style={{ '--stat-pct': pct } as React.CSSProperties}
                    role="slider" tabIndex={0} aria-valuemin={1} aria-valuemax={255} aria-valuenow={value} aria-label={`${STAT_LABEL[stat]} base stat`}
                    onPointerDown={down} onKeyDown={key}>
                    <div className={`editor-stat-bar-fill ${stat}`} style={{ width: pct }} />
                </div>
                <input type="number" id={`stat-${stat}`} className="editor-stat-input" min={1} max={255} step={1} inputMode="numeric"
                    aria-label={`${STAT_LABEL[stat]} base stat`} value={value} aria-invalid={!statAllowed(form.statGuide.rule, value) || undefined}
                    onChange={e => setStat(stat, e.target.value, false)} onBlur={() => applyStatGuide()} />
            </div>
            <span className="editor-stat-calc">{api.statAtLevel(stat)}</span>
        </div>
    );
}

type Template = { id: string; label: string; stats: Record<string, number> };

/**
 * The stat guide, in one row: a template (a stat shape to start from), a rule
 * that limits each stat or the total, and a BST target. The rule and the
 * target are saved with the Fakemon (js/features/stat-guide.ts). Apply uses
 * the template, then moves the stats until they fit.
 */
function StatGuide() {
    const g = form.statGuide;
    const [templateId, setTemplateId] = useState('');
    const [bstText, setBstText] = useState<string | null>(null);   // null: not typing, show the saved target
    const templates = api.STAT_TEMPLATES as Template[];
    const template = templates.find(t => t.id === templateId);
    const templateBst = template ? Object.values(template.stats).reduce((a, b) => a + b, 0) : null;
    const base: number | null = api.megaBaseBst?.() ?? null;
    const stats = form.stats as unknown as Record<string, number>;
    const problems = isGuideOn(g) ? guideProblems(g, stats, base) : [];
    const cap = bstCap(g, base);
    // a Mega with no base form on the board: Apply cannot fix that one
    const fixable = problems.length > (g.rule === 'mega' && base === null ? 1 : 0);
    const commitBst = () => {
        if (bstText === null) return;
        const typed = bstText.trim() ? Math.max(BST_MIN, Math.min(BST_MAX, parseInt(bstText, 10) || 0)) : null;
        setBstText(null);
        if (typed !== g.bst) setStatGuide({ bst: typed });
    };
    const apply = () => {
        if (templateId && !api.applyStatTemplate(templateId, g.bst ? String(g.bst) : '')) return;
        applyStatGuide(true);
    };
    return (
        <div className="form-group stat-toolbar-template stat-guide">
            <label htmlFor="stat-template-select">Stat guide<HelpTip label="How the stat guide works">
                <p>Pick any of the three, then press Apply.</p>
                <p><strong>Template:</strong> a ready stat spread to start from, like a fast attacker or a bulky wall.</p>
                <p><strong>Rule:</strong> keeps every stat inside a limit. The sliders and the number fields obey it while you edit.</p>
                <ul>{STAT_GUIDE_RULES.filter(r => r.hint).map(r => <li key={r.id}><strong>{r.label}:</strong> {r.hint}</li>)}</ul>
                <p><strong>BST:</strong> the total you want. The games use 570, 590 and 670 a lot.</p>
                <p><strong>Apply:</strong> uses the template, then moves the stats until they fit the rule and the BST.</p>
            </HelpTip></label>
            <div className="stat-template-row">
                <select id="stat-template-select" className="stat-template-select" aria-label="Stat template" value={templateId} onChange={e => setTemplateId(e.target.value)}>
                    <option value="">No template</option>
                    {templates.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
                <select id="stat-guide-rule" className="stat-template-select" aria-label="Stat rule" value={g.rule} onChange={e => setStatGuide({ rule: e.target.value as StatGuideRule })}>
                    {STAT_GUIDE_RULES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
                <input type="number" className="stat-template-bst-input" min={BST_MIN} max={BST_MAX} step={1} list="stat-guide-bsts"
                    aria-label="BST target" placeholder={templateBst ? `BST ${templateBst}` : 'BST'}
                    value={bstText ?? (g.bst ?? '')} onChange={e => setBstText(e.target.value)}
                    onBlur={commitBst} onKeyDown={e => { if (e.key === 'Enter') commitBst(); }} />
                <datalist id="stat-guide-bsts">{STAT_GUIDE_BSTS.map(n => <option key={n} value={n} />)}</datalist>
                <button className="btn btn-secondary btn-sm" type="button" disabled={!templateId && !fixable} onClick={apply}>Apply</button>
            </div>
            {isGuideOn(g) && <p className={problems.length ? 'stat-line-hint' : 'field-hint'} role="status">
                {problems.length ? `${problems.join(' ')}${fixable ? ' Press Apply to fix it.' : ''}` : 'The stats fit the guide.'}
                {g.rule === 'mega' && base !== null && ` The base form has ${base} BST, so this Mega can go up to ${base + MEGA_BST_BONUS}.`}
                {cap !== null && !problems.length && g.bst === null && ` ${cap - formBst()} BST left to spend.`}
            </p>}
        </div>
    );
}


/**
 * All six base stats as one line to type: "60,60,60" or "120/70/80/..." (HP,
 * Atk, Def, SpA, SpD, Spe). It sets the bars as you type, and shows what the
 * bars say whenever you are not typing in it.
 */
export function StatLineInput({ value, onChange, onCommit, id = 'editor-stat-line' }: { value: string; onChange: (text: string) => boolean; onCommit?: () => void; id?: string }) {
    const [text, setText] = useState<string | null>(null);   // null: not typing, show value
    // the typed text stays only while the stats still say what it set: a
    // slider, a number field or a template changes them, and the line follows
    const typed = text === null ? null : parseStatLine(text);
    const current = value.split('/');
    const stale = !!typed && typed.some((n, i) => String(n) !== current[i]);
    const shown = text === null || stale ? value : text;
    const bad = text !== null && text.trim() !== '' && !parseStatLine(text);
    return (
        <div className="form-group stat-line">
            <label htmlFor={id}>Type the stats <span className="label-note">HP, Atk, Def, SpA, SpD, Spe</span></label>
            <input id={id} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} placeholder="80/90/100/60/70/55"
                value={shown} aria-invalid={bad || undefined}
                onFocus={() => setText(value)} onBlur={() => { setText(null); onCommit?.(); }}
                onChange={e => { setText(e.target.value); onChange(e.target.value); }} />
            {bad && <p className="stat-line-hint">Use up to six numbers from 1 to 255, split by commas, slashes or spaces.</p>}
        </div>
    );
}

/** evolutions: false leaves out the evolution board (an event entry's line is edited on its form instead). */
export function StatsTab({ evolutions = true }: { evolutions?: boolean } = {}) {
    return (
        <>
            <div className="stat-toolbar-row">
                <div className="form-group stat-toolbar-level">
                    <label htmlFor="editor-level">Level</label>
                    <CommitInput type="number" id="editor-level" min={1} max={100} value={form.level} style={{ width: 80 }}
                        onCommit={v => { setForm({ level: Math.max(1, Math.min(100, parseInt(v) || 100)) }); api.updateEditorStats(); }} />
                </div>
                <StatGuide />
            </div>
            <StatLineInput value={statLine(form.stats)} onChange={setStatLine} onCommit={() => applyStatGuide()} />            <div id="editor-stat-bars">{STAT_KEYS.map(k => <StatRow key={k} stat={k} />)}</div>
            <div className="bst-display">
                <div className="label">Base Stat Total</div>
                <div className="value">{formBst()}</div>
            </div>
            <BulkComparison id="bulk-comparison" />
            <div className="section-divider" />
            <div className="form-group">
                <label htmlFor="ability-input">Abilities <span className="label-note">(up to 4)</span>
                    <HelpTip label="How ability slots work"><p>Drag the abilities to reorder them.</p><p>With 2 or 3 abilities, the last one is the Hidden Ability.</p><p>With 4, the 3rd one is the Hidden Ability and the last one is the Event Ability.</p></HelpTip></label>
                <AbilitySearch />
                <AbilityList />
                <div className="ability-actions">
                    <button className="btn btn-secondary btn-sm" type="button" onClick={() => api.openAbilityBrowserModal()}><Icon name="list-filter" size={14} /> Browse Abilities</button>
                    <button className="btn btn-secondary btn-sm" type="button" onClick={() => api.openCustomAbilityChooser()}><Icon name="plus" />Add Custom Ability</button>
                </div>
            </div>

            {evolutions && <div className="section-divider" />}
            {evolutions && <div className="evolution-section">
                <div className="evolution-section-header">
                    <div>
                        <div className="section-title">Evolutions and formes<HelpTip label="How the evolution board works">
                            <p>Drag a Pokémon to move it.</p>
                            <p>To connect two Pokémon, drag from a right handle to a left handle.</p>
                            <p>To cut a connection, put the pointer on it, then click the scissors.</p>
                            <p>The stages update automatically.</p>
                        </HelpTip></div>
                        <EvolutionStatus />
                    </div>
                    <div className="evolution-toolbar">
                        <button className="btn btn-secondary btn-sm" type="button" onClick={() => api.openEvolutionNodeChooser('fakemon')}><Icon name="plus" />Add Fakemon</button>
                        <button className="btn btn-secondary btn-sm" type="button" onClick={() => api.openEvolutionNodeChooser('vanilla')}><Icon name="plus" />Add Vanilla Pokémon</button>
                        <button className="btn btn-secondary btn-sm" type="button" onClick={() => api.openEvolutionMethodEditor()}><Icon name="plus" />Add Evo Method</button>
                    </div>
                </div>
                <EvolutionBoard />
            </div>}
        </>
    );
}
