// The Stat guide dialog of the Fakemon editor (the Stats tab opens it).
// A switch that turns the guide on and off, saved presets, a template (a stat
// shape for a competitive role), a rule that limits each stat or the total, a
// BST target, a lowest and a highest value for each stat, and a seed with a
// percent for random variation. The guide is saved with the Fakemon
// (js/features/stat-guide.ts), so the sliders keep obeying it after the
// dialog closes. Apply changes the stats at once: the line at the bottom
// shows them, so a new seed can be tried without closing the dialog.
//
// Presets are saved on this device in state.folders (type
// 'stat-guide-preset'), like tier lists, so they go with every save, JSON
// export and cloud backup. An imported preset is checked by
// cleanStatGuidePreset before it is read.

import { useState } from 'react';
import { registerDialog, type DialogProps } from '../dialogs.tsx';
import { Modal } from '../components/Modal.tsx';
import { Icon } from '../components/Icon.tsx';
import { HelpTip } from '../components/HelpTip.tsx';
import { notify, useStore } from '../store.ts';
import { api, state } from '../../core/app.ts';
import { form, formBst, setStatGuide, shapeStats, statLine } from '../../editor/draft.ts';
import {
    BST_MAX, BST_MIN, MEGA_BST_BONUS, PRESET_NAME_MAX, SEED_MAX, STAT_GUIDE_KEYS, STAT_GUIDE_LABELS, STAT_GUIDE_RULES, STAT_TEMPLATES, VARY_MAX,
    bstSuggestions, cleanSeed, cleanStatGuidePreset, guideBst, guideProblems, hasGuideSettings, isGuideOn, newSeed,
    type StatGuidePreset, type StatGuideRule, type StatLimit
} from '../../features/stat-guide.ts';

const PRESET_TYPE = 'stat-guide-preset';

function savedPresets(): StatGuidePreset[] {
    return (state.folders || []).filter((f: any) => f?.type === PRESET_TYPE).map((f: any) => cleanStatGuidePreset(f.preset)).filter(Boolean) as StatGuidePreset[];
}

function savePreset(preset: StatGuidePreset) {
    const clean = cleanStatGuidePreset(preset);
    if (!clean) return;
    const at = (state.folders || []).find((f: any) => f?.type === PRESET_TYPE && f.preset?.id === clean.id);
    if (at) Object.assign(at, { name: clean.name, preset: clean, updatedAt: Date.now() });
    else (state.folders ||= []).push({ id: `statguide_${clean.id}`, type: PRESET_TYPE, name: clean.name, preset: clean, createdAt: Date.now() });
    api.saveToStorage?.();
    notify();
}

function deletePreset(id: string) {
    state.folders = (state.folders || []).filter((f: any) => !(f?.type === PRESET_TYPE && f.preset?.id === id));
    api.saveToStorage?.();
    notify();
}

/** One end of one stat's limit. It saves on blur or Enter, so typing "120" never stops at "1" on the way. */
function LimitInput({ stat, end, value, onCommit }: { stat: string; end: 'min' | 'max'; value: number | undefined; onCommit: (n: number | undefined) => void }) {
    const [text, setText] = useState<string | null>(null);
    const commit = () => {
        if (text === null) return;
        const n = parseInt(text, 10);
        setText(null);
        const next = Number.isFinite(n) ? Math.max(1, Math.min(255, n)) : undefined;
        if (next !== value) onCommit(next);
    };
    const label = STAT_GUIDE_LABELS[stat];
    return (
        <input type="number" min={1} max={255} step={1} inputMode="numeric" className="sg-limit-input"
            aria-label={end === 'min' ? `Lowest ${label}` : `Highest ${label}`} placeholder={end === 'min' ? '1' : '255'}
            value={text ?? (value ?? '')} onChange={e => setText(e.target.value)}
            onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
    );
}

