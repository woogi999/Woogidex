import { log } from '../core/log.ts';
import { effectiveZoom } from '../core/ui-scale.ts';
import { reducedMotion } from '../core/motion.ts';
import { snapOn, snapTo } from '../core/snap-grid.ts';
import { confirmDialog } from '../core/confirm-dialog.ts';
import { state, api } from '../core/app.ts';
import { SELECTABLE_TYPES } from '../core/data.ts';
// the same parser the battle engine uses, so exporters and pasted code can
// never disagree about what a paste means
import { parseRawEntry } from '../battle/engine/sd-hooks.ts';
import { multihitDescription, readMultihit, showdownMultihitLines } from '../features/multihit.ts';
import { onlyPickedEffect, behavesLikeOf, critDetail, critSentence, drainDetail, drainSentence, effectDetail, effectSentence, effectSourceOf, hasModifiers, healDetail, healSentence, modifierDetail, modifierSummary, readModifiers, recoilDetail, recoilSentence, showdownModifierHandlers, showdownModifierLines } from '../features/move-modifiers.ts';
import { allFlags, flagSentences } from '../features/move-flags.ts';
import { flagsFromBlocks, holdsFunction, moveDataFields, syncFlagBlocks, moveDataLines, toSource, translateEntry, type BlockCompiler, type EntryKind } from './code-to-blocks.ts';

// ==================== ability block coding ====================
// small Scratch-style visual coding surface for custom ability battle logic.
// a "program" is a plain-object AST on customAbilities[i].blocks:
//
//   { trigger: 'switchIn', triggerParams: {}, body: [ ...blocks ] }
//   { id, kind:'action', action:'boostStat', params:{...} }
//   { id, kind:'if', condition:'hpBelow', condParams:{...}, then:[...], else:null|[...] }
//
// two compilers turn that AST into starter code: a Pokémon Showdown
// `BattleAbility` handler, or a modern Pokémon Essentials
// `Battle::AbilityEffects` handler -- both meant to be dropped in and tweaked.

