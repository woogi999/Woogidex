import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanStatGuide, statAllowed, snapStat, stepStat, bstCap, limitStat, guideProblems, fitStats } from '../js/features/stat-guide.ts';

const sum = s => Object.values(s).reduce((a, b) => a + b, 0);
const stats = (hp, atk, def, spa, spd, spe) => ({ hp, atk, def, spa, spd, spe });

test('a saved guide is cleaned', () => {
    assert.deepEqual(cleanStatGuide(null), { rule: 'none', bst: null });
    assert.deepEqual(cleanStatGuide({ rule: 'ultra-beast', bst: '590' }), { rule: 'ultra-beast', bst: 590 });
    assert.deepEqual(cleanStatGuide({ rule: 'hack', bst: 600 }), { rule: 'none', bst: 600 });
    assert.deepEqual(cleanStatGuide({ rule: 'mega', bst: 5000 }), { rule: 'mega', bst: null });
    assert.deepEqual(cleanStatGuide({ rule: 'mega', bst: 600.5 }), { rule: 'mega', bst: null });
});

test('each rule allows its own numbers', () => {
    assert.equal(statAllowed('ultra-beast', 97), true);
    assert.equal(statAllowed('ultra-beast', 1), false);
    assert.equal(statAllowed('ultra-beast', 91), false);
    assert.equal(statAllowed('past-paradox', 101), true);
    assert.equal(statAllowed('past-paradox', 100), false);
    assert.equal(statAllowed('future-paradox', 100), true);
    assert.equal(statAllowed('future-paradox', 255), false);
    assert.equal(statAllowed('none', 256), false);
});

test('a value snaps to the nearest allowed one, and steps go to the next one', () => {
    assert.equal(snapStat('ultra-beast', 90), 89);
    assert.equal(snapStat('future-paradox', 255), 254);
    assert.equal(snapStat('past-paradox', 100, 1), 101);
    assert.equal(snapStat('past-paradox', 100, -1), 99);
    assert.equal(stepStat('ultra-beast', 89, 1), 97);
    assert.equal(stepStat('ultra-beast', 2, -1), 2);
});

test('the cap is the target, the Mega limit, or the lower of the two', () => {
    assert.equal(bstCap({ rule: 'none', bst: null }, null), null);
    assert.equal(bstCap({ rule: 'mega', bst: null }, 500), 600);
    assert.equal(bstCap({ rule: 'mega', bst: 570 }, 500), 570);
    assert.equal(bstCap({ rule: 'mega', bst: null }, null), null);
});

test('a stat cannot push the total over the cap', () => {
    const s = stats(100, 100, 100, 100, 100, 50);
    assert.equal(limitStat({ rule: 'none', bst: 570 }, s, 'spe', 200, null), 70);
    assert.equal(limitStat({ rule: 'future-paradox', bst: 570 }, s, 'spe', 69, null), 70);
    assert.equal(limitStat({ rule: 'mega', bst: null }, s, 'spe', 255, 500), 100);
});

test('problems name the rule, the Mega base and the target', () => {
    assert.deepEqual(guideProblems({ rule: 'past-paradox', bst: 570 }, stats(95, 95, 95, 95, 95, 95), null), []);
    assert.equal(guideProblems({ rule: 'past-paradox', bst: null }, stats(96, 95, 95, 95, 95, 95), null).length, 1);
    assert.match(guideProblems({ rule: 'mega', bst: null }, stats(100, 100, 100, 100, 100, 100), null)[0], /base form/);
    assert.match(guideProblems({ rule: 'none', bst: 590 }, stats(100, 100, 100, 100, 100, 80), null)[0], /10 under 590/);
});

test('fit reaches every target under every rule', () => {
    const start = stats(80, 123, 77, 61, 90, 101);
    for (const rule of ['none', 'ultra-beast', 'past-paradox', 'future-paradox']) {
        for (const bst of [570, 590, 670]) {
            const out = fitStats({ rule, bst }, start, null);
            assert.ok(out, `${rule} ${bst}`);
            assert.equal(sum(out), bst, `${rule} ${bst}`);
            for (const v of Object.values(out)) assert.ok(statAllowed(rule, v), `${rule} ${bst}: ${v}`);
        }
    }
});

test('fit keeps the shape: the largest stat stays the largest', () => {
    const out = fitStats({ rule: 'none', bst: 570 }, stats(60, 150, 60, 60, 60, 60), null);
    assert.equal(Math.max(...Object.values(out)), out.atk);
});

test('a Mega with no target only comes down to its limit', () => {
    const out = fitStats({ rule: 'mega', bst: null }, stats(120, 120, 120, 120, 120, 120), 500);
    assert.equal(sum(out), 600);
    const under = fitStats({ rule: 'mega', bst: null }, stats(80, 80, 80, 80, 80, 80), 500);
    assert.equal(sum(under), 480);
});

test('limit only snaps and caps, it does not fill up to the target', () => {
    const low = fitStats({ rule: 'future-paradox', bst: 570 }, stats(81, 81, 81, 81, 81, 81), null, false);
    assert.deepEqual(low, stats(82, 82, 82, 82, 82, 82));
    assert.equal(sum(fitStats({ rule: 'none', bst: 570 }, stats(120, 120, 120, 120, 120, 120), null, false)), 570);
});
