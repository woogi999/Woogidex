// The site's colour picker, in place of the browser's <input type="color">:
// a swatch that opens a hue ring around a saturation and value triangle, like
// Coolorus in Photoshop, with a hex field. The maths is js/core/color-wheel.ts.
// The panel is portalled to <body> with fixed positioning (like HelpTip), so
// a dialog or a scroll box never clips it.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
    hexToHsv, hitArea, hslToHsv, hsvToHex, hsvToHsl, hsvToRgb, hueAt, pointToSv, rgbToHsv, svToPoint, triangle, trianglePixel, wheelGeometry, type Hsv
} from '../../core/color-wheel.ts';

const SIZE = 200;
const FALLBACK = '#7c5cff';
type Mode = 'hsv' | 'hsl' | 'rgb';
// the slider mode stays the same from one picker to the next
let lastMode: Mode = 'hsv';

/** A preset colour in the panel. `name` names it (the Pokédex colours), `onRemove` lets a right-click delete your own. */
export interface ColorPreset { hex: string; name?: string; onRemove?: () => void }

/**
 * The one colour control of the site: a swatch that opens a panel with the
 * preset colours (if any), the wheel and the sliders. `selected` marks a
 * preset by name, for a field that keeps names. `onPreset` takes a preset
 * click (default: onChange with its colour). `none` adds a "no colour"
 * option. `footer` gets the wheel's colour, for a field that adds presets.
 */
export function ColorInput({ value, onChange, className = '', id, title, presets, selected, onPreset, none, footer, ...rest }: {
    value: string; onChange: (hex: string) => void; className?: string; id?: string; title?: string; 'aria-label'?: string;
    presets?: Array<string | ColorPreset>; selected?: string; onPreset?: (p: ColorPreset) => void;
    none?: { label: string; on: boolean; pick: () => void }; footer?: (hex: string) => ReactNode;
}) {
    const empty = !hexToHsv(value);
    const hex = empty ? FALLBACK : value;
    const list: ColorPreset[] = (presets || []).map(p => (typeof p === 'string' ? { hex: p } : p));
    const button = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

    useLayoutEffect(() => {
        if (!open || !button.current) { setPlace(null); return; }
        const b = button.current.getBoundingClientRect();
        const w = panel.current?.offsetWidth || SIZE + 24;
        const h = panel.current?.offsetHeight || SIZE + 70;
        const left = Math.max(8, Math.min(window.innerWidth - w - 8, b.left));
        const below = b.bottom + 6 + h <= window.innerHeight || b.top - 6 - h < 0;
        setPlace({ left, top: below ? Math.min(b.bottom + 6, window.innerHeight - h - 8) : b.top - 6 - h });
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const away = (e: Event) => {
            const path = e.composedPath();
            if (!path.includes(button.current as EventTarget) && !path.includes(panel.current as EventTarget)) setOpen(false);
        };
        // Escape closes the picker only, not the dialog it sits in
        const key = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOpen(false);
            button.current?.focus();
        };
        const scrolled = (e: Event) => { if (!panel.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', away, true);
        document.addEventListener('keydown', key, true);
        document.addEventListener('scroll', scrolled, true);
        return () => {
            document.removeEventListener('pointerdown', away, true);
            document.removeEventListener('keydown', key, true);
            document.removeEventListener('scroll', scrolled, true);
        };
    }, [open]);

    return (
        <>
            <button ref={button} type="button" id={id} title={title} aria-label={rest['aria-label'] || 'Colour'} aria-haspopup="dialog" aria-expanded={open}
                className={`color-input${empty || none?.on ? ' is-empty' : ''} ${className}`.trim()} style={{ '--swatch': hex } as React.CSSProperties}
                onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(v => !v); }} />
            {open && createPortal(
                <div ref={panel} className="color-input-panel" role="dialog" aria-label={rest['aria-label'] || 'Colour'}
                    style={place ? { left: place.left, top: place.top } : { visibility: 'hidden', left: 0, top: 0 }}>
                    {(list.length > 0 || none) && (
                        <div className="color-presets" role="group" aria-label="Preset colours">
                            {none && (
                                <button type="button" className={`color-preset color-preset-none${none.on ? ' is-on' : ''}`} title={none.label} aria-label={none.label} aria-pressed={none.on}
                                    onClick={() => { none.pick(); setOpen(false); }} />
                            )}
                            {list.map(p => {
                                const on = !none?.on && (selected !== undefined ? p.name === selected : p.hex.toLowerCase() === String(value).toLowerCase());
                                return (
                                    <button key={p.name || p.hex} type="button" className={`color-preset${on ? ' is-on' : ''}`} style={{ background: p.hex }}
                                        title={p.onRemove ? `${p.name || p.hex} (yours: right-click to remove)` : p.name || p.hex} aria-label={p.name || p.hex} aria-pressed={on}
                                        onContextMenu={p.onRemove ? e => { e.preventDefault(); p.onRemove!(); } : undefined}
                                        onClick={() => (onPreset ? onPreset(p) : onChange(p.hex))} />
                                );
                            })}
                        </div>
                    )}
                    <ColorWheel value={hex} onChange={onChange} />
                    {footer?.(hex)}
                </div>,
                document.body
            )}
        </>
    );
}

