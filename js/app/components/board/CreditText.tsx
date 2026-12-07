// An artwork credit as the board and the art viewer show it.

import type { ReactNode } from 'react';
import { Link, profilePath } from '../Link.tsx';

/**
 * One credit: [label](https://...) is a link with its own words, a bare URL is
 * a link that shows its address, and an @name links to that profile.
 */
export function CreditText({ credit }: { credit: string }) {
    const parts: ReactNode[] = [];
    // the same @name rule the server's mentions use (mentioned_names)
    const re = /\[([^\]\n]{1,80})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s]+)|(^|[^A-Za-z0-9_@/])@([A-Za-z0-9_]{3,20})/gi;
    let at = 0, m: RegExpExecArray | null;
    while ((m = re.exec(credit))) {
        if (m[2]) {
            // [label](url): the label shows, the address is in the tooltip
            parts.push(credit.slice(at, m.index));
            parts.push(<a key={m.index} href={m[2]} target="_blank" rel="noopener noreferrer" title={m[2]}>{m[1]}</a>);
        } else if (m[3]) {
            parts.push(credit.slice(at, m.index));
            const label = m[3].replace(/^https?:\/\//i, '').replace(/\/$/, '');
            parts.push(<a key={m.index} href={m[3]} target="_blank" rel="noopener noreferrer">{label}</a>);
        } else {
            const start = m.index + m[4].length;
            parts.push(credit.slice(at, start));
            parts.push(<Link key={m.index} to={profilePath(m[5])} className="board-credit-mention">@{m[5]}</Link>);
        }
        at = re.lastIndex;
    }
    parts.push(credit.slice(at));
    return <>{parts}</>;
}
