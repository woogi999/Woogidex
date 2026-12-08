// The Stat guide dialog of the Fakemon editor (the Stats tab opens it).
// A template (a stat shape for a competitive role), a rule that limits each
// stat or the total, a BST target, and a seed with a percent for random
// variation. The rule and the target are saved with the Fakemon
// (js/features/stat-guide.ts), so the sliders keep obeying them after the
// dialog closes. Apply changes the stats at once: the line at the bottom
// shows them, so a new seed can be tried without closing the dialog.

import { useState } from 'react';
import { registerDialog, type DialogProps } from '../dialogs.tsx';
import { Modal } from '../components/Modal.tsx';
import { Icon } from '../components/Icon.tsx';
import { HelpTip } from '../components/HelpTip.tsx';
import { useStore } from '../store.ts';
import { api } from '../../core/app.ts';
import { form, formBst, setStatGuide, shapeStats, statLine } from '../../editor/draft.ts';
import {
    BST_MAX, BST_MIN, MEGA_BST_BONUS, SEED_MAX, STAT_GUIDE_RULES, STAT_TEMPLATES, VARY_MAX,
    bstSuggestions, cleanSeed, guideBst, guideProblems, isGuideOn, newSeed, type StatGuideRule
} from '../../features/stat-guide.ts';

function StatGuideDialog({ close }: DialogProps<object>) {
    useStore();
    const g = form.statGuide;
    const [templateId, setTemplateId] = useState('');
    const [bstText, setBstText] = useState<string | null>(null);   // null: not typing, show the saved target
    const [seed, setSeed] = useState(0);
    const [vary, setVary] = useState(0);
    const template = STAT_TEMPLATES.find(t => t.id === templateId);
    const templateBst = template ? Object.values(template.stats).reduce((a, b) => a + b, 0) : null;
    const base: number | null = api.megaBaseBst?.() ?? null;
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
    const apply = (useSeed = seed, useVary = vary) => shapeStats({ templateId, vary: useVary, seed: useSeed });
    // the dice: a new seed, applied at once (with 10% when no variation is set)
    const roll = () => {
        const s = newSeed(), v = vary > 0 ? vary : 10;
        setSeed(s); setVary(v);
        apply(s, v);
    };

    return (
        <Modal onClose={close} className="stat-guide-dialog" labelledBy="stat-guide-dialog-title"
            title={<>Stat guide<HelpTip label="How the stat guide works">
                <p>Set the fields you want, then press Apply.</p>
                <p><strong>Template:</strong> a ready stat spread for a competitive role, like a fast physical attacker or a bulky support.</p>
                <p><strong>Rule:</strong> keeps every stat inside a limit. The sliders and the number fields obey it while you edit.</p>
                <ul>{STAT_GUIDE_RULES.filter(r => r.hint).map(r => <li key={r.id}><strong>{r.label}:</strong> {r.hint}</li>)}</ul>
                <p><strong>BST:</strong> the total you want. Each rule suggests the totals the games use. A Mega gets its BST from its base form, so you do not type one.</p>
                <p><strong>Seed:</strong> a number that picks the random variation. The same seed gives the same stats again. The dice picks a new one.</p>
                <p><strong>Variation:</strong> moves each stat up or down by a random amount, at most this percent. The total stays the same.</p>
                <p><strong>Apply:</strong> uses the template, adds the variation, then moves the stats until they fit the rule and the BST.</p>
            </HelpTip></>}>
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