/** The ring, the triangle and the hex field. It keeps its own hue, so the hue stays when the colour is grey. */
function ColorWheel({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const ring = useRef<ImageData | null>(null);
    const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value) || hexToHsv(FALLBACK)!);
    const [text, setText] = useState(value);
    const drag = useRef<'ring' | 'triangle' | null>(null);

    // a change from outside (the hex field of another picker, undo): follow it
    useEffect(() => {
        if (hsvToHex(hsv) === value.toLowerCase()) return;
        const next = hexToHsv(value);
        if (next) { setHsv(h => ({ ...next, h: next.s ? next.h : h.h })); setText(value); }
    }, [value]);

    const set = (next: Hsv) => {
        setHsv(next);
        const out = hsvToHex(next);
        setText(out);
        onChange(out);
    };

    // draw: the ring once, the triangle for each hue, then the two markers
    useLayoutEffect(() => {
        const el = canvas.current;
        if (!el) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const px = Math.round(SIZE * dpr);
        if (el.width !== px) { el.width = px; el.height = px; ring.current = null; }
        const ctx = el.getContext('2d');
        if (!ctx) return;
        const img = ring.current ? new ImageData(new Uint8ClampedArray(ring.current.data), px, px) : ctx.createImageData(px, px);
        const { inner, outer } = wheelGeometry(px);
        if (!ring.current) {
            for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
                const r = Math.hypot(x + 0.5 - px / 2, y + 0.5 - px / 2);
                if (r < inner || r > outer) continue;
                const [cr, cg, cb] = hsvToRgb({ h: hueAt(px, { x: x + 0.5, y: y + 0.5 }), s: 1, v: 1 });
                const i = (y * px + x) * 4;
                // soft edges, one pixel wide
                const alpha = Math.min(1, r - inner + 0.5, outer - r + 0.5);
                img.data[i] = cr; img.data[i + 1] = cg; img.data[i + 2] = cb; img.data[i + 3] = alpha * 255;
            }
            ring.current = new ImageData(new Uint8ClampedArray(img.data), px, px);
        }
        const t = triangle(px, hsv.h);
        const hueRgb = hsvToRgb({ h: hsv.h, s: 1, v: 1 });
        const minX = Math.floor(Math.min(t.hue.x, t.white.x, t.black.x)), maxX = Math.ceil(Math.max(t.hue.x, t.white.x, t.black.x));
        const minY = Math.floor(Math.min(t.hue.y, t.white.y, t.black.y)), maxY = Math.ceil(Math.max(t.hue.y, t.white.y, t.black.y));
        // one pixel more on each side for the anti-aliased edge
        for (let y = Math.max(0, minY - 1); y < Math.min(px, maxY + 1); y++) for (let x = Math.max(0, minX - 1); x < Math.min(px, maxX + 1); x++) {
            const c = trianglePixel(t, hueRgb, { x: x + 0.5, y: y + 0.5 });
            if (!c) continue;
            const i = (y * px + x) * 4;
            img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3];
        }
        ctx.putImageData(img, 0, 0);
        const mark = (x: number, y: number, light: boolean) => {
            ctx.beginPath();
            ctx.arc(x, y, 6 * dpr, 0, Math.PI * 2);
            ctx.lineWidth = 2 * dpr;
            ctx.strokeStyle = light ? '#fff' : '#111';
            ctx.stroke();
        };
        const mid = (inner + outer) / 2;
        const a = (hsv.h * Math.PI) / 180;
        mark(px / 2 + mid * Math.cos(a), px / 2 - mid * Math.sin(a), hsv.h > 40 && hsv.h < 200 ? false : true);
        const p = svToPoint(px, hsv);
        mark(p.x, p.y, hsv.v < 0.6 || hsv.s > 0.5);
    }, [hsv]);

    const pointOf = (e: React.PointerEvent) => {
        const r = canvas.current!.getBoundingClientRect();
        return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE };
    };
    const move = (e: React.PointerEvent) => {
        if (!drag.current) return;
        const p = pointOf(e);
        if (drag.current === 'ring') set({ ...hsv, h: hueAt(SIZE, p) });
        else set({ h: hsv.h, ...pointToSv(SIZE, hsv.h, p) });
    };
    const keys = (e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 10 : 2;
        const by: Record<string, Partial<Hsv>> = {
            ArrowLeft: { h: (hsv.h - step + 360) % 360 }, ArrowRight: { h: (hsv.h + step) % 360 },
            ArrowUp: { v: Math.min(1, hsv.v + step / 100) }, ArrowDown: { v: Math.max(0, hsv.v - step / 100) },
            PageUp: { s: Math.min(1, hsv.s + 0.05) }, PageDown: { s: Math.max(0, hsv.s - 0.05) }
        };
        if (!by[e.key]) return;
        e.preventDefault();
        set({ ...hsv, ...by[e.key] });
    };

    return (
        <div className="color-wheel">
            <canvas ref={canvas} className="color-wheel-canvas" style={{ width: SIZE, height: SIZE }} tabIndex={0}
                aria-label="Colour wheel. Left and Right change the hue. Up and Down change the brightness. Page Up and Page Down change the saturation."
                onKeyDown={keys}
                onPointerDown={e => {
                    const area = hitArea(SIZE, hsv.h, pointOf(e));
                    if (!area) return;
                    drag.current = area;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    move(e);
                }}
                onPointerMove={move}
                onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
            <div className="color-wheel-row">
                <span className="color-wheel-swatch" style={{ background: hsvToHex(hsv) }} aria-hidden="true" />
                <input type="text" className="color-wheel-hex" value={text} maxLength={7} spellCheck={false} aria-label="Hex code"
                    onChange={e => {
                        setText(e.target.value);
                        const next = hexToHsv(e.target.value);
                        if (next && /^#?[0-9a-f]{6}$/i.test(e.target.value.trim())) { setHsv(h => ({ ...next, h: next.s ? next.h : h.h })); onChange(hsvToHex(next)); }
                    }}
                    onBlur={() => setText(hsvToHex(hsv))} />
            </div>
            <ColorSliders hsv={hsv} set={set} />
        </div>
    );
}

