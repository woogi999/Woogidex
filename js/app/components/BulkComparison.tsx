// The bulk and power cards. Bulk: maximum physical and special bulk (level
// 100, 252 HP and 252 in the defence with a nature for it). Power: the same
// formula turned around for offense, Speed times the attacking stat (252 Spe
// and 252 in the attack with a nature for it). Each card names the Pokémon
// closest to it. The Fakémon editor's Stats tab shows both for the open
// Fakémon, and the /bulk command shows bulk for any base stats. The numbers
// are api.bulkComparison() and api.powerComparison() (js/editor/editor-core.ts).

import { useEffect } from 'react';
import { api } from '../../core/app.ts';
import { useStore } from '../store.ts';
import { HelpTip } from './HelpTip.tsx';

type Kind = 'bulk' | 'power';
const TEXT = {
    bulk: { title: 'Bulk Comparison', shared: 'HP', phys: 'Def', spec: 'SpD', physLabel: 'Physical Bulk (HP × Def)', specLabel: 'Special Bulk (HP × SpD)', noun: 'bulk' },
    power: { title: 'Power Comparison', shared: 'Spe', phys: 'Atk', spec: 'SpA', physLabel: 'Physical Power (Atk × Spe)', specLabel: 'Special Power (SpA × Spe)', noun: 'power' }
} as const;

/** One comparison's numbers, the same shape for bulk and power. */
function compare(kind: Kind, stats: any, skip: string) {
    if (kind === 'power') return stats ? api.powerComparison(stats, skip) : api.powerComparison();
    const b = stats ? api.bulkComparison(stats, skip) : api.bulkComparison();
    return b && { sharedStat: b.hpStat, physStat: b.defStat, specStat: b.spdStat, physValue: b.physBulk, specValue: b.specBulk, phys: b.phys, spec: b.spec, valueOf: b.bulkOf };
}

export function BulkComparison({ stats, skip = '', id, title, kind = 'bulk' }: { stats?: Record<string, any>; skip?: string; id?: string; title?: string; kind?: Kind }) {
    useStore();
    // /bulk can run before the Pokémon data loads
    useEffect(() => { if (stats) api.fetchShowdownData?.(); }, [!!stats]);
    const t = TEXT[kind];
    const heading = (
        <div className="bulk-comparison-title">{title || t.title}{kind === 'power' && <HelpTip label="How power is measured">
            <p>Power is the bulk formula, turned around for offense.</p>
            <p>Bulk multiplies HP by a defence. Power multiplies Speed by an attack, because a fast attacker hits first and more often.</p>
            <p>Both use level 100, 31 IVs, and 252 EVs in each stat. A nature raises the attack: Adamant for Atk, Modest for SpA.</p>
        </HelpTip>}</div>
    );
    const data = compare(kind, stats, skip);
    if (!data) {
        return (
            <div className="bulk-comparison" aria-busy="true" aria-label="Loading Pokemon data">
                {heading}
                <div className="bulk-skel">{[0, 1].map(i => <div key={i} className="bulk-skel-card"><span className="skel skel-text" /><span className="skel bulk-skel-num" /><span className="skel skel-circle bulk-skel-sprite" /><span className="skel skel-text" /></div>)}</div>
            </div>
        );
    }
    const card = (side: 'physical' | 'special', match: any, stat: number, value: number) => {
        const sprite = match ? (match.isOwnFakemon && match.artwork ? match.artwork : api.getSpriteUrl(match.id, match)) : '';
        return (
            <div className={`bulk-card${match?.isOwnFakemon ? ' bulk-card-own' : ''}`}>
                <div className="bulk-label">{side === 'physical' ? t.physLabel : t.specLabel}</div>
                <div className="bulk-stats"><span>{t.shared} <strong>{data.sharedStat.toLocaleString()}</strong></span><span>{side === 'physical' ? t.phys : t.spec} <strong>{stat.toLocaleString()}</strong></span></div>
                <div className="bulk-value">{value.toLocaleString()}</div>
                <div className="bulk-match">
                    {/* keyed by the match, so a fallback swapped into one image never sticks to the next */}
                    <img key={sprite} className="bulk-match-sprite" src={sprite} alt={match?.name || ''} loading="lazy" decoding="async"
                        onError={e => (window as any).fallbackPokemonImage?.(e.currentTarget, String(match?.name || ''), String(match?.baseSpecies || ''))} />
                    <span className="bulk-match-name">Closest: {match ? `${match.name} - ${data.valueOf(match, side).toLocaleString()} ${t.noun}` : 'N/A'}</span>
                </div>
            </div>
        );
    };
    return (
        <div className="bulk-comparison" id={id}>
            {heading}
            <div className="bulk-row">
                {card('physical', data.phys, data.physStat, data.physValue)}
                {card('special', data.spec, data.specStat, data.specValue)}
            </div>
        </div>
    );
}