// ==================== small helpers ====================
import { esc as escapeHtml } from '../core/html.ts';
function cap(s) { return String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1); }
function uid() { return 'blk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function toShowdownAbilityId(name) { return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function toEssentialsAbilityId(name) { return String(name || '').toUpperCase().replace(/[^A-Z0-9]+/g, ''); }

// ==================== reference catalogs ====================
const STATS = [
    { id: 'atk', label: 'Attack' }, { id: 'def', label: 'Defense' },
    { id: 'spa', label: 'Sp. Atk' }, { id: 'spd', label: 'Sp. Def' }, { id: 'spe', label: 'Speed' }
];
const STAT_ESSENTIALS = { atk: 'ATTACK', def: 'DEFENSE', spa: 'SPECIAL_ATTACK', spd: 'SPECIAL_DEFENSE', spe: 'SPEED', accuracy: 'ACCURACY', evasion: 'EVASION' };
// Accuracy and evasion have stat STAGES but no stored stat number, so they
// belong in stage blocks (boost / stage checks) and not in the setStatValue
// family, which writes storedStats.
const BOOST_STATS = [
    ...STATS,
    { id: 'accuracy', label: 'Accuracy' }, { id: 'evasion', label: 'Evasion' }
];
const STATUSES = [
    { id: 'brn', label: 'Burn', es: 'BURN' }, { id: 'par', label: 'Paralysis', es: 'PARALYSIS' },
    { id: 'psn', label: 'Poison', es: 'POISON' }, { id: 'slp', label: 'Sleep', es: 'SLEEP' }, { id: 'frz', label: 'Freeze', es: 'FROZEN' }
];
const WEATHERS = [
    { id: 'Sun', label: 'Harsh Sunlight', sd: 'sunnyday' }, { id: 'Rain', label: 'Rain', sd: 'raindance' },
    { id: 'Sand', label: 'Sandstorm', sd: 'sandstorm' }, { id: 'Hail', label: 'Hail', sd: 'hail' }
];
const FRACTIONS = [{ id: '4', label: '1/4 max HP' }, { id: '8', label: '1/8 max HP' }, { id: '16', label: '1/16 max HP' }];
const TARGETS = [{ value: 'self', label: 'this Pokémon' }, { value: 'foe', label: 'the opposing Pokémon' }];
const TYPES = SELECTABLE_TYPES.map(t => ({ value: t, label: t }));
// a catalog rather than free-text; each entry can describe the state
// properties it exposes so generic battle-effect blocks can inspect them
// (e.g. Stockpile's layer count) without a one-off block per effect
const VOLATILES = [
    { value:'stockpile', label:'Stockpile', properties:[{value:'layers',label:'Stacks / layers'}] },
    { value:'substitute', label:'Substitute', properties:[{value:'hp',label:'HP'}] },
    { value:'leechseed', label:'Leech Seed', properties:[{value:'source',label:'Source'}] },
    { value:'taunt', label:'Taunt', properties:[{value:'duration',label:'Duration'},{value:'turns',label:'Turns remaining'}] },
    { value:'encore', label:'Encore', properties:[{value:'duration',label:'Duration'},{value:'turns',label:'Turns remaining'}] },
    { value:'confusion', label:'Confusion', properties:[{value:'duration',label:'Duration'},{value:'turns',label:'Turns remaining'}] },
    { value:'flinch', label:'Flinch' },
    { value:'protect', label:'Protect', properties:[{value:'streak',label:'Successive uses'}] },
    { value:'disable', label:'Disable', properties:[{value:'duration',label:'Duration'},{value:'move',label:'Disabled move'}] },
    { value:'torment', label:'Torment', properties:[{value:'duration',label:'Duration'}] },
    { value:'yawn', label:'Yawn', properties:[{value:'duration',label:'Duration'}] },
    { value:'ingrain', label:'Ingrain' },
    { value:'aqua-ring', label:'Aqua Ring' },
    { value:'focusenergy', label:'Focus Energy' },
    { value:'curse', label:'Curse' },
    { value:'perishsong', label:'Perish Song', properties:[{value:'duration',label:'Turns remaining'}] },
    { value:'magnetrise', label:'Magnet Rise', properties:[{value:'duration',label:'Duration'}] },
    { value:'telekinesis', label:'Telekinesis', properties:[{value:'duration',label:'Duration'}] },
    { value:'trapped', label:'Trapped' },
    { value:'bound', label:'Bound', properties:[{value:'duration',label:'Duration'},{value:'turns',label:'Turns remaining'}] },
    { value:'saltcure', label:'Salt Cure' },
    { value:'nightmare', label:'Nightmare' },
    { value:'aquaring', label:'Aqua Ring' },
    { value:'abilitysuppression', label:'Ability Suppression' },
    { value:'custom', label:'Custom volatile / effect' }
];
const VOLATILE_PROPERTY_OPTIONS = [
    {value:'exists',label:'Exists / is active'},
    {value:'layers',label:'Stacks / layers'},
    {value:'duration',label:'Duration'},
    {value:'turns',label:'Turns remaining'},
    {value:'counter',label:'Counter'},
    {value:'value',label:'Value'},
    {value:'custom',label:'Custom property'}
];
function volatilePropertyOptions(effectId) {
    const effect = VOLATILES.find(v => v.value === effectId);
    const specific = effect?.properties || [];
    const merged = [...specific];
    for (const option of VOLATILE_PROPERTY_OPTIONS) {
        if (!merged.some(x => x.value === option.value)) merged.push(option);
    }
    return merged;
}
const TERRAIN = [
    { value: 'Electric', label: 'Electric Terrain' }, { value: 'Grassy', label: 'Grassy Terrain' },
    { value: 'Misty', label: 'Misty Terrain' }, { value: 'Psychic', label: 'Psychic Terrain' }
];
const HAZARDS = [
    { value: 'toxicspikes', label: 'Toxic Spikes' }, { value: 'spikes', label: 'Spikes' },
    { value: 'stealthrock', label: 'Stealth Rock' }, { value: 'stickyweb', label: 'Sticky Web' }
];
const VALUE_REFS = [
    { value:'hp', label:'HP' }, { value:'maxhp', label:'Max HP' }, { value:'damage', label:'Damage Taken' },
    { value:'turn', label:'Turn Number' }, { value:'random', label:'Random Number' }, { value:'movePower', label:'Move Power' },
    { value:'statStage', label:'Stat Stage' }, { value:'status', label:'Status' }
];
const AMOUNT_BASES = [
    { value:'maxhp', label:'Max HP' },
    { value:'hp', label:'Current HP' },
    { value:'missinghp', label:'Missing HP' },
    { value:'damageTaken', label:'Damage Taken' }
];
const DAMAGE_AMOUNTS = [
    {value:'16',label:'1/16 max HP'},{value:'10',label:'1/10 max HP'},{value:'8',label:'1/8 max HP'},
    {value:'4',label:'1/4 max HP'},{value:'2',label:'1/2 max HP'},{value:'1',label:'Full max HP'}
];
function amountExpression(targetVar, params, ctx) {
    const pct = Number(params.percent);
    const n = Number.isFinite(pct) ? pct : 10;
    const basis = params.basis || 'maxhp';
    if (basis === 'hp') return `${targetVar}.hp * ${n} / 100`;
    if (basis === 'missinghp') return `(${targetVar}.maxhp - ${targetVar}.hp) * ${n} / 100`;
    if (basis === 'damageTaken') return `(damage || 0) * ${n} / 100`;
    return `${targetVar}.maxhp * ${n} / 100`;
}

// ==================== triggers (hat blocks) ====================
// sd()/es() return the shape codegen needs for that language: which
// callback/handler this is, what the in-scope variable names are, and any
// fixed pre/post lines the trigger itself requires.
import { notify, notifySync } from '../app/store.ts';
import { buildContainerRegistry, ensureBlockPosition } from './ability-board-model.ts';
import { closeDialog } from '../app/dialogs.tsx';
import { CONDITION_KIND, conditionEsId, conditionOptions, conditionSdId, conditionsForExport, isConditionKind, VANILLA_CONDITIONS, type ConditionKind } from '../features/custom-conditions.ts';

// the status, weather and terrain dropdowns list your own after the main-game
// ones, so they are asked for each time the board draws (resolveOptions).
// `options` is only the main-game list: this runs while the modules load,
// before the collection (state) is there to read.
const condParam = (key: string, kind: ConditionKind, def: string, extra: Array<{ value: string; label: string }> = []) =>
    ({ key, type: 'dynamic-select', dynamic: `condition:${kind}`, extra, options: [...VANILLA_CONDITIONS[kind].map(v => ({ value: v.id, label: v.name })), ...extra], default: def });

const TRIGGERS = {
    switchIn: {
        label: 'This Pokémon switches in', icon: 'log-in', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'setWeather', 'setTerrain', 'changeType', 'addVolatile', 'removeVolatile', 'setShield', 'showMessage'],
        sd: () => ({ header: 'onStart(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnSwitchIn', args: 'ability, battler', selfVar: 'battler', foeVar: 'foe', moveVar: null as any, preamble: 'foe = battler.pbDirectOpposing rescue nil', footer: null as any })
    },
    statModify: {
        label: 'Calculating one of this Pokémon\u2019s stats', icon: 'trending-up', kinds: ['ability', 'item', 'condition'],
        params: [{ key: 'stat', label: 'Stat', type: 'select', options: STATS.map(s => ({ value: s.id, label: s.label })), default: 'atk' }],
        allowed: ['multiplyStat', 'boostStat', 'healDamage', 'setStatus', 'showMessage'],
        sd: (ast) => ({ header: `onModify${cap(ast.triggerParams.stat || 'atk')}(value, pokemon, target, move) {`, footer: 'return value;\n\t\t}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: (ast) => ({ adder: 'Battle::AbilityEffects::StatCalcFromAbility', args: 'ability, battler, stat, stageMul, stageDiv, value', selfVar: 'battler', foeVar: 'nil', moveVar: null as any, preamble: `next value if stat != :${STAT_ESSENTIALS[ast.triggerParams.stat || 'atk']}`, footer: 'next value' })
    },
    damagingHit: {
        label: 'This Pokémon is hit by a damaging move', icon: 'sword', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'changeType', 'addVolatile', 'removeVolatile', 'setShield', 'showMessage'],
        sd: () => ({ header: 'onDamagingHit(damage, target, source, move) {', footer: '}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::AfterMoveUseFromTarget', args: 'ability, user, target, move, switchedBattlers, hpLost', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: '', footer: null as any })
    },
    residual: {
        label: 'The end of each turn', icon: 'clock', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setWeather', 'setTerrain', 'setStatus', 'cureStatus', 'changeType', 'addVolatile', 'removeVolatile', 'showMessage'],
        sd: () => ({ header: 'onResidual(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }),
        es: () => ({ adder: 'Battle::AbilityEffects::EndOfRoundEffect', args: 'ability, battler', selfVar: 'battler', foeVar: 'foe', moveVar: null as any, preamble: 'foe = battler.pbDirectOpposing rescue nil', footer: null as any })
    },
    moveImmunity: {
        label: 'This Pokémon is hit by a move of a chosen type', icon: 'shield', kinds: ['ability', 'item'],
        params: [{ key: 'type', label: 'Move Type', type: 'select', options: SELECTABLE_TYPES.map(t => ({ value: t, label: t })), default: 'Electric' }],
        allowed: ['boostStat', 'healDamage', 'setStatus', 'cureStatus', 'changeType', 'addVolatile', 'removeVolatile', 'showMessage'],
        sd: (ast) => ({ header: `onTryHit(target, source, move) {\n\t\t\tif (move.type !== '${ast.triggerParams.type || 'Electric'}') return;`, footer: 'return null;\n\t\t}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: '' }),
        es: (ast) => ({ adder: 'Battle::AbilityEffects::MoveImmunity', args: 'ability, user, target, move', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: `next false if move.type != :${(ast.triggerParams.type || 'ELECTRIC').toUpperCase()}`, footer: 'next true' })
    },
    switchOut: {
        label: 'This Pokémon switches out', icon: 'log-out', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['healDamage', 'cureStatus', 'boostStat', 'showMessage', 'restoreItem'],
        sd: () => ({ header: 'onSwitchOut(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnSwitchOut', args: 'ability, battler, endOfBattle', selfVar: 'battler', foeVar: 'nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    turnStart: {
        label: 'The start of each turn', icon: 'play', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'setWeather', 'setTerrain', 'addVolatile', 'removeVolatile', 'showMessage'],
        sd: () => ({ header: 'onBeforeTurn(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }),
        es: () => ({ adder: 'Battle::AbilityEffects::StartOfRoundEffect', args: 'ability, battler', selfVar: 'battler', foeVar: 'nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    beforeMove: {
        label: 'Just before this Pokémon moves', icon: 'chevrons-right', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'healDamage', 'setStatus', 'cureStatus', 'changeType', 'addVolatile', 'removeVolatile', 'showMessage'],
        sd: () => ({ header: 'onBeforeMove(pokemon, target, move) {', footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnStartUsingMove', args: 'ability, user, move, battle', selfVar: 'user', foeVar: 'nil', moveVar: 'move', preamble: '', footer: null as any })
    },
    afterMove: {
        label: 'Just after this Pokémon moves', icon: 'chevrons-left', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'addVolatile', 'removeVolatile', 'switchPokemon', 'showMessage'],
        sd: () => ({ header: 'onAfterMove(pokemon, target, move) {', footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnEndUsingMove', args: 'ability, user, targets, move, battle', selfVar: 'user', foeVar: 'nil', moveVar: 'move', preamble: '', footer: null as any })
    },
    onContact: {
        label: 'This Pokémon is hit by a contact move', icon: 'hand', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'addVolatile', 'showMessage'],
        sd: () => ({ header: 'onDamagingHit(damage, target, source, move) {\n\t\t\tif (!move.flags[\'contact\']) return;', footer: '}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::AfterMoveUseFromTarget', args: 'ability, user, target, move, switchedBattlers, hpLost', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: 'next if !move.contactMove?', footer: null as any })
    },
    onFaint: {
        label: 'This Pokémon faints', icon: 'skull', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['dealDamage', 'setWeather', 'setTerrain', 'boostStat', 'showMessage'],
        sd: () => ({ header: 'onFaint(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnBeingHit', args: 'ability, user, target, move, battle', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: 'next if !target.fainted?', footer: null as any })
    },
    onStatus: {
        label: 'This Pokémon is given a status', icon: 'alert-circle', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['cureStatus', 'boostStat', 'healDamage', 'showMessage'],
        sd: () => ({ header: 'onAfterSetStatus(status, target, source, effect) {', footer: '}', selfVar: 'target', foeVar: 'source', moveVar: null as any, preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnStatusInflicted', args: 'ability, battler, user, status', selfVar: 'battler', foeVar: 'user', moveVar: null as any, preamble: '', footer: null as any })
    },
    // ---- a custom status condition, weather or terrain (kind 'condition') ----
    // The handler names differ between a status (on the Pokémon) and weather or
    // a terrain (on the field), so each reads which one is being compiled
    // (compilingCondition, set by compileShowdownCondition).
    condStart: {
        label: 'It starts', icon: 'play', kinds: ['condition'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'cureStatus', 'setWeather', 'setTerrain', 'changeType', 'addVolatile', 'removeVolatile', 'showMessage', 'customCode'],
        sd: () => compilingCondition === 'status'
            ? { header: 'onStart(target, source, sourceEffect) {', footer: '}', selfVar: 'target', foeVar: 'source', moveVar: null as any, preamble: '' }
            : { header: 'onFieldStart(field, source, effect) {', footer: '}', selfVar: 'source', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = source?.side?.foe?.active?.[0];' },
        es: () => ({ adder: '# Woogidex condition: when it starts', args: 'battler', selfVar: 'battler', foeVar: 'nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    condEachTurn: {
        label: 'Each turn, for each Pokémon it affects', icon: 'clock', kinds: ['condition'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'changeType', 'addVolatile', 'removeVolatile', 'showMessage', 'customCode'],
        sd: () => compilingCondition === 'status'
            ? { header: 'onResidual(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }
            : compilingCondition === 'weather'
                ? { header: 'onWeather(target) {', footer: '}', selfVar: 'target', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = target.side.foe.active[0];' }
                : { header: 'onTerrain(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' },
        es: () => ({ adder: '# Woogidex condition: each turn', args: 'battler', selfVar: 'battler', foeVar: 'nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    condBeforeMove: {
        label: 'Just before an affected Pokémon moves', icon: 'chevrons-right', kinds: ['condition'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'cureStatus', 'addVolatile', 'removeVolatile', 'showMessage', 'customCode'],
        sd: () => compilingCondition === 'status'
            ? { header: 'onBeforeMove(pokemon, target, move) {', footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' }
            : { header: 'onAnyBeforeMove(pokemon, target, move) {', footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' },
        es: () => ({ adder: '# Woogidex condition: before a move', args: 'user, move', selfVar: 'user', foeVar: 'nil', moveVar: 'move', preamble: '', footer: null as any })
    },
    condMovePower: {
        label: 'Working out a move\u2019s power', icon: 'trending-up', kinds: ['condition'], params: [] as any[],
        allowed: ['multiplyMovePower', 'showMessage'],
        // weather changes damage in its own handler; a status and a terrain change the power
        sd: () => compilingCondition === 'weather'
            ? { header: 'onWeatherModifyDamage(damage, attacker, defender, move) {', footer: '}', selfVar: 'attacker', foeVar: 'defender', moveVar: 'move', preamble: '' }
            : { header: 'onBasePower(basePower, attacker, defender, move) {', footer: '}', selfVar: 'attacker', foeVar: 'defender', moveVar: 'move', preamble: '' },
        es: () => ({ adder: '# Woogidex condition: a move\'s power', args: 'user, target, move, mults', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any })
    },
    condEnd: {
        label: 'It ends', icon: 'square', kinds: ['condition'], params: [] as any[],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'setWeather', 'setTerrain', 'addVolatile', 'removeVolatile', 'showMessage', 'customCode'],
        sd: () => compilingCondition === 'status'
            ? { header: 'onEnd(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const foe = pokemon.side.foe.active[0];' }
            : { header: 'onFieldEnd() {', footer: '}', selfVar: 'pokemon', foeVar: 'foe', moveVar: null as any, preamble: 'const pokemon = this.effectState.source;\n\t\t\tconst foe = pokemon?.side?.foe?.active?.[0];' },
        es: () => ({ adder: '# Woogidex condition: when it ends', args: 'battler', selfVar: 'battler', foeVar: 'nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    moveUsed: {
        label: 'This move finishes being used', icon: 'zap', kinds: ['move'],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'setWeather', 'setTerrain', 'addVolatile', 'removeVolatile', 'switchPokemon', 'showMessage', 'customCode'],
        sd: () => ({ header: 'onAfterMove(source, target, move) {', footer: '}', selfVar: 'source', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::MoveEffects::AfterMoveUse', args: 'move, user, targets, battle', selfVar: 'user', foeVar: 'targets[0]', moveVar: 'move', preamble: '', footer: null as any })
    },
    moveHit: {
        label: 'This move connects', icon: 'target', kinds: ['move'],
        allowed: ['boostStat', 'dealDamage', 'healDamage', 'setStatus', 'cureStatus', 'addVolatile', 'removeVolatile', 'setHazard', 'showMessage', 'customCode'],
        sd: () => ({ header: 'onHit(target, source, move) {', footer: '}', selfVar: 'source', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::MoveEffects::OnHit', args: 'move, user, target, battle', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any })
    },
    accuracyModify: {
        label: 'Working out whether a move lands', icon: 'crosshair', kinds: ['ability', 'item'],
        params: [{ key: 'role', label: 'This Pokémon is', type: 'select', options: [
            { value: 'user', label: 'the one attacking' },
            { value: 'target', label: 'the one being aimed at' }
        ], default: 'user' }],
        allowed: ['multiplyAccuracy', 'showMessage'],
        sd: (ast) => (ast.triggerParams.role || 'user') === 'user'
            ? { header: 'onSourceModifyAccuracy(accuracy, target, source, move) {\n\t\t\tif (typeof accuracy !== \'number\') return accuracy;', footer: 'return accuracy;\n\t\t}', selfVar: 'source', foeVar: 'target', moveVar: 'move', preamble: '' }
            : { header: 'onModifyAccuracy(accuracy, target, source, move) {\n\t\t\tif (typeof accuracy !== \'number\') return accuracy;', footer: 'return accuracy;\n\t\t}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: '' },
        es: (ast) => (ast.triggerParams.role || 'user') === 'user'
            ? { adder: 'Battle::AbilityEffects::AccuracyCalcFromUser', args: 'ability, mods, user, target, move, type', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any }
            : { adder: 'Battle::AbilityEffects::AccuracyCalcFromTarget', args: 'ability, mods, user, target, move, type', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: '', footer: null as any }
    },
    statStageIgnore: {
        label: 'Counting stat stages in a damage roll', icon: 'eye-off', kinds: ['ability', 'item'],
        params: [
            { key: 'whose', label: 'Whose stages', type: 'select', options: [
                { value: 'foe', label: 'the other Pokémon\u2019s (Unaware)' },
                { value: 'self', label: 'this Pokémon\u2019s own' }
            ], default: 'foe' },
            { key: 'role', label: 'Which stages', type: 'select', options: [
                { value: 'any', label: 'all of them' },
                { value: 'offensive', label: 'attacking stats only' },
                { value: 'defensive', label: 'defending stats only' },
                { value: 'evasion', label: 'evasion only' }
            ], default: 'any' }
        ],
        allowed: ['ignoreStatStages', 'showMessage'],
        sd: (ast) => {
            const own = (ast.triggerParams.whose || 'foe') === 'self';
            return {
                // Showdown has no single "ignore stages" switch; Unaware is
                // written as onAnyModifyBoost, and this mirrors that shape
                header: `onAnyModifyBoost(boosts, pokemon) {\n\t\t\tconst holder = this.effectState.target;\n\t\t\tif (${own ? 'pokemon !== holder' : 'pokemon === holder'}) return;`,
                footer: '}', selfVar: 'holder', foeVar: 'pokemon', moveVar: null as any, preamble: ''
            };
        },
        es: (ast) => ({
            adder: 'Battle::AbilityEffects::DamageCalcFromTarget',
            args: 'ability, user, target, move, mults, baseDmg, type',
            selfVar: 'target', foeVar: 'user', moveVar: 'move',
            // Essentials hardcodes Unaware inside pbCalcDamage rather than
            // exposing a hook, so this is a starting point, not a drop-in
            preamble: '# NOTE: Essentials handles ignored stat stages inside pbCalcDamage.',
            footer: null as any
        })
    },
    // The -ate family: Pixilate, Aerilate, Refrigerate, Galvanize, Normalize.
    // All five are one hook -- rewrite a move's type as it is being used --
    // plus the 20% power bump that came with them in Gen 6.
    moveTypeChange: {
        label: 'This Pok\u00e9mon uses a move of a chosen type', icon: 'shuffle', kinds: ['ability', 'item'],
        params: [{ key: 'from', label: 'Move Type', type: 'select', options: [{ value: 'any', label: 'any type' }, ...TYPES], default: 'Normal' }],
        allowed: ['setMoveType', 'multiplyMovePower', 'setMovePower', 'multiplyDamage', 'showMessage'],
        sd: (ast) => {
            const from = ast.triggerParams.from || 'Normal';
            const guard = from === 'any' ? '' : `\n\t\t\tif (move.type !== '${from}') return;`;
            return { header: `onModifyType(move, pokemon, target) {${guard}`, footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' };
        },
        es: (ast) => {
            const from = ast.triggerParams.from || 'Normal';
            return {
                adder: 'Battle::AbilityEffects::ModifyMoveBaseType', args: 'ability, user, move, type',
                selfVar: 'user', foeVar: 'nil', moveVar: 'move',
                // setMoveType writes `newType` rather than answering with
                // `next :TYPE` -- Ruby's next returns there and then, so
                // answering mid-body made every block after it unreachable.
                preamble: (from === 'any' ? '' : `next type if type != :${from.toUpperCase()}
    `) + 'newType = type',
                footer: 'next newType'
            };
        }
    },
    // Storm Drain, Lightning Rod, Sap Sipper, Motor Drive: a move of the named
    // type is pulled onto this Pok\u00e9mon and absorbed instead of landing.
    // A singles battle has no ally to pull it away from, so the sim runs the
    // absorbing half; the exported code carries the redirection with it.
    // The unopinionated version of moveImmunity/drawIn: the hook itself, with
    // no type baked in and nothing decided. Pair it with the `if` blocks and
    // the move-property checks to say which moves it should care about, and
    // with "absorb"/"draw in" to say what happens. Storm Drain built by hand
    // is: this event -> if move property type is Water -> raise Sp. Atk, absorb.
    moveIncoming: {
        label: 'A move is about to hit this Pok\u00e9mon', icon: 'shield-alert', kinds: ['ability', 'item'], params: [] as any[],
        allowed: ['absorbMove', 'redirectMove', 'boostStat', 'healDamage', 'dealDamage', 'setStatus',
                  'cureStatus', 'changeType', 'addVolatile', 'removeVolatile', 'setShield', 'showMessage'],
        sd: () => ({
            header: 'onTryHit(target, source, move) {',
            // no trailing `return null` -- whether the move is absorbed is the
            // body's decision here, which is the whole point of this event
            footer: '}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: ''
        }),
        es: () => ({
            adder: 'Battle::AbilityEffects::MoveImmunity', args: 'ability, user, target, move',
            selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: '', footer: 'next false'
        })
    },
    drawIn: {
        label: 'A move of a chosen type is drawn in by this Pok\u00e9mon', icon: 'magnet', kinds: ['ability'],
        params: [{ key: 'type', label: 'Move Type', type: 'select', options: TYPES, default: 'Water' }],
        allowed: ['boostStat', 'healDamage', 'cureStatus', 'addVolatile', 'removeVolatile', 'showMessage'],
        sd: (ast) => {
            const type = ast.triggerParams.type || 'Water';
            return {
                header: `onTryHit(target, source, move) {\n\t\t\tif (target === source || move.type !== '${type}') return;`,
                // The absorb and the redirect are one ability but two Showdown
                // hooks, so the second is emitted from the footer.
                footer: `return null;\n\t\t},\n\n\t\tonAnyRedirectTarget(target, source, source2, move) {\n\t\t\tif (move.type !== '${type}') return;\n\t\t\tconst holder = this.effectState.target;\n\t\t\tif (holder !== source && this.validTarget(holder, source, move.target)) return holder;\n\t\t}`,
                selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: ''
            };
        },
        es: (ast) => ({
            adder: 'Battle::AbilityEffects::MoveImmunity', args: 'ability, user, target, move',
            selfVar: 'target', foeVar: 'user', moveVar: 'move',
            // Essentials picks its target before abilities are consulted, so
            // the redirection half has no hook to bind to. The absorb ports.
            preamble: `next false if move.type != :${(ast.triggerParams.type || 'WATER').toUpperCase()}\n    # NOTE: Essentials has no redirection hook; this absorbs but does not pull.`,
            footer: 'next true'
        })
    },
    damageModify: {
        label: 'Calculating a move\u2019s damage', icon: 'percent', kinds: ['ability', 'item', 'move'],
        params: [{ key: 'direction', label: 'Direction', type: 'select', options: [{ value: 'dealing', label: 'This Pokémon is attacking' }, { value: 'receiving', label: 'This Pokémon is defending' }], default: 'dealing' }],
        allowed: ['multiplyDamage', 'dealDamage', 'boostStat', 'showMessage'],
        sd: (ast) => (ast.triggerParams.direction || 'dealing') === 'dealing'
            // Showdown asks a holder that attacks through onModifyDamage, and one that defends through onSourceModifyDamage
            ? { header: 'onModifyDamage(damage, source, target, move) {', footer: 'return damage;\n\t\t}', selfVar: 'source', foeVar: 'target', moveVar: 'move', preamble: '' }
            : { header: 'onSourceModifyDamage(damage, source, target, move) {', footer: 'return damage;\n\t\t}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: '' },
        es: (ast) => (ast.triggerParams.direction || 'dealing') === 'dealing'
            ? { adder: 'Battle::AbilityEffects::DamageCalcFromUser', args: 'ability, user, target, move, mults, power, type', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any }
            : { adder: 'Battle::AbilityEffects::DamageCalcFromTarget', args: 'ability, user, target, move, mults, baseDmg, type', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: '', footer: null as any }
    }
};

// Older saved abilities (and the runtime's own trigger table) use a handful of
// alternative keys for the same events. They are kept as aliases so nothing
// already built is silently dropped by normalizeAbilityBlocks(); they simply do
// not appear in the palette, which offers the canonical name instead.
const TRIGGER_ALIASES = {
    battleStart: 'switchIn',
    switchInOut: 'switchIn',
    turnStartEnd: 'residual',
    onMove: 'afterMove',
    onDamage: 'damagingHit',
    onDamagingHit: 'damagingHit',
    onCriticalHit: 'damagingHit'
};
for (const [alias, target] of Object.entries<any>(TRIGGER_ALIASES)) {
    if (!TRIGGERS[alias] && TRIGGERS[target]) TRIGGERS[alias] = { ...TRIGGERS[target], alias: target };
}

// ==================== conditions (for "if" blocks) ====================
const CONDITIONS = {
    hpBelow: {
        label: 'health is below __%', params: [{ key: 'value', type: 'number', default: 50, min: 1, max: 99 }],
        sd: (c, p) => `${c.selfVar}.hp <= ${c.selfVar}.maxhp * ${(p.value / 100).toFixed(2)}`,
        es: (c, p) => `${c.selfVar}.hp <= (${c.selfVar}.totalhp * ${p.value} / 100.0)`
    },
    hpAbove: {
        label: 'health is above __%', params: [{ key: 'value', type: 'number', default: 50, min: 1, max: 99 }],
        sd: (c, p) => `${c.selfVar}.hp > ${c.selfVar}.maxhp * ${(p.value / 100).toFixed(2)}`,
        es: (c, p) => `${c.selfVar}.hp > (${c.selfVar}.totalhp * ${p.value} / 100.0)`
    },
    hasStatus: {
        label: 'status is __', params: [condParam('status', 'status', 'brn', [{ value: 'none', label: 'No status' }])],
        sd: (c, p) => p.status === 'none' ? `!${c.selfVar}.status` : `${c.selfVar}.status === '${conditionSdId('status', p.status)}'`,
        es: (c, p) => `${c.selfVar}.status == :${p.status === 'none' ? 'NONE' : conditionEsId('status', p.status)}`
    },
    weatherIs: {
        label: 'the environment is __', params: [condParam('weather', 'weather', 'Sun')],
        sd: (c, p) => `this.field.isWeather('${conditionSdId('weather', p.weather)}')`,
        es: (c, p) => `$field.weather == :${conditionEsId('weather', p.weather)}`
    },
    terrainIs: {
        label: 'the terrain is __', params: [condParam('terrain', 'terrain', 'Electric')],
        sd: (c, p) => `this.field.isTerrain('${conditionSdId('terrain', p.terrain || 'Electric')}')`,
        es: (c, p) => `$field.terrain == :${conditionEsId('terrain', p.terrain || 'Electric')}`
    },
    moveTypeIs: {
        label: 'move type is __', params: [{ key: 'type', type: 'select', options: SELECTABLE_TYPES.map(t => ({ value: t, label: t })), default: 'Fire' }],
        sd: (c, p) => `${c.moveVar || 'move'}.type === '${p.type}'`,
        es: (c, p) => `${c.moveVar || 'move'}.type == :${p.type.toUpperCase()}`
    },
    moveCategoryIs: {
        label: 'move category is __', params: [{ key: 'category', type: 'select', options: [{ value: 'Physical', label: 'Physical' }, { value: 'Special', label: 'Special' }, { value: 'Status', label: 'Status' }], default: 'Physical' }],
        sd: (c, p) => `${c.moveVar || 'move'}.category === '${p.category}'`,
        es: (c, p) => p.category === 'Physical' ? `${c.moveVar || 'move'}.physicalMove?` : p.category === 'Special' ? `${c.moveVar || 'move'}.specialMove?` : `${c.moveVar || 'move'}.statusMove?`
    },
    moveMakesContact: {
        label: 'move has the contact flag', params: [] as any[],
        sd: (c) => `${c.moveVar || 'move'}.flags['contact']`,
        es: (c) => `${c.moveVar || 'move'}.contactMove?`
    },
    selfIsType: {
        label: 'type is __', params: [{ key: 'type', type: 'select', options: SELECTABLE_TYPES.map(t => ({ value: t, label: t })), default: 'Fire' }],
        sd: (c, p) => `${c.selfVar}.hasType('${p.type}')`,
        es: (c, p) => `${c.selfVar}.pbHasType?(:${p.type.toUpperCase()})`
    },
    randomChance: {
        label: 'random chance is __%', params: [{ key: 'value', type: 'number', default: 50, min: 1, max: 100 }],
        sd: (c, p) => `this.randomChance(${p.value}, 100)`,
        es: (c, p) => `rand(100) < ${p.value}`
    },
    turnAtLeast: {
        label: 'turn is at least __', params: [{ key: 'value', type: 'number', default: 1, min: 0, max: 999 }],
        sd: (c, p) => `this.turn >= ${p.value}`,
        es: (c, p) => `$battle.turnCount >= ${p.value}`
    },
    statStageAtLeast: {
        label: 'stat stage of __ is at least __', params: [
            { key: 'stat', type: 'select', options: BOOST_STATS.map(s => ({ value: s.id, label: s.label })), default: 'atk' },
            { key: 'value', type: 'number', default: 1, min: -6, max: 6 }
        ],
        sd: (c, p) => `${c.selfVar}.boosts.${p.stat} >= ${p.value}`,
        es: (c, p) => `${c.selfVar}.statStages[:${STAT_ESSENTIALS[p.stat] || 'ATTACK'}] >= ${p.value}`
    },
    targetHasStatus: {
        label: 'target status is __', params: [condParam('status', 'status', 'brn', [{ value: 'none', label: 'No status' }])],
        sd: (c, p) => p.status === 'none' ? `!${c.foeVar}.status` : `${c.foeVar}.status === '${conditionSdId('status', p.status)}'`,
        es: (c, p) => `${c.foeVar}.status == :${p.status === 'none' ? 'NONE' : conditionEsId('status', p.status)}`
    },
    movePowerAtLeast: {
        label: 'move power is at least __', params: [{ key: 'value', type: 'number', default: 60, min: 0, max: 1000 }],
        sd: (c, p) => `${c.moveVar || 'move'}.basePower >= ${p.value}`,
        es: (c, p) => `${c.moveVar || 'move'}.power >= ${p.value}`
    },
    movePowerAtMost: {
        label: 'move power is at most __', params: [{ key: 'value', type: 'number', default: 60, min: 0, max: 1000 }],
        sd: (c, p) => `${c.moveVar || 'move'}.basePower <= ${p.value}`,
        es: (c, p) => `${c.moveVar || 'move'}.power <= ${p.value}`
    },
    movePriorityIs: {
        label: 'move priority is __', params: [{ key: 'value', type: 'number', default: 0, min: -7, max: 7 }],
        sd: (c, p) => `${c.moveVar || 'move'}.priority === ${Number(p.value) || 0}`,
        es: (c, p) => `${c.moveVar || 'move'}.priority == ${Number(p.value) || 0}`
    },
    movePriorityAtLeast: {
        label: 'move priority is at least __', params: [{ key: 'value', type: 'number', default: 1, min: -7, max: 7 }],
        sd: (c, p) => `${c.moveVar || 'move'}.priority >= ${Number(p.value) || 0}`,
        es: (c, p) => `${c.moveVar || 'move'}.priority >= ${Number(p.value) || 0}`
    },
    moveAccuracyAtLeast: {
        label: 'move accuracy is at least __%', params: [{ key: 'value', type: 'number', default: 90, min: 1, max: 100 }],
        sd: (c, p) => `typeof ${c.moveVar || 'move'}.accuracy === 'number' && ${c.moveVar || 'move'}.accuracy >= ${Number(p.value) || 0}`,
        es: (c, p) => `${c.moveVar || 'move'}.accuracy && ${c.moveVar || 'move'}.accuracy >= ${Number(p.value) || 0}`
    },
    moveHasRecoil: {
        label: 'move has recoil', params: [] as any[],
        sd: c => `!!${c.moveVar || 'move'}.recoil`,
        es: c => `(${c.moveVar || 'move'}.recoil && ${c.moveVar || 'move'}.recoil > 0)`
    },
    moveHasDrain: {
        label: 'move has drain/healing', params: [] as any[],
        sd: c => `!!${c.moveVar || 'move'}.drain`,
        es: c => `(${c.moveVar || 'move'}.drain && ${c.moveVar || 'move'}.drain > 0)`
    },
    moveHasSecondary: {
        label: 'move has a secondary effect', params: [] as any[],
        sd: c => `Array.isArray(${c.moveVar || 'move'}.secondaries) && ${c.moveVar || 'move'}.secondaries.length > 0`,
        es: c => `!!${c.moveVar || 'move'}.additionalEffect`
    },
    moveCritRatioAtLeast: {
        label: 'move critical-hit ratio is at least __', params: [{ key: 'value', type: 'number', default: 1, min: 0, max: 5 }],
        sd: (c, p) => `${c.moveVar || 'move'}.critRatio >= ${Number(p.value) || 0}`,
        es: c => `${c.moveVar || 'move'}.highCriticalRate?`
    },
    moveTargetIs: {
        label: 'move target is __', params: [{ key: 'target', type: 'text', default: 'normal' }],
        sd: (c, p) => `${c.moveVar || 'move'}.target === '${String(p.target || 'normal').replace(/'/g, "\\'")}'`,
        es: (c, p) => `${c.moveVar || 'move'}.target == :${String(p.target || 'normal').toUpperCase().replace(/[^A-Z0-9_]/g, '_')}`
    },
    moveNameIs: {
        label: 'move name/id is __', params: [{ key: 'value', type: 'text', default: 'tackle' }],
        sd: (c, p) => {
            const value = String(p.value || 'tackle').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
            return `${c.moveVar || 'move'}.id === '${value}'`;
        },
        es: (c, p) => {
            const value = String(p.value || 'tackle').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
            return `${c.moveVar || 'move'}.id == :${value}`;
        }
    },
    stockpileStacksAtLeast: {
        label: 'stockpile stacks are at least __ on __', params: [
            { key: 'value', type: 'number', default: 1, min: 0, max: 3 },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `(${t}.volatiles['stockpile']?.layers || 0) >= ${Number(p.value) || 0}`;
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `(${t}.effects[PBEffects::Stockpile] || 0) >= ${Number(p.value) || 0}`;
        }
    },
    stockpileStacksExactly: {
        label: 'stockpile stacks are exactly __ on __', params: [
            { key: 'value', type: 'number', default: 1, min: 0, max: 3 },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `(${t}.volatiles['stockpile']?.layers || 0) === ${Number(p.value) || 0}`;
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `(${t}.effects[PBEffects::Stockpile] || 0) == ${Number(p.value) || 0}`;
        }
    },
    hasVolatile: {
        label: '__ has volatile effect __', params: [
            { key: 'volatile', type: 'select', options: VOLATILES, default: 'stockpile' },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            const v = String(p.volatile || 'stockpile').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
            return `!!${t}.volatiles['${v}']`;
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            const v = String(p.volatile || 'stockpile').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
            return `!!${t}.effects[PBEffects::${v}]`;
        }
    }

};

// ==================== generalized battle-effect / move inspection ====================
// These blocks deliberately accept a custom property/effect id so the editor is
// not tied to a short hard-coded list. The generated code follows the native
// Showdown / Essentials object models as far as this starter-code generator can.
const MOVE_PROPERTY_OPTIONS = [
    {value:'id',label:'Move ID / name'},
    {value:'type',label:'Type'},
    {value:'category',label:'Category'},
    {value:'basePower',label:'Base Power'},
    {value:'accuracy',label:'Accuracy'},
    {value:'priority',label:'Priority'},
    {value:'target',label:'Target'},
    {value:'critRatio',label:'Critical-hit ratio'},
    {value:'flags.contact',label:'Contact flag'},
    {value:'flags.sound',label:'Sound flag'},
    {value:'flags.bite',label:'Bite flag'},
    {value:'flags.punch',label:'Punch flag'},
    {value:'flags.pulse',label:'Pulse flag'},
    {value:'flags.bullet',label:'Bullet flag'},
    {value:'flags.powder',label:'Powder flag'},
    {value:'flags.recharge',label:'Recharge flag'},
    {value:'flags.wind',label:'Wind flag'},
    {value:'flags.heal',label:'Heal flag'},
    {value:'flags.protect',label:'Protect flag'},
    {value:'flags.reflectable',label:'Reflectable flag'},
    {value:'flags.defrost',label:'Defrost flag'},
    {value:'flags.dance',label:'Dance flag'}
];
const BATTLE_EFFECT_PROPERTIES = VOLATILE_PROPERTY_OPTIONS;
const BATTLE_EFFECT_OPS = [
    {value:'==',label:'='},{value:'!=',label:'!='},{value:'>',label:'>'},
    {value:'<',label:'<'},{value:'>=',label:'>='},{value:'<=',label:'<='}
];
const BATTLE_EFFECT_TARGETS = TARGETS;
// The sdHandler templates below need real tabs and newlines in their output;
// this keeps those escapes out of the template literals themselves.
function tokNL(text) {
    return text.replace(/@NL@/g, '\n').replace(/@T3@/g, '\t\t\t').replace(/@T2@/g, '\t\t');
}

function safeEffectId(value) {
    return String(value || 'customEffect').trim().replace(/[^A-Za-z0-9_:-]/g, '');
}
function safeProperty(value) {
    return String(value || 'value').trim().replace(/[^A-Za-z0-9_$]/g, '');
}
function movePropertyExpression(c, p, lang) {
    const m = c.moveVar || 'move';
    const prop = String(p.property || 'basePower');
    if (lang === 'sd') {
        if (prop.startsWith('flags.')) return `${m}.flags?.['${prop.slice(6)}']`;
        if (prop === 'id') return `${m}.id`;
        return `${m}.${prop}`;
    }
    if (prop.startsWith('flags.')) return `${m}.flags[${JSON.stringify(prop.slice(6)).toUpperCase()}]`;
    if (prop === 'id') return `${m}.id`;
    return `${m}.${prop}`;
}
function battleEffectExpression(c, p, lang) {
    const t = p.target === 'foe' ? c.foeVar : c.selfVar;
    const id = safeEffectId(p.effect);
    const prop = p.property === 'custom' ? safeProperty(p.customProperty) : (p.property || 'exists');
    if (lang === 'sd') {
        const base = `${t}.volatiles?.['${id}']`;
        return prop === 'exists' ? `!!${base}` : `${base}?.${prop}`;
    }
    const base = `${t}.effects[:${id.toUpperCase()}]`;
    return prop === 'exists' ? `!!${base}` : `${base}&.${prop}`;
}

// Anything about a Pokemon worth comparing a number against. The point of
// this list is that one block covers what would otherwise be twenty.
const POKEMON_PROPERTY_OPTIONS = [
    {value:'hp',label:'Current HP'},
    {value:'maxhp',label:'Max HP'},
    {value:'hpPercent',label:'HP (% of max)'},
    {value:'level',label:'Level'},
    {value:'weight',label:'Weight (kg)'},
    {value:'atk',label:'Attack (actual value)'},
    {value:'def',label:'Defense (actual value)'},
    {value:'spa',label:'Sp. Atk (actual value)'},
    {value:'spd',label:'Sp. Def (actual value)'},
    {value:'spe',label:'Speed (actual value)'},
    {value:'boost.atk',label:'Attack stage'},
    {value:'boost.def',label:'Defense stage'},
    {value:'boost.spa',label:'Sp. Atk stage'},
    {value:'boost.spd',label:'Sp. Def stage'},
    {value:'boost.spe',label:'Speed stage'},
    {value:'boost.accuracy',label:'Accuracy stage'},
    {value:'boost.evasion',label:'Evasion stage'},
    {value:'positiveBoosts',label:'Number of raised stats'},
    {value:'negativeBoosts',label:'Number of lowered stats'},
    {value:'movesMade',label:'Moves made since switching in'}
];

function pokemonPropertyExpression(c, p, lang) {
    const t = p.target === 'foe' ? c.foeVar : c.selfVar;
    const prop = String(p.property || 'hp');
    if (lang === 'sd') {
        if (prop.startsWith('boost.')) return `(${t}.boosts?.${prop.slice(6)} || 0)`;
        if (prop === 'hpPercent') return `(${t}.hp * 100 / ${t}.maxhp)`;
        if (prop === 'positiveBoosts') return `Object.values(${t}.boosts || {}).filter(v => v > 0).length`;
        if (prop === 'negativeBoosts') return `Object.values(${t}.boosts || {}).filter(v => v < 0).length`;
        if (prop === 'movesMade') return `(${t}.activeMoveActions || 0)`;
        if (['atk','def','spa','spd','spe'].includes(prop)) return `${t}.getStat('${prop}')`;
        if (prop === 'weight') return `${t}.getWeight()`;
        return `${t}.${prop}`;
    }
    const ES_STAT = { atk:'ATTACK', def:'DEFENSE', spa:'SPECIAL_ATTACK', spd:'SPECIAL_DEFENSE', spe:'SPEED',
                      accuracy:'ACCURACY', evasion:'EVASION' };
    if (prop.startsWith('boost.')) return `(${t}.stages[:${ES_STAT[prop.slice(6)] || 'ATTACK'}] || 0)`;
    if (prop === 'hpPercent') return `(${t}.hp * 100.0 / ${t}.totalhp)`;
    if (prop === 'positiveBoosts') return `${t}.stages.values.count { |v| v > 0 }`;
    if (prop === 'negativeBoosts') return `${t}.stages.values.count { |v| v < 0 }`;
    if (prop === 'movesMade') return `${t}.turnCount`;
    if (['atk','def','spa','spd','spe'].includes(prop)) return `${t}.${prop}`;
    if (prop === 'weight') return `${t}.pbWeight`;
    if (prop === 'maxhp') return `${t}.totalhp`;
    return `${t}.${prop}`;
}

Object.assign(CONDITIONS, {
    // ---- blanket checks ----
    // These exist so a new idea does not need a new block. One comparison
    // block over a list of properties covers what the hpBelow/statStageAtLeast
    // family covers one case at a time.
    alwaysTrue: {
        label: 'always', params: [] as any[],
        sd: () => 'true', es: () => 'true'
    },
    pokemonPropertyCompare: {
        label: '__ __ __ __', params: [
            {key:'target',type:'select',options:TARGETS,default:'self'},
            {key:'property',type:'select',options:POKEMON_PROPERTY_OPTIONS,default:'hpPercent'},
            {key:'op',type:'select',options:BATTLE_EFFECT_OPS,default:'<='},
            {key:'value',type:'number',default:50}
        ],
        sd: (c,p) => `(${pokemonPropertyExpression(c,p,'sd')}) ${p.op || '<='} (${Number(p.value) || 0})`,
        es: (c,p) => `(${pokemonPropertyExpression(c,p,'es')}) ${p.op || '<='} (${Number(p.value) || 0})`
    },
    isFasterThan: {
        label: '__ is faster than __', params: [
            {key:'target',type:'select',options:TARGETS,default:'self'},
            {key:'other',type:'select',options:TARGETS,default:'foe'}
        ],
        sd: (c,p) => {
            const a = p.target === 'foe' ? c.foeVar : c.selfVar;
            const b = p.other === 'foe' ? c.foeVar : c.selfVar;
            return `(${a}.getStat('spe') > ${b}.getStat('spe'))`;
        },
        es: (c,p) => {
            const a = p.target === 'foe' ? c.foeVar : c.selfVar;
            const b = p.other === 'foe' ? c.foeVar : c.selfVar;
            return `(${a}.spe > ${b}.spe)`;
        }
    },
    isType: {
        label: '__ is __ type', params: [
            {key:'target',type:'select',options:TARGETS,default:'self'},
            {key:'type',type:'select',options:TYPES,default:'Water'}
        ],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `${t}.hasType('${p.type || 'Water'}')`;
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `${t}.pbHasType?(:${String(p.type || 'Water').toUpperCase()})`;
        }
    },
    hasAbility: {
        label: '__ has ability __', params: [
            {key:'target',type:'select',options:TARGETS,default:'foe'},
            {key:'ability',type:'text',default:'Levitate'}
        ],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `${t}.hasAbility('${toShowdownAbilityId(p.ability || '')}')`;
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return `${t}.hasActiveAbility?(:${String(p.ability || '').toUpperCase().replace(/[^A-Z0-9]/g, '')})`;
        }
    },
    hasItem: {
        label: '__ is holding __', params: [
            {key:'target',type:'select',options:TARGETS,default:'self'},
            {key:'item',type:'text',default:'Leftovers'}
        ],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            const item = String(p.item || '').trim();
            return item ? `${t}.hasItem('${toShowdownAbilityId(item)}')` : `!!${t}.item`;
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            const item = String(p.item || '').trim();
            return item ? `${t}.hasActiveItem?(:${item.toUpperCase().replace(/[^A-Z0-9]/g, '')})` : `${t}.item`;
        }
    },
    movePropertyCompare: {
        label: 'move property __ __ __',
        params: [
            {key:'property',type:'select',options:MOVE_PROPERTY_OPTIONS,default:'basePower'},
            {key:'op',type:'select',options:BATTLE_EFFECT_OPS,default:'>='},
            {key:'value',type:'text',default:'60'}
        ],
        sd: (c,p) => `(${movePropertyExpression(c,p,'sd')}) ${p.op || '>='} (${p.value || '0'})`,
        es: (c,p) => `(${movePropertyExpression(c,p,'es')}) ${p.op || '>='} (${p.value || '0'})`
    },
    movePropertyIs: {
        label: 'move property __ is __',
        params: [
            {key:'property',type:'select',options:MOVE_PROPERTY_OPTIONS,default:'type'},
            {key:'value',type:'text',default:'Fire'}
        ],
        sd: (c,p) => `(${movePropertyExpression(c,p,'sd')}) === ${JSON.stringify(p.value || '')}`,
        es: (c,p) => `(${movePropertyExpression(c,p,'es')}) == :${String(p.value || '').toUpperCase()}`
    },
    battleEffectCompare: {
        label: '__ has volatile/effect __ property __ __ __',
        params: [
            {key:'target',type:'select',options:BATTLE_EFFECT_TARGETS,default:'self'},
            {key:'effect',type:'select',options:VOLATILES,default:'stockpile'},
            {key:'property',type:'dynamic-select',options:BATTLE_EFFECT_PROPERTIES,default:'exists',dynamic:'volatile-property'},
            {key:'customProperty',type:'text',default:'layers'},
            {key:'op',type:'select',options:BATTLE_EFFECT_OPS,default:'>='},
            {key:'value',type:'text',default:'1'}
        ],
        sd: (c,p) => `(${battleEffectExpression(c,p,'sd')}) ${p.op || '>='} (${p.value || 'true'})`,
        es: (c,p) => `(${battleEffectExpression(c,p,'es')}) ${p.op || '>='} (${p.value || 'true'})`
    },
    battleEffectActive: {
        label: '__ has volatile/effect __',
        params: [
            {key:'target',type:'select',options:BATTLE_EFFECT_TARGETS,default:'self'},
            {key:'effect',type:'select',options:VOLATILES,default:'stockpile'}
        ],
        sd: (c,p) => battleEffectExpression(c,{...p,property:'exists'},'sd'),
        es: (c,p) => battleEffectExpression(c,{...p,property:'exists'},'es')
    },
    battleEffectStacksAtLeast: {
        label: '__ has at least __ stack(s) of volatile/effect __',
        params: [
            {key:'target',type:'select',options:BATTLE_EFFECT_TARGETS,default:'self'},
            {key:'effect',type:'select',options:VOLATILES,default:'stockpile'},
            {key:'value',type:'number',default:1,min:0,max:99}
        ],
        sd: (c,p) => `(((${battleEffectExpression(c,{...p,property:'layers'},'sd')}) || 0) >= ${Number(p.value)||0})`,
        es: (c,p) => `(((${battleEffectExpression(c,{...p,property:'layers'},'es')}) || 0) >= ${Number(p.value)||0})`
    }
});

// ==================== actions ====================
const ACTIONS = {
    boostStat: {
        label: 'Change __ by __ stage(s) on __', params: [
            { key: 'stat', type: 'select', options: BOOST_STATS.map(s => ({ value: s.id, label: s.label })), default: 'atk' },
            { key: 'stages', type: 'number', default: 1, min: -6, max: 6 },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`this.boost({ ${p.stat}: ${p.stages} }, ${t});`]; },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar; const st = STAT_ESSENTIALS[p.stat] || 'ATTACK'; const up = Number(p.stages) >= 0;
            return [`if ${t} && ${t}.statStages[:${st}] ${up ? '<' : '>'} ${up ? 6 : -6}`,
                `  ${t}.statStages[:${st}] = [${t}.statStages[:${st}] + (${p.stages}), ${up ? 6 : -6}].${up ? 'min' : 'max'}`,
                `  battle.pbCommonAnimation("${up ? 'StatUp' : 'StatDown'}", ${t})`, 'end'];
        }
    },
    // boostStat above changes a STAGE (-6..+6); these two change the
    // underlying stat NUMBER itself, as Power Trick/Guard Split do
    setStatValue: {
        label: 'Set stat __ on __ to __', params: [
            { key: 'stat', type: 'select', options: STATS.map(s => ({ value: s.id, label: s.label })), default: 'atk' },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' },
            { key: 'value', type: 'number', default: 100, min: 1 }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.storedStats.${p.stat || 'atk'} = Math.max(1, ${Number(p.value) || 1});`];
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar; const st = STAT_ESSENTIALS[p.stat] || 'ATTACK';
            return [`${t}.stats[:${st}] = [${Number(p.value) || 1}, 1].max if ${t}`];
        }
    },
    changeStatValue: {
        label: 'Change stat __ on __ by __', params: [
            { key: 'stat', type: 'select', options: STATS.map(s => ({ value: s.id, label: s.label })), default: 'atk' },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' },
            { key: 'mode', type: 'select', options: [{ value: 'percent', label: '% of its current value' }, { value: 'flat', label: 'flat points' }], default: 'percent' },
            { key: 'value', type: 'number', default: 50, step: 1 }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar; const st = p.stat || 'atk'; const v = Number(p.value) || 0;
            const expr = p.mode === 'flat'
                ? `${t}.storedStats.${st} + (${v})`
                : `Math.floor(${t}.storedStats.${st} * (1 + (${v}) / 100))`;
            return [`${t}.storedStats.${st} = Math.max(1, ${expr});`];
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar; const st = STAT_ESSENTIALS[p.stat] || 'ATTACK'; const v = Number(p.value) || 0;
            const expr = p.mode === 'flat'
                ? `${t}.stats[:${st}] + (${v})`
                : `(${t}.stats[:${st}] * (1 + (${v}) / 100.0)).floor`;
            return [`${t}.stats[:${st}] = [${expr}, 1].max if ${t}`];
        }
    },
    dealDamage: {
        label: 'Change health by __% of __ on __', params: [
            { key: 'percent', type: 'number', default: 10, min: 0, max: 1000, step: 1 },
            { key: 'basis', type: 'select', options: AMOUNT_BASES, default: 'maxhp' },
            { key: 'target', type: 'select', options: TARGETS, default: 'foe' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`this.damage(${amountExpression(t,p,c)}, ${t}, ${c.selfVar});`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`if ${t}`, `  battle.pbReduceHP(${t}, ${amountExpression(t,p,c)})`, `  battle.pbDisplay(_INTL("{1} was hurt!", ${t}.name))`, 'end']; }
    },
    healDamage: {
        label: 'Restore health by __% of __ on __', params: [
            { key: 'percent', type: 'number', default: 25, min: 0, max: 1000, step: 1 },
            { key: 'basis', type: 'select', options: AMOUNT_BASES, default: 'maxhp' },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`this.heal(${amountExpression(t,p,c)}, ${t});`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.pbRecoverHP(${amountExpression(t,p,c)}) if ${t}`]; }
    },
    setStatus: {
        label: 'Set status on __ to __', params: [
            condParam('status', 'status', 'brn'),
            { key: 'target', type: 'select', options: TARGETS, default: 'foe' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.trySetStatus('${conditionSdId('status', p.status)}', ${c.selfVar});`]; },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`if ${t} && ${t}.status == :NONE`, `  ${t}.status = :${conditionEsId('status', p.status)}`, `  ${t}.statusCount = 0`, `  battle.scene.pbRefreshOne(${t}.index) rescue nil`, 'end'];
        }
    },
    cureStatus: {
        label: 'Clear status on __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.cureStatus();`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.status = :NONE`, `${t}.statusCount = 0`]; }
    },
    setWeather: {
        label: 'Set the environment to __', params: [condParam('weather', 'weather', 'Sun')],
        sd: (c, p) => [`this.field.setWeather('${conditionSdId('weather', p.weather)}');`],
        es: (c, p) => [`battle.pbStartWeather(${c.selfVar}.index, :${conditionEsId('weather', p.weather)}, false, false)`]
    },
    multiplyStat: {
        label: 'Change the current value by factor __', params: [{ key: 'factor', type: 'number', step: 0.1, default: 2 }],
        sd: (c, p) => [`value = Math.floor(value * ${p.factor});`],
        es: (c, p) => [`value = (value * ${p.factor}).floor`]
    },
    multiplyAccuracy: {
        label: 'Change the move\u2019s accuracy by factor __', params: [{ key: 'factor', type: 'number', step: 0.1, default: 1.3 }],
        sd: (c, p) => [`accuracy = Math.floor(accuracy * ${p.factor});`],
        es: (c, p) => [`mods[:accuracy_multiplier] *= ${p.factor}`]
    },
    customCode: {
        label: 'Run this code: __', params: [{ key: 'code', type: 'code', default: '', placeholder: 'this.heal(self.maxhp / 8, self);' }],
        // Spliced straight into the export, which is the point of the block.
        sd: (c, p) => String(p.code || '').split('\n'),
        es: (c, p) => String(p.code || '').split('\n')
    },
    ignoreStatStages: {
        label: 'Ignore those stat stages', params: [] as any[],
        sd: (c) => [`for (const stat of ['atk','def','spa','spd','spe','accuracy','evasion']) boosts[stat] = 0;`, `void ${c.selfVar};`],
        es: () => ['# handled by the surrounding damage calculation']
    },
    restoreItem: {
        label: 'Give back the item __ last used up', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`if (${t} && !${t}.item && ${t}.lastItem) {`,
                    `\tconst back = ${t}.lastItem;`,
                    `\t${t}.lastItem = '';`,
                    `\t${t}.setItem(back);`,
                    `\tthis.add('-item', ${t}, this.dex.items.get(back), '[from] ability: Recycle');`,
                    `}`];
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`if ${t} && !${t}.item && ${t}.recycleItem`,
                    `  ${t}.item = ${t}.recycleItem`,
                    `  ${t}.setRecycleItem(nil)`,
                    `  battle.pbDisplay(_INTL("{1} found one {2}!", ${t}.pbThis, ${t}.itemName))`,
                    'end'];
        }
    },
    removeItem: {
        label: 'Take away __’s held item', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'foe' },
            { key: 'mode', type: 'select', options: [
                { value: 'consume', label: 'used up (can be recycled)' },
                { value: 'destroy', label: 'destroyed outright' }
            ], default: 'consume' }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            // written out rather than calling takeItem()/useItem(): takeItem()
            // doesn't record lastItem (so Recycle wouldn't find it) and useItem()
            // would fire the item's own effect on the way out
            return [`if (${t} && ${t}.item) {`,
                    `	const lost = ${t}.item;`,
                    `	${t}.item = '';`,
                    `	${t}.lastItem = ${p.mode === 'destroy' ? "''" : 'lost'};`,
                    `	this.add('-enditem', ${t}, this.dex.items.get(lost));`,
                    `}`];
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`if ${t} && ${t}.item`,
                    `  battle.pbDisplay(_INTL("{1} lost its {2}!", ${t}.pbThis, ${t}.itemName))`,
                    ...(p.mode === 'destroy' ? [`  ${t}.setRecycleItem(nil)`] : [`  ${t}.setRecycleItem(${t}.item)`]),
                    `  ${t}.item = nil`,
                    'end'];
        }
    },
    setItem: {
        label: 'Give __ the item __', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'self' },
            { key: 'item', type: 'text', default: 'Leftovers' }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            const id = String(p.item || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            return [`if (${t}) {`,
                    `	${t}.setItem('${id}');`,
                    `	this.add('-item', ${t}, this.dex.items.get('${id}'));`,
                    `}`];
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            const id = String(p.item || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            return [`if ${t}`,
                    `  ${t}.item = :${id}`,
                    `  battle.pbDisplay(_INTL("{1} obtained one {2}!", ${t}.pbThis, ${t}.itemName))`,
                    'end'];
        }
    },
    swapItems: {
        label: 'Swap held items between this Pokémon and the opposing one', params: [] as any[],
        sd: (c) => [`if (${c.selfVar} && ${c.foeVar}) {`,
                    `	const mine = ${c.selfVar}.item, theirs = ${c.foeVar}.item;`,
                    `	${c.selfVar}.setItem(theirs);`,
                    `	${c.foeVar}.setItem(mine);`,
                    `	this.add('-activate', ${c.selfVar}, 'move: Trick', '[of] ' + ${c.foeVar});`,
                    `}`],
        es: (c) => [`if ${c.selfVar} && ${c.foeVar}`,
                    `  mine = ${c.selfVar}.item`,
                    `  ${c.selfVar}.item = ${c.foeVar}.item`,
                    `  ${c.foeVar}.item = mine`,
                    `  battle.pbDisplay(_INTL("{1} switched items with its opponent!", ${c.selfVar}.pbThis))`,
                    'end']
    },
    multiplyDamage: {
        label: 'Change damage by factor __', params: [{ key: 'factor', type: 'number', step: 0.1, default: 0.5 }],
        sd: (c, p) => [`damage = Math.floor(damage * ${p.factor});`],
        es: (c, p) => [`mults[:power_multiplier] *= ${p.factor}`]
    },
    setTerrain: {
        label: 'Set the terrain to __', params: [condParam('terrain', 'terrain', 'Electric')],
        sd: (c, p) => [`this.field.setTerrain('${conditionSdId('terrain', p.terrain || 'Electric')}');`],
        es: (c, p) => [`battle.pbStartTerrain(${c.selfVar}.index, :${conditionEsId('terrain', p.terrain || 'Electric')}, false)`]
    },
    changeType: {
        label: 'Change type of __ to __', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'self' },
            { key: 'type', type: 'select', options: TYPES, default: 'Normal' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.setType('${p.type || 'Normal'}');`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.pbChangeTypes([:${String(p.type || 'Normal').toUpperCase()}]) if ${t}`]; }
    },
    changeTypeToMoveType: {
        label: 'Change type of __ to the current move type', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`if (${c.moveVar || 'move'} && ${c.moveVar || 'move'}.type) ${t}.setType(${c.moveVar || 'move'}.type);`];
        },
        es: (c, p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.pbChangeTypes([${c.moveVar || 'move'}.type]) if ${t} && ${c.moveVar || 'move'}`];
        }
    },
    resetStatStages: {
        label: 'Reset stat stages on __', params: [{ key:'target', type:'select', options:TARGETS, default:'self' }],
        sd: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`this.clearBoosts(${t});`]; },
        es: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.stages = {ATTACK: 0, DEFENSE: 0, SPECIAL_ATTACK: 0, SPECIAL_DEFENSE: 0, SPEED: 0, ACCURACY: 0, EVASION: 0} if ${t}`]; }
    },
    copyStatStages: {
        label: 'Copy stat stages from __ to __', params: [
            { key:'from', type:'select', options:TARGETS, default:'foe' },
            { key:'to', type:'select', options:TARGETS, default:'self' }
        ],
        sd: (c,p) => { const a=p.from==='foe'?c.foeVar:c.selfVar; const b=p.to==='foe'?c.foeVar:c.selfVar; return [`${b}.boosts = { ...${a}.boosts };`]; },
        es: (c,p) => { const a=p.from==='foe'?c.foeVar:c.selfVar; const b=p.to==='foe'?c.foeVar:c.selfVar; return [`${b}.stages = ${a}.stages.dup if ${a} && ${b}`]; }
    },
    setAbility: {
        label: 'Set ability of __ to __', params: [
            { key:'target', type:'select', options:TARGETS, default:'self' },
            { key:'ability', type:'text', default:'abilityName' }
        ],
        sd: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.setAbility('${String(p.ability||'abilityName').replace(/'/g, "\\'")}');`]; },
        es: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.ability = :${toEssentialsAbilityId(p.ability||'abilityName')} if ${t}`]; }
    },
    suppressAbility: {
        label: 'Suppress ability of __', params: [{ key:'target', type:'select', options:TARGETS, default:'foe' }],
        sd: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.ability = '';`]; },
        es: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.ability = nil if ${t}`]; }
    },
    addVolatile: {
        label: 'Apply effect __ to __', params: [
            { key: 'volatile', type: 'select', options: VOLATILES, default: 'flinch' },
            { key: 'target', type: 'select', options: TARGETS, default: 'foe' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.addVolatile('${p.volatile || 'flinch'}');`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.addVolatile(:${p.volatile || 'flinch'}) if ${t}`]; }
    },
    removeVolatile: {
        label: 'Remove effect __ from __', params: [
            { key: 'volatile', type: 'select', options: VOLATILES, default: 'flinch' },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.removeVolatile('${p.volatile || 'flinch'}');`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.removeVolatile(:${p.volatile || 'flinch'}) if ${t}`]; }
    },
    applyBattleEffect: {
        label: 'Apply volatile/effect __ to __', category: 'Battle Effects',
        params: [
            {key:'effect',type:'select',options:VOLATILES,default:'stockpile'},
            {key:'target',type:'select',options:BATTLE_EFFECT_TARGETS,default:'foe'}
        ],
        sd: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.addVolatile('${safeEffectId(p.effect)}');`]; },
        es: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.addVolatile(:${safeEffectId(p.effect).toUpperCase()}) if ${t}`]; }
    },
    removeBattleEffect: {
        label: 'Remove volatile/effect __ from __', category: 'Battle Effects',
        params: [
            {key:'effect',type:'select',options:VOLATILES,default:'stockpile'},
            {key:'target',type:'select',options:BATTLE_EFFECT_TARGETS,default:'self'}
        ],
        sd: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.removeVolatile('${safeEffectId(p.effect)}');`]; },
        es: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.removeVolatile(:${safeEffectId(p.effect).toUpperCase()}) if ${t}`]; }
    },
    setBattleEffectProperty: {
        label: 'Set volatile/effect __ property __ to __', category: 'Battle Effects',
        params: [
            {key:'effect',type:'select',options:VOLATILES,default:'stockpile'},
            {key:'property',type:'select',options:VOLATILE_PROPERTY_OPTIONS.filter(x=>x.value!=='exists' && x.value!=='custom'),default:'layers'},
            {key:'value',type:'text',default:'1'},
            {key:'target',type:'select',options:BATTLE_EFFECT_TARGETS,default:'self'}
        ],
        sd: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; const id=safeEffectId(p.effect); const prop=safeProperty(p.property); return [`if (${t}.volatiles?.['${id}']) ${t}.volatiles['${id}'].${prop} = ${p.value || '0'};`]; },
        es: (c,p) => { const t=p.target==='foe'?c.foeVar:c.selfVar; const id=safeEffectId(p.effect).toUpperCase(); const prop=safeProperty(p.property); return [`if ${t} && ${t}.effects[:${id}]`, `  ${t}.effects[:${id}].${prop} = ${p.value || '0'}`, `end`]; }
    },
    setShield: {
        label: 'Protect __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.addVolatile('protect');`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.addVolatile(:Protect) if ${t}`]; }
    },
    showMessage: {
        label: 'Show a message: __', params: [{ key: 'text', type: 'text', default: 'It activated!' }],
        sd: (c) => [`this.add('-activate', ${c.selfVar}, 'ability: ' + this.effect.name);`],
        es: (c, p) => [`battle.pbDisplay(_INTL("${String(p.text || '').replace(/"/g, '\\"')}"))`]
    }
};


// ==================== generalized Scratch-style block catalog ====================
// The visual editor intentionally exposes a broader, engine-neutral vocabulary.
// Blocks that cannot be translated perfectly to every target are emitted as
// clearly marked starter-code comments rather than being silently discarded.
const GENERIC_VALUE_OPTIONS = [
    { value: 'number', label: 'Number' }, { value: 'boolean', label: 'Boolean' },
    { value: 'string', label: 'String' }, { value: 'pokemon', label: 'Pokemon' },
    { value: 'move', label: 'Move' }, { value: 'ability', label: 'Ability' },
    { value: 'item', label: 'Item' }, { value: 'stat', label: 'Stat' },
    { value: 'hp', label: 'HP' }, { value: 'maxhp', label: 'Max HP' },
    { value: 'damage', label: 'Damage Taken' }, { value: 'random', label: 'Random Number' },
    { value: 'turn', label: 'Turn Number' }
];
const VARIABLE_SCOPES = [
    { value: 'local', label: 'Local Variable' },
    { value: 'global', label: 'Global / Battle Variable' }
];
const COMPARE_OPS = [
    { value: '==', label: '=' }, { value: '>', label: '>' }, { value: '<', label: '<' },
    { value: '>=', label: '>=' }, { value: '<=', label: '<=' }
];

// Extra event aliases. Anything defined in the canonical TRIGGERS table above
// must NOT be redefined here: this assign wins, and these entries carry no
// `kinds`, so a redefinition silently drops the event from the item and move
// palettes (which is what happened to beforeMove / onFaint / onStatus).
Object.assign(TRIGGERS, {
    battleStart: {
        label: 'On Battle Start', icon: 'play-circle', params: [] as any[], allowed: [] as any[],
        sd: () => ({ header: 'onStart(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'pokemon.side.foe.active[0]', moveVar: null as any, preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::OnSwitchIn', args: 'ability, battler', selfVar: 'battler', foeVar: 'battler.pbDirectOpposing rescue nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    switchInOut: {
        label: 'On Switch In / Out', icon: 'repeat-2', params: [{ key: 'direction', label: 'Event', type: 'select', options: [{ value: 'in', label: 'Switch In' }, { value: 'out', label: 'Switch Out' }], default: 'in' }], allowed: [] as any[],
        sd: ast => ast.triggerParams.direction === 'out'
            ? { header: 'onSwitchOut(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'pokemon.side.foe.active[0]', moveVar: null as any, preamble: '' }
            : { header: 'onStart(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'pokemon.side.foe.active[0]', moveVar: null as any, preamble: '' },
        es: () => ({ adder: 'Battle::AbilityEffects::OnSwitchIn', args: 'ability, battler', selfVar: 'battler', foeVar: 'battler.pbDirectOpposing rescue nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    turnStartEnd: {
        label: 'On Turn Start / End', icon: 'clock-3', params: [{ key: 'phase', label: 'Phase', type: 'select', options: [{ value: 'start', label: 'Turn Start' }, { value: 'end', label: 'Turn End' }], default: 'start' }], allowed: [] as any[],
        sd: ast => ast.triggerParams.phase === 'start'
            ? { header: 'onTurnStart(source) {', footer: '}', selfVar: 'source', foeVar: 'source.side.foe.active[0]', moveVar: null as any, preamble: '' }
            : { header: 'onResidual(pokemon) {', footer: '}', selfVar: 'pokemon', foeVar: 'pokemon.side.foe.active[0]', moveVar: null as any, preamble: '' },
        es: () => ({ adder: 'Battle::AbilityEffects::EndOfRoundEffect', args: 'ability, battler', selfVar: 'battler', foeVar: 'battler.pbDirectOpposing rescue nil', moveVar: null as any, preamble: '', footer: null as any })
    },
    onMove: {
        label: 'On Move', icon: 'swords', params: [{ key: 'phase', label: 'Phase', type: 'select', options: [{ value: 'use', label: 'Move Used' }, { value: 'hit', label: 'Move Hits' }], default: 'use' }], allowed: [] as any[],
        sd: () => ({ header: 'onAfterMove(source, target, move) {', footer: '}', selfVar: 'source', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::AfterMoveUseFromUser', args: 'ability, user, target, move, switchedBattlers, hitNum, canSwitch', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any })
    },
    onDamage: {
        label: 'On Damage', icon: 'heart-crack', params: [] as any[], allowed: [] as any[],
        sd: () => ({ header: 'onDamagingHit(damage, target, source, move) {', footer: '}', selfVar: 'target', foeVar: 'source', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::AfterMoveUseFromTarget', args: 'ability, user, target, move, switchedBattlers, hpLost', selfVar: 'target', foeVar: 'user', moveVar: 'move', preamble: '', footer: null as any })
    }
});

Object.assign(CONDITIONS, {
    moveIsDamaging: {
        label: 'move is damaging', params: [] as any[],
        sd: c => `${c.moveVar || 'move'}.category !== 'Status'`,
        es: c => `${c.moveVar || 'move'} && !${c.moveVar || 'move'}.statusMove?`
    },
    moveHasFlag: {
        label: 'move has flag __', params: [{key:'flag',type:'select',options:[
            {value:'contact',label:'Contact'}, {value:'bite',label:'Bite'}, {value:'bullet',label:'Bullet'},
            {value:'sound',label:'Sound'}, {value:'powder',label:'Powder'}, {value:'punch',label:'Punch'},
            {value:'pulse',label:'Pulse'}, {value:'recharge',label:'Recharge'}, {value:'wind',label:'Wind'},
            {value:'heal',label:'Heal'}, {value:'protect',label:'Protect'}, {value:'reflectable',label:'Reflectable'},
            {value:'defrost',label:'Defrost'}, {value:'dance',label:'Dance'}
        ],default:'contact'}],
        sd: (c,p) => `${c.moveVar || 'move'}.flags['${p.flag || 'contact'}']`,
        es: (c,p) => `${c.moveVar || 'move'}.flags[:${String(p.flag || 'contact').toUpperCase()}]`
    },
    targetIsFainted: {
        label: 'target is fainted', params: [] as any[],
        sd: c => `${c.foeVar || 'foe'}.fainted`,
        es: c => `${c.foeVar || 'foe'} && ${c.foeVar || 'foe'}.fainted?`
    },
    compare: {
        label: 'compare __ __ __', params: [
            { key: 'left', type: 'text', default: 'HP' },
            { key: 'op', type: 'select', options: COMPARE_OPS, default: '>' },
            { key: 'right', type: 'text', default: '0' }
        ],
        sd: (c,p) => `(${p.left || '0'}) ${p.op || '>'} (${p.right || '0'})`,
        es: (c,p) => `(${p.left || '0'}) ${p.op || '>'} (${p.right || '0'})`
    },
    and: {
        label: 'AND (left and right)', params: [
            { key: 'left', type: 'text', default: 'HP > 0' }, { key: 'right', type: 'text', default: 'Turn > 1' }
        ],
        sd: (c,p) => `(${p.left || 'true'}) && (${p.right || 'true'})`, es: (c,p) => `(${p.left || 'true'}) && (${p.right || 'true'})`
    },
    or: {
        label: 'OR (left or right)', params: [
            { key: 'left', type: 'text', default: 'HP > 0' }, { key: 'right', type: 'text', default: 'Turn > 1' }
        ],
        sd: (c,p) => `(${p.left || 'false'}) || (${p.right || 'false'})`, es: (c,p) => `(${p.left || 'false'}) || (${p.right || 'false'})`
    },
    not: {
        label: 'NOT __', params: [{ key: 'value', type: 'text', default: 'HP <= 0' }],
        sd: (c,p) => `!(${p.value || 'false'})`, es: (c,p) => `!(${p.value || 'false'})`
    }
});

function genericCodeComment(label, params) {
    const bits = Object.entries<any>(params || {}).map(([k,v]) => `${k}=${v}`).join(', ');
    return [`// ${label}${bits ? ` (${bits})` : ''}`];
}
function genericAction(label, template, params?, sdExtra?, esExtra?) {
    return { label: template || label, category: label, params: params || [], sd: (c,p) => sdExtra ? sdExtra(c,p) : genericCodeComment(label,p), es: (c,p) => esExtra ? esExtra(c,p) : genericCodeComment(label,p) };
}

Object.assign(ACTIONS, {
    setVariable: genericAction('Set Variable', 'Set Variable __ to __', [{key:'name',type:'text',default:'myVariable'},{key:'value',type:'text',default:'0'}]),
    changeVariable: genericAction('Change Variable', 'Set Variable __ to __', [{key:'name',type:'text',default:'myVariable'},{key:'amount',type:'number',default:1}], null, null),
    getVariable: genericAction('Get Variable', 'Get Variable __', [{key:'name',type:'text',default:'myVariable'}]),
    localVariable: genericAction('Local Variable', 'Local Variable __', [{key:'name',type:'text',default:'localValue'},{key:'value',type:'text',default:'0'}]),
    globalVariable: genericAction('Global / Battle Variable', 'Global / Battle Variable __', [{key:'name',type:'text',default:'battleValue'},{key:'value',type:'text',default:'0'}]),
    numberValue: genericAction('Number', 'Number __', [{key:'value',type:'number',default:0}]),
    booleanValue: genericAction('Boolean', 'Boolean __', [{key:'value',type:'select',options:[{value:'true',label:'True'},{value:'false',label:'False'}],default:'true'}]),
    stringValue: genericAction('String', 'String __', [{key:'value',type:'text',default:'text'}]),
    pokemonValue: genericAction('Pokemon', 'Pokemon __', [{key:'value',type:'text',default:'self'}]),
    moveValue: genericAction('Move', 'Move __', [{key:'value',type:'text',default:'currentMove'}]),
    abilityValue: genericAction('Ability', 'Ability __', [{key:'value',type:'text',default:'currentAbility'}]),
    itemValue: genericAction('Item', 'Item __', [{key:'value',type:'text',default:'heldItem'}]),
    statValue: genericAction('Stat', 'Stat __', [{key:'value',type:'select',options:STATS.map(s=>({value:s.id,label:s.label})),default:'atk'}]),
    hpValue: genericAction('HP', 'HP of __', [{key:'target',type:'select',options:TARGETS,default:'self'}]),
    maxHpValue: genericAction('Max HP', 'Max HP of __', [{key:'target',type:'select',options:TARGETS,default:'self'}]),
    damageTakenValue: genericAction('Damage Taken', 'Damage Taken'),
    randomNumberValue: genericAction('Random Number', 'Random Number from __ to __', [{key:'min',type:'number',default:1},{key:'max',type:'number',default:100}]),
    turnNumberValue: genericAction('Turn Number', 'Turn Number'),
    callFunction: genericAction('Call Function', 'Call Function __', [{key:'name',type:'text',default:'myFunction'},{key:'args',type:'text',default:''}]),
    returnValue: genericAction('Return', 'Return __', [{key:'value',type:'text',default:''}]),
    parameters: genericAction('Parameters', 'Parameters __', [{key:'value',type:'text',default:'param1, param2'}]),
    getProperty: genericAction('Get Property', 'Get Property __ from __', [{key:'property',type:'select',options:VALUE_REFS,default:'hp'},{key:'target',type:'select',options:TARGETS,default:'self'}]),
    setProperty: genericAction('Set Property', 'Set Property __ on __ to __', [{key:'property',type:'select',options:VALUE_REFS,default:'hp'},{key:'target',type:'select',options:TARGETS,default:'self'},{key:'value',type:'number',default:0}]),
    repeat: genericAction('Repeat', 'Repeat __ times', [{key:'count',type:'number',default:2,min:1,max:100}]),
    forEach: genericAction('For Each', 'For Each __ in __', [{key:'item',type:'text',default:'pokemon'},{key:'collection',type:'text',default:'team'}]),
    damage: genericAction('Damage', 'Damage __ by __% of __', [
        {key:'target',type:'select',options:TARGETS,default:'foe'},
        {key:'percent',type:'number',default:10,min:0,max:1000,step:1},
        {key:'basis',type:'select',options:AMOUNT_BASES,default:'maxhp'}
    ], (c,p)=>{const t=p.target==='foe'?c.foeVar:c.selfVar; return [`this.damage(${amountExpression(t,p,c)}, ${t}, ${c.selfVar});`];}),
    heal: genericAction('Heal', 'Heal __ by __% of __', [
        {key:'target',type:'select',options:TARGETS,default:'self'},
        {key:'percent',type:'number',default:25,min:0,max:1000,step:1},
        {key:'basis',type:'select',options:AMOUNT_BASES,default:'maxhp'}
    ], (c,p)=>{const t=p.target==='foe'?c.foeVar:c.selfVar; return [`this.heal(${amountExpression(t,p,c)}, ${t});`];}),
    setHazard: genericAction('Entry Hazard', 'Set __ on __ side', [{key:'hazard',type:'select',options:HAZARDS,default:'toxicspikes'},{key:'target',type:'select',options:[{value:'self',label:'this side'},{value:'foe',label:'opposing side'}],default:'foe'}], (c,p)=>{const side=p.target==='foe'?`${c.foeVar}.side`:`${c.selfVar}.side`; const h=p.hazard||'toxicspikes'; return [`this.addSideCondition('${h}', ${side});`];}, (c,p)=>[`# Set entry hazard ${p.hazard||'toxicspikes'} on ${p.target||'foe'} side (wire to your Essentials hazard API)`]),
    inflictStatus: genericAction('Inflict Status', 'Inflict Status __ on __', [condParam('status', 'status', 'brn'),{key:'target',type:'select',options:TARGETS,default:'foe'}], (c,p)=>{const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.trySetStatus('${conditionSdId('status', p.status||'brn')}', ${c.selfVar});`];}),
    changeAbility: genericAction('Change Ability', 'Change Ability of __ to __', [{key:'target',type:'select',options:TARGETS,default:'self'},{key:'ability',type:'text',default:'abilityName'}]),
    changeForm: genericAction('Change Form', 'Change Form of __ to __', [{key:'target',type:'select',options:TARGETS,default:'self'},{key:'form',type:'text',default:'1'}]),
    switchPokemon: genericAction('Switch', 'Switch __', [{key:'target',type:'select',options:TARGETS,default:'self'}]),
    setWeatherTerrain: genericAction('Set Weather / Terrain', 'Set Weather / Terrain __ to __', [{key:'kind',type:'select',options:[{value:'weather',label:'Weather'},{value:'terrain',label:'Terrain'}],default:'weather'},{key:'value',type:'select',options:[...WEATHERS.map(w=>({value:w.id,label:w.label})), ...TERRAIN.map(t=>({value:t.value,label:t.label}))],default:'Sun'}]),
    compareLogic: genericAction('Compare', 'Compare __ __ __', [{key:'left',type:'text',default:'HP'},{key:'op',type:'select',options:COMPARE_OPS,default:'>'},{key:'right',type:'text',default:'0'}]),
    andLogic: genericAction('AND', 'AND __ with __', [{key:'left',type:'text',default:'true'},{key:'right',type:'text',default:'true'}]),
    orLogic: genericAction('OR', 'OR __ with __', [{key:'left',type:'text',default:'false'},{key:'right',type:'text',default:'false'}]),
    notLogic: genericAction('NOT', 'NOT __', [{key:'value',type:'text',default:'false'}]),
    removeHazard: genericAction('Remove Entry Hazard', 'Remove __ from __ side', [{key:'hazard',type:'select',options:HAZARDS,default:'toxicspikes'},{key:'target',type:'select',options:[{value:'self',label:'this side'},{value:'foe',label:'opposing side'}],default:'self'}], (c,p)=>{const side=p.target==='foe'?`${c.foeVar}.side`:`${c.selfVar}.side`; return [`this.removeSideCondition('${p.hazard||'toxicspikes'}', ${side});`];}),
    changePriority: genericAction('Change Move Priority', 'Change move priority by __', [{key:'amount',type:'number',default:1,min:-7,max:7}], (c,p)=>[`this.add('-ability', ${c.selfVar}, 'priority ${Number(p.amount)||0}');`]),
    clearTerrainWeather: genericAction('Clear Environment', 'Clear the current weather / terrain', [], (c)=>[`this.field.clearWeather();`, `this.field.clearTerrain();`]),
    setVolatile: genericAction('Set Effect', 'Apply effect __ to __', [{key:'volatile',type:'select',options:VOLATILES,default:'flinch'},{key:'target',type:'select',options:TARGETS,default:'foe'}], (c,p)=>{const t=p.target==='foe'?c.foeVar:c.selfVar; return [`${t}.addVolatile('${p.volatile||'flinch'}');`];})
});


// ==================== extended ability actions ====================
Object.assign(ACTIONS, {
    // Half of an -ate ability. The other half is multiplyMovePower, and they
    // are two blocks because they are two things: plenty of abilities change a
    // move's type without touching its power, and vice versa.
    setMoveType: {
        label: 'Make this move __ type',
        category: 'Battle Actions',
        params: [{ key: 'type', type: 'select', options: TYPES, default: 'Fairy' }],
        sd: (c, p) => [`${c.moveVar || 'move'}.type = '${p.type || 'Fairy'}';`],
        // the ModifyMoveBaseType handler hands `newType` back at the end
        es: (_c, p) => [`newType = :${String(p.type || 'Fairy').toUpperCase()}`]
    },
    multiplyMovePower: {
        label: 'Multiply this move\u2019s power by __%',
        category: 'Battle Actions',
        params: [{ key: 'percent', type: 'number', default: 120, min: 0, max: 1000, step: 1 }],
        sd: (c, p) => {
            const mv = c.moveVar || 'move';
            return [`${mv}.basePower = Math.floor(${mv}.basePower * ${((Number(p.percent) || 100) / 100).toFixed(4)});`];
        },
        es: (c, p) => {
            const mv = c.moveVar || 'move';
            return [`${mv}.baseDamage = (${mv}.baseDamage * ${((Number(p.percent) || 100) / 100).toFixed(4)}).floor if ${mv}.respond_to?(:baseDamage=)`];
        }
    },
    // The two halves of what the drawIn preset does in one piece, as blocks you
    // can put behind whatever condition you like.
    absorbMove: {
        label: 'Absorb the move (this Pok\u00e9mon is not hit)',
        category: 'Battle Actions',
        params: [] as any[],
        sd: () => ['return null;'],
        es: () => ['next true']
    },
    redirectMove: {
        label: 'Draw in __ moves aimed at anyone else',
        category: 'Battle Actions',
        params: [{ key: 'type', type: 'select', options: [{ value: 'any', label: 'all' }, ...TYPES], default: 'Water' }],
        // Redirection is a different Showdown hook from the one this block sits
        // in, so it emits a sibling handler rather than a statement -- see
        // sdHandler/collectExtraHandlers in the compilers below.
        sd: (_c, p) => [`// draws in ${p.type === 'any' ? 'all' : (p.type || 'Water')} moves -- see onAnyRedirectTarget below`],
        sdHandler: (_c, p) => {
            const type = p.type || 'Water';
            const guard = type === 'any' ? '' : tokNL(`@NL@@T3@if (move.type !== '${type}') return;`);
            return tokNL(`@T2@onAnyRedirectTarget(target, source, source2, move) {${guard}@NL@@T3@const holder = this.effectState.target;@NL@@T3@if (holder !== source && this.validTarget(holder, source, move.target)) return holder;@NL@@T2@}`);
        },
        // Essentials picks its target before abilities are consulted, so there
        // is no hook to bind the redirection to.
        es: (_c, p) => [`# NOTE: Essentials has no redirection hook; ${p.type === 'any' ? 'all' : (p.type || 'Water')} moves cannot be pulled here.`]
    },
    setTypeFromMove: {
        label: 'Change type of __ to the current move type',
        category: 'Battle Actions',
        params: [{key:'target',type:'select',options:TARGETS,default:'self'}],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.setType(${c.moveVar || 'move'}.type);`];
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.pbChangeTypes([${c.moveVar || 'move'}.type]) if ${t} && ${c.moveVar || 'move'}`];
        }
    },
    resetStatStages: {
        label: 'Reset stat stages on __',
        category: 'Battle Actions',
        params: [{key:'target',type:'select',options:TARGETS,default:'self'}],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.clearBoosts();`];
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.pbResetStatStages if ${t}`];
        }
    },
    setAbility: {
        label: 'Set ability of __ to __',
        category: 'Battle Actions',
        params: [
            {key:'target',type:'select',options:TARGETS,default:'self'},
            {key:'ability',type:'text',default:'abilityName'}
        ],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.setAbility('${String(p.ability || 'abilityName').replace(/'/g,"\\\\'")}');`];
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.ability = :${String(p.ability || 'abilityName').toUpperCase()}`];
        }
    },
    suppressAbility: {
        label: 'Suppress ability of __',
        category: 'Battle Actions',
        params: [{key:'target',type:'select',options:TARGETS,default:'foe'}],
        sd: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.addVolatile?.('abilitysuppression');`];
        },
        es: (c,p) => {
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.addVolatile(:AbilitySuppression) if ${t}`];
        }
    },
    copyStatStages: {
        label: 'Copy stat stages from __ to __',
        category: 'Battle Actions',
        params: [
            {key:'source',type:'select',options:TARGETS,default:'foe'},
            {key:'target',type:'select',options:TARGETS,default:'self'}
        ],
        sd: (c,p) => {
            const s = p.source === 'foe' ? c.foeVar : c.selfVar;
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.boosts = { ...${s}.boosts };`];
        },
        es: (c,p) => {
            const s = p.source === 'foe' ? c.foeVar : c.selfVar;
            const t = p.target === 'foe' ? c.foeVar : c.selfVar;
            return [`${t}.stages = ${s}.stages.dup if ${t} && ${s}`];
        }
    },
    setMovePower: {
        label: 'Set current move power to __',
        category: 'Battle Actions',
        params: [{key:'power',type:'number',default:60,min:0,max:1000}],
        sd: (c,p) => [`${c.moveVar || 'move'}.basePower = ${Number(p.power) || 0};`],
        es: (c,p) => [`${c.moveVar || 'move'}.baseDamage = ${Number(p.power) || 0}`]
    },
    multiplyDamageTaken: {
        label: 'Multiply damage by __%',
        category: 'Battle Actions',
        params: [{key:'percent',type:'number',default:50,min:0,max:1000}],
        sd: (c,p) => [`// Damage multiplier: ${Number(p.percent) || 100}% (use from a damage-calculation trigger)`],
        es: (c,p) => [`# Damage multiplier: ${Number(p.percent) || 100}% (use from a damage-calculation trigger)`]
    },
    addSideCondition: {
        label: 'Add side condition __ to __ side',
        category: 'Battle Actions',
        params: [
            {key:'condition',type:'text',default:'customCondition'},
            {key:'target',type:'select',options:[{value:'self',label:'this side'},{value:'foe',label:'opposing side'}],default:'foe'}
        ],
        sd: (c,p) => {
            const side = p.target === 'foe' ? `${c.foeVar}.side` : `${c.selfVar}.side`;
            return [`this.addSideCondition('${String(p.condition || 'customCondition').replace(/'/g,"\\\\'")}', ${side});`];
        },
        es: (c,p) => {
            const side = p.target === 'foe' ? `${c.foeVar}.side` : `${c.selfVar}.side`;
            return [`${side}.addSideCondition(:${String(p.condition || 'customCondition').toUpperCase()})`];
        }
    },
    removeSideCondition: {
        label: 'Remove side condition __ from __ side',
        category: 'Battle Actions',
        params: [
            {key:'condition',type:'text',default:'customCondition'},
            {key:'target',type:'select',options:[{value:'self',label:'this side'},{value:'foe',label:'opposing side'}],default:'foe'}
        ],
        sd: (c,p) => {
            const side = p.target === 'foe' ? `${c.foeVar}.side` : `${c.selfVar}.side`;
            return [`this.removeSideCondition('${String(p.condition || 'customCondition').replace(/'/g,"\\\\'")}', ${side});`];
        },
        es: (c,p) => {
            const side = p.target === 'foe' ? `${c.foeVar}.side` : `${c.selfVar}.side`;
            return [`${side}.removeSideCondition(:${String(p.condition || 'customCondition').toUpperCase()})`];
        }
    }
});


// ==================== working variable actions ====================
// Variables compile to real local battle-script state instead of comments.
// `name` is sanitized because it becomes part of generated source.
function abilityVariableName(name) {
    const raw = String(name || 'value').trim();
    return raw.replace(/[^A-Za-z0-9_$]/g, '_').replace(/^[0-9]/, '_$&') || 'value';
}

Object.assign(ACTIONS, {
    setVariable: {
        label: 'Set variable __ to __',
        category: 'Variables',
        params: [
            {key:'name',type:'text',default:'value'},
            {key:'value',type:'text',default:'0'}
        ],
        sd: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`const ${n} = ${p.value || '0'};`];
        },
        es: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`${n} = ${p.value || '0'}`];
        }
    },
    changeVariable: {
        label: 'Change variable __ by __',
        category: 'Variables',
        params: [
            {key:'name',type:'text',default:'value'},
            {key:'amount',type:'text',default:'1'}
        ],
        sd: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`${n} += ${p.amount || '1'};`];
        },
        es: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`${n} += ${p.amount || '1'}`];
        }
    },
    getVariable: {
        label: 'Get variable __',
        category: 'Variables',
        params: [{key:'name',type:'text',default:'value'}],
        sd: (c,p) => [abilityVariableName(p.name)],
        es: (c,p) => [abilityVariableName(p.name)]
    },
    localVariable: {
        label: 'Declare local variable __',
        category: 'Variables',
        params: [
            {key:'name',type:'text',default:'value'},
            {key:'value',type:'text',default:'0'}
        ],
        sd: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`let ${n} = ${p.value || '0'};`];
        },
        es: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`${n} = ${p.value || '0'}`];
        }
    },
    globalVariable: {
        label: 'Set persistent variable __ to __',
        category: 'Variables',
        params: [
            {key:'name',type:'text',default:'value'},
            {key:'value',type:'text',default:'0'}
        ],
        sd: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`this.effectState = this.effectState || {};`, `this.effectState.${n} = ${p.value || '0'};`];
        },
        es: (c,p) => {
            const n = abilityVariableName(p.name);
            return [`battler.effects[:AbilityVariables] ||= {};`, `battler.effects[:AbilityVariables][:${n}] = ${p.value || '0'}`];
        }
    }
});

// ==================== blocks for templates and presets ====================
// What js/editor/code-to-blocks.ts needs to say a Showdown entry in blocks. Each
// compiles to the exact code it stands for; the translator checks this.
const MOVE_EFFECT_SD = () => [] as string[];
const SD_ONLY = (lines: string[]) => lines.map(l => `# Showdown only: ${l}`);
const safeArgs = (text) => /^[\w$, ]*$/.test(String(text || '')) ? String(text || '').trim() : '';
const safeHook = (name) => /^[A-Za-z_$][\w$]*$/.test(String(name || '')) ? String(name) : 'onStart';
const MOVE_STATS = BOOST_STATS.map(s => ({ value: s.id, label: s.label }));
const POKEMON_IS = [
    { value: 'isActive', label: 'on the field' }, { value: 'fainted', label: 'fainted' }, { value: 'isGrounded()', label: 'on the ground' },
    { value: 'hurtThisTurn', label: 'hurt this turn' }, { value: 'hp', label: 'still able to fight' }, { value: 'status', label: 'under a status' },
    { value: 'terastallized', label: 'Terastallized' }, { value: 'transformed', label: 'transformed' },
    { value: 'useItem()', label: 'able to use its item' }, { value: 'eatItem()', label: 'able to eat its item' }
];
const pokemonIsPart = (p) => POKEMON_IS.some(o => o.value === p.what) ? p.what : 'isActive';
const codeArgs = (text, fallback = '') => String(text ?? fallback);

Object.assign(TRIGGERS, {
    moveData: {
        label: 'What this move does', icon: 'bolt', kinds: ['move'], params: [] as any[], dataOnly: true,
        // compileShowdownMoveBlocks writes these as data fields of the move, not as a handler
        sd: () => ({ header: '', footer: '', selfVar: 'source', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: '# Woogidex move effects', args: 'user, target', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any })
    },
    movePower: {
        label: 'Working out a move’s power', icon: 'arrow-trending-up', kinds: ['ability', 'item', 'move'], params: [] as any[],
        sd: () => ({ header: 'onBasePower(basePower, pokemon, target, move) {', footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: 'Battle::AbilityEffects::DamageCalcFromUser', args: 'ability, user, target, move, mults, power, type', selfVar: 'user', foeVar: 'target', moveVar: 'move', preamble: '', footer: null as any })
    },
    moveChange: {
        label: 'Getting a move ready to use', icon: 'adjustments-horizontal', kinds: ['ability', 'item', 'move'], params: [] as any[],
        sd: () => ({ header: 'onModifyMove(move, pokemon, target) {', footer: '}', selfVar: 'pokemon', foeVar: 'target', moveVar: 'move', preamble: '' }),
        es: () => ({ adder: '# Woogidex: getting a move ready', args: 'user, move', selfVar: 'user', foeVar: 'nil', moveVar: 'move', preamble: '', footer: null as any })
    },
    sdHook: {
        label: 'Showdown runs a hook', icon: 'code-bracket', kinds: ['ability', 'item', 'move', 'condition'],
        params: [
            { key: 'hook', label: 'Hook', type: 'text', default: 'onStart' },
            { key: 'args', label: 'Values', type: 'text', default: 'pokemon' }
        ],
        sd: (ast) => {
            const args = safeArgs(ast.triggerParams.args);
            const names = args.split(',').map(a => a.trim());
            const self = ['pokemon', 'source', 'user', 'attacker'].find(n => names.includes(n)) || names.find(n => n === 'target') || 'pokemon';
            const foe = ['target', 'source', 'defender'].find(n => names.includes(n) && n !== self) || 'foe';
            return { header: `${safeHook(ast.triggerParams.hook)}(${args}) {`, footer: '}', selfVar: self, foeVar: foe, moveVar: names.includes('move') ? 'move' : null, preamble: '' };
        },
        es: (ast) => ({ adder: `# Showdown hook ${safeHook(ast.triggerParams.hook)}: Essentials has no match`, args: 'battler', selfVar: 'battler', foeVar: 'nil', moveVar: 'move', preamble: '', footer: null as any })
    }
});

Object.assign(CONDITIONS, {
    codeCondition: {
        label: 'this code is true: __', params: [{ key: 'code', type: 'code', default: 'true' }],
        sd: (_c, p) => String(p.code || 'true'),
        es: (_c, p) => `false # Showdown only: ${String(p.code || 'true').replace(/\n/g, ' ')}`
    },
    hpFraction: {
        label: 'health of __ is __ 1/__ of its max', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'self' },
            { key: 'op', type: 'select', options: [{ value: '<=', label: 'at most' }, { value: '<', label: 'under' }, { value: '>=', label: 'at least' }, { value: '>', label: 'over' }], default: '<=' },
            { key: 'den', type: 'number', default: 2, min: 1, max: 100 }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return `${t}.hp ${p.op || '<='} ${t}.maxhp / ${Number(p.den) || 1}`; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return `${t}.hp ${p.op || '<='} ${t}.totalhp / ${Number(p.den) || 1}`; }
    },
    randomFraction: {
        label: 'random chance of __ in __', params: [{ key: 'num', type: 'number', default: 1, min: 1 }, { key: 'den', type: 'number', default: 2, min: 1 }],
        sd: (_c, p) => `this.randomChance(${Number(p.num) || 1}, ${Number(p.den) || 1})`,
        es: (_c, p) => `rand(${Number(p.den) || 1}) < ${Number(p.num) || 1}`
    },
    hasVolatileEffect: {
        label: '__ has the effect __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }, { key: 'id', type: 'text', default: 'flinch' }],
        sd: (c, p) => `${p.target === 'foe' ? c.foeVar : c.selfVar}.volatiles['${safeEffectId(p.id)}']`,
        es: (c, p) => `${p.target === 'foe' ? c.foeVar : c.selfVar}.effects[PBEffects::${safeEffectId(p.id).toUpperCase()}]`
    },
    lacksVolatileEffect: {
        label: '__ does not have the effect __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }, { key: 'id', type: 'text', default: 'flinch' }],
        sd: (c, p) => `!${p.target === 'foe' ? c.foeVar : c.selfVar}.volatiles['${safeEffectId(p.id)}']`,
        es: (c, p) => `!${p.target === 'foe' ? c.foeVar : c.selfVar}.effects[PBEffects::${safeEffectId(p.id).toUpperCase()}]`
    },
    targetsAnother: {
        label: 'the move is aimed at another Pokémon', params: [] as any[],
        sd: (c) => `${c.foeVar} !== ${c.selfVar}`,
        es: (c) => `${c.foeVar} != ${c.selfVar}`
    },
    targetsItself: {
        label: 'the move is aimed at its own user', params: [] as any[],
        sd: (c) => `${c.foeVar} === ${c.selfVar}`,
        es: (c) => `${c.foeVar} == ${c.selfVar}`
    },
    pokemonIs: {
        label: '__ is __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }, { key: 'what', type: 'select', options: POKEMON_IS, default: 'isActive' }],
        sd: (c, p) => `${p.target === 'foe' ? c.foeVar : c.selfVar}.${pokemonIsPart(p)}`,
        es: () => 'false # Showdown only'
    },
    pokemonIsNot: {
        label: '__ is not __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'self' }, { key: 'what', type: 'select', options: POKEMON_IS, default: 'isActive' }],
        sd: (c, p) => `!${p.target === 'foe' ? c.foeVar : c.selfVar}.${pokemonIsPart(p)}`,
        es: () => 'false # Showdown only'
    },
    moveSuperEffective: {
        label: 'the move is super effective on __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'foe' }],
        sd: (c, p) => `${p.target === 'self' ? c.selfVar : c.foeVar}.getMoveHitData(${c.moveVar || 'move'}).typeMod > 0`,
        es: () => 'false # Showdown only'
    },
    moveResisted: {
        label: 'the move is not very effective on __', params: [{ key: 'target', type: 'select', options: TARGETS, default: 'foe' }],
        sd: (c, p) => `${p.target === 'self' ? c.selfVar : c.foeVar}.getMoveHitData(${c.moveVar || 'move'}).typeMod < 0`,
        es: () => 'false # Showdown only'
    },
    moveContactCheck: {
        label: 'the move touches: __ hits __', params: [{ key: 'attacker', type: 'select', options: TARGETS, default: 'foe' }, { key: 'defender', type: 'select', options: TARGETS, default: 'self' }],
        sd: (c, p) => `this.checkMoveMakesContact(${c.moveVar || 'move'}, ${p.attacker === 'self' ? c.selfVar : c.foeVar}, ${p.defender === 'self' ? c.selfVar : c.foeVar})`,
        es: () => 'false # Showdown only'
    }
});

