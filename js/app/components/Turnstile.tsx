// Cloudflare Turnstile, the anti-bot check. Used by guest event entries
// (EventsPanel.tsx) and by sign in, sign up and the password forms
// (js/app/dialogs/auth.tsx). The site key is public by design. Its secret
// lives in two places, never in this repo:
//   * the TURNSTILE_SECRET_KEY function secret (submit-event-guest)
//   * Supabase Auth's captcha setting (Authentication > Attack Protection),
//     which checks the token on every password sign-in, sign-up and reset,
//     also when someone calls the Auth API without this site.
// The widget must list every host the site runs on (woogidex.com,
// dex.woogi.xyz, console.woogidex.com, localhost).

import { useEffect, useRef, useState } from 'react';

export const TURNSTILE_SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || '0x4AAAAAAFOdMFmuLvO018AE';

let script: Promise<any> | null = null;
function loadTurnstile(): Promise<any> {
    return script ||= new Promise((resolve, reject) => {
        const tag = document.createElement('script');
        tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        tag.async = true;
        tag.onload = () => resolve((window as any).turnstile);
        tag.onerror = () => { script = null; reject(new Error('The anti-bot check could not load.')); };
        document.head.appendChild(tag);
    });
}

/**
 * The check itself. `onToken` gets a token once it passes, and '' when it
 * expires or fails. A token is good for one request: change `resetKey` after
 * each try to get a new one.
 */
export function Turnstile({ onToken, resetKey, action, className = 'ev-turnstile' }: { onToken: (t: string) => void; resetKey: number; action?: string; className?: string }) {
    const box = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);
    // bumped by "Try again" to build a fresh widget
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let id: string | null = null;
        let live = true;
        let retries = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        onToken('');
        setFailed(false);
        loadTurnstile().then(t => {
            if (!live || !box.current) return;
            // After an error (300030 "widget hung" and the like) Turnstile stays
            // in its failed state until the page resets it, which showed as a
            // check that never finished or never appeared. Reset it a few times,
            // then hand the person a button.
            const recover = () => {
                onToken('');
                if (!live || id === null) return;
                if (retries++ >= MAX_AUTO_RETRIES) { setFailed(true); return; }
                clearTimeout(timer);
                timer = setTimeout(() => { if (live && id !== null) t.reset(id); }, 1500);
            };
            id = t.render(box.current, {
                sitekey: TURNSTILE_SITE_KEY,
                ...(action ? { action } : {}),
                theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
                // renew a token that expires while the form sits open
                'refresh-expired': 'auto',
                callback: (token: string) => { retries = 0; onToken(token); },
                'expired-callback': () => onToken(''),
                'timeout-callback': recover,
                // true: handled here, so Turnstile does not also throw it
                'error-callback': () => { recover(); return true; }
            });
        }).catch(() => setFailed(true));
        return () => { live = false; clearTimeout(timer); if (id) (window as any).turnstile?.remove(id); };
    }, [resetKey, attempt]);
    return failed
        ? <p className="ev-error" role="alert">The anti-bot check did not finish. Check your connection, then{' '}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt(n => n + 1)}>try again</button></p>
        : <div className={className} ref={box} />;
}

const MAX_AUTO_RETRIES = 3;
