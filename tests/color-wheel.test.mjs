import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToHsv, hexToRgb, hitArea, hsvToHex, pointToSv, svToPoint, triangle, hueAt, wheelGeometry } from '../js/core/color-wheel.ts';

test('hex and HSV convert both ways', () => {
    for (const hex of ['#000000', '#ffffff', '#ff0000', '#7c5cff', '#2c5aa0', '#d4a017']) {
        assert.equal(hsvToHex(hexToHsv(hex)), hex);
    }
    assert.deepEqual(hexToRgb('#abc'), [0xaa, 0xbb, 0xcc]);
    assert.equal(hexToRgb('nope'), null);
});

test('the triangle corners are pure hue, white and black', () => {
    const size = 200, h = 210;
    const t = triangle(size, h);
    assert.equal(hsvToHex({ h, ...pointToSv(size, h, t.hue) }), hsvToHex({ h, s: 1, v: 1 }));
    assert.equal(hsvToHex({ h, ...pointToSv(size, h, t.white) }), '#ffffff');
    assert.equal(hsvToHex({ h, ...pointToSv(size, h, t.black) }), '#000000');
});

test('a point in the triangle gives back its saturation and value', () => {
    const size = 220;
    for (const c of [{ h: 30, s: 0.4, v: 0.7 }, { h: 300, s: 0.9, v: 0.2 }, { h: 120, s: 0.1, v: 0.95 }]) {
        const sv = pointToSv(size, c.h, svToPoint(size, c));
        assert.ok(Math.abs(sv.s - c.s) < 1e-9 && Math.abs(sv.v - c.v) < 1e-9, JSON.stringify({ c, sv }));
        assert.equal(hitArea(size, c.h, svToPoint(size, c)), 'triangle');
    }
});

test('a point outside the triangle counts as its nearest edge', () => {
    const size = 200;
    const { c } = wheelGeometry(size);
    const sv = pointToSv(size, 0, { x: c + 500, y: c });   // far past the hue corner
    assert.ok(sv.s >= 0 && sv.s <= 1 && sv.v >= 0 && sv.v <= 1);
});

test('the ring gives the hue round the centre', () => {
    const size = 200;
    const { c, outer, inner } = wheelGeometry(size);
    const r = (outer + inner) / 2;
    assert.equal(hitArea(size, 0, { x: c + r, y: c }), 'ring');
    assert.equal(Math.round(hueAt(size, { x: c + r, y: c })), 0);
    assert.equal(Math.round(hueAt(size, { x: c, y: c - r })), 90);
    assert.equal(Math.round(hueAt(size, { x: c - r, y: c })), 180);
    assert.equal(hitArea(size, 0, { x: 0, y: 0 }), null);
});