Object.assign(ACTIONS, {
    showdownCode: {
        label: 'Showdown code: __', category: 'Raw Code', params: [{ key: 'code', type: 'code', default: '', placeholder: 'this.heal(pokemon.baseMaxhp / 8);' }],
        sd: (_c, p) => String(p.code || '').split('\n'),
        es: (_c, p) => SD_ONLY(String(p.code || '').split('\n'))
    },
    healFraction: {
        label: 'Restore __/__ of max HP on __', category: 'Battle Actions', params: [
            { key: 'num', type: 'number', default: 1, min: 1 }, { key: 'den', type: 'number', default: 16, min: 1 },
            { key: 'target', type: 'select', options: TARGETS, default: 'self' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; const n = Number(p.num) || 1; return [`this.heal(${t}.baseMaxhp${n === 1 ? '' : ` * ${n}`} / ${Number(p.den) || 1}, ${t});`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.pbRecoverHP(${t}.totalhp * ${Number(p.num) || 1} / ${Number(p.den) || 1}) if ${t}`]; }
    },
    damageFraction: {
        label: 'Take __/__ of max HP from __', category: 'Battle Actions', params: [
            { key: 'num', type: 'number', default: 1, min: 1 }, { key: 'den', type: 'number', default: 8, min: 1 },
            { key: 'target', type: 'select', options: TARGETS, default: 'foe' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; const n = Number(p.num) || 1; return [`this.damage(${t}.baseMaxhp${n === 1 ? '' : ` * ${n}`} / ${Number(p.den) || 1}, ${t}, ${c.selfVar});`]; },
        es: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; return [`${t}.pbReduceHP(${t}.totalhp * ${Number(p.num) || 1} / ${Number(p.den) || 1}) if ${t}`]; }
    },
    chainModify: {
        label: 'Multiply the value by __/__ (__)', category: 'Calculation', params: [
            { key: 'num', type: 'number', default: 1.5, step: 0.1 }, { key: 'den', type: 'number', default: 1, min: 1 },
            { key: 'answer', type: 'select', options: [{ value: 'yes', label: 'and stop here' }, { value: 'no', label: 'and carry on' }], default: 'yes' }
        ],
        sd: (_c, p) => { const den = Number(p.den) || 1; const call = `this.chainModify(${den === 1 ? (Number(p.num) || 1) : `[${Number(p.num) || 1}, ${den}]`});`; return [p.answer === 'no' ? call : `return ${call}`]; },
        es: (_c, p) => [`mults[:power_multiplier] *= ${(Number(p.num) || 1) / (Number(p.den) || 1)}`]
    },
    stopEffect: {
        label: 'Stop here and answer __', category: 'Functions', params: [{ key: 'answer', type: 'select', options: ['nothing', 'false', 'null', 'true', 'NOT_FAIL', '0'].map(v => ({ value: v, label: v })), default: 'nothing' }],
        sd: (_c, p) => { const a = String(p.answer ?? 'nothing'); return [a === 'nothing' ? 'return;' : a === 'NOT_FAIL' ? 'return this.NOT_FAIL;' : /^(null|false|true|-?\d+)$/.test(a) ? `return ${a};` : 'return;']; },
        es: (_c, p) => [p.answer === 'false' || p.answer === 'null' ? 'next false' : 'next']
    },
    moveNeverMisses: {
        label: 'This move cannot miss', category: 'Battle Actions', params: [] as any[],
        sd: (c) => [`${c.moveVar || 'move'}.accuracy = true;`],
        es: (c) => [`# ${c.moveVar || 'move'} cannot miss`]
    },
    setMoveField: {
        label: 'Set the move’s __ to __', category: 'Battle Actions', params: [{ key: 'field', type: 'text', default: 'priority' }, { key: 'value', type: 'text', default: '1' }],
        sd: (c, p) => {
            const value = String(p.value ?? '');
            const safe = /^(-?\d+(\.\d+)?|true|false|["'][\w-]+["'])$/.test(value) ? value : 'null';
            return [`${c.moveVar || 'move'}.${safeProperty(p.field)} = ${safe};`];
        },
        es: (c, p) => [`# set ${safeProperty(p.field)} on ${c.moveVar || 'move'}`]
    },
    battleLog: {
        label: 'Add to the battle log: __', category: 'Other / Output', params: [{ key: 'args', type: 'code', default: '"-message", "Hello"' }],
        sd: (_c, p) => [`this.add(${String(p.args || '"-message"')});`],
        es: (_c, p) => SD_ONLY([`this.add(${String(p.args || '')});`])
    },
    battleHint: {
        label: 'Show a hint: __', category: 'Other / Output', params: [{ key: 'args', type: 'code', default: '"Hello"' }],
        sd: (_c, p) => [`this.hint(${String(p.args || '""')});`],
        es: (_c, p) => SD_ONLY([`this.hint(${String(p.args || '')});`])
    },
    pokemonAct: {
        label: '__ does __', category: 'Battle Actions', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'self' },
            { key: 'verb', type: 'select', options: [{ value: 'clearBoosts', label: 'clear its stat stages' }, { value: 'useItem', label: 'use its item' }, { value: 'eatItem', label: 'eat its item' }, { value: 'takeItem', label: 'lose its item' }, { value: 'faint', label: 'faint' }, { value: 'forceSwitch', label: 'switch out' }], default: 'useItem' }
        ],
        sd: (c, p) => [`${p.target === 'foe' ? c.foeVar : c.selfVar}.${['clearBoosts', 'useItem', 'eatItem', 'takeItem', 'faint', 'forceSwitch'].includes(p.verb) ? p.verb : 'useItem'}();`],
        es: (c, p) => SD_ONLY([`${p.target === 'foe' ? c.foeVar : c.selfVar}.${p.verb}();`])
    },
    setEffectMemory: {
        label: 'Remember __ as __', category: 'Variables', params: [{ key: 'field', type: 'text', default: 'triggered' }, { key: 'value', type: 'text', default: 'true' }],
        sd: (_c, p) => [`this.effectState.${safeProperty(p.field)} = ${/^(true|false|-?\d+)$/.test(String(p.value)) ? p.value : 'true'};`],
        es: (_c, p) => SD_ONLY([`this.effectState.${safeProperty(p.field)} = ${p.value};`])
    },
    addEffect: {
        label: 'Give __ the effect __ (from __)', category: 'Battle Effects', params: [
            { key: 'target', type: 'select', options: TARGETS, default: 'foe' }, { key: 'id', type: 'text', default: 'flinch' },
            { key: 'source', type: 'select', options: [{ value: 'none', label: 'no one named' }, ...TARGETS], default: 'none' }
        ],
        sd: (c, p) => { const t = p.target === 'foe' ? c.foeVar : c.selfVar; const from = p.source === 'self' ? c.selfVar : p.source === 'foe' ? c.foeVar : ''; return [`${t}.addVolatile('${safeEffectId(p.id)}'${from ? `, ${from}` : ''});`]; },
        es: (c, p) => SD_ONLY([`addVolatile('${safeEffectId(p.id)}')`])
    },
    removeEffect: {
        label: 'Take the effect __ off __', category: 'Battle Effects', params: [{ key: 'id', type: 'text', default: 'flinch' }, { key: 'target', type: 'select', options: TARGETS, default: 'self' }],
        sd: (c, p) => [`${p.target === 'foe' ? c.foeVar : c.selfVar}.removeVolatile('${safeEffectId(p.id)}');`],
        es: (c, p) => SD_ONLY([`removeVolatile('${safeEffectId(p.id)}')`])
    },
    battleAttr: {
        label: 'Mark the last move in the log: __', category: 'Other / Output', params: [{ key: 'args', type: 'text', default: '"[still]"' }],
        sd: (_c, p) => [`this.attrLastMove(${codeArgs(p.args, '"[still]"')});`],
        es: (_c, p) => SD_ONLY([`this.attrLastMove(${codeArgs(p.args)});`])
    },
    answerMovePower: {
        label: 'Answer the move’s power x __', category: 'Calculation', params: [{ key: 'factor', type: 'number', default: 2, step: 0.1 }],
        sd: (c, p) => { const f = Number(p.factor) || 1; const mv = c.moveVar || 'move'; return [f === 1 ? `return ${mv}.basePower;` : `return ${mv}.basePower * ${f};`]; },
        es: (_c, p) => [`next power * ${Number(p.factor) || 1}`]
    },
    answerRisingPower: {
        label: 'Answer __ x the hit number', category: 'Calculation', params: [{ key: 'base', type: 'number', default: 20, min: 0 }],
        sd: (c, p) => [`return ${Number(p.base) || 0} * ${c.moveVar || 'move'}.hit;`],
        es: (_c, p) => SD_ONLY([`return ${Number(p.base) || 0} * move.hit;`])
    },
    answerNumber: {
        label: 'Answer the number __', category: 'Calculation', params: [{ key: 'value', type: 'number', default: 0 }],
        sd: (_c, p) => [`return ${Number(p.value) || 0};`],
        es: (_c, p) => [`next ${Number(p.value) || 0}`]
    },
    moveStatus: { label: 'Give the target __', category: 'Move effects', params: [condParam('status', 'status', 'par')], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: status ${p.status}`] },
    moveVolatile: { label: 'Give the target the effect __', category: 'Move effects', params: [{ key: 'volatile', type: 'text', default: 'confusion' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: ${p.volatile}`] },
    moveBoost: { label: 'Change the target’s __ by __', category: 'Move effects', params: [{ key: 'stat', type: 'select', options: MOVE_STATS, default: 'atk' }, { key: 'stages', type: 'number', default: -1, min: -6, max: 6 }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: ${p.stat} ${p.stages}`] },
    moveSelfBoost: { label: 'Change the user’s __ by __', category: 'Move effects', params: [{ key: 'stat', type: 'select', options: MOVE_STATS, default: 'atk' }, { key: 'stages', type: 'number', default: 1, min: -6, max: 6 }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: user ${p.stat} ${p.stages}`] },
    moveDrain: { label: 'Heal the user by __/__ of the damage', category: 'Move effects', params: [{ key: 'num', type: 'number', default: 1, min: 1 }, { key: 'den', type: 'number', default: 2, min: 1 }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: drain ${p.num}/${p.den}`] },
    moveRecoil: { label: 'Hurt the user by __/__ of the damage', category: 'Move effects', params: [{ key: 'num', type: 'number', default: 1, min: 1 }, { key: 'den', type: 'number', default: 3, min: 1 }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: recoil ${p.num}/${p.den}`] },
    moveHeal: { label: 'Heal by __/__ of max HP', category: 'Move effects', params: [{ key: 'num', type: 'number', default: 1, min: 1 }, { key: 'den', type: 'number', default: 2, min: 1 }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: heal ${p.num}/${p.den}`] },
    moveCritRatio: { label: 'Critical-hit stage __', category: 'Move effects', params: [{ key: 'ratio', type: 'number', default: 2, min: 1, max: 6 }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: crit stage ${p.ratio}`] },
    moveWeather: { label: 'Start the weather __', category: 'Move effects', params: [{ key: 'id', type: 'text', default: 'raindance' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: weather ${p.id}`] },
    moveTerrain: { label: 'Start the terrain __', category: 'Move effects', params: [{ key: 'id', type: 'text', default: 'electricterrain' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: terrain ${p.id}`] },
    moveSideCondition: { label: 'Put __ on a side of the field', category: 'Move effects', params: [{ key: 'id', type: 'text', default: 'stealthrock' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: side ${p.id}`] },
    moveSwitchUser: { label: 'The user switches out', category: 'Move effects', params: [] as any[], sd: MOVE_EFFECT_SD, es: () => ['# effect: the user switches out'] },
    moveForceSwitch: { label: 'The target is forced out', category: 'Move effects', params: [] as any[], sd: MOVE_EFFECT_SD, es: () => ['# effect: the target is forced out'] },
    // a flag of the move, the same as the move editor's (js/features/move-flags.ts);
    // the list is read each time, so your own flags are in it
    moveFlag: {
        label: 'The move has the flag __', category: 'Move effects', sd: MOVE_EFFECT_SD, es: (_c, p) => [`# flag: ${safeProperty(p.flag)}`],
        params: [{ key: 'flag', type: 'select', default: 'contact', get options() { return allFlags().filter(f => f.key !== 'multihit').map(f => ({ value: f.key, label: f.label })); } }]
    },
    moveChanceStatus: { label: '__% chance to give the target __', category: 'Move effects', params: [{ key: 'chance', type: 'number', default: 30, min: 1, max: 100 }, condParam('status', 'status', 'brn')], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: ${p.chance}% ${p.status}`] },
    moveChanceVolatile: { label: '__% chance to give the target the effect __', category: 'Move effects', params: [{ key: 'chance', type: 'number', default: 30, min: 1, max: 100 }, { key: 'volatile', type: 'text', default: 'flinch' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: ${p.chance}% ${p.volatile}`] },
    moveChanceBoost: { label: '__% chance to change __ by __ on __', category: 'Move effects', params: [{ key: 'chance', type: 'number', default: 10, min: 1, max: 100 }, { key: 'stat', type: 'select', options: MOVE_STATS, default: 'spd' }, { key: 'stages', type: 'number', default: -1, min: -6, max: 6 }, { key: 'target', type: 'select', options: TARGETS, default: 'foe' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# effect: ${p.chance}% ${p.stat} ${p.stages}`] },
    moveDataRaw: { label: 'Move data: __ is __', category: 'Move effects', params: [{ key: 'field', type: 'text', default: 'selfdestruct' }, { key: 'value', type: 'text', default: '"always"' }], sd: MOVE_EFFECT_SD, es: (_c, p) => [`# data: ${safeProperty(p.field)}`] }
});

// Give every event the same broad visual vocabulary. The target-specific
// compiler may still emit starter comments for operations that need engine
// customization.
Object.values<any>(TRIGGERS).forEach(t => { t.allowed = Object.keys(ACTIONS); });

const BLOCK_GROUPS = [
    { label:'Logic', color:'purple', items:['if','repeat','forEach','compareLogic','variableCompare','andLogic','orLogic','notLogic'] },
    { label:'Variables', color:'orange', items:['setVariable','changeVariable','getVariable','localVariable','globalVariable'] },
    { label:'Values', color:'green', items:['numberValue','booleanValue','stringValue','pokemonValue','moveValue','abilityValue','itemValue','statValue','hpValue','maxHpValue','damageTakenValue','randomNumberValue','turnNumberValue'] },
    { label:'Functions', color:'cyan', items:['callFunction','returnValue','parameters','getProperty','setProperty'] },
    { label:'Battle Actions', color:'blue', items:['damage','heal','boostStat','setStatValue','changeStatValue','setStatus','inflictStatus','changeType','changeAbility','changeForm','switchPokemon','setWeather','setTerrain','setWeatherTerrain','setHazard','removeHazard','clearTerrainWeather','changePriority','addVolatile','setVolatile','removeVolatile','setShield','changeTypeToMoveType','setMoveType','multiplyMovePower','setMovePower','absorbMove','redirectMove','resetStatStages','copyStatStages','setAbility','suppressAbility'] },
    { label:'Battle Effects', color:'blue', items:['applyBattleEffect','removeBattleEffect','setBattleEffectProperty'] },
    { label:'Items', color:'blue', items:['setItem','removeItem','swapItems','restoreItem'] },
    // moveSwitchUser stays for programs that have it; the Pivot flag is the switch-out now
    { label:'Move effects', color:'blue', items:['moveFlag','moveStatus','moveVolatile','moveBoost','moveSelfBoost','moveDrain','moveRecoil','moveHeal','moveCritRatio','moveWeather','moveTerrain','moveSideCondition','moveForceSwitch','moveChanceStatus','moveChanceVolatile','moveChanceBoost','moveDataRaw'] },
    { label:'Raw Code', color:'gray', items:['customCode','showdownCode','battleLog','battleHint','battleAttr'] },
    { label:'Calculation', color:'blue', items:['multiplyStat','multiplyDamage','multiplyAccuracy','ignoreStatStages','chainModify','answerMovePower','answerRisingPower','answerNumber','healFraction','damageFraction','stopEffect','moveNeverMisses','setMoveField','pokemonAct','setEffectMemory','addEffect','removeEffect'] },
    { label:'Other / Output', color:'gray', items:['cureStatus','showMessage','dealDamage','healDamage','setWeather','setTerrain','changeType'] }
];
// The palette listed twelve event keys, and TRIGGERS defined none of them --
// they were the runtime's alias names, not the editor's. The intersection was
// empty, so the Events group rendered blank and no event block could be added
// at all. These are the canonical keys, every one of which TRIGGERS defines.
const EVENT_GROUP = { label:'Events', color:'gold', items:[
    'switchIn', 'switchOut', 'turnStart', 'residual',
    'beforeMove', 'afterMove', 'damagingHit', 'onContact', 'onFaint', 'onStatus',
    'statModify', 'damageModify', 'accuracyModify', 'statStageIgnore', 'moveImmunity',
    'moveTypeChange', 'moveIncoming', 'drawIn',
    'moveData', 'moveUsed', 'moveHit', 'movePower', 'moveChange', 'sdHook',
    'condStart', 'condEachTurn', 'condBeforeMove', 'condMovePower', 'condEnd'
] };
const EVENT_KEYS = new Set(EVENT_GROUP.items);

// ==================== AST helpers ====================
function makeActionBlock(type): any {
    const def = ACTIONS[type]; if (!def) return null;
    const params: Record<string, any> = {}; (def.params || []).forEach(p => params[p.key] = p.default);
    return { id: uid(), kind: 'action', action: type, params };
}
function makeIfBlock(): any {
    const firstKey = Object.keys(CONDITIONS)[0]; const def = CONDITIONS[firstKey];
    const condParams: Record<string, any> = {}; (def.params || []).forEach(p => condParams[p.key] = p.default);
    return { id: uid(), kind: 'if', condition: firstKey, condParams, then: [] as any[], else: [] as any[] };
}
function makeEventBlock(trigger): any {
    const def = TRIGGERS[trigger] || TRIGGERS.switchIn;
    const params: Record<string, any> = {}; (def.params || []).forEach(p => params[p.key] = p.default);
    return { id: uid(), kind: 'event', trigger: trigger || 'switchIn', triggerParams: params, body: [] as any[], pos: { x: 24, y: 24 } };
}
/** The event an empty program starts with: a move's is "What this move does", a condition's "It starts". */
const firstTrigger = (kind: string) => (kind === 'condition' ? 'condStart' : kind === 'move' ? 'moveData' : 'switchIn');
/** `first` is the event an empty program starts with (firstTrigger). */
function normalizeAbilityBlocks(raw, first = 'switchIn') {
    const src = raw ? JSON.parse(JSON.stringify(raw)) : null;
    if (src && Array.isArray(src.triggers)) {
        src.triggers = src.triggers.filter(e => e && TRIGGERS[e.trigger]).map((e,i) => {
            e.kind = 'event'; e.body = Array.isArray(e.body) ? e.body : []; e.triggerParams = e.triggerParams || {};
            (TRIGGERS[e.trigger].params || []).forEach(p => { if (!(p.key in e.triggerParams)) e.triggerParams[p.key] = p.default; });
            e.pos = e.pos || { x: 24 + (i%3)*360, y: 24 + Math.floor(i/3)*260 };
            return e;
        });
        if (!src.triggers.length) src.triggers = [makeEventBlock(first)];
        src.loose = Array.isArray(src.loose) ? src.loose : [];
        return src;
    }
    const key = src?.trigger && TRIGGERS[src.trigger] ? src.trigger : first;
    const ev = makeEventBlock(key);
    ev.body = Array.isArray(src?.body) ? src.body : [];
    ev.triggerParams = src?.triggerParams || ev.triggerParams;
    return { version: 3, triggers: [ev], loose: [] as any[] };
}
function getAbilityRootEvents() { return Array.isArray(abState?.triggers) ? abState.triggers : []; }
function getAbilityLooseBlocks() { return Array.isArray(abState?.loose) ? abState.loose : (abState ? (abState.loose = []) : []); }
function locateAbilityBlock(id) {
    for (const ev of getAbilityRootEvents()) {
        if (ev.id === id) return { list: getAbilityRootEvents(), index: getAbilityRootEvents().indexOf(ev) };
        const hit = locateBlock(ev.body || [], id);
        if (hit) return hit;
    }
    const loose = getAbilityLooseBlocks();
    const li = loose.findIndex(b => b.id === id);
    if (li >= 0) return { list: loose, index: li };
    return null;
}
function findAbilityBlock(id) { const loc = locateAbilityBlock(id); return loc ? loc.list[loc.index] : null; }
function locateBlock(list, id) {
    for (let i = 0; i < list.length; i++) {
        if (list[i].id === id) return { list, index: i };
        if (list[i].kind === 'if') {
            const inThen = locateBlock(list[i].then, id); if (inThen) return inThen;
            if (list[i].else) { const inElse = locateBlock(list[i].else, id); if (inElse) return inElse; }
        }
    }
    return null;
}
function pruneInvalidBlocks(list, allowed) {
    let changed = false;
    for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        if (b.kind === 'action' && !allowed.includes(b.action)) { list.splice(i, 1); changed = true; continue; }
        if (b.kind === 'if') {
            if (pruneInvalidBlocks(b.then || [], allowed)) changed = true;
            if (pruneInvalidBlocks(b.else || [], allowed)) changed = true;
        }
    }
    return changed;
}

// ==================== compilers ====================
function compileBody(list, ctx, lang, indent) {
    const pad = '\t'.repeat(indent);
    const lines: any[] = [];
    (list || []).forEach(block => {
        if (block.kind === 'if') {
            const cdef = CONDITIONS[block.condition]; if (!cdef) return;
            const expr = lang === 'sd' ? cdef.sd(ctx, block.condParams || {}) : cdef.es(ctx, block.condParams || {});
            if (lang === 'sd') {
                lines.push(`${pad}if (${expr}) {`);
                lines.push(...compileBody(block.then, ctx, lang, indent + 1));
                if (block.else && block.else.length) { lines.push(`${pad}} else {`); lines.push(...compileBody(block.else, ctx, lang, indent + 1)); }
                lines.push(`${pad}}`);
            } else {
                lines.push(`${pad}if ${expr}`);
                lines.push(...compileBody(block.then, ctx, lang, indent + 1));
                if (block.else && block.else.length) { lines.push(`${pad}else`); lines.push(...compileBody(block.else, ctx, lang, indent + 1)); }
                lines.push(`${pad}end`);
            }
        } else if (block.kind === 'action') {
            const def = ACTIONS[block.action]; if (!def) return;
            const stmts = lang === 'sd' ? def.sd(ctx, block.params || {}) : def.es(ctx, block.params || {});
            stmts.forEach(s => lines.push(`${pad}${s}`));
            // A few effects are not a statement inside the handler they are
            // written in -- redirection is its own Showdown hook. Those
            // actions hand back a whole sibling handler, collected here and
            // emitted next to the one being built (see compileShowdownAbility).
            if (lang === 'sd' && def.sdHandler && ctx.extraHandlers) {
                const extra = def.sdHandler(ctx, block.params || {});
                if (extra && !ctx.extraHandlers.includes(extra)) ctx.extraHandlers.push(extra);
            }
        }
    });
    return lines;
}

function getAbilityEvents(ast) {
    if (Array.isArray(ast?.triggers)) return ast.triggers;
    if (ast?.trigger && TRIGGERS[ast.trigger]) return [{ kind:'event', trigger:ast.trigger, triggerParams:ast.triggerParams || {}, body:ast.body || [] }];
    return [];
}
/** What a saved block program does, for the editors' Battle effect section: one row per trigger. */
function describeBlockTriggers(ast): Array<{ label: string; icon: string; blocks: number }> {
    const count = (list) => (Array.isArray(list) ? list : []).reduce((n, b) =>
        n + 1 + Object.values(b || {}).filter(Array.isArray).reduce((m, a) => m + count(a), 0), 0);
    return getAbilityEvents(ast).filter(ev => TRIGGERS[ev.trigger])
        .map(ev => ({ label: TRIGGERS[ev.trigger].label, icon: TRIGGERS[ev.trigger].icon, blocks: count(ev.body) }));
}
/** A block's template ("Heal __ by __% of __") with its values in the blanks. */
function fillBlockLabel(label, defs, values) {
    let i = 0;
    return String(label || '').replace(/__/g, () => {
        const def = (defs || [])[i++];
        if (!def) return '';
        const v = values?.[def.key] ?? def.default;
        const opt = (def.options || []).find(o => String(o.value) === String(v));
        return String(opt ? opt.label : v);
    }).replace(/ +/g, ' ').trim();
}
function describeBlockList(list) {
    return (Array.isArray(list) ? list : []).map(b => {
        if (b?.kind === 'if') {
            const cond = CONDITIONS[b.condition];
            const then = describeBlockList(b.then);
            const other = describeBlockList(b.else);
            if (!cond || !then) return '';
            return `if its ${fillBlockLabel(cond.label, cond.params, b.condParams)}, ${then}${other ? `, otherwise ${other}` : ''}`;
        }
        const def = ACTIONS[b?.action];
        return def ? fillBlockLabel(def.label, def.params, b.params).replace(/^./, c => c.toLowerCase()) : '';
    }).filter(Boolean).join(', then ');
}
/**
 * A "Move effects" block in Smogon's words ("10% chance to burn the target.",
 * "Has 33% recoil."), or '' for a block with no such sentence. `detailed`
 * gives Smogon's long words ("Has a 10% chance to burn the target.").
 */
function moveEffectSentence(b, statusMove: boolean, detailed = false): string {
    const def = ACTIONS[b?.action];
    if (!def || def.category !== 'Move effects') return '';
    const v = (key: string) => b.params?.[key] ?? def.params.find(x => x.key === key)?.default;
    const pctOf = () => Math.round((Number(v('num')) / Math.max(1, Number(v('den')))) * 100);
    const named = (id: string) => (state.sdMoves as any)?.[id]?.name || id;
    const effect = detailed ? effectDetail : effectSentence;
    switch (b.action) {
        case 'moveStatus': return effect({ kind: 'status', status: v('status') }, 100, true);
        case 'moveVolatile': return effect({ kind: 'volatile', volatile: v('volatile') }, 100, true);
        case 'moveBoost': return effect({ kind: 'boost', who: 'target', stat: v('stat'), stages: Number(v('stages')) }, 100, true);
        case 'moveSelfBoost': return effect({ kind: 'boost', who: 'self', stat: v('stat'), stages: Number(v('stages')) }, 100, true);
        case 'moveChanceStatus': return effect({ kind: 'status', status: v('status') }, Number(v('chance')), statusMove);
        case 'moveChanceVolatile': return effect({ kind: 'volatile', volatile: v('volatile') }, Number(v('chance')), statusMove);
        case 'moveChanceBoost': return effect({ kind: 'boost', who: v('target') === 'self' ? 'self' : 'target', stat: v('stat'), stages: Number(v('stages')) }, Number(v('chance')), statusMove);
        case 'moveDrain': return (detailed ? drainDetail : drainSentence)(pctOf());
        case 'moveRecoil': return (detailed ? recoilDetail : recoilSentence)(pctOf());
        case 'moveHeal': return detailed ? healDetail(pctOf(), statusMove) : healSentence(pctOf());
        case 'moveCritRatio': return (detailed ? critDetail : critSentence)(Number(v('ratio')));
        case 'moveWeather': case 'moveTerrain': return detailed ? `If this move is successful, it starts ${named(v('id'))}.` : `Starts ${named(v('id'))}.`;
        case 'moveSideCondition': return detailed ? `If this move is successful, it sets ${named(v('id'))}.` : `Sets ${named(v('id'))}.`;
        case 'moveSwitchUser': return detailed ? 'If this move is successful and the user has not fainted, the user switches out and is replaced immediately by a selected party member.'
            : statusMove ? 'User switches out.' : 'User switches out after damaging the target.';
        case 'moveForceSwitch': return detailed ? 'The target is forced to switch out and be replaced with a random unfainted ally.' : 'Forces the target to switch to a random ally.';
        default: return '';
    }
}
/** What a saved block program does, in words: one sentence per trigger. */
function describeBlockProgram(ast, category = '', detailed = false): string[] {
    return getAbilityEvents(ast).filter(ev => TRIGGERS[ev.trigger]).map(ev => {
        // "What this move does" is the move itself, not a moment in battle:
        // each block is its own sentence, Smogon's where it has one
        if (TRIGGERS[ev.trigger].dataOnly) {
            // flags are described with the move's other flags (autoMoveDesc)
            return (Array.isArray(ev.body) ? ev.body : []).filter(b => b?.action !== 'moveFlag').map(b => moveEffectSentence(b, category === 'Status', detailed)
                || describeBlockList([b]).replace(/^./, c => c.toUpperCase()).replace(/.$/, c => (c ? `${c}.` : ''))).filter(Boolean).join(' ');
        }
        const body = describeBlockList(ev.body);
        if (!body) return '';
        const when = fillBlockLabel(TRIGGERS[ev.trigger].label, TRIGGERS[ev.trigger].params, ev.triggerParams);
        return `When ${when.replace(/^./, c => c.toLowerCase())}: ${body}.`;
    }).filter(Boolean);
}
/**
 * The move's description, written from what it does, the way Smogon writes
 * them: priority, then the hit count, then the chosen effect source
 * (modifiers or blocks), then the flags. "No additional effect." when it does
 * nothing more. The short one is Smogon's short description and names only
 * the flags that change what the move does. The `detailed` one is Smogon's
 * long description: whole sentences, every flag, and your own flags.
 */
function autoMoveDesc(draft: any, blocks: any, detailed = false): string {
    const parts: string[] = [];
    const fromBlocks = draft.effectSource === 'blocks';
    // Showdown puts priority first: "Usually goes first. Hits 2-5 times in one turn." (Water Shuriken)
    const priority = Number(draft.priority) || 0;
    if (priority) {
        parts.push(detailed ? `This move has a priority of ${priority > 0 ? `+${priority}` : priority}, so it ${priority > 0 ? 'usually goes before' : 'usually goes after'} moves of a lower priority.`
            : priority >= 2 ? 'Nearly always goes first.' : priority > 0 ? 'Usually goes first.' : 'Usually goes last.');
    }
    const mh = draft.multihit && typeof draft.multihit === 'object' && 'on' in draft.multihit ? draft.multihit : readMultihit(draft);
    // the hit count, the odds, rising power and the accuracy checks (js/features/multihit.ts)
    if (mh?.on && draft.category !== 'Status') parts.push(multihitDescription({ ...readMultihit({}), ...mh }, draft.basePower, detailed));
    if (fromBlocks) parts.push(...(describeBlockProgram(blocks, draft.category, detailed)));
    else {
        const like = draft.modifiers?.behavesLike;
        const likeName = like ? (state.sdMoves as any)?.[like]?.name || like : '';
        parts.push(...(detailed ? modifierDetail : modifierSummary)(draft.modifiers, draft.category, likeName));
    }
    // the move's flags, and the ones its "What this move does" blocks add
    const flags = { ...(fromBlocks ? moveDataFields(blocks).flags : null), ...(draft.flags || {}) };
    // a critical-hit modifier already says "High critical hit ratio."
    const skip = new Set(!fromBlocks && readModifiers(draft).crit !== 'normal' ? ['highcrit'] : []);
    parts.push(...flagSentences(flags, draft.category, detailed, skip));
    // a move whose only words are its priority still says it does nothing more
    if (parts.length === (priority ? 1 : 0)) parts.push('No additional effect.');
    return parts.join(' ');
}

function compileEssentialsEvent(ev, index = 0) {
    const def = TRIGGERS[ev.trigger]; if (!def) return '';
    const t = def.es(ev); const ctx = { selfVar:t.selfVar, foeVar:t.foeVar, moveVar:t.moveVar };
    const body = compileBody(ev.body || [], ctx, 'es', 2);
    const lines: any[]=[];
    lines.push(`${t.adder}.add(:${toEssentialsAbilityId(ev.trigger)}_${index + 1},`);
    lines.push(`  proc { |${t.args}|`);
    if (t.preamble) lines.push(`    ${t.preamble}`);
    if (body.length) body.forEach(l=>lines.push(`    ${l}`)); else lines.push('    # (empty event)');
    if (t.footer) lines.push(`    ${t.footer}`);
    lines.push('  }'); lines.push(')');
    return lines.join('\n');
}
/** Showdown's `desc` line (the detailed description), or nothing. */
const longDescLine = (entry: any) => String(entry?.longDesc || '').trim() ? `\t\tdesc: ${JSON.stringify(String(entry.longDesc).trim())},\n` : '';

function compileShowdownAbility(ability) {
    const ast = ability && ability.blocks; const events = getAbilityEvents(ast);
    const written = showdownSourceFromRaw(ability?.rawCode);
    // Hand-written only: emit it as the entry's body. Showdown hook syntax is
    // exactly what the box asked for, so there is nothing to translate.
    if (!events.length) {
        if (!written) return null;
        const rawId = toShowdownAbilityId(ability.name);
        const rawDesc = String(ability.desc || '').replace(/"/g, '\\"');
        return `\t${rawId || 'customability'}: {\n\t\tname: "${String(ability.name || '').replace(/"/g, '\\"')}",\n\t\tshortDesc: "${rawDesc}",\n${longDescLine(ability)}${written}\n\t},`;
    }
    const id = toShowdownAbilityId(ability.name);
    const desc = String(ability.desc || '').replace(/"/g, '\\"');
    const groups = new Map();
    // filled by compileBody for actions that are their own hook rather than a
    // line inside someone else's
    const extraHandlers: any[] = [];
    events.forEach(ev => {
        const def = TRIGGERS[ev.trigger]; if (!def) return;
        const t = def.sd(ev); const ctx = { selfVar:t.selfVar, foeVar:t.foeVar, moveVar:t.moveVar, extraHandlers };
        const body = compileBody(ev.body || [], ctx, 'sd', 3);
        const key = `${t.header}|||${t.footer}`;
        if (!groups.has(key)) groups.set(key, { t, bodies: [] as any[] });
        groups.get(key).bodies.push(...body);
        if (t.preamble) groups.get(key).preamble = t.preamble;
    });
    const handlers = [...groups.values()].map(({t,bodies,preamble}: { t?: any; bodies?: any; preamble?: any }) => {
        const pre = preamble ? `\t\t\t${preamble}\n` : '';
        return `\t\t${t.header}\n${pre}${bodies.length ? bodies.join('\n') : '\t\t\t// (empty event)'}\n\t\t${t.footer}`;
    // These are members of an object literal: joined on a bare
    // newline they emitted TypeScript that would not parse.
    }).join(',\n\n');
    const withExtras = extraHandlers.length
        ? [handlers, ...extraHandlers].filter(Boolean).join(',\n\n')
        : handlers;
    // the exports pass a copy with only the picked tab (onlyPickedEffect); the
    // block editor's preview can hold both, and then shows both, blocks first
    const body = written ? `${withExtras},\n${written}` : withExtras;
    return `\t${id || 'customability'}: {\n\t\tname: "${String(ability.name || '').replace(/"/g, '\\"')}",\n\t\tshortDesc: "${desc}",\n${longDescLine(ability)}${body}\n\t},`;
}

// ==================== custom moves and items as mod files ====================
// a mod folder needs moves.ts/items.ts next to abilities.ts, or a signature
// move exports as a name that resolves to nothing
function compileShowdownMove(move) {
    const id = toShowdownAbilityId(move.name);
    if (!id) return null;
    const esc = (v) => String(v || '').replace(/"/g, '\\"');
    // "Behaves like": Showdown's own entry first, then this move's fields over it
    // only the Battle effect tab the switch picked (effectSourceOf): Modifiers, Blocks or Code
    const source = effectSourceOf(move);
    const like = source === 'modifiers' ? behavesLikeOf(move) : '';
    // the move's flags and the ones its "What this move does" blocks add
    const flags = { ...(source === 'blocks' ? moveDataFields(move.blocks).flags : null), ...(move.flags || {}) };
    const modLines = source === 'modifiers' ? showdownModifierLines(move, move.rawCode) : [];
    // the Pivot flag is the switch-out: Showdown says it with selfSwitch
    const pivotLine = flags.pivot && !modLines.some(l => l.includes('selfSwitch:')) && !/\bselfSwitch\b/.test(String(move.rawCode || ''))
        && !(source === 'blocks' && moveDataFields(move.blocks).selfSwitch) ? [`\t\tselfSwitch: true,`] : [];
    const fields = [
        ...(like ? [`\t\t...BaseMoves[${JSON.stringify(like)}],`] : []),
        `\t\tnum: -1,`,
        `\t\tname: "${esc(move.name)}",`,
        `\t\ttype: "${esc(move.type || 'Normal')}",`,
        `\t\tcategory: "${esc(move.category || 'Status')}",`,
        `\t\tbasePower: ${Number(move.basePower) || 0},`,
        `\t\taccuracy: ${move.accuracy === true || move.accuracy === null ? 'true' : (Number(move.accuracy) || 100)},`,
        `\t\tpp: ${Number(move.pp) || 10},`,
        ...(move.noPPBoosts ? [`\t\tnoPPBoosts: true,`] : []),
        `\t\tpriority: ${Number(move.priority) || 0},`,
        `\t\tflags: ${JSON.stringify(showdownMoveFlags({ ...move, flags }))},`,
        ...(String(move.longDesc || '').trim() ? [`\t\tdesc: ${JSON.stringify(String(move.longDesc).trim())},`] : []),
        `\t\tshortDesc: "${esc(move.desc)}",`,
        `\t\ttarget: "${esc(move.target || 'normal')}",`,
        ...showdownMultihitLines(move, move.rawCode),
        ...modLines,
        ...pivotLine,
        ...(source === 'modifiers' ? showdownModifierHandlers(move, id, move.rawCode) : [])
    ];
    const blockBody = source === 'blocks' ? compileShowdownMoveBlocks(move) : null;
    if (blockBody) fields.push(blockBody + ',');
    const written = showdownSourceFromRaw(move.rawCode);
    if (written) fields.push(written);
    return `\t${id}: {\n${fields.join('\n')}\n\t},`;
}

// A move's block program uses the same compiler an ability's does -- the AST,
// the triggers and both backends are shared (see abKind) -- so this is only
// here to reuse it without duplicating the grouping logic.
function compileShowdownMoveBlocks(move) {
    const dataLines = moveDataLines(move?.blocks);
    const events = getAbilityEvents(move?.blocks).filter(ev => !TRIGGERS[ev.trigger]?.dataOnly);
    if (!events.length) return dataLines.length ? dataLines.join('\n').replace(/,$/, '') : null;
    const groups = new Map();
    const extraHandlers: any[] = [];
    events.forEach(ev => {
        const def = TRIGGERS[ev.trigger]; if (!def) return;
        const t = def.sd(ev); const ctx = { selfVar: t.selfVar, foeVar: t.foeVar, moveVar: t.moveVar, extraHandlers };
        const body = compileBody(ev.body || [], ctx, 'sd', 3);
        const key = `${t.header}|||${t.footer}`;
        if (!groups.has(key)) groups.set(key, { t, bodies: [] as any[] });
        groups.get(key).bodies.push(...body);
        if (t.preamble) groups.get(key).preamble = t.preamble;
    });
    if (!groups.size) return null;
    const handlers = [...groups.values()].map(({ t, bodies, preamble }: { t?: any; bodies?: any; preamble?: any }) => {
        const pre = preamble ? `\t\t\t${preamble}\n` : '';
        return `\t\t${t.header}\n${pre}${bodies.length ? bodies.join('\n') : '\t\t\t// (empty event)'}\n\t\t${t.footer}`;
    // These are members of an object literal: joined on a bare
    // newline they emitted TypeScript that would not parse.
    }).join(',\n\n');
    const code = [handlers, ...extraHandlers].filter(Boolean).join(',\n\n');
    return [dataLines.join('\n').replace(/,$/, ''), code].filter(Boolean).join(',\n');
}

/** A move's flags as Showdown means them. The editor's protect, reflectable and snatch say it bypasses them. */
function showdownMoveFlags(move) {
    const flags = { ...(move?.flags || {}) };
    const isStatus = move?.category === 'Status';
    const out: Record<string, number> = {};
    for (const [k, on] of Object.entries(flags)) {
        if (!on || k === 'multihit' || k === 'highcrit' || k === 'pivot' || k === 'protect' || k === 'reflectable' || k === 'snatch') continue;
        out[k === 'thawing' ? 'defrost' : k === 'bypasssub' ? 'bypasssub' : k] = 1;
    }
    if (!flags.protect) out.protect = 1;
    if (isStatus && !flags.reflectable) out.reflectable = 1;
    if (isStatus && !flags.snatch) out.snatch = 1;
    return out;
}

function compileShowdownItem(item) {
    const id = toShowdownAbilityId(item.name);
    if (!id) return null;
    const esc = (v) => String(v || '').replace(/"/g, '\\"');
    const fields = [
        `\t\tnum: -1,`,
        `\t\tname: "${esc(item.name)}",`,
        `\t\tshortDesc: "${esc(item.desc)}",`,
        ...(longDescLine(item) ? [longDescLine(item).trimEnd()] : [])
    ];
    const blockBody = compileShowdownMoveBlocks(item);
    if (blockBody) fields.push(blockBody + ',');
    const written = showdownSourceFromRaw(item.rawCode);
    if (written) fields.push(written);
    return `\t${id}: {\n${fields.join('\n')}\n\t},`;
}

function buildShowdownMovesFile(fakemonList) {
    const moves = collectUsedCustomMovesWithCode(fakemonList);
    if (!moves.length) return null;
    const entries = moves.map(compileShowdownMove).filter(Boolean);
    if (!entries.length) return null;
    // a move that behaves like a main-game one spreads Showdown's own entry (data/moves.ts)
    const base = moves.some(m => effectSourceOf(m) === 'modifiers' && behavesLikeOf(m)) ? `import {Moves as BaseMoves} from '../../moves';\n` : '';
    return `// Made with Woogidex! Custom move logic from the move editor.\n// Drop this into data/mods/<modname>/moves.ts alongside pokedex.ts.\n// This is a strong starting point - read it over before using it live.\n${base}export const Moves: {[k: string]: Partial<import('../../../../sim/dex-moves').MoveData>} = {\n${entries.join('\n')}\n};\n`;
}

function buildShowdownItemsFile(fakemonList) {
    const items = collectUsedCustomItemsWithCode(fakemonList);
    if (!items.length) return null;
    const entries = items.map(compileShowdownItem).filter(Boolean);
    if (!entries.length) return null;
    return `// Made with Woogidex! Custom item logic from the item editor.\n// Drop this into data/mods/<modname>/items.ts alongside pokedex.ts.\n// This is a strong starting point - read it over before using it live.\nexport const Items: {[k: string]: Partial<import('../../../../sim/dex-items').ItemData>} = {\n${entries.join('\n')}\n};\n`;
}

// ==================== custom conditions as a mod file ====================
// A condition's blocks compile with the same backend as an ability's; only
// the handler names differ (status vs field), read from this while it runs.
let compilingCondition: ConditionKind = 'status';
const CONDITION_EFFECT = { status: 'Status', weather: 'Weather', terrain: 'Terrain' };

function compileShowdownCondition(entry) {
    if (!entry || !isConditionKind(entry.kind)) return null;
    const kind: ConditionKind = entry.kind;
    const vanilla = entry.vanillaOf ? VANILLA_CONDITIONS[kind].find(v => v.id === entry.vanillaOf) : null;
    const id = vanilla ? vanilla.sd : conditionSdId(kind, `c:${entry.name}`);
    if (!id) return null;
    const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    compilingCondition = kind;
    const handlers: string[] = [];
    try {
        const events = getAbilityEvents(entry.blocks);
        const groups = new Map();
        const extraHandlers: any[] = [];
        events.forEach(ev => {
            const def = TRIGGERS[ev.trigger]; if (!def) return;
            const t = def.sd(ev); const ctx = { selfVar: t.selfVar, foeVar: t.foeVar, moveVar: t.moveVar, extraHandlers };
            const body = compileBody(ev.body || [], ctx, 'sd', 3);
            const key = `${t.header}|||${t.footer}`;
            if (!groups.has(key)) groups.set(key, { t, bodies: [] as any[] });
            groups.get(key).bodies.push(...body);
            if (t.preamble) groups.get(key).preamble = t.preamble;
        });
        for (const { t, bodies, preamble } of groups.values()) {
            const pre = preamble ? `\t\t\t${preamble}\n` : '';
            handlers.push(`\t\t${t.header}\n${pre}${bodies.length ? bodies.join('\n') : '\t\t\t// (empty event)'}\n\t\t${t.footer}`);
        }
        handlers.push(...extraHandlers.filter(Boolean));
        // a terrain's each-turn handler only runs when the turn's end asks every Pokémon
        if (kind === 'terrain' && events.some(ev => ev.trigger === 'condEachTurn')) handlers.push(`\t\tonResidualOrder: 5,\n\t\tonResidual() {\n\t\t\tthis.eachEvent('Terrain');\n\t\t}`);
    } finally { compilingCondition = 'status'; }
    const written = showdownSourceFromRaw(entry.rawCode);
    if (written) handlers.push(written);
    const duration = Number(entry.duration) || 0;
    const fields = vanilla
        ? ['\t\tinherit: true,']
        : [`\t\tname: "${esc(entry.name)}",`, `\t\teffectType: '${CONDITION_EFFECT[kind]}',`, ...(entry.desc ? [`\t\t// ${String(entry.desc).replace(/\s+/g, ' ').slice(0, 200)}`] : [])];
    if (duration) fields.push(`\t\tduration: ${duration},`);
    const body = [...fields, ...(handlers.length ? [handlers.join(',\n\n') + ','] : [])].join('\n');
    return `\t${id}: {\n${body}\n\t},`;
}

/** data/mods/<mod>/conditions.ts for the conditions the export covers, or null when there are none. */
function buildShowdownConditionsFile(regionId: string | null = null) {
    const entries = conditionsForExport(regionId).map(c => compileShowdownCondition(onlyPickedEffect(c, 'condition'))).filter(Boolean);
    if (!entries.length) return null;
    return `// Made with Woogidex! Your status conditions, weather and terrains.\n// Drop this into data/mods/<modname>/conditions.ts alongside pokedex.ts.\n// Weather and terrains also need a move or ability that sets them.\n// This is a strong starting point - read it over before using it live.\nexport const Conditions: {[k: string]: ModdedConditionData} = {\n${entries.join('\n')}\n};\n`;
}

function compileEssentialsAbility(ability) {
    const ast = ability && ability.blocks; const events = getAbilityEvents(ast);
    if (!events.length) return null;
    return events.map((ev,i)=>compileEssentialsEvent(ev,i)).filter(Boolean).join('\n\n');
}

// worth exporting if it has EITHER a block program or hand-written code --
// only the first used to count, silently dropping raw-code-box entries
function hasExportableCode(lib: any): lib is Record<string, any> {
    if (!lib) return false;
    const blocks = lib.blocks;
    const hasBlocks = !!blocks && ((Array.isArray(blocks.triggers) && blocks.triggers.length) || blocks.trigger);
    return !!hasBlocks || !!String(lib.rawCode || '').trim();
}

/** A custom move with something for Showdown: blocks, code, modifiers or a hit count. */
function customMoveExportable(lib: any): lib is Record<string, any> {
    return hasExportableCode(lib) || (!!lib && (hasModifiers(lib) || lib.multihit != null));
}

function collectUsedCustomAbilitiesWithCode(fakemonList) {
    const seen = new Map();
    (fakemonList || []).forEach(f => (f.abilities || []).forEach(a => {
        if (a && (a.source === 'custom' || a.custom) && a.customId) {
            const found = (state.customAbilities || []).find(x => x.id === a.customId);
            // only the Battle effect tab the switch picked goes out (onlyPickedEffect)
            const lib = found && onlyPickedEffect(found, 'ability');
            if (hasExportableCode(lib) && !seen.has(lib.id)) seen.set(lib.id, lib);
        }
    }));
    return [...seen.values()];
}

// The same, for the other two libraries. A custom move is referenced from a
// Fakemon's learnset and a custom item from its sample sets, so each is found
// where it is actually used rather than exporting the whole library.
function collectUsedCustomMovesWithCode(fakemonList) {
    const seen = new Map();
    (fakemonList || []).forEach(f => (f.learnset || []).forEach(m => {
        if (!m || !(m.source === 'custom' || m.custom)) return;
        const found = (state.customMoves || []).find(x => x.id === m.customId)
            || (state.customMoves || []).find(x => String(x.name || '').toLowerCase() === String(m.name || '').toLowerCase());
        const lib = found && onlyPickedEffect(found, 'move');
        if (customMoveExportable(lib) && !seen.has(lib.id)) seen.set(lib.id, lib);
    }));
    return [...seen.values()];
}

function collectUsedCustomItemsWithCode(fakemonList) {
    const seen = new Map();
    (fakemonList || []).forEach(f => (f.sampleSets || []).forEach(set => {
        if (!set || set.itemCustom !== true) return;
        const found = (state.customItems || []).find(x => x.id === set.itemCustomId)
            || (state.customItems || []).find(x => String(x.name || '').toLowerCase() === String(set.item || '').toLowerCase());
        const lib = found && onlyPickedEffect(found, 'item');
        if (hasExportableCode(lib) && !seen.has(lib.id)) seen.set(lib.id, lib);
    }));
    return [...seen.values()];
}

// ==================== hand-written code, on its way back out ====================
// the raw-code box accepts many shapes (see parseRawEntry in
// js/battle/engine/sd-hooks.ts); a mod file needs one canonical shape, so the
// entry is parsed and rewritten rather than pasted through. functions are
// re-serialised from their own source to keep method-shorthand and arrow forms.
function showdownSourceFromRaw(rawCode, indent = '\t\t') {
    const parsed = parseRawEntry(rawCode);
    if (!parsed.ok || !parsed.entry) return null;
    const lines: any[] = [];
    for (const [key, value] of Object.entries<any>(parsed.entry)) {
        if (typeof value === 'function') {
            const src = String(value).trim();
            // Method shorthand already carries its own name; a function
            // expression or an arrow does not, so it is given one.
            const member = src.startsWith(`${key}(`) || src.startsWith(`${key} (`)
                ? src
                : `${key}: ${src}`;
            lines.push(member.split('\n').map((l, i) => (i === 0 ? indent + l : indent + l)).join('\n') + ',');
        } else if (holdsFunction(value)) {
            // a move's condition, or an item's: JSON would drop the hooks inside it
            lines.push(toSource(key, value).split('\n').map(l => indent + l).join('\n') + ',');
        } else {
            let json;
            try { json = JSON.stringify(value); } catch { continue; }
            if (json === undefined) continue;
            lines.push(`${indent}${key}: ${json},`);
        }
    }
    return lines.length ? lines.join('\n') : null;
}

function buildShowdownAbilitiesFile(fakemonList) {
    const abilities = collectUsedCustomAbilitiesWithCode(fakemonList);
    if (!abilities.length) return null;
    const entries = abilities.map(compileShowdownAbility).filter(Boolean);
    if (!entries.length) return null;
    return `// Made with Woogidex! Ability logic generated from the ability block editor.\n// Drop this into data/mods/<modname>/abilities.ts alongside pokedex.ts.\n// This is a strong starting point - read it over before using it live.\nexport const Abilities: {[k: string]: Partial<import('../../../../sim/dex-abilities').AbilityData>} = {\n${entries.join('\n')}\n};\n`;
}

function buildEssentialsAbilitiesFile(fakemonList) {
    const abilities = collectUsedCustomAbilitiesWithCode(fakemonList);
    if (!abilities.length) return null;
    const entries = abilities.map(compileEssentialsAbility).filter(Boolean);
    if (!entries.length) return null;
    return `#-------------------------------------------------------------------------\n# Made with Woogidex! Ability logic generated from the ability block editor.\n# Targets the modern Battle::AbilityEffects API used by recent Pokemon\n# Essentials versions (v20/v21-style). Method and argument names can differ\n# a little between Essentials versions/forks - if something doesn't compile,\n# compare against an existing ability in your copy of Essentials and adjust.\n# Paste this into its own script section (e.g. "Woogidex Abilities"),\n# placed above Main in the script editor.\n#-------------------------------------------------------------------------\n\n${entries.join('\n\n')}\n`;
}

// ==================== editor UI state ====================
let abState: any = null;       // AST currently being edited
let abAbilityId: any = null;   // library entry id currently being edited
// Which library that id lives in. The whiteboard, the AST format, the
// interpreter and both codegen backends are identical for all three; only the
// list the entry is saved back into and the events on offer differ.
let abKind: 'ability' | 'move' | 'item' | 'condition' = 'ability';
let abContainerRegistry: Record<string, any> = {};
let abDragId: any = null;
let abDragGrabOffset: any = null; // where the cursor grabbed the currently-dragged block, relative to its top-left
let abPreviewTab: 'sd' | 'es' = 'sd';
let abOpenSnapshot = '';       // the program as it was when the editor opened, to tell unsaved changes apart
let abPendingRawCode = '';     // code a preset brought that no block holds; it joins the entry on Save

// opens the ability block editor as its own full page/view rather than a
// small modal; the ability library modal is closed first and reopened once
// the user backs out, so the name/description fields are still there
function normalizeAbilityIfBranches(list) {
    (list || []).forEach(block => {
        if (block && block.kind === 'if') {
            if (!Array.isArray(block.then)) block.then = [];
            if (!Array.isArray(block.else)) block.else = [];
            normalizeAbilityIfBranches(block.then);
            normalizeAbilityIfBranches(block.else);
        }
    });
}

// The library one kind of entry lives in, and the words used about it.
const AB_KINDS = {
    ability: { list: () => state.customAbilities, noun: 'ability', Noun: 'Ability' },
    move:    { list: () => state.customMoves,     noun: 'move',    Noun: 'Move' },
    item:    { list: () => state.customItems,     noun: 'item',    Noun: 'Item' },
    // conditions live in state.folders (js/features/custom-conditions.ts)
    condition: { list: () => (state.folders || []).filter((f: any) => f?.type === CONDITION_KIND), noun: 'condition', Noun: 'Condition' }
};
function abKindInfo(kind = abKind) { return AB_KINDS[kind] || AB_KINDS.ability; }
function abEntry(id = abAbilityId, kind = abKind) {
    return (abKindInfo(kind).list() || []).find(x => x.id === id) || null;
}

function openMoveBlockEditor(id) { openAbilityBlockEditor(id, 'move'); }
function openItemBlockEditor(id) { openAbilityBlockEditor(id, 'item'); }

function openAbilityBlockEditor(customAbilityId, kind: 'ability' | 'move' | 'item' | 'condition' = 'ability') {
    const info = abKindInfo(kind);
    if (!customAbilityId) { api.showToast(`Save the ${info.noun} first, then add its battle code.`, 'info'); return; }
    const ability = (info.list() || []).find(a => a.id === customAbilityId);
    if (!ability) { api.showToast(`Could not find that ${info.noun}.`, 'error'); return; }
    abKind = kind;
    abAbilityId = customAbilityId;
    // a move's flags show as its flag blocks (js/editor/code-to-blocks.ts syncFlagBlocks)
    abState = normalizeAbilityBlocks(kind === 'move' ? syncFlagBlocks(ability.blocks, ability.flags) : ability.blocks, firstTrigger(kind));
    getAbilityRootEvents().forEach(ev => normalizeAbilityIfBranches(ev.body));
    abPreviewTab = 'sd';
    abOpenSnapshot = JSON.stringify(abState);
    abPendingRawCode = '';

    // the block editor is a dialog that slides down over the page you are on
    // (js/app/pages/AbilityBlockEditorPage.tsx); the dialog it came from
    // closes now and opens again when this one closes
    ['custom-ability', 'custom-move', 'custom-item', 'custom-condition', 'custom-entity-chooser'].forEach(closeDialog);
    const view = document.getElementById('ability-block-editor-view');
    if (view) { view.classList.remove('is-closing'); view.style.display = 'block'; }
    document.body.classList.add('ab-editor-open');
    renderAbilityBlockEditor();
}

/** Whether the board differs from what was saved when the editor opened. */
function abilityBlocksDirty() {
    return !!abState && JSON.stringify(abState) !== abOpenSnapshot;
}
function onTopLevelNavigation() {
    // called by the central app navigator whenever another full-page route
    // activates; the editor's Back button uses closeAbilityBlockEditor()
    // instead, so it can restore the ability library.
    const view = document.getElementById('ability-block-editor-view');
    if (!view || view.style.display === 'none') return;
    view.style.display = 'none';
    document.body.classList.remove('ab-editor-open');
    ['custom-ability', 'custom-entity-chooser'].forEach(closeDialog);
    abState = null;
    abAbilityId = null;
    abKind = 'ability';
    abContainerRegistry = {};
    notify();
}

// Backwards-compatible alias for older callers; new navigation should use the
// central activateTopLevelView() lifecycle in app.ts.
function hideAbilityBlockEditorForNavigation() { onTopLevelNavigation(); }

/**
 * Closes the block editor: it slides back up, and the dialog it came from
 * opens again. Unsaved changes ask first, unless `discard` says not to.
 */
async function closeAbilityBlockEditor({ discard = false }: { discard?: boolean } = {}) {
    if (!abState) return;
    if (!discard && abilityBlocksDirty()) {
        const ok = await confirmDialog({ title: 'Close without saving?', message: 'Your changes to these blocks are not saved yet.', confirmLabel: 'Close without saving', cancelLabel: 'Keep editing' });
        if (!ok) return;
    }
    const id = abAbilityId, kind = abKind;
    const view = document.getElementById('ability-block-editor-view');
    const hide = () => {
        if (view) { view.style.display = 'none'; view.classList.remove('is-closing'); }
        document.body.classList.remove('ab-editor-open');
        // back into the dialog this came from, to keep editing the name and description
        if (id) {
            if (kind === 'move') api.openCustomMoveLibraryModal?.(id);
            else if (kind === 'item') api.openCustomItemModal?.(id);
            else if (kind === 'condition') api.openCustomConditionEditor?.(id);
            else api.openCustomAbilityLibraryModal?.(id);
        }
        abState = null; abAbilityId = null; abKind = 'ability'; abContainerRegistry = {};
        notify();
    };
    if (!view || reducedMotion()) { hide(); return; }
    view.classList.add('is-closing');
    setTimeout(hide, 180);
}
function saveAbilityBlockEditor() {
    if (!abState || !abAbilityId) return;
    const entry = abEntry();
    if (!entry) return;
    entry.blocks = JSON.parse(JSON.stringify(normalizeAbilityBlocks(abState, firstTrigger(abKind))));
    if (abPendingRawCode) entry.rawCode = entry.rawCode ? `${entry.rawCode},\n${abPendingRawCode}` : abPendingRawCode;
    abPendingRawCode = '';
    // blocks you just built are the Battle effect that runs (effectSourceOf)
    if (getAbilityEvents(entry.blocks).length) entry.effectSource = 'blocks';
    if (abKind === 'move') {
        // the flag blocks are the move's flags now, in the library and in every learnset
        entry.flags = flagsFromBlocks(entry.blocks, entry.flags);
        // a move that describes itself follows its new blocks and flags
        if (entry.autoDesc) {
            entry.desc = autoMoveDesc(entry, entry.blocks);
            entry.longDesc = autoMoveDesc(entry, entry.blocks, true);
        }
        const follow = (m: any) => { if (m && m.customId === entry.id) { m.flags = { ...entry.flags }; m.effectSource = entry.effectSource; m.desc = entry.desc; m.longDesc = entry.longDesc; } };
        (state.fakemonDB || []).forEach((f: any) => (f.learnset || []).forEach(follow));
        (state.learnset || []).forEach(follow);
        api.updatePreview?.();
    }
    if (abKind !== 'condition') api.settleVanillaCopy?.({ move: 'moves', item: 'items' }[abKind] || 'abilities', entry);
    api.saveToStorage?.();
    api.showToast?.(`${abKindInfo().Noun} battle code saved!`, 'success');
    closeAbilityBlockEditor({ discard: true });
}

function setAbilityBlockTrigger(key) {
    // Legacy API: selecting an event now adds a new event stack instead of
    // replacing the first trigger. This preserves multi-trigger abilities.
    addAbilityEvent(key);
}

function updateAbilityTriggerParam(key, rawValue) {
    if (!abState) return;
    const ev = abState.triggers?.[0];
    if (!ev) return;
    const def = TRIGGERS[ev.trigger];
    const pdef = (def?.params || []).find(p => p.key === key);
    ev.triggerParams[key] = pdef && pdef.type === 'number' ? Number(rawValue) : rawValue;
    renderAbilityBlockEditor();
}

function addAbilityBlock(containerId, type) {
    if (!abState) return;
    const block = type === 'if' ? makeIfBlock() : makeActionBlock(type);
    if (!block) return;
    // Palette clicks create unattached blocks on the whiteboard. They never
    // silently insert themselves into the first event; the user chooses the
    // event/branch by dragging the block there.
    if (containerId === 'root' || containerId === 'loose') {
        // parked right of the events, under the blocks already parked there
        block.pos = freeSpot('loose');
        getAbilityLooseBlocks().push(block);
        showNewBlock(block.id);
    } else {
        const arr = abContainerRegistry[containerId];
        if (!arr) return;
        arr.push(block);
    }
    renderAbilityBlockEditor();
}

function removeAbilityBlock(id) {
    if (!abState || !id) return false;
    const loc = locateAbilityBlock(id);
    if (!loc || !Array.isArray(loc.list) || loc.index < 0) return false;
    loc.list.splice(loc.index, 1);
    if (abDragId === id) abDragId = null;
    if (abPointerDrag?.id === id) abPointerDrag = null;
    renderAbilityBlockEditor();
    return true;
}

function detachAbilityBlockToBoard(id, x, y) {
    if (!abState || !id) return false;
    const block = findAbilityBlock(id);
    const loc = locateAbilityBlock(id);
    if (!block || !loc) return false;
    // event blocks live directly on the board; dragging one should just
    // reposition it, never demote it into the loose/unattached list
    if (block.kind === 'event' || loc.list === getAbilityLooseBlocks()) {
        block.pos = { x: Math.max(12, Number(x) || 12), y: Math.max(12, Number(y) || 12) };
        return true;
    }
    loc.list.splice(loc.index, 1);
    block.pos = { x: Math.max(12, Number(x) || 12), y: Math.max(12, Number(y) || 12) };
    getAbilityLooseBlocks().push(block);
    return true;
}
function moveAbilityBlock(id, dir) {
    if (!abState) return;
    const loc = locateAbilityBlock(id);
    if (!loc) return;
    const newIndex = loc.index + Number(dir);
    if (newIndex < 0 || newIndex >= loc.list.length) return;
    const [item] = loc.list.splice(loc.index, 1);
    loc.list.splice(newIndex, 0, item);
    renderAbilityBlockEditor();
}
function updateAbilityBlockParam(id, key, rawValue) {
    if (!abState) return;
    const block = findAbilityBlock(id); if (!block) return;
    const def = ACTIONS[block.action]; const pdef = (def?.params || []).find(p => p.key === key);
    block.params[key] = pdef && pdef.type === 'number' ? Number(rawValue) : rawValue;
    renderAbilityBlockEditor(true);
}
function updateAbilityIfCondition(id, conditionId) {
    if (!abState || !CONDITIONS[conditionId]) return;
    const block = findAbilityBlock(id); if (!block) return;
    block.condition = conditionId;
    const def = CONDITIONS[conditionId];
    const params: Record<string, any> = {}; (def.params || []).forEach(p => params[p.key] = p.default);
    block.condParams = params;
    renderAbilityBlockEditor(true);
}
function updateAbilityIfCondParam(id, key, rawValue) {
    if (!abState) return;
    const block = findAbilityBlock(id); if (!block) return;
    const def = CONDITIONS[block.condition]; const pdef = (def?.params || []).find(p => p.key === key);
    block.condParams[key] = pdef && pdef.type === 'number' ? Number(rawValue) : rawValue;
    renderAbilityBlockEditor(true);
}
function addAbilityElse(id) {
    if (!abState) return;
    const block = findAbilityBlock(id);
    if (block && block.kind === 'if') { block.else = Array.isArray(block.else) ? block.else : []; renderAbilityBlockEditor(); }
}
function removeAbilityElse(id) {
    // Else is a permanent Scratch-style branch. Keep the API for old callers,
    // but clear its contents rather than removing the branch.
    if (!abState) return;
    const block = findAbilityBlock(id);
    if (block && block.kind === 'if') { block.else = []; renderAbilityBlockEditor(); }
}
function setAbilityBlockPreviewTab(tab) {
    abPreviewTab = tab === 'es' ? 'es' : 'sd';
    notify();
}

// ==================== rendering ====================
// The page is js/app/pages/AbilityBlockEditorPage.tsx, drawn from
// abilityBlockView(); the board's layout rules are in ./ability-board-model.ts.

// ==================== freeform whiteboard interaction ====================
// visual x/y position is presentation-only; the AST array still controls
// execution order, so moving a block never silently changes behavior
let abPointerDrag: any = null;

function getAbilityBlockById(id) {
    return abState ? findAbilityBlock(id) : null;
}



function startAbilityBlockMove(event, id, containerId) {
    if (!abState || event.button !== 0) return;

    // Never start a drag when the user clicked an actual control.
    if (event.target.closest('button, input, select, textarea, a')) return;

    const block = getAbilityBlockById(id);
    const el = event.currentTarget?.closest?.('.ab-block');
    if (!block || !el) return;

    const rect = el.getBoundingClientRect();
    const workspace = document.getElementById('ab-workspace');
    if (!workspace) return;

    abPointerDrag = {
        id,
        containerId,
        pointerId: event.pointerId,
        grabX: event.clientX - rect.left,
        grabY: event.clientY - rect.top,
        originalPosition: el.style.position,
        originalLeft: el.style.left,
        originalTop: el.style.top,
        originalWidth: el.style.width,
        originalZIndex: el.style.zIndex,
        originalPointerEvents: el.style.pointerEvents,
        el,
        moved: false
    };

    // While dragging, fixed positioning makes the visual block independent
    // of whichever nested .ab-container it came from.
    el.style.position = 'fixed';
    const z = effectiveZoom();
    el.style.left = `${rect.left / z}px`;
    el.style.top = `${rect.top / z}px`;
    el.style.width = `${rect.width / z}px`;
    el.style.zIndex = '10000';
    el.style.pointerEvents = 'none';
    el.classList.add('ab-dragging');
    document.body.classList.add('ab-is-dragging');

    try { el.setPointerCapture(event.pointerId); } catch (e: any) {}
    highlightConnectionTargets(block, true);
    event.preventDefault();
    event.stopPropagation();
}

function moveAbilityBlockPointer(event) {
    const drag = abPointerDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;

    const dx = event.clientX - (drag.el.getBoundingClientRect().left + drag.grabX);
    const dy = event.clientY - (drag.el.getBoundingClientRect().top + drag.grabY);

    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;

    const block = getAbilityBlockById(drag.id);
    const el = drag.el || document.querySelector(`.ab-block[data-id="${CSS.escape(drag.id)}"]`);
    if (!block || !el) return;

    // Exact screen-space position. This is what makes the block follow the
    // pointer instead of jumping to the top-left of a nested container.
    const left = event.clientX - drag.grabX;
    const top = event.clientY - drag.grabY;

    const z = effectiveZoom();
    el.style.left = `${left / z}px`;
    el.style.top = `${top / z}px`;
    // snapping: the block moves in grid steps while it is dragged, on the
    // same board points it lands on (boardPoint)
    const workspace = snapOn() ? document.getElementById('ab-workspace') : null;
    const at = workspace ? boardPoint(event, drag) : null;
    if (workspace && at) {
        const wr = workspace.getBoundingClientRect();
        el.style.left = `${wr.left / z + at.x}px`;
        el.style.top = `${wr.top / z + at.y}px`;
    }

    // where it would join a stack, shown as a line, if its notch is close to one
    drag.snap = block.kind === 'event' ? null : nearestSnap(block, el);
    showSnapMarker(drag.snap);
}

// ---- snapping ----
// A statement block joins a stack at its top-left notch. The places it can go
// are every gap in every stack it may join: above each block, and after the
// last one. The nearest gap within reach of the dragged block's top-left
// corner wins. Rects are window pixels; the marker is drawn in CSS pixels.
const SNAP_REACH = 44;
type Snap = { containerId: string; beforeId: string | null; x: number; y: number; width: number };

function snapTargets(block): Snap[] {
    const out: Snap[] = [];
    const inside = collectDescendantContainerIdsForDrop(block);
    document.querySelectorAll<HTMLElement>('#ab-workspace .ab-stack[data-container-id]').forEach(stack => {
        const cid = stack.dataset.containerId || '';
        if (!isValidStatementDrop(block, cid) || inside.includes(cid)) return;
        const kids = Array.from(stack.children).filter(k => k.classList.contains('ab-block') && (k as HTMLElement).dataset.id !== block.id) as HTMLElement[];
        for (const k of kids) {
            const r = k.getBoundingClientRect();
            out.push({ containerId: cid, beforeId: k.dataset.id || null, x: r.left, y: r.top, width: r.width });
        }
        const end = stack.querySelector<HTMLElement>(':scope > .ab-connection-slot')?.getBoundingClientRect() || stack.getBoundingClientRect();
        out.push({ containerId: cid, beforeId: null, x: end.left, y: end.top, width: end.width });
    });
    return out;
}

function nearestSnap(block, el: HTMLElement): Snap | null {
    const r = el.getBoundingClientRect();
    const reach = SNAP_REACH * effectiveZoom();
    let best: Snap | null = null, bestD = Infinity;
    for (const t of snapTargets(block)) {
        const d = Math.hypot(r.left - t.x, r.top - t.y);
        if (d < reach && d < bestD) { best = t; bestD = d; }
    }
    return best;
}

function showSnapMarker(snap: Snap | null) {
    let marker = document.getElementById('ab-snap-marker');
    if (!snap) { if (marker) marker.hidden = true; return; }
    if (!marker) {
        marker = document.createElement('div');
        marker.id = 'ab-snap-marker';
        marker.setAttribute('aria-hidden', 'true');
        document.body.appendChild(marker);
    }
    const z = effectiveZoom();
    marker.hidden = false;
    marker.style.left = `${snap.x / z}px`;
    marker.style.top = `${snap.y / z}px`;
    marker.style.width = `${Math.min(snap.width / z, 260)}px`;
}

/** A pointer position as board coordinates (CSS pixels from the board's top-left), for a block grabbed at grabX/grabY. */
function boardPoint(event, drag) {
    const workspace = document.getElementById('ab-workspace');
    if (!workspace) return null;
    const wr = workspace.getBoundingClientRect(), z = effectiveZoom();
    return {
        x: Math.max(12, snapTo((event.clientX - wr.left - drag.grabX) / z)),
        y: Math.max(12, snapTo((event.clientY - wr.top - drag.grabY) / z))
    };
}

function finishAbilityBlockMove(event) {
    const drag = abPointerDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;

    const id = drag.id;
    const block = getAbilityBlockById(id);
    const el = drag.el;

    // the gap its notch was near when let go, as the marker showed it
    let movedInto = false;
    if (drag.moved && drag.snap && block) movedInto = moveBlockIntoContainer(id, drag.snap.containerId, drag.snap.beforeId);

    // Not dropped into a stack: an event or a loose block keeps its new place
    // on the board, and a block pulled out of a stack becomes a loose one there.
    const at = !movedInto && block && drag.moved ? boardPoint(event, drag) : null;
    if (at) detachAbilityBlockToBoard(id, at.x, at.y);

    if (el) {
        el.classList.remove('ab-dragging');
        el.style.position = drag.originalPosition || '';
        el.style.left = drag.originalLeft || '';
        el.style.top = drag.originalTop || '';
        el.style.width = drag.originalWidth || '';
        el.style.zIndex = drag.originalZIndex || '';
        el.style.pointerEvents = drag.originalPointerEvents || '';
    }

    try { el?.releasePointerCapture?.(event.pointerId); } catch (e: any) {}

    highlightConnectionTargets(null, false);
    showSnapMarker(null);
    document.body.classList.remove('ab-is-dragging');
    abPointerDrag = null;
    renderAbilityBlockEditor();
    // a block that joined a stack can be far from where it was parked
    if (movedInto) showNewBlock(id);
}

document.addEventListener('keydown', (event) => {
    if (!abState) return;
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.modal-overlay.active')) {
        event.preventDefault();
        closeAbilityBlockEditor();
        return;
    }
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    const active = document.activeElement;
    if (active && active.closest('input,select,textarea,[contenteditable="true"]')) return;
    const id = abDragId || abPointerDrag?.id;
    if (id) {
        event.preventDefault();
        removeAbilityBlock(id);
    }
});

document.addEventListener('pointermove', moveAbilityBlockPointer);
document.addEventListener('pointerup', finishAbilityBlockMove);
document.addEventListener('pointercancel', finishAbilityBlockMove);





function handlePaletteDragStart(event, type) {
    abDragGrabOffset = null;
    try { event.dataTransfer.setData('text/ability-block', type); event.dataTransfer.effectAllowed = 'copy'; } catch (e: any) {}
}
function handleWorkspaceDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    const workspace = document.getElementById('ab-workspace');
    if (!workspace || !abState) return;
    let type = '', eventType = '', id = '';
    try {
        type = event.dataTransfer.getData('text/ability-block');
        eventType = event.dataTransfer.getData('text/ability-event');
        id = event.dataTransfer.getData('text/ability-block-id') || event.dataTransfer.getData('text/plain') || abDragId || '';
    } catch (e: any) { id = abDragId || ''; }
    const rect = workspace.getBoundingClientRect(), z = effectiveZoom();
    // Use the offset captured where the user actually grabbed the block (if
    // any) so it lands under the cursor instead of snapping its top-left
    // corner to a fixed offset regardless of grab point. Board positions are
    // CSS pixels; the pointer and the rect are window pixels.
    const offset = abDragGrabOffset || { x: 90 * z, y: 24 * z };
    const x = Math.max(12, (event.clientX - rect.left - offset.x) / z);
    const y = Math.max(12, (event.clientY - rect.top - offset.y) / z);
    if (eventType) {
        const block = makeEventBlock(eventType);
        if (block) { block.pos = { x, y }; getAbilityRootEvents().push(block); }
    } else if (id) {
        // A block released on the board is explicitly detached from its current
        // event/branch and becomes a loose whiteboard block. This is the
        // inverse of snapping it into a connection slot.
        detachAbilityBlockToBoard(id, x, y);
    } else if (type) {
        const block = type === 'if' ? makeIfBlock() : makeActionBlock(type);
        if (block) { block.pos = { x, y }; getAbilityLooseBlocks().push(block); }
    }
    abDragId = null;
    abDragGrabOffset = null;
    renderAbilityBlockEditor();
}
function allowWorkspaceDrop(event) {
    event.preventDefault();
    try {
        event.dataTransfer.dropEffect = (event.dataTransfer.getData('text/ability-block-id') || abDragId) ? 'move' : 'copy';
    } catch (e: any) {}
}

// what the board's parameter dropdowns and the palette are built from
const BOARD_TABLES = {
    TRIGGERS, ACTIONS, CONDITIONS, BLOCK_GROUPS, EVENT_GROUP,
    // Some parameter dropdowns depend on a sibling parameter's value
    // (which properties a volatile effect exposes, for instance), so the
    // board asks rather than being handed a fixed list.
    resolveOptions: (pdef, values) => pdef.dynamic === 'volatile-property'
        ? volatilePropertyOptions(values.effect || values.volatile || 'stockpile')
        : String(pdef.dynamic || '').startsWith('condition:')
            ? [...conditionOptions(pdef.dynamic.slice(10) as ConditionKind), ...(pdef.extra || [])]
            : (pdef.options || [])
};

function addAbilityEvent(trigger) {
    if (!abState || !TRIGGERS[trigger]) return;
    const block = makeEventBlock(trigger);
    block.pos = freeSpot('event');
    getAbilityRootEvents().push(block);
    renderAbilityBlockEditor();
    showNewBlock(block.id);
}

/**
 * A free place on the board for a new block, in board coordinates (CSS
 * pixels). An event goes right of every event. A parked block goes right of
 * the events, under the parked blocks. Measured from the drawn board, since
 * a block's size depends on what it holds.
 */
function freeSpot(kind: 'event' | 'loose') {
    const workspace = document.getElementById('ab-workspace');
    if (!workspace) return { x: 32, y: 32 };
    const wr = workspace.getBoundingClientRect(), z = effectiveZoom();
    const boxes = (layer: string) => Array.from(workspace.querySelectorAll(`.ab-free[data-container-id="${layer}"] > .ab-block`))
        .map(el => { const r = el.getBoundingClientRect(); return { right: (r.right - wr.left) / z, bottom: (r.bottom - wr.top) / z }; });
    const events = boxes('root-events');
    const right = Math.max(0, ...events.map(b => b.right));
    if (kind === 'event') return { x: Math.max(32, right + 40), y: 32 };
    const loose = boxes('loose');
    return { x: Math.max(32, right + 40), y: Math.max(32, ...loose.map(b => b.bottom + 20)) };
}

/** Scrolls the board to a block just added, once it is drawn. */
function showNewBlock(id: string) {
    requestAnimationFrame(() => document.querySelector(`#ab-workspace .ab-block[data-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }));
}

function handlePaletteEventDragStart(event, trigger) {
    abDragGrabOffset = null;
    try { event.dataTransfer.setData('text/ability-event', trigger); event.dataTransfer.effectAllowed='copy'; } catch(e: any) {}
}


function isValidStatementDrop(block, containerId) {
    if (!block) return false;
    if (containerId === 'root') return block.kind === 'event';
    return block.kind === 'action' || block.kind === 'if';
}

function collectDescendantContainerIdsForDrop(block, out: any[] = []) {
    if (!block) return out;
    if (block.kind === 'event') { out.push(block.id + ':body'); (block.body || []).forEach(child => collectDescendantContainerIdsForDrop(child, out)); return out; }
    if (block.kind !== 'if') return out;
    out.push(block.id + ':then');
    (block.then || []).forEach(child => collectDescendantContainerIdsForDrop(child, out));
    if (block.else) {
        out.push(block.id + ':else');
        block.else.forEach(child => collectDescendantContainerIdsForDrop(child, out));
    }
    return out;
}

function moveBlockIntoContainer(blockId, containerId, beforeId: any = null) {
    if (!abState || !blockId || !containerId) return false;
    const block = findAbilityBlock(blockId);
    if (!block || containerId === 'root' && !isValidStatementDrop(block, containerId)) return false;
    if (collectDescendantContainerIdsForDrop(block).includes(containerId)) return false;
    const dest = abContainerRegistry[containerId];
    const loc = locateAbilityBlock(blockId);
    if (!dest || !loc) return false;
    const [item] = loc.list.splice(loc.index, 1);
    let idx = dest.length;
    if (beforeId) {
        const found = dest.findIndex(x => x.id === beforeId);
        if (found >= 0) idx = found;
    }
    // If moving within the same list, account for the removed item.
    if (loc.list === dest && loc.index < idx) idx--;
    dest.splice(Math.max(0, idx), 0, item);
    item.pos = item.pos || { x: 12, y: 12 };
    return true;
}

function handleBlockConnectionDragStart(event, id) {
    abDragId = id;
    // Remember exactly where within the block the user grabbed it, so
    // dropping it lands under the cursor instead of snapping to a fixed
    // offset (which produced the "weird snapping" jump-on-drop bug).
    const rect = event.currentTarget.getBoundingClientRect();
    abDragGrabOffset = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    try {
        event.dataTransfer.setData('text/ability-block-id', id);
        event.dataTransfer.setData('text/plain', id);
        event.dataTransfer.effectAllowed = 'move';
    } catch (e: any) {}
    const block = getAbilityBlockById(id);
    highlightConnectionTargets(block, true);
    event.currentTarget.classList.add('ab-dragging');
}
function handleBlockConnectionDragEnd(event) {
    event.currentTarget.classList.remove('ab-dragging');
    highlightConnectionTargets(null, false);
    abDragId = null;
    abDragGrabOffset = null;
}

function getDraggedAbilityBlockId(event) {
    if (abDragId) return abDragId;
    try { return event?.dataTransfer?.getData('text/ability-block-id') || ''; } catch (e: any) { return ''; }
}
function handleConnectionDragOver(event, containerId) {
    event.preventDefault();
    event.stopPropagation();
    const slot = event.currentTarget;
    const type = slot.dataset.accept || 'statement';
    const id = getDraggedAbilityBlockId(event);
    const dragging = id ? getAbilityBlockById(id) : null;
    let paletteType = ''; let paletteEvent = '';
    try { paletteType = event.dataTransfer.getData('text/ability-block'); paletteEvent = event.dataTransfer.getData('text/ability-event'); } catch (e: any) {}
    const paletteBlock = paletteType ? (paletteType === 'if' ? makeIfBlock() : makeActionBlock(paletteType)) : (paletteEvent ? makeEventBlock(paletteEvent) : null);
    const candidate = dragging || paletteBlock;
    if (candidate && type === 'statement' && isValidStatementDrop(candidate, containerId) && (!dragging || !collectDescendantContainerIdsForDrop(dragging).includes(containerId))) {
        event.dataTransfer.dropEffect = dragging ? 'move' : 'copy';
        slot.classList.add('ab-drop-valid');
        slot.classList.remove('ab-drop-invalid');
    } else {
        event.dataTransfer.dropEffect = 'none';
        slot.classList.add('ab-drop-invalid');
        slot.classList.remove('ab-drop-valid');
    }
}
function handleConnectionDragLeave(event) {
    event.currentTarget.classList.remove('ab-drop-valid','ab-drop-invalid');
}
function handleConnectionDrop(event, containerId) {
    event.preventDefault();
    event.stopPropagation();
    let id = ''; let type = ''; let eventType = '';
    try {
        id = event.dataTransfer.getData('text/ability-block-id') || event.dataTransfer.getData('text/plain');
        type = event.dataTransfer.getData('text/ability-block'); eventType = event.dataTransfer.getData('text/ability-event');
    } catch (e: any) {}
    if (id) {
        const block = getAbilityBlockById(id);
        if (block && isValidStatementDrop(block, containerId) && !collectDescendantContainerIdsForDrop(block).includes(containerId)) {
            moveBlockIntoContainer(id, containerId);
        }
    } else if (eventType && containerId === 'root') {
        const block = makeEventBlock(eventType); if (block) abContainerRegistry[containerId]?.push(block);
    } else if (type) {
        const block = type === 'if' ? makeIfBlock() : makeActionBlock(type);
        if (block && isValidStatementDrop(block, containerId)) abContainerRegistry[containerId]?.push(block);
    }
    event.currentTarget.classList.remove('ab-drop-valid','ab-drop-invalid');
    abDragId = null;
    renderAbilityBlockEditor();
}

function highlightConnectionTargets(block, active) {
    document.querySelectorAll<HTMLElement>('.ab-connection-slot').forEach(slot => {
        const cid = slot.dataset.containerId;
        const valid = active && block && isValidStatementDrop(block, cid) && !collectDescendantContainerIdsForDrop(block).includes(cid);
        slot.classList.toggle('ab-connect-available', !!valid);
        slot.classList.toggle('ab-connect-unavailable', !!active && !valid);
    });
}

function updateAbilityEventParam(id, key, rawValue) {
    const ev = findAbilityBlock(id); if (!ev || ev.kind !== 'event') return;
    const p = (TRIGGERS[ev.trigger]?.params || []).find(x => x.key === key);
    ev.triggerParams[key] = p?.type === 'number' ? Number(rawValue) : rawValue; renderAbilityBlockEditor(true);
}

/** The compiled preview of what's on the board, in both languages. */
function abilityBlockPreview() {
    const libAbility = abEntry();
    const previewAbility = { name: libAbility?.name || `Custom${abKindInfo().Noun}`, desc: libAbility?.desc || '', blocks: abState };
    let sd, es;
    const previewEntry = { ...libAbility, ...previewAbility };
    try {
        sd = (abKind === 'condition' ? compileShowdownCondition({ ...libAbility, blocks: abState })
            : abKind === 'move' ? compileShowdownMove(previewEntry)
                : abKind === 'item' ? compileShowdownItem(previewEntry)
                    : compileShowdownAbility(previewAbility)) || '// Add some blocks to see generated code.';
    }
    catch (e: any) { sd = '// Could not generate preview: ' + e.message; }
    try { es = compileEssentialsAbility(previewAbility) || '# Add some blocks to see generated code.'; }
    catch (e: any) { es = '# Could not generate preview: ' + e.message; }
    return { sd, es };
}

/**
 * Everything the block editor page shows, or null when nothing is open.
 */
function abilityBlockView(): null | { kind: 'ability'|'move'|'item'|'condition', Noun: string, name: string, dirty: boolean, events: any[], loose: any[], tables: any, previewTab: 'sd'|'es', sd: string, es: string } {
    if (!abState) return null;
    const info = abKindInfo();
    return {
        kind: abKind, Noun: info.Noun, name: abEntry()?.name || '', dirty: abilityBlocksDirty(),
        events: getAbilityRootEvents(), loose: getAbilityLooseBlocks(), tables: BOARD_TABLES,
        previewTab: abPreviewTab, ...abilityBlockPreview()
    };
}

/**
 * Redraws the page after the AST changed. sync: for an edit made from a
 * controlled field (a dropdown), which React would otherwise put back.
 */
function renderAbilityBlockEditor(sync = false) {
    if (!abState) return;
    // Drop targets are resolved through this registry, so it has to describe the
    // whole tree before anything is drawn -- not as a side effect of drawing it.
    abContainerRegistry = buildContainerRegistry({
        'root-events': getAbilityRootEvents(),
        loose: getAbilityLooseBlocks()
    });
    if (sync) notifySync(); else notify();
}

const BLOCK_COMPILER: BlockCompiler = {
    action: (name, ctx, params) => ACTIONS[name]?.sd ? ACTIONS[name].sd(ctx, params) : [],
    condition: (name, ctx, params) => CONDITIONS[name]?.sd ? String(CONDITIONS[name].sd(ctx, params)) : '',
    trigger: (key, params) => TRIGGERS[key]?.sd ? TRIGGERS[key].sd({ triggerParams: params }) : null,
    conditionValue: (kind, sdId) => VANILLA_CONDITIONS[kind].find(v => v.sd === sdId)?.id ?? null,
    isVolatile: (id) => VOLATILES.some(v => v.value === id && v.value !== 'custom'),
    isFlag: (id) => ['contact', 'bite', 'bullet', 'sound', 'powder', 'punch', 'pulse', 'recharge', 'wind', 'heal', 'protect', 'reflectable', 'defrost', 'dance'].includes(id)
};

/** Blocks for a Showdown entry. Its code is only read as text. See js/editor/code-to-blocks.ts. */
function translateToBlocks(entry: any, kind: EntryKind, conditionKind: ConditionKind = 'status') {
    compilingCondition = conditionKind;
    try { return translateEntry(entry, kind, BLOCK_COMPILER); }
    finally { compilingCondition = 'status'; }
}

/** Puts a translated program on the open board, in place of what is there. */
function applyBlocksToBoard(blocks: any, rawCode = '') {
    if (!abState) return;
    abState = normalizeAbilityBlocks(blocks, firstTrigger(abKind));
    getAbilityRootEvents().forEach(ev => normalizeAbilityIfBranches(ev.body));
    abPendingRawCode = rawCode;
    renderAbilityBlockEditor();
}

export {
    translateToBlocks, applyBlocksToBoard,
    abilityBlockView, updateAbilityEventParam,
    handleConnectionDragOver, handleConnectionDragLeave, handleConnectionDrop,
    handleBlockConnectionDragStart, handleBlockConnectionDragEnd, addAbilityEvent,
    openAbilityBlockEditor, openMoveBlockEditor, openItemBlockEditor, describeBlockTriggers, describeBlockProgram, autoMoveDesc, compileShowdownCondition, buildShowdownConditionsFile, closeAbilityBlockEditor, onTopLevelNavigation, hideAbilityBlockEditorForNavigation, saveAbilityBlockEditor,
    setAbilityBlockTrigger, updateAbilityTriggerParam,
    addAbilityBlock, removeAbilityBlock, moveAbilityBlock,
    updateAbilityBlockParam, updateAbilityIfCondition, updateAbilityIfCondParam,
    addAbilityElse, removeAbilityElse, setAbilityBlockPreviewTab,
    startAbilityBlockMove, moveAbilityBlockPointer, finishAbilityBlockMove,
    handlePaletteDragStart, handlePaletteEventDragStart, handleWorkspaceDrop, allowWorkspaceDrop,
    buildShowdownAbilitiesFile, buildEssentialsAbilitiesFile,
    buildShowdownMovesFile, buildShowdownItemsFile, hasExportableCode, customMoveExportable,
    compileShowdownAbility, compileShowdownMove, compileShowdownItem, compileEssentialsAbility
};
