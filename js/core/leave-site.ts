// A link to another site asks first: "You are leaving Woogidex", with the
// full address, so a credit, a bio or a post cannot hide where it goes.
// The site's own domains, mailto: and downloads open without the question.

import { confirmDialog } from './confirm-dialog.ts';

const OWN_HOSTS = /(^|\.)woogidex\.com$|^dex\.woogi\.xyz$|^localhost$|^127\.0\.0\.1$/i;

/** The link's address when it goes to another site, else null. */
function externalHref(a: HTMLAnchorElement): string | null {
    if (a.hasAttribute('download') || a.dataset.noLeaveWarning !== undefined) return null;
    let url: URL;
    try { url = new URL(a.href, location.href); } catch { return null; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.host === location.host || OWN_HOSTS.test(url.hostname)) return null;
    return url.href;
}

async function ask(href: string) {
    const go = await confirmDialog({
        title: 'You are leaving Woogidex',
        message: `This link opens another site:\n${href}\nOpen it only if you trust it.`,
        confirmLabel: 'Open the link', cancelLabel: 'Stay here', danger: false
    });
    if (go) window.open(href, '_blank', 'noopener,noreferrer');
}

function guard(event: MouseEvent) {
    if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) return;
    const a = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    const href = a && externalHref(a);
    if (!href) return;
    event.preventDefault();
    event.stopPropagation();
    ask(href);
}

/** Starts the check. One time, from js/core/app.ts. */
export function watchExternalLinks() {
    document.addEventListener('click', guard, true);
    document.addEventListener('auxclick', guard, true);
}