function StatGuideDialog({ close }: DialogProps<object>) {
    useStore();
    const g = form.statGuide;
    const [templateId, setTemplateId] = useState('');
    const [bstText, setBstText] = useState<string | null>(null);   // null: not typing, show the saved target
    const [seed, setSeed] = useState(0);
    const [vary, setVary] = useState(0);
    const [presetId, setPresetId] = useState('');
    const [naming, setNaming] = useState<string | null>(null);   // null: not saving a preset
    const presets = savedPresets();
    const preset = presets.find(p => p.id === presetId);
    const template = STAT_TEMPLATES.find(t => t.id === templateId);
    const templateBst = template ? Object.values(template.stats).reduce((a, b) => a + b, 0) : null;
    const base: number | null = api.megaBaseBst?.() ?? null;
    const on = !g.off;
    const problems = isGuideOn(g) ? guideProblems(g, form.stats as unknown as Record<string, number>, base) : [];
    const mega = g.rule === 'mega';
    const target = guideBst(g, base);
    const suggestions = bstSuggestions(g.rule);
    // a Mega with no base form on the board: Apply cannot fix that one
    const fixable = problems.length > (mega && base === null ? 1 : 0);

    const commitBst = () => {
        if (bstText === null) return;
        const typed = bstText.trim() ? Math.max(BST_MIN, Math.min(BST_MAX, parseInt(bstText, 10) || 0)) : null;
        setBstText(null);
        if (typed !== g.bst) setStatGuide({ bst: typed });
    };
    // a rule with its own BSTs (the Paradox ones) starts on the first of them
    const pickRule = (rule: StatGuideRule) => {
        const own = bstSuggestions(rule);
        setStatGuide(own.length && (g.bst === null || !own.includes(g.bst)) ? { rule, bst: own[0] } : { rule });
    };
    const setLimit = (stat: string, end: keyof StatLimit, n: number | undefined) => {
        const limits = { ...(g.limits || {}) };
        limits[stat] = { ...(limits[stat] || {}), [end]: n };
        setStatGuide({ limits });
    };
    const apply = (useSeed = seed, useVary = vary, useTemplate = templateId) => shapeStats({ templateId: useTemplate, vary: useVary, seed: useSeed });
    // the dice: a new seed, applied at once (with 10% when no variation is set)
    const roll = () => {
        const s = newSeed(), v = vary > 0 ? vary : 10;
        setSeed(s); setVary(v);
        apply(s, v);
    };
    const usePreset = (id: string) => {
        setPresetId(id);
        const p = presets.find(x => x.id === id);
        if (!p) return;
        setStatGuide({ ...p.guide, off: undefined, limits: p.guide.limits });
        setTemplateId(p.templateId); setSeed(p.seed); setVary(p.vary); setBstText(null);
        apply(p.seed, p.vary, p.templateId);
    };
    const saveNamed = () => {
        const name = (naming || '').trim();
        if (!name) return;
        const { off: _off, ...guide } = g;
        const id = presets.find(p => p.name.toLowerCase() === name.toLowerCase())?.id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        savePreset({ id, name, guide, templateId, vary, seed });
        setPresetId(id); setNaming(null);
    };

    return (
        <Modal onClose={close} className={`stat-guide-dialog${on ? '' : ' is-off'}`} labelledBy="stat-guide-dialog-title"
            title={<>Stat guide<HelpTip label="How the stat guide works">
                <p>Set the fields you want, then press Apply.</p>
                <p><strong>Use the guide:</strong> turn it off, and the stats move freely. Your settings stay for later.</p>
                <p><strong>Preset:</strong> a guide you saved. Pick one, and it applies at once.</p>
                <p><strong>Template:</strong> a ready stat spread for a competitive role, like a fast physical attacker or a bulky support.</p>
                <p><strong>Rule:</strong> keeps every stat inside a limit. The sliders and the number fields obey it while you edit.</p>
                <ul>{STAT_GUIDE_RULES.filter(r => r.hint).map(r => <li key={r.id}><strong>{r.label}:</strong> {r.hint}</li>)}</ul>
                <p><strong>BST:</strong> the total you want. Each rule suggests the totals the games use. A Mega gets its BST from its base form, so you do not type one.</p>
                <p><strong>Stat limits:</strong> the lowest and the highest value for one stat. For example, type 120 in the highest Atk, and Atk stays at 120 or less.</p>
                <p><strong>Seed:</strong> a number that picks the random variation. The same seed gives the same stats again. The dice picks a new one.</p>
                <p><strong>Variation:</strong> moves each stat up or down by a random amount, at most this percent. The total stays the same.</p>
                <p><strong>Apply:</strong> uses the template, adds the variation, then moves the stats until they fit the rule, the limits and the BST.</p>
            </HelpTip></>}>
            <div className="sg-top">
                <label className="inherited-moves-toggle sg-switch">
                    <input type="checkbox" role="switch" checked={on} onChange={e => setStatGuide({ off: e.target.checked ? undefined : true })} />
                    <span className="inherited-moves-switch" aria-hidden="true" />
                    <span>
                        <strong>Use the guide</strong>
                        <small>{on ? 'The sliders obey the settings below.' : 'Off: the stats move freely.'}</small>
                    </span>
                </label>
                <div className="form-group sg-preset">
                    <label htmlFor="stat-guide-preset">Preset</label>
                    {naming === null
                        ? <div className="sg-with-button">
                            <select id="stat-guide-preset" value={preset ? presetId : ''} onChange={e => usePreset(e.target.value)} disabled={!presets.length}>
                                <option value="">{presets.length ? 'Pick a preset' : 'No presets yet'}</option>
                                {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                            <button className="btn btn-secondary btn-icon" type="button" onClick={() => setNaming(preset?.name || '')}
                                disabled={!hasGuideSettings(g) && !templateId && !vary} aria-label="Save these settings as a preset" title="Save as preset">
                                <Icon name="save" size={18} />
                            </button>
                            {preset && <button className="btn btn-secondary btn-icon" type="button" onClick={() => { deletePreset(preset.id); setPresetId(''); }}
                                aria-label={`Delete the preset ${preset.name}`} title="Delete preset">
                                <Icon name="trash-2" size={18} />
                            </button>}
                        </div>
                        : <div className="sg-with-button">
                            <input id="stat-guide-preset" type="text" maxLength={PRESET_NAME_MAX} autoFocus placeholder="Name the preset"
                                value={naming} onChange={e => setNaming(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveNamed(); } if (e.key === 'Escape') { e.stopPropagation(); setNaming(null); } }} />
                            <button className="btn btn-primary" type="button" onClick={saveNamed} disabled={!naming.trim()}>Save</button>
                            <button className="btn btn-secondary" type="button" onClick={() => setNaming(null)}>Cancel</button>
                        </div>}
                </div>
            </div>
            <div className="stat-guide-grid">
                <div className="form-group sg-template">
                    <label htmlFor="stat-template-select">Template</label>
                    <select id="stat-template-select" value={templateId} onChange={e => setTemplateId(e.target.value)}>
                        <option value="">None: keep the current stats</option>
                        {STAT_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                </div>
                <div className="form-group sg-rule">
                    <label htmlFor="stat-guide-rule">Rule</label>
                    <select id="stat-guide-rule" value={g.rule} onChange={e => pickRule(e.target.value as StatGuideRule)}>
                        {STAT_GUIDE_RULES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                </div>
                <div className="form-group sg-bst">
                    <label htmlFor="stat-guide-bst">BST{mega && <span className="label-note"> base + {MEGA_BST_BONUS}</span>}</label>
                    {mega
                        ? <input id="stat-guide-bst" type="number" disabled readOnly placeholder="No base form" value={target ?? ''} />
                        : <input id="stat-guide-bst" type="number" min={BST_MIN} max={BST_MAX} step={1} inputMode="numeric"
                            list={suggestions.length ? 'stat-guide-bsts' : undefined} placeholder={templateBst ? String(templateBst) : 'Any'}
                            value={bstText ?? (g.bst ?? '')} onChange={e => setBstText(e.target.value)}
                            onBlur={commitBst} onKeyDown={e => { if (e.key === 'Enter') commitBst(); }} />}
                    {suggestions.length > 0 && <datalist id="stat-guide-bsts">{suggestions.map(n => <option key={n} value={n} />)}</datalist>}
                </div>
                <div className="form-group sg-seed">
                    <label htmlFor="stat-guide-seed">Seed</label>
                    <div className="sg-with-button">
                        <input id="stat-guide-seed" type="number" min={0} max={SEED_MAX} step={1} inputMode="numeric"
                            value={seed} onChange={e => setSeed(cleanSeed(e.target.value))} />
                        <button className="btn btn-secondary btn-icon" type="button" onClick={roll} aria-label="Pick a new seed and apply it" title="New seed">
                            <Icon name="dices" size={18} />
                        </button>
                    </div>
                </div>
                <div className="form-group sg-vary">
                    <label htmlFor="stat-guide-vary">Variation <span className="label-note">±%</span></label>
                    <input id="stat-guide-vary" type="number" min={0} max={VARY_MAX} step={1} inputMode="numeric"
                        value={vary} onChange={e => setVary(Math.max(0, Math.min(VARY_MAX, parseInt(e.target.value, 10) || 0)))} />
                </div>
            </div>
            <fieldset className="sg-limits">
                <legend>Stat limits <span className="label-note">lowest to highest</span></legend>
                <div className="sg-limits-grid">
                    {STAT_GUIDE_KEYS.map(k => (
                        <div key={k} className="sg-limit">
                            <span className="sg-limit-label">{STAT_GUIDE_LABELS[k]}</span>
                            <LimitInput stat={k} end="min" value={g.limits?.[k]?.min} onCommit={n => setLimit(k, 'min', n)} />
                            <span className="sg-limit-dash" aria-hidden="true">to</span>
                            <LimitInput stat={k} end="max" value={g.limits?.[k]?.max} onCommit={n => setLimit(k, 'max', n)} />
                        </div>
                    ))}
                </div>
            </fieldset>
            <div className="sg-result" aria-live="polite">
                <span className="sg-result-label">Stats now</span>
                <span className="sg-result-line">{statLine(form.stats)}</span>
                <span className="sg-result-bst">BST {formBst()}</span>
            </div>
            {problems.length > 0 && <p className="stat-line-hint sg-status" role="status">
                {problems.join(' ')}{fixable ? ' Press Apply to fix it.' : ''}
            </p>}
            <div className="library-editor-actions">
                <button className="btn btn-secondary" type="button" onClick={close}>Done</button>
                <button className="btn btn-primary" type="button" disabled={!templateId && !fixable && !vary} onClick={() => apply()}>Apply</button>
            </div>
        </Modal>
    );
}

registerDialog('stat-guide', StatGuideDialog);
