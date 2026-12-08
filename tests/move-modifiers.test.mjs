import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyModifiers, modifierFields, modifiersFromShowdown, modifierSummary, readModifiers, showdownModifierHandlers, showdownModifierLines } from '../js/features/move-modifiers.ts';

const withEffects = (effects, extra = {}) => ({ ...emptyModifiers(), effects, ...extra });

test('a damaging move gets Showdown secondaries, drain and crit', () => {
    const f = modifierFields(withEffects([
        { kind: 'status', who: 'target', status: 'frz', chance: 30 },
        { kind: 'boost', who: 'self', stat: 'atk', stages: 1, chance: 100 }
    ], { drain: 50, crit: 'high' }), 'Physical');
    assert.deepEqual(f.secondaries, [{ chance: 30, status: 'frz' }, { chance: 100, self: { boosts: { atk: 1 } } }]);
    assert.deepEqual(f.drain, [1, 2]);
    assert.equal(f.critRatio, 2);
    assert.equal(f.status, undefined);
});

test('a status move does its effects outright', () => {
    const f = modifierFields(withEffects([
        { kind: 'status', who: 'target', status: 'tox', chance: 40 },
        { kind: 'boost', who: 'self', stat: 'spe', stages: 2, chance: 100 }
    ], { heal: 50 }), 'Status');
    assert.equal(f.status, 'tox');
    assert.deepEqual(f.self, { boosts: { spe: 2 } });
    assert.deepEqual(f.heal, [1, 2]);
    assert.equal(f.secondaries, undefined);
});

test('nothing set clears every field', () => {
    const f = modifierFields(emptyModifiers(), 'Physical');
    assert.ok(Object.values(f).every(v => v === undefined));
});

test('odd input from an import is cleaned', () => {
    const m = readModifiers({ modifiers: { effects: [{ kind: 'status', status: 'evil', chance: 50 }, { kind: 'boost', stat: 'atk', stages: 99, chance: 500 }], drain: 900, behavesLike: '../x', crit: 'huge' } });
    assert.deepEqual(m.effects, [{ kind: 'boost', who: 'target', stat: 'atk', stages: 6, chance: 100 }]);
    assert.equal(m.drain, 100);
    assert.equal(m.behavesLike, '');
    assert.equal(m.crit, 'normal');
});

test('a main-game move turns into modifiers and back', () => {
    const icebeam = { category: 'Special', secondary: { chance: 10, status: 'frz' } };
    const m = modifiersFromShowdown(icebeam);
    assert.deepEqual(m.effects, [{ kind: 'status', who: 'target', status: 'frz', chance: 10 }]);
    assert.deepEqual(modifierFields(m, 'Special').secondaries, [{ chance: 10, status: 'frz' }]);
    const uturn = modifiersFromShowdown({ selfSwitch: true });
    assert.equal(uturn.selfSwitch, true);
});

test('the summary reads like a move description', () => {
    const lines = modifierSummary(withEffects([{ kind: 'status', who: 'target', status: 'brn', chance: 20 }], { recoil: 33, behavesLike: 'pursuit' }), 'Physical', 'Pursuit');
    assert.deepEqual(lines, ['20% chance to burn the target.', 'Has 33% recoil.', 'Behaves like Pursuit.']);
});

test('Knock Off, Pursuit and "not N times in a row" keep your numbers', () => {
    const m = withEffects([], { knockOff: 1.5, pursuit: 2, noRepeat: 3 });
    const f = modifierFields(m, 'Physical');
    assert.equal(f.knockOff, 1.5);
    assert.equal(f.pursuit, 2);
    assert.equal(f.noRepeat, 3);
    assert.deepEqual(modifierSummary(m, 'Physical'), [
        '1.5x damage if foe holds an item. Removes item.',
        'If a foe is switching out, hits it at 2x power.',
        'Cannot be selected after 2 uses in a row.'
    ]);
    assert.deepEqual(modifierSummary(withEffects([], { noRepeat: 2 }), 'Physical'), ['Cannot be selected the turn after it\'s used.']);
    // a status move has no hit to boost or knock with
    const s = modifierFields(m, 'Status');
    assert.equal(s.knockOff, undefined);
    assert.equal(s.noRepeat, 3);
});

test('odd Knock Off, Pursuit and in-a-row numbers are cleaned', () => {
    const m = readModifiers({ modifiers: { knockOff: 99, pursuit: 0.5, noRepeat: 1 } });
    assert.equal(m.knockOff, 4);
    assert.equal(m.pursuit, 0);
    assert.equal(m.noRepeat, 0);
});

