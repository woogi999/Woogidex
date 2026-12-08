import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rulesOf, rulesForGame, isTweaked, rulesSummary, ppFor, maxPPFor } from '../js/features/game-rules.ts';
import { negotiateCaps } from '../js/battle/net/protocol.ts';

test('a region with no game plays like the main series', () => {
    assert.deepEqual(rulesOf(null), { game: 'mainline', mechanics: { frostbite: false, championsPP: false } });
    assert.equal(rulesOf({ game: { game: 'nope' } }).game, 'mainline');
});

test('a game brings its mechanics, and each one can change by itself', () => {
    assert.equal(rulesForGame('legends-arceus').mechanics.frostbite, true);
    assert.equal(rulesForGame('champions').mechanics.championsPP, true);
    const tweaked = rulesOf({ game: { game: 'champions', mechanics: { frostbite: true, championsPP: 'yes' } } });
    assert.deepEqual(tweaked.mechanics, { frostbite: true, championsPP: true });
    assert.ok(isTweaked(tweaked));
    assert.equal(rulesSummary(tweaked), 'Champions · Frostbite, Champions PP (changed)');
});

test('Champions PP: 8, 12, 16 or 20, with its own exceptions and no PP Ups', () => {
    const on = { championsPP: true };
    assert.deepEqual([5, 10, 15, 20, 30, 40].map(pp => ppFor(pp, 'tackle', on)), [8, 12, 16, 20, 20, 20]);
    assert.equal(ppFor(10, 'protect', on), 8);
    assert.equal(ppFor(15, 'nightslash', on), 20);
    assert.equal(ppFor(10, 'protect', null), 10);
    assert.equal(maxPPFor(10, 'tackle', null), 16);
    assert.equal(maxPPFor(10, 'tackle', on), 12);
});

test('a mechanic runs in an online battle only when both players have it on', () => {
    const base = { moves: 'a', abilities: 'b', items: 'c' };
    const both = negotiateCaps({ ...base, frostbite: true, championsPP: true }, { ...base, frostbite: true });
    assert.deepEqual([both.frostbite, both.championsPP], [true, false]);
    assert.deepEqual(negotiateCaps(base, { ...base, frostbite: true }).frostbite, false);
});
