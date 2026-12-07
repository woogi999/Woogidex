// ==================== move flags ====================
// The flags a move can carry: the built-in ones the battle engine knows
// (contact, sound, ...) and the ones people make up for their own custom
// moves ("Sticker", "Lunar", whatever their region needs). A custom flag is
// a name and a short line on what it means; custom moves carry it in their
// flags object under its key, the same as the built-in ones, so the learnset
// search (contact, lunar), exports and the block editor all see it.
//
// Custom flags live in state.customMoveFlags, saved with the collection
// (js/core/storage.ts).

import { state, api } from '../core/app.ts';
import { MOVE_FLAG_OPTIONS } from '../editor/learnset-model.ts';
import { notify } from '../app/store.ts';

export interface FlagDef {
    key: string;
    label: string;
    desc: string;
    /** a flag someone made, not one of the game's */
    custom?: boolean;
    id?: string;
    color?: string;
    createdAt?: number;
}

/** What each built-in flag means, in a line. */
const BUILT_IN_DESC: Record<string, string> = {
    contact: 'Makes contact: sets off Rough Skin, Static and the like.',
    punch: 'A punch: boosted by Iron Fist.',
    slicing: 'A slicing move: boosted by Sharpness.',
    sound: 'A sound move: goes through Substitute, blocked by Soundproof.',
    bite: 'A biting move: boosted by Strong Jaw.',
    bullet: 'A ball or bomb: blocked by Bulletproof.',
    pulse: 'An aura or pulse: boosted by Mega Launcher.',
    wind: 'A wind move: sets off Wind Rider and Wind Power.',
    dance: 'A dance: copied by Dancer.',
    powder: 'A powder: Grass types and Overcoat ignore it.',
    heal: 'Heals: blocked by Heal Block.',
    thawing: 'Thaws the user out when it is frozen.',
    charge: 'Takes a turn to charge up first.',
    recharge: 'The user must rest the turn after.',
    highcrit: 'A higher chance of a critical hit.',
    multihit: 'Hits more than once.',
    pivot: 'The user switches out after.',
    protect: 'Goes through Protect and Detect.',
    reflectable: 'Not bounced back by Magic Coat or Magic Bounce.',
    snatch: 'Not stolen by Snatch.',
    bypasssub: 'Goes through Substitute.'
};

export const FLAG_COLORS = ['#7c5cff', '#e0245e', '#f08030', '#2d8a3e', '#2c5aa0', '#b8860b', '#1e8592', '#8b5cf6', '#64748b'];

export function builtInFlags(): FlagDef[] {
    return (MOVE_FLAG_OPTIONS as Array<[string, string]>).map(([key, label]) => ({ key, label, desc: BUILT_IN_DESC[key] || '' }));
}

export function customFlags(): FlagDef[] {
    return (state.customMoveFlags || []).filter(f => f && f.key).map(f => ({ ...f, custom: true }));
}

/** Every flag: the game's first, then the made-up ones. */
export function allFlags(): FlagDef[] {
    return [...builtInFlags(), ...customFlags()];
}