test('the export writes Knock Off, Pursuit and in-a-row handlers with the move id', () => {
    const move = { name: 'Rock "Smash"', category: 'Physical', modifiers: withEffects([], { knockOff: 1.5, pursuit: 2, noRepeat: 2 }) };
    const code = showdownModifierHandlers(move, 'rocksmash').join('\n');
    assert.match(code, /this\.chainModify\(1\.5\)/);
    assert.match(code, /move\.basePower \* 2/);
    assert.match(code, /side\.addSideCondition\('rocksmash', pokemon\)/);
    assert.match(code, /pokemon\.disableMove\('rocksmash'\)/);
    assert.match(code, />= 1\)/);
    // a quote in the name stays inside its string
    assert.match(code, /"\[from\] move: Rock \\"Smash\\""/);
    // a hook the move's own code has is left out
    assert.doesNotMatch(showdownModifierHandlers(move, 'rocksmash', 'onBasePower() {}').join('\n'), /onBasePower/);
});

test('the export skips a field the code already sets', () => {
    const move = { category: 'Physical', modifiers: withEffects([{ kind: 'volatile', who: 'target', volatile: 'flinch', chance: 30 }], { recoil: 25 }) };
    const all = showdownModifierLines(move).join('\n');
    assert.match(all, /secondaries: \[\{"chance":30,"volatileStatus":"flinch"\}\],/);
    assert.match(all, /recoil: \[1,4\],/);
    assert.doesNotMatch(showdownModifierLines(move, 'recoil: [1, 3]').join('\n'), /recoil/);
});

test('the detailed description uses Smogon\'s long words', async () => {
    const { modifierDetail } = await import('../js/features/move-modifiers.ts');
    const lines = modifierDetail(withEffects([
        { kind: 'status', who: 'target', status: 'tox', chance: 100 },
        { kind: 'boost', who: 'self', stat: 'def', stages: -1, chance: 100 },
        { kind: 'boost', who: 'self', stat: 'spd', stages: -1, chance: 100 },
        { kind: 'volatile', who: 'target', volatile: 'flinch', chance: 30 }
    ], { knockOff: 1.5, noRepeat: 2 }), 'Physical');
    assert.deepEqual(lines.slice(0, 3), [
        'Badly poisons the target.',
        "Lowers the user's Defense and Special Defense by 1 stage.",
        'Has a 30% chance to make the target flinch.'
    ]);
    assert.ok(lines.some(l => l.startsWith('If the target is holding an item that can be removed, it is lost and this move\'s power is multiplied by 1.5.')));
    assert.ok(lines.includes('This move cannot be selected if it was the last move used by the user.'));
});

test('only the picked Battle effect tab runs and exports', async () => {
    const { effectSourceOf, onlyPickedEffect } = await import('../js/features/move-modifiers.ts');
    const blocks = { triggers: [{ trigger: 'onHit', body: [{ type: 'x' }] }] };
    const move = { name: 'Zap', category: 'Physical', modifiers: { drain: 50 }, drain: [1, 2], blocks, rawCode: 'onHit() {}' };
    // saved picks win
    assert.equal(effectSourceOf({ ...move, effectSource: 'code' }), 'code');
    assert.equal(effectSourceOf({ ...move, effectSource: 'blocks' }), 'blocks');
    // an old entry with no pick: modifiers, then blocks, then code
    assert.equal(effectSourceOf(move), 'modifiers');
    assert.equal(effectSourceOf({ name: 'A', blocks, rawCode: 'x' }, 'ability'), 'blocks');
    assert.equal(effectSourceOf({ name: 'A', rawCode: 'x' }, 'ability'), 'code');
    // an ability cannot pick Modifiers
    assert.equal(effectSourceOf({ effectSource: 'modifiers', rawCode: 'x' }, 'item'), 'code');
    // a move made before modifiers: its Showdown fields count as modifiers
    assert.equal(effectSourceOf({ name: 'Old', category: 'Physical', drain: [1, 2], rawCode: 'x' }), 'modifiers');

    const asCode = onlyPickedEffect({ ...move, effectSource: 'code' }, 'move');
    assert.equal(asCode.blocks, null);
    assert.equal(asCode.drain, undefined);
    assert.equal(asCode.modifiers, undefined);
    assert.equal(asCode.rawCode, 'onHit() {}');
    const asMods = onlyPickedEffect(move, 'move');
    assert.equal(asMods.blocks, null);
    assert.equal(asMods.rawCode, '');
    assert.deepEqual(asMods.drain, [1, 2]);
    const ability = onlyPickedEffect({ name: 'A', blocks, rawCode: 'x', effectSource: 'blocks' }, 'ability');
    assert.equal(ability.rawCode, '');
    assert.equal(ability.blocks, blocks);
});
