// The maths of the colour picker (js/app/components/ColorInput.tsx): a hue
// ring around a triangle, like Coolorus in Photoshop. The triangle's corners
// are the pure hue, white and black. A point inside it mixes the three, which
// maps one to one onto saturation and value (HSV):
//   weight of the hue = S * V, of white = V * (1 - S), of black = 1 - V.

export interface Hsv { h: number; s: number; v: number }
export interface Point { x: number; y: number }

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** '#rgb' or '#rrggbb' (the '#' is optional) to [r, g, b], or null. */
export function hexToRgb(hex: string): [number, number, number] | null {
    let s = String(hex || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map(c => c + c).join('');
    if (!/^[0-9a-f]{6}$/i.test(s)) return null;
    const n = parseInt(s, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
    return '#' + [r, g, b].map(c => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('');
}

export function rgbToHsv(r: number, g: number, b: number): Hsv {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = (h * 60 + 360) % 360;
    }
    return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb({ h, s, v }: Hsv): [number, number, number] {
    const f = (n: number) => {
        const k = (n + h / 60) % 6;
        return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
    };
    return [f(5), f(3), f(1)];
}

export const hsvToHex = (c: Hsv) => rgbToHex(...hsvToRgb(c));

export function hexToHsv(hex: string): Hsv | null {
    const rgb = hexToRgb(hex);
    return rgb ? rgbToHsv(...rgb) : null;
}

export interface Hsl { h: number; s: number; l: number }

export function hsvToHsl({ h, s, v }: Hsv): Hsl {
    const l = v * (1 - s / 2);
    return { h, s: l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l };
}

export function hslToHsv({ h, s, l }: Hsl): Hsv {
    const v = l + s * Math.min(l, 1 - l);
    return { h, s: v ? 2 * (1 - l / v) : 0, v };
}

/** The ring and the triangle for a square of `size` pixels. */
export function wheelGeometry(size: number) {
    const c = size / 2;
    const outer = c - 1;
    const inner = outer - Math.max(12, size * 0.11);
    return { c, outer, inner, tri: inner - 4 };
}

/** The triangle's corners for a hue: the pure hue, white and black. Hue 0 points right, and hue turns counter-clockwise. */
export function triangle(size: number, hue: number): { hue: Point; white: Point; black: Point } {
    const { c, tri } = wheelGeometry(size);
    const at = (deg: number): Point => {
        const a = (deg * Math.PI) / 180;
        return { x: c + tri * Math.cos(a), y: c - tri * Math.sin(a) };
    };
    return { hue: at(hue), white: at(hue + 120), black: at(hue + 240) };
}

/** The hue (0 to 360) at a point, measured round the centre. */
export function hueAt(size: number, p: Point): number {
    const { c } = wheelGeometry(size);
    return ((Math.atan2(c - p.y, p.x - c) * 180) / Math.PI + 360) % 360;
}

/** Where a point falls: on the ring, in the triangle, or outside both. */
export function hitArea(size: number, hue: number, p: Point): 'ring' | 'triangle' | null {
    const { c, outer, inner } = wheelGeometry(size);
    const r = Math.hypot(p.x - c, p.y - c);
    if (r <= outer && r >= inner) return 'ring';
    const w = weights(triangle(size, hue), p);
    return w.every(x => x >= -0.001) ? 'triangle' : null;
}

/** Barycentric weights of p for the corners [hue, white, black]. */
function weights(t: { hue: Point; white: Point; black: Point }, p: Point): [number, number, number] {
    const { hue: a, white: b, black: k } = t;
    const det = (b.y - k.y) * (a.x - k.x) + (k.x - b.x) * (a.y - k.y);
    const wa = ((b.y - k.y) * (p.x - k.x) + (k.x - b.x) * (p.y - k.y)) / det;
    const wb = ((k.y - a.y) * (p.x - k.x) + (a.x - k.x) * (p.y - k.y)) / det;
    return [wa, wb, 1 - wa - wb];
}

/** The point in the triangle for a saturation and a value. */
export function svToPoint(size: number, { h, s, v }: Hsv): Point {
    const t = triangle(size, h);
    const wh = s * v, ww = v * (1 - s), wk = 1 - v;
    return { x: wh * t.hue.x + ww * t.white.x + wk * t.black.x, y: wh * t.hue.y + ww * t.white.y + wk * t.black.y };
}

/** The saturation and value at a point. A point outside the triangle counts as the nearest edge. */
export function pointToSv(size: number, hue: number, p: Point): { s: number; v: number } {
    let [wh, ww, wk] = weights(triangle(size, hue), p).map(w => Math.max(0, w));
    const sum = wh + ww + wk || 1;
    wh /= sum; ww /= sum; wk /= sum;
    const v = clamp01(wh + ww);
    return { s: v ? clamp01(wh / v) : 0, v };
}

/**
 * The colour of each pixel in the triangle, for a hue, as [r, g, b, alpha]
 * (null outside it). Alpha is how much of the pixel the triangle covers, so
 * the edges are anti-aliased: a weight times the altitude is the distance in
 * pixels from the opposite edge.
 */
export function trianglePixel(t: { hue: Point; white: Point; black: Point }, hueRgb: [number, number, number], p: Point): [number, number, number, number] | null {
    const [wh, ww, wk] = weights(t, p);
    const altitude = (Math.hypot(t.hue.x - t.white.x, t.hue.y - t.white.y) * Math.sqrt(3)) / 2;
    const coverage = clamp01(Math.min(wh, ww, wk) * altitude + 0.5);
    if (!coverage) return null;
    const a = clamp01(wh), b = clamp01(ww);
    const sum = a + b + clamp01(wk) || 1;
    return [(a * hueRgb[0] + b * 255) / sum, (a * hueRgb[1] + b * 255) / sum, (a * hueRgb[2] + b * 255) / sum, coverage * 255];
}
