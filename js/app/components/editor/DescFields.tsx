// The two descriptions of an ability, item or condition, as Smogon has them:
// a short one for lists, and a detailed one for when the entry opens.
// The move editor has its own, because it can write them automatically.

import { HelpTip } from '../HelpTip.tsx';

export function DescFields({ id, short, long, onShort, onLong, what, max = 300 }: {
    id: string; short: string; long: string; onShort: (v: string) => void; onLong: (v: string) => void; what: string; max?: number;
}) {
    return (
        <div className="form-group">
            <div className="desc-head desc-head-tip">
                <label htmlFor={`${id}-desc`}>Short description</label>
                <HelpTip label="About the two descriptions">
                    <p>Lists show the short description.</p>
                    <p>The detailed description shows when you open the {what}. If it is empty, the short description shows.</p>
                </HelpTip>
            </div>
            <textarea id={`${id}-desc`} rows={2} maxLength={max} placeholder={`One line on what the ${what} does.`} value={short} onChange={e => onShort(e.target.value)} />
            <label htmlFor={`${id}-long-desc`} className="desc-sub-label">Detailed description</label>
            <textarea id={`${id}-long-desc`} rows={4} maxLength={2000} placeholder={`Everything the ${what} does, and when.`} value={long} onChange={e => onLong(e.target.value)} />
        </div>
    );
}
