// The "Battle effect" part of the move, ability, item and condition editors:
// what it does in a battle, made with blocks (the block editor page,
// js/editor/ability-blocks.ts) or written by hand as Showdown hook code.
// A move has a third way, first in the switch: Modifiers, picked from lists
// (js/app/components/editor/ModifiersField.tsx). Every tab can hold
// something, but only one runs in battle and goes into the exports: the tab
// picked last (saved as effectSource, js/features/move-modifiers.ts
// effectSourceOf). The others keep their work for a switch back.

import { useState, type ReactNode } from 'react';
import { api } from '../../../core/app.ts';
import { Icon } from '../Icon.tsx';
import { HelpTip } from '../HelpTip.tsx';
import type { EffectSource } from '../../../features/move-modifiers.ts';

export type BattleKind = 'move' | 'ability' | 'item' | 'condition';

type Trigger = { label: string; icon: string; blocks: number };

const PLACEHOLDER: Record<BattleKind, string> = {
    move: 'basePowerCallback(pokemon, target, move) {\n    return 40 + Math.floor(pokemon.hp * 60 / pokemon.maxhp);\n},\nsecondaries: [{ chance: 30, boosts: { spe: -1 } }],\nonHit(target, source, move) {\n    this.boost({ atk: 1 }, source);\n}',
    item: 'onModifySpe(spe, pokemon) {\n    return this.chainModify(2);\n},\nonDamage(damage, target, source, effect) {\n    if (damage >= target.hp) return target.hp - 1;\n}',
    ability: 'onModifyMove(move, pokemon) {\n    if (move.secondaries) {\n        for (const s of move.secondaries) s.chance *= 2;\n    }\n},\nonResidual(pokemon) {\n    this.heal(pokemon.maxhp / 8, pokemon);\n}',
    condition: 'onStart(pokemon) {\n    this.add(\'-start\', pokemon, \'Frostbite\');\n},\nonResidualOrder: 10,\nonResidual(pokemon) {\n    this.damage(pokemon.baseMaxhp / 16);\n}'
};

const BLOCKS_HELP: Record<BattleKind, string> = {
    move: 'Put blocks together to set what the move does. The Showdown and Essentials exports include them.',
    ability: 'Put blocks together. Pick when the ability works, then what it does. The Showdown and Essentials exports include them.',
    item: 'Put blocks together. Pick when the item works, then what it does. The Showdown and Essentials exports include them.',
    condition: 'Put blocks together for when it starts, each turn, when it stops, and how it changes damage. The Showdown export puts them in conditions.ts.'
};

/**
 *   blocks: the saved block program (entry.blocks), for the summary
 *   openBlocks: saves the entry if it needs to, then opens the block editor
 *   modifiers: the Modifiers pane (moves only), hasModifiers: whether it holds any
 */