/** A flag's key from its name: "Lunar Power" is x_lunar_power. The prefix keeps it clear of the game's own. */
export function flagKeyFor(label: string): string {
    const slug = String(label || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
    return slug ? `x_${slug}` : '';
}

export function findFlag(text: string): FlagDef | null {
    const q = String(text || '').trim().toLowerCase();
    if (!q) return null;
    return allFlags().find(f => f.key === q || f.label.toLowerCase() === q || f.key === `x_${q.replace(/[^a-z0-9]+/g, '_')}`) || null;
}

/**
 * Makes a new custom flag, or returns the one with that name already.
 * @returns the flag, or null when the name is empty or a game flag's
 */
export function createCustomFlag(label: string, desc = '', color = ''): FlagDef | null {
    const name = String(label || '').trim().slice(0, 32);
    const key = flagKeyFor(name);
    if (!key) return null;
    if (builtInFlags().some(f => f.label.toLowerCase() === name.toLowerCase() || f.key === name.toLowerCase())) {
        api.showToast?.(`"${name}" is already one of the game's flags.`, 'info');
        return null;
    }
    const existing = customFlags().find(f => f.key === key);
    if (existing) return existing;
    const flag = {
        id: `mf_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        key, label: name, desc: String(desc || '').trim().slice(0, 140),
        color: color || FLAG_COLORS[(state.customMoveFlags || []).length % FLAG_COLORS.length],
        createdAt: Date.now()
    };
    state.customMoveFlags = [...(state.customMoveFlags || []), flag];
    api.saveToStorage?.();
    notify();
    return { ...flag, custom: true };
}

export function updateCustomFlag(key: string, patch: { label?: string; desc?: string; color?: string }) {
    state.customMoveFlags = (state.customMoveFlags || []).map(f => f.key === key ? {
        ...f,
        ...(patch.label != null ? { label: String(patch.label).trim().slice(0, 32) || f.label } : {}),
        ...(patch.desc != null ? { desc: String(patch.desc).trim().slice(0, 140) } : {}),
        ...(patch.color ? { color: patch.color } : {})
    } : f);
    api.saveToStorage?.();
    notify();
}

/** Deletes a custom flag and takes it off every custom move that had it. */
export function deleteCustomFlag(key: string) {
    state.customMoveFlags = (state.customMoveFlags || []).filter(f => f.key !== key);
    const strip = (m: any) => { if (m?.flags && key in m.flags) { const { [key]: _, ...rest } = m.flags; m.flags = rest; } };
    (state.customMoves || []).forEach(strip);
    (state.learnset || []).forEach(strip);
    for (const f of state.fakemonDB || []) (f.learnset || []).forEach(strip);
    api.saveToStorage?.();
    notify();
}

// ==================== flags in a move's description ====================
// The short description names only the flags that change what the move does,
// the way Smogon's short descriptions do. The detailed one names every flag.

/** [short, detailed] for each built-in flag. An empty short leaves it to the detailed one. */
const FLAG_WORDS: Record<string, [string, string]> = {
    pivot: ['User switches out after damaging the target.', 'If this move is successful and the user has not fainted, the user switches out even if it is trapped and is replaced immediately by a selected party member. The user does not switch out if there are no unfainted party members.'],
    charge: ['Charges turn 1. Hits turn 2.', 'This attack charges on the first turn and executes on the second. If the user is holding a Power Herb, the move completes in one turn.'],
    recharge: ['User cannot move next turn.', 'If this move is successful, the user must recharge on the following turn and cannot select a move.'],
    thawing: ['Thaws user.', 'The user thaws out if it is frozen.'],
    protect: ['Bypasses Protect and Detect.', 'This move is not blocked by Detect, Protect, or similar moves.'],
    bypasssub: ['Hits through Substitute.', 'This move ignores a substitute.'],
    highcrit: ['High critical hit ratio.', 'Has a higher chance for a critical hit.'],
    reflectable: ['', 'This move is not bounced back by Magic Coat or the Magic Bounce Ability.'],
    snatch: ['', 'This move cannot be stolen by Snatch.'],
    contact: ['', 'Makes contact with the target.'],
    punch: ['', 'The power of this move is boosted by the Iron Fist Ability.'],
    slicing: ['', 'The power of this move is boosted by the Sharpness Ability.'],
    sound: ['', 'This is a sound-based move: it ignores a substitute, and Pokémon with the Soundproof Ability are immune.'],
    bite: ['', 'The power of this move is boosted by the Strong Jaw Ability.'],
    bullet: ['', 'Pokémon with the Bulletproof Ability are immune.'],
    pulse: ['', 'The power of this move is boosted by the Mega Launcher Ability.'],
    wind: ['', 'This is a wind move: it activates the Wind Power and Wind Rider Abilities.'],
    dance: ['', 'This is a dance move: the Dancer Ability copies it.'],
    powder: ['', 'This is a powder move: Grass-type Pokémon and Pokémon with the Overcoat Ability or Safety Goggles are immune.'],
    heal: ['', 'This move cannot be used while the user is affected by Heal Block.']
};
// only a status move can be reflected or snatched; the Multi-hit field writes its own words
const STATUS_ONLY_FLAGS = new Set(['reflectable', 'snatch']);

/**
 * The move's flags as sentences, in the order the game lists them, then
 * your own flags. `detailed` gives every flag. `skip` leaves out flags the
 * rest of the description already covers (a High critical hit modifier).
 */
export function flagSentences(flags: Record<string, any> | null | undefined, category: string, detailed = false, skip: Set<string> = new Set()): string[] {
    const on = (k: string) => !!flags?.[k] && !skip.has(k) && (category === 'Status' || !STATUS_ONLY_FLAGS.has(k));
    const out: string[] = [];
    for (const f of builtInFlags()) {
        if (!on(f.key) || f.key === 'multihit') continue;
        const words = FLAG_WORDS[f.key];
        let line = words ? words[detailed ? 1 : 0] : (detailed ? f.desc : '');
        if (f.key === 'pivot' && category === 'Status' && !detailed) line = 'User switches out.';
        if (line) out.push(line);
    }
    if (detailed) {
        for (const f of customFlags()) if (on(f.key)) out.push(f.desc ? `${f.label}: ${f.desc.replace(/[.!?]?$/, '.')}` : `${f.label} move.`);
    }
    return out;
}

/** How many of your custom moves carry each flag, by key. */
export function flagUsage(): Map<string, number> {
    const used = new Map<string, number>();
    for (const m of state.customMoves || []) for (const [k, on] of Object.entries(m?.flags || {})) if (on) used.set(k, (used.get(k) || 0) + 1);
    return used;
}
