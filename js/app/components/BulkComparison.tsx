// The bulk cards: maximum physical and special bulk (level 100, 252 HP and
// 252 in the defence with a nature for it), each next to the Pokémon closest
// to it. The Fakémon editor's Stats tab shows them for the open Fakémon, and
// the /bulk command for any base stats. The numbers are
// api.bulkComparison() (js/editor/editor-core.ts).

import { useEffect } from 'react';
import { api } from '../../core/app.ts';
import { useStore } from '../store.ts';

export function BulkComparison({ stats, skip = '', id, title = 'Bulk Comparison' }: { stats?: { hp: number; def: number; spd: number }; skip?: string; id?: string; title?: string }) {
    useStore();
    // /bulk can run before the Pokémon data loads
    useEffect(() => { if (stats) api.fetchShowdownData?.(); }, [!!stats]);
    const data = stats ? api.bulkComparison(stats, skip) : api.bulkComparison();
    if (!data) {
        return (
            <div className="bulk-comparison" aria-busy="true" aria-label="Loading Pokemon data">
                <div className="bulk-comparison-title">{title}</div>
                <div className="bulk-skel">{[0, 1].map(i => <div key={i} className="bulk-skel-card"><span className="skel skel-text" /><span className="skel bulk-skel-num" /><span className="skel skel-circle bulk-skel-sprite" /><span className="skel skel-text" /></div>)}</div>
            </div>
        );
    }
    const card = (kind: 'physical' | 'special', match: any, stat: number, bulk: number) => {
        const sprite = match ? (match.isOwnFakemon && match.artwork ? match.artwork : api.getSpriteUrl(match.id, match)) : '';
        return (
            <div className={`bulk-card${match?.isOwnFakemon ? ' bulk-card-own' : ''}`}>
                <div className="bulk-label">{kind === 'physical' ? 'Physical Bulk (HP × Def)' : 'Special Bulk (HP × SpD)'}</div>
                <div className="bulk-stats"><span>HP <strong>{data.hpStat.toLocaleString()}</strong></span><span>{kind === 'physical' ? 'Def' : 'SpD'} <strong>{stat.toLocaleString()}</strong></span></div>
                <div className="bulk-value">{bulk.toLocaleString()}</div>
                <div className="bulk-match">
                    {/* keyed by the match, so a fallback swapped into one image never sticks to the next */}
                    <img key={sprite} className="bulk-match-sprite" src={sprite} alt={match?.name || ''} loading="lazy" decoding="async"
                        onError={e => (window as any).fallbackPokemonImage?.(e.currentTarget, String(match?.name || ''), String(match?.baseSpecies || ''))} />
                    <span className="bulk-match-name">Closest: {match ? `${match.name} - ${data.bulkOf(match, kind).toLocaleString()} bulk` : 'N/A'}</span>
                </div>
            </div>
        );
    };
    return (
        <div className="bulk-comparison" id={id}>
            <div className="bulk-comparison-title">{title}</div>
            <div className="bulk-row">
                {card('physical', data.phys, data.defStat, data.physBulk)}
                {card('special', data.spec, data.spdStat, data.specBulk)}
            </div>
        </div>
    );
}