export function BattleEffect({ kind, blocks, code, setCode, openBlocks, modifiers, hasModifiers = false, source, setSource }: {
    kind: BattleKind; blocks: unknown; code: string; setCode: (code: string) => void; openBlocks: () => void;
    modifiers?: ReactNode; hasModifiers?: boolean;
    /** which tab runs (js/features/move-modifiers.ts effectSourceOf) */
    source?: EffectSource; setSource?: (s: EffectSource) => void;
}) {
    type Tab = 'modifiers' | 'blocks' | 'code';
    const triggers: Trigger[] = api.describeBlockTriggers?.(blocks) || [];
    const hasBlocks = triggers.some(t => t.blocks > 0);
    const hasCode = !!code.trim();
    // open on what the entry already uses; a new move opens on Modifiers
    const [tab, setTab] = useState<Tab>(() => source || (modifiers && (hasModifiers || (!hasBlocks && !hasCode)) ? 'modifiers' : hasCode && !hasBlocks ? 'code' : 'blocks'));
    // the tab you pick is the one that runs
    const pick = (id: Tab) => { setTab(id); setSource?.(id); };
    // a condition's code goes into conditions.ts as written, so its hooks are checked like an ability's
    const checkAs = kind === 'condition' ? 'ability' : kind;
    const report = tab === 'code' ? api.rawCodeReport(code, checkAs) : null;
    const tabs: Array<[Tab, string, string, boolean]> = [
        ...(modifiers ? [['modifiers', 'Modifiers', 'adjustments-horizontal', hasModifiers] as [Tab, string, string, boolean]] : []),
        ['blocks', 'Blocks', 'puzzle-piece', hasBlocks],
        ['code', 'Code', 'code-bracket', hasCode]
    ];

    // the other tabs that hold work: kept, but they do not run
    const others = tabs.filter(([id, , , has]) => has && id !== tab).map(([, label]) => label);

    return (
        <section className="battle-effect" aria-labelledby={`battle-effect-${kind}`}>
            <div className="battle-effect-head">
                <h4 id={`battle-effect-${kind}`}>Battle effect
                    <HelpTip label="About the battle effect">
                        {modifiers && <p><strong>Modifiers:</strong> pick what the move does from lists.</p>}
                        <p><strong>Blocks:</strong> {BLOCKS_HELP[kind]}</p>
                        <p><strong>Code:</strong> paste Showdown code.</p>
                        <p>Only the tab you pick runs in battle and goes into the exports. The other tabs keep their work, so you can switch back.</p>
                    </HelpTip>
                </h4>
                <div className="segmented battle-effect-tabs" role="tablist" aria-label="How to make it">
                    {tabs.map(([id, label, icon]) => (
                        <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => pick(id)}>
                            <Icon name={icon} size={15} />{label}
                        </button>
                    ))}
                </div>
            </div>

            {others.length > 0 && <p className="battle-effect-help battle-effect-only" role="note">
                Only this tab runs. {others.join(' and ')} {others.length === 1 ? 'keeps its work, but does' : 'keep their work, but do'} not run.
            </p>}
            {tab === 'modifiers' ? (
                <div className="battle-effect-pane" role="tabpanel">{modifiers}</div>
            ) : tab === 'blocks' ? (
                <div className="battle-effect-pane" role="tabpanel">
                    {hasBlocks ? (
                        <ul className="battle-effect-triggers">
                            {triggers.map((t, i) => (
                                <li key={i}>
                                    <Icon name={t.icon || 'bolt'} size={15} />
                                    <span>{t.label}</span>
                                    <span className="battle-effect-count">{t.blocks} {t.blocks === 1 ? 'block' : 'blocks'}</span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="battle-effect-help">No blocks yet.</p>
                    )}
                    <button type="button" className="btn btn-secondary battle-effect-open" onClick={openBlocks}>
                        <Icon name="puzzle-piece" size={16} />{hasBlocks ? 'Edit the blocks' : 'Build with blocks'}
                        <Icon name="arrow-right" size={14} className="battle-effect-arrow" />
                    </button>
                </div>
            ) : (
                <div className="battle-effect-pane" role="tabpanel">
                    <div className="battle-effect-help battle-effect-code-head">
                        Paste Showdown code here.
                        <HelpTip label="What code works here" wide>
                            <h5>What you can paste</h5>
                            <ul>
                                <li>Bare hooks, like <code>onHit(target, source) {'{ ... }'}</code></li>
                                <li>A whole entry: <code>{'{ name: ..., onHit() { ... } }'}</code></li>
                                <li>An <code>export const</code> copied off GitHub</li>
                                <li>One entry out of a dex table (<code>{'thunderfang: { ... }'}</code>)</li>
                                <li>TypeScript type annotations (they are removed)</li>
                            </ul>
                            <h5>What does not work</h5>
                            <ul>
                                <li>Imports, and calls to code outside the entry</li>
                                <li>More than one entry at once</li>
                                <li>Hooks this engine does not know (they export, but do not run here)</li>
                            </ul>
                            <h5>Where it runs</h5>
                            <p>{kind === 'condition'
                                ? 'It goes into conditions.ts as written.'
                                : 'It goes into the Showdown export, and runs in battles against the bot. A battle against another player skips it on both sides.'}</p>
                            {kind === 'move' && <>
                                <h5>Move fields</h5>
                                <p>A move also gets the move pipeline: <code>basePowerCallback</code>, <code>onModifyMove</code>, <code>onBasePower</code>, <code>onTry</code>, <code>onHit</code>, and data fields like <code>secondaries</code>, <code>drain</code> and <code>multihit</code>.</p>
                            </>}
                            <h5>Hooks this engine can run</h5>
                            <div className="battle-effect-hooks">{(api.rawCodeHooks(checkAs) as string[]).map(h => <code key={h}>{h}</code>)}</div>
                        </HelpTip>
                    </div>
                    <textarea className="battle-effect-code" rows={10} spellCheck={false} value={code} aria-label="Battle code"
                        placeholder={PLACEHOLDER[kind]}
                        onChange={e => setCode(e.target.value)}
                        onBlur={() => { const fixed = api.rawCodeReport(code, checkAs, true).fixed; if (fixed) setCode(fixed); }} />
                    <div className={`battle-effect-status ${report?.tone || ''}`.trim()} aria-live="polite">{report?.text}</div>
                </div>
            )}
        </section>
    );
}
