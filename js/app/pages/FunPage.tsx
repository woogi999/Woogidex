// /tools: the Tools tab (the Fun tab until 2026-12-08), where the playful parts of the site live together.
// A sidebar is always there; the main area shows:
//   /fun                 the main menu: a bento grid of tools
//   /fun/tier-maker      the tier maker's saved lists (the editor: /fun/tier-maker/edit)
// Battle is paused: its row and block open the "taking a break" window
// (api.openBattle) instead of a page. CSS: css/fun.css.

import { useEffect } from 'react';
import { api } from '../../core/app.ts';
import { Icon } from '../components/Icon.tsx';
import { Link } from '../components/Link.tsx';
import { useStore } from '../store.ts';
import { usePhone, useRoute, useSlide } from '../hooks.ts';
import { openTierMaker } from '../dialogs/tierMaker.tsx';
import { deleteTierList, newTierList, savedTierLists } from '../../features/tier-lists.ts';

export type FunTool = 'tier-maker';
const TOOLS: Array<[FunTool, string, string]> = [
    ['tier-maker', 'Tier maker', 'trophy']
];
const KEYS = TOOLS.map(([k]) => k);

/** The open tool the address names (/fun/<tool>), or null for the main menu. */
export function funToolFrom(param: string): FunTool | null {
    const t = String(param || '').split('/')[0] as FunTool;
    return KEYS.includes(t) ? t : null;
}

const openBattle = () => api.openBattle?.();
const SLIDE_ORDER = ['home', ...KEYS];

export function FunPage() {
    useStore();
    const route = useRoute();
    const tool = route.name === 'tools' ? funToolFrom(route.param) : null;
    // the main area slides from the side of the row you picked (down the sidebar: from below)
    const main = useSlide(tool || 'home', SLIDE_ORDER, usePhone() ? 'x' : 'y');
    // an old /fun/battle address: the window, over the main menu
    useEffect(() => { if (route.name === 'tools' && String(route.param || '').startsWith('battle')) openBattle(); }, [route.param]);

    return (
        <div className="fun-page">
            <header className="page-header fun-head">
                <div className="page-heading">
                    <h1 className="page-title">Tools</h1>
                </div>
            </header>
            <div className="fun-split">
                <nav className="fun-side" aria-label="Tools">
                    <Link to="tools" className={`fun-side-item${tool === null ? ' is-active' : ''}`} aria-current={tool === null ? 'page' : undefined}>
                        <span className="fun-side-icon"><Icon name="squares-2x2" size={20} /></span>
                        <span className="fun-side-text"><strong>Home</strong></span>
                    </Link>
                    {TOOLS.map(([key, label, icon]) => (
                        <Link key={key} to={`tools/${key}`} className={`fun-side-item${tool === key ? ' is-active' : ''}`}
                            aria-current={tool === key ? 'page' : undefined}>
                            <span className={`fun-side-icon is-${key}`}><Icon name={icon} size={20} /></span>
                            <span className="fun-side-text"><strong>{label}</strong></span>
                        </Link>
                    ))}
                    <button type="button" className="fun-side-item" onClick={openBattle} aria-haspopup="dialog">
                        <span className="fun-side-icon is-battle"><Icon name="swords" size={20} /></span>
                        <span className="fun-side-text"><strong>Battle</strong></span>
                    </button>
                </nav>
                <section className="fun-main" ref={main} aria-label={tool ? TOOLS.find(t => t[0] === tool)?.[1] : 'Tools'}>
                    {tool === null && <Bento />}
                    {tool === 'tier-maker' && <TierPanel />}
                </section>
            </div>
        </div>
    );
}

// ==================== the main menu ====================
// Each block is a "stretched link": the whole block opens its tool.

function Bento() {
    const lists = savedTierLists().length;
    return (
        <div className="fun-bento">
            <div className="fun-tile is-tier">
                <Link to="tools/tier-maker" className="fun-tile-link" aria-label="Open the tier maker" />
                <Icon name="trophy" size={28} className="fun-tile-icon is-tier-maker" />
                <div className="fun-tile-text">
                    <strong>Tier maker</strong>
                    <small>{lists ? `${lists} saved list${lists === 1 ? '' : 's'}` : 'Rank anything'}</small>
                </div>
            </div>

            <div className="fun-tile is-battle">
                <button type="button" className="fun-tile-link" aria-label="Battle: taking a break" aria-haspopup="dialog" onClick={openBattle} />
                <Icon name="swords" size={28} className="fun-tile-icon is-battle" />
                <div className="fun-tile-text">
                    <strong>Battle</strong>
                    <small>Taking a break</small>
                </div>
            </div>

            <div className="fun-tile is-soon">
                <Icon name="sparkles" size={26} className="fun-tile-icon" />
                <div className="fun-tile-text">
                    <strong>More soon</strong>
                    <small>Tell me what you want next in <button type="button" className="fun-tile-inline" onClick={() => api.openFeedbackModal?.()}>feedback</button>.</small>
                </div>
            </div>
        </div>
    );
}

// ==================== tier maker ====================

function TierPanel() {
    useStore();
    const lists = savedTierLists();
    return (
        <div className="fun-tier">
            <button type="button" className="fun-tier-new" onClick={() => openTierMaker(newTierList())}>
                <Icon name="plus" size={24} className="fun-tile-icon is-tier-maker" />
                <span className="fun-tile-text"><strong>New tier list</strong><small>Rank anything: Fakémon, Pokémon, pictures, words. Pyramids, alignment charts, brackets and more.</small></span>
                <Icon name="arrow-right" size={16} />
            </button>
            <section className="fun-tier-saved">
                <h2>Your tier lists</h2>
                {!lists.length && <p className="fun-tier-empty">Nothing saved on this device yet. Make one above.</p>}
                {lists.map(l => (
                    <div key={l.id} className="tm-saved-row">
                        <button type="button" className="tm-saved-open" onClick={() => openTierMaker(l)}>
                            <strong>{l.title}</strong><small>{Object.keys(l.mons).length} in it · {new Date(l.updatedAt).toLocaleDateString()}</small>
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" aria-label={`Delete ${l.title}`} onClick={() => deleteTierList(l.id)}><Icon name="trash-2" size={14} /></button>
                    </div>
                ))}
            </section>
        </div>
    );
}

