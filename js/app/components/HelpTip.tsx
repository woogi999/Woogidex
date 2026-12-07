// A small (?) next to a label: the longer explanation sits behind it instead of
// a wall of text on the page. Hover (or focus) shows it; a click pins it open
// until a click elsewhere or Escape. The panel is portalled to <body> with
// fixed positioning, so a scroll box or a dialog never clips it.

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function HelpTip({ children, label = 'More info', wide = false }: { children: ReactNode; label?: string; wide?: boolean }) {
    const id = useId();
    const button = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [hover, setHover] = useState(false);
    const [pinned, setPinned] = useState(false);
    const [place, setPlace] = useState<{ left: number; top: number; above: boolean } | null>(null);
    const open = hover || pinned;
    const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    // place it under the button (above when there is no room), inside the window
    useLayoutEffect(() => {
        if (!open || !button.current) { setPlace(null); return; }
        const b = button.current.getBoundingClientRect();
        const w = panel.current?.offsetWidth || (wide ? 420 : 300);
        const h = panel.current?.offsetHeight || 120;
        const left = Math.max(8, Math.min(window.innerWidth - w - 8, b.left + b.width / 2 - w / 2));
        const above = b.bottom + 8 + h > window.innerHeight && b.top - 8 - h > 0;
        setPlace({ left, top: above ? b.top - 8 - h : b.bottom + 8, above });
    }, [open, wide]);

    useEffect(() => {
        if (!open) return;
        const away = (e: Event) => {
            const path = e.composedPath();
            if (!path.includes(button.current as EventTarget) && !path.includes(panel.current as EventTarget)) setPinned(false);
        };
        // Escape closes the tip only, not the dialog it sits in
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPinned(false); setHover(false); } };
        document.addEventListener('pointerdown', away, true);
        document.addEventListener('keydown', key, true);
        // a scroll moves the button away from the panel: close it
        const scrolled = (e: Event) => { if (!panel.current?.contains(e.target as Node)) setPinned(false); };
        document.addEventListener('scroll', scrolled, true);
        return () => {
            document.removeEventListener('pointerdown', away, true);
            document.removeEventListener('keydown', key, true);
            document.removeEventListener('scroll', scrolled, true);
        };
    }, [open]);

    const show = () => { clearTimeout(leave.current); setHover(true); };
    const hide = () => { leave.current = setTimeout(() => setHover(false), 120); };

    return (
        <>
            <button ref={button} type="button" className={`help-tip${pinned ? ' is-pinned' : ''}`} aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
                onClick={e => { e.preventDefault(); e.stopPropagation(); setPinned(v => !v); }}
                onPointerEnter={e => { if (e.pointerType === 'mouse') show(); }} onPointerLeave={e => { if (e.pointerType === 'mouse') hide(); }}
                onFocus={show} onBlur={hide}>
                <span aria-hidden="true">?</span>
            </button>
            {open && createPortal(
                <div ref={panel} id={id} role="tooltip" className={`help-tip-panel${wide ? ' is-wide' : ''}${place?.above ? ' is-above' : ''}`}
                    style={place ? { left: place.left, top: place.top } : { visibility: 'hidden', left: 0, top: 0 }}
                    onPointerEnter={show} onPointerLeave={hide}>
                    {children}
                </div>,
                document.body
            )}
        </>
    );
}