interface Channel { label: string; name: string; max: number; value: number; at: (n: number) => Hsv }

/** Three sliders with number fields, in HSV, HSL or RGB. Each track shows the colours that slider gives. */
function ColorSliders({ hsv, set }: { hsv: Hsv; set: (next: Hsv) => void }) {
    const [mode, setMode] = useState<Mode>(lastMode);
    const pick = (m: Mode) => { lastMode = m; setMode(m); };
    // a grey has no hue of its own: keep the hue the picker has
    const keepHue = (next: Hsv) => (next.s ? next : { ...next, h: hsv.h });
    let channels: Channel[];
    if (mode === 'rgb') {
        const rgb = hsvToRgb(hsv);
        const at = (i: number) => (n: number) => { const c = [...rgb] as [number, number, number]; c[i] = n; return keepHue(rgbToHsv(...c)); };
        channels = [['R', 'Red'], ['G', 'Green'], ['B', 'Blue']].map(([label, name], i) => ({ label, name, max: 255, value: rgb[i], at: at(i) }));
    } else if (mode === 'hsl') {
        const hsl = hsvToHsl(hsv);
        channels = [
            { label: 'H', name: 'Hue', max: 360, value: hsl.h, at: n => ({ ...hslToHsv({ ...hsl, h: n % 360 }), h: n % 360 }) },
            { label: 'S', name: 'Saturation', max: 100, value: hsl.s * 100, at: n => keepHue(hslToHsv({ ...hsl, s: n / 100 })) },
            { label: 'L', name: 'Lightness', max: 100, value: hsl.l * 100, at: n => keepHue(hslToHsv({ ...hsl, l: n / 100 })) }
        ];
    } else {
        channels = [
            { label: 'H', name: 'Hue', max: 360, value: hsv.h, at: n => ({ ...hsv, h: n % 360 }) },
            { label: 'S', name: 'Saturation', max: 100, value: hsv.s * 100, at: n => ({ ...hsv, s: n / 100 }) },
            { label: 'V', name: 'Value', max: 100, value: hsv.v * 100, at: n => ({ ...hsv, v: n / 100 }) }
        ];
    }
    const track = (c: Channel) => {
        const steps = c.max === 360 ? 12 : 4;
        return `linear-gradient(90deg, ${Array.from({ length: steps + 1 }, (_, i) => hsvToHex(c.at((c.max * i) / steps))).join(', ')})`;
    };
    const change = (c: Channel, raw: string) => {
        const n = Number(raw);
        if (Number.isFinite(n)) set(c.at(Math.min(c.max, Math.max(0, n))));
    };
    return (
        <div className="color-sliders">
            <div className="color-modes" role="group" aria-label="Slider mode">
                {(['hsv', 'hsl', 'rgb'] as Mode[]).map(m => (
                    <button key={m} type="button" className={`color-mode${mode === m ? ' is-on' : ''}`} aria-pressed={mode === m} onClick={() => pick(m)}>{m.toUpperCase()}</button>
                ))}
            </div>
            {channels.map(c => (
                <div key={c.label} className="color-slider">
                    <span className="color-slider-label" aria-hidden="true">{c.label}</span>
                    <input type="range" min={0} max={c.max} step={1} value={Math.round(c.value)} aria-label={c.name}
                        style={{ '--track': track(c) } as React.CSSProperties} onChange={e => change(c, e.target.value)} />
                    <input type="number" className="color-slider-num" min={0} max={c.max} step={1} value={Math.round(c.value)} aria-label={`${c.name} value`}
                        onChange={e => change(c, e.target.value)} />
                </div>
            ))}
        </div>
    );
}
