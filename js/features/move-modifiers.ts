// Move modifiers: what a custom move does, picked from a list instead of
// built with blocks or code. "30% chance to freeze", "heals half the damage",
// "the user switches out", "behaves like Pursuit".
//
// The editor keeps them on the move as `modifiers` (this file's shape). A save
// also writes them as Showdown's own move fields (secondaries, drain, recoil,
// critRatio, self, selfSwitch ...): the in-app battle reads those fields
// (js/battle/engine/dex.ts normalizeCustomMove), and the Showdown export
// writes them as they are (showdownModifierLines). Blocks and hand-written
// code still run on top, so a modifier never takes a power away.
//
// "Behaves like" copies a main-game move's own code: the battle runs that
// move's Showdown handlers, and the export spreads Showdown's entry under
// the custom move's own fields.

export type StatusId = 'brn' | 'par' | 'psn' | 'tox' | 'slp' | 'frz';
export type VolatileId = 'flinch' | 'confusion' | 'attract' | 'taunt' | 'encore' | 'torment' | 'healblock' | 'embargo' | 'leechseed' | 'yawn' | 'partiallytrapped' | 'nightmare' | 'curse';
export type StatId = 'atk' | 'def' | 'spa' | 'spd' | 'spe' | 'accuracy' | 'evasion';
export type Who = 'target' | 'self';

export interface ModEffect {
    kind: 'status' | 'volatile' | 'boost';
    who: Who;
    status?: StatusId;
    volatile?: VolatileId;
    stat?: StatId;
    /** -6 to 6, never 0 */
    stages?: number;
    /** 1 to 100 */
    chance: number;
}

export type CritLevel = 'normal' | 'high' | 'veryhigh' | 'always';

export interface MoveModifiers {
    effects: ModEffect[];
    /** percent of the damage dealt the user heals (Giga Drain: 50) */
    drain: number;
    /** percent of the damage dealt the user takes (Double-Edge: 33) */
    recoil: number;
    /** percent of max HP the user heals (Recover: 50). A damaging move heals after it hits */
    heal: number;
    crit: CritLevel;
    breaksProtect: boolean;
    ohko: boolean;
    selfSwitch: boolean;
    forceSwitch: boolean;
    ignoreDefensive: boolean;
    ignoreEvasion: boolean;
    thawsTarget: boolean;
    sleepUsable: boolean;
    selfdestruct: boolean;
    /** a Showdown move id whose own code this move runs, or '' */
    behavesLike: string;
    /** Knock Off: the power multiplier when the target holds an item, and the item is removed. 0 is off */
    knockOff: number;
    /** Pursuit: hits a target that switches out first, with this power multiplier. 0 is off */
    pursuit: number;
    /** Gigaton Hammer: the move cannot be used this many times in a row (2 = not twice). 0 is off */
    noRepeat: number;
}

export const STATUSES: Array<[StatusId, string, string]> = [
    ['brn', 'Burn', 'burn'], ['par', 'Paralysis', 'paralyze'], ['psn', 'Poison', 'poison'],
    ['tox', 'Bad poison', 'badly poison'], ['slp', 'Sleep', 'put to sleep'], ['frz', 'Freeze', 'freeze']
];
export const VOLATILES: Array<[VolatileId, string, string]> = [
    ['flinch', 'Flinch', 'make flinch'], ['confusion', 'Confusion', 'confuse'], ['attract', 'Infatuation', 'infatuate'],
    ['taunt', 'Taunt', 'taunt'], ['encore', 'Encore', 'encore'], ['torment', 'Torment', 'torment'],
    ['healblock', 'Heal Block', 'block healing on'], ['embargo', 'Embargo', 'stop item use on'], ['leechseed', 'Leech Seed', 'seed'],
    ['yawn', 'Drowsiness (Yawn)', 'make drowsy'], ['partiallytrapped', 'Trap (like Bind)', 'trap'], ['nightmare', 'Nightmare', 'give nightmares to'],
    ['curse', 'Curse (Ghost)', 'curse']
];
export const STATS: Array<[StatId, string]> = [
    ['atk', 'Attack'], ['def', 'Defense'], ['spa', 'Sp. Atk'], ['spd', 'Sp. Def'], ['spe', 'Speed'], ['accuracy', 'Accuracy'], ['evasion', 'Evasion']
];
export const CRITS: Array<[CritLevel, string]> = [['normal', 'Normal'], ['high', 'High (like Slash)'], ['veryhigh', 'Very high'], ['always', 'Always (like Wicked Blow)']];

/**
 * The yes/no modifiers, with what each says in the editor. `selfSwitch` is
 * not here: the Pivot flag is the one switch-out (js/features/move-flags.ts).
 * A move saved with the old selfSwitch modifier gets the flag when it opens.
 */
export const TOGGLES: Array<[keyof MoveModifiers, string, string]> = [
    ['forceSwitch', 'Forces the target out', 'Like Dragon Tail'],
    ['breaksProtect', 'Breaks through Protect', 'Like Feint'],
    ['ignoreDefensive', 'Ignores the target\'s stat changes', 'Like Sacred Sword'],
    ['ignoreEvasion', 'Ignores the target\'s evasion', 'Like Sacred Sword'],
    ['ohko', 'Knocks out in one hit', 'Like Fissure'],
    ['selfdestruct', 'The user faints', 'Like Explosion'],
    ['thawsTarget', 'Thaws a frozen target', 'Like Scald'],
    ['sleepUsable', 'Can be used while asleep', 'Like Snore']
];

const STATUS_IDS = new Set(STATUSES.map(s => s[0]));
const VOLATILE_IDS = new Set(VOLATILES.map(v => v[0]));
const STAT_IDS = new Set(STATS.map(s => s[0]));
const CRIT_IDS = new Set(CRITS.map(c => c[0]));
const MAX_EFFECTS = 8;
/** A power multiplier: 0 (off), or 1.1 to 4 in tenths. */
const mult = (v: unknown) => { const n = Math.round(Number(v) * 10) / 10; return Number.isFinite(n) && n >= 1 ? Math.min(4, n) : 0; };
/** "Cannot be used N times in a row": 0 (off), or 2 to 10. */
const inARow = (v: unknown) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 2 ? Math.min(10, n) : 0; };
const pct = (v: unknown, max = 100) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0; };

export function emptyModifiers(): MoveModifiers {
    return {
        effects: [], drain: 0, recoil: 0, heal: 0, crit: 'normal', breaksProtect: false, ohko: false, selfSwitch: false, forceSwitch: false,
        ignoreDefensive: false, ignoreEvasion: false, thawsTarget: false, sleepUsable: false, selfdestruct: false, behavesLike: '',
        knockOff: 0, pursuit: 0, noRepeat: 0
    };
}

function cleanEffect(e: any): ModEffect | null {
    if (!e || typeof e !== 'object') return null;
    const chance = Math.max(1, pct(e.chance) || 100);
    const who: Who = e.who === 'self' ? 'self' : 'target';
    if (e.kind === 'status' && STATUS_IDS.has(e.status)) return { kind: 'status', who: 'target', status: e.status, chance };
    if (e.kind === 'volatile' && VOLATILE_IDS.has(e.volatile)) return { kind: 'volatile', who: 'target', volatile: e.volatile, chance };
    if (e.kind === 'boost' && STAT_IDS.has(e.stat)) {
        const stages = Math.max(-6, Math.min(6, Math.trunc(Number(e.stages)) || 0));
        return stages ? { kind: 'boost', who, stat: e.stat, stages, chance } : null;
    }
    return null;
}

/** The modifiers a move holds, checked (a move can come from an import or a template). */
export function readModifiers(move: any): MoveModifiers {
    const raw = move?.modifiers;
    const base = emptyModifiers();
    if (!raw || typeof raw !== 'object') return base;
    const out: MoveModifiers = {
        ...base,
        effects: (Array.isArray(raw.effects) ? raw.effects : []).map(cleanEffect).filter(Boolean).slice(0, MAX_EFFECTS) as ModEffect[],
        drain: pct(raw.drain), recoil: pct(raw.recoil), heal: pct(raw.heal),
        crit: CRIT_IDS.has(raw.crit) ? raw.crit : 'normal',
        behavesLike: typeof raw.behavesLike === 'string' && /^[a-z0-9]{1,40}$/.test(raw.behavesLike) ? raw.behavesLike : '',
        knockOff: mult(raw.knockOff), pursuit: mult(raw.pursuit), noRepeat: inARow(raw.noRepeat)
    };
    for (const [key] of TOGGLES) (out as any)[key] = !!raw[key];
    // only a move saved before the Pivot flag took over has this one
    out.selfSwitch = !!raw.selfSwitch;
    return out;
}

/** A fraction for drain, recoil and heal: 50 is [1, 2], 33 is [33, 100]. */
function fraction(p: number): [number, number] {
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const g = gcd(p, 100);
    return [p / g, 100 / g];
}

/**
 * What a move stores: `modifiers` itself, plus Showdown's fields. Every key
 * is always there, so a save clears what was turned off.
 */
export function modifierFields(mods: MoveModifiers | null | undefined, category: string) {
    const m = readModifiers({ modifiers: mods });
    const status = category === 'Status';
    const any = m.effects.length || m.drain || m.recoil || m.heal || m.crit !== 'normal' || m.behavesLike || m.selfSwitch
        || m.knockOff || m.pursuit || m.noRepeat || TOGGLES.some(([k]) => m[k]);
    const fields: Record<string, any> = {
        modifiers: any ? m : undefined,
        secondaries: undefined, status: undefined, volatileStatus: undefined, boosts: undefined, self: undefined,
        drain: undefined, recoil: undefined, heal: undefined, critRatio: undefined, willCrit: undefined,
        breaksProtect: undefined, ohko: undefined, selfSwitch: undefined, forceSwitch: undefined,
        ignoreDefensive: undefined, ignoreEvasion: undefined, thawsTarget: undefined, sleepUsable: undefined,
        selfdestruct: undefined, behavesLike: undefined, knockOff: undefined, pursuit: undefined, noRepeat: undefined
    };
    if (!any) return fields;

    if (status) {
        // a status move does its effects outright: Showdown's chance is for damaging moves
        for (const e of m.effects) {
            if (e.kind === 'status' && !fields.status) fields.status = e.status;
            else if (e.kind === 'volatile' && !fields.volatileStatus) fields.volatileStatus = e.volatile;
            else if (e.kind === 'boost' && e.who === 'target') fields.boosts = { ...(fields.boosts || {}), [e.stat!]: e.stages };
            else if (e.kind === 'boost' && e.who === 'self') fields.self = { boosts: { ...(fields.self?.boosts || {}), [e.stat!]: e.stages } };
        }
        if (m.heal) fields.heal = fraction(m.heal);
    } else {
        const secondaries = m.effects.map(e => {
            if (e.kind === 'status') return { chance: e.chance, status: e.status };
            if (e.kind === 'volatile') return { chance: e.chance, volatileStatus: e.volatile };
            if (e.who === 'self') return { chance: e.chance, self: { boosts: { [e.stat!]: e.stages } } };
            return { chance: e.chance, boosts: { [e.stat!]: e.stages } };
        });
        if (secondaries.length) fields.secondaries = secondaries;
        // Showdown heals a move's target: on a damaging move that is the foe,
        // so the user's heal goes in `self`, which Showdown applies to the user
        if (m.heal) fields.self = { heal: fraction(m.heal) };
        if (m.drain) fields.drain = fraction(m.drain);
        if (m.recoil) fields.recoil = fraction(m.recoil);
        if (m.crit === 'high') fields.critRatio = 2;
        if (m.crit === 'veryhigh') fields.critRatio = 3;
        if (m.crit === 'always') fields.willCrit = true;
        if (m.ohko) fields.ohko = true;
        if (m.ignoreDefensive) fields.ignoreDefensive = true;
        if (m.ignoreEvasion) fields.ignoreEvasion = true;
        if (m.thawsTarget) fields.thawsTarget = true;
        // Woogidex's own fields: the in-app battle reads them (battle.ts), the
        // export writes them as Showdown handlers (showdownModifierHandlers)
        if (m.knockOff) fields.knockOff = m.knockOff;
        if (m.pursuit) fields.pursuit = m.pursuit;
    }
    if (m.noRepeat) fields.noRepeat = m.noRepeat;
    if (m.breaksProtect) fields.breaksProtect = true;
    if (m.selfSwitch) fields.selfSwitch = true;
    if (m.forceSwitch) fields.forceSwitch = true;
    if (m.sleepUsable) fields.sleepUsable = true;
    if (m.selfdestruct) fields.selfdestruct = 'always';
    if (m.behavesLike) fields.behavesLike = m.behavesLike;
    return fields;
}

/**
 * A main-game move's effects as modifiers, to start from ("Copy its effects").
 * Only the plain data Showdown's client copy carries; code is "Behaves like".
 */
export function modifiersFromShowdown(sd: any): MoveModifiers {
    const m = emptyModifiers();
    if (!sd) return m;
    const list = Array.isArray(sd.secondaries) ? sd.secondaries : sd.secondary ? [sd.secondary] : [];
    for (const s of list) {
        const chance = pct(s?.chance) || 100;
        if (s?.status) m.effects.push({ kind: 'status', who: 'target', status: s.status, chance });
        if (s?.volatileStatus) m.effects.push({ kind: 'volatile', who: 'target', volatile: s.volatileStatus, chance });
        for (const [stat, stages] of Object.entries<any>(s?.boosts || {})) m.effects.push({ kind: 'boost', who: 'target', stat: stat as StatId, stages, chance });
        for (const [stat, stages] of Object.entries<any>(s?.self?.boosts || {})) m.effects.push({ kind: 'boost', who: 'self', stat: stat as StatId, stages, chance });
    }
    if (sd.status) m.effects.push({ kind: 'status', who: 'target', status: sd.status, chance: 100 });
    if (sd.volatileStatus) m.effects.push({ kind: 'volatile', who: 'target', volatile: sd.volatileStatus, chance: 100 });
    for (const [stat, stages] of Object.entries<any>(sd.boosts || {})) m.effects.push({ kind: 'boost', who: sd.target === 'self' ? 'self' : 'target', stat: stat as StatId, stages, chance: 100 });
    for (const [stat, stages] of Object.entries<any>(sd.self?.boosts || {})) m.effects.push({ kind: 'boost', who: 'self', stat: stat as StatId, stages, chance: 100 });
    const asPct = (f: any) => (Array.isArray(f) && f[1] ? Math.round((f[0] / f[1]) * 100) : 0);
    m.drain = asPct(sd.drain); m.recoil = asPct(sd.recoil); m.heal = asPct(sd.heal);
    m.crit = sd.willCrit ? 'always' : Number(sd.critRatio) >= 3 ? 'veryhigh' : Number(sd.critRatio) === 2 ? 'high' : 'normal';
    m.breaksProtect = !!sd.breaksProtect; m.ohko = !!sd.ohko; m.selfSwitch = !!sd.selfSwitch; m.forceSwitch = !!sd.forceSwitch;
    m.ignoreDefensive = !!sd.ignoreDefensive; m.ignoreEvasion = !!sd.ignoreEvasion; m.thawsTarget = !!sd.thawsTarget;
    m.sleepUsable = !!sd.sleepUsable; m.selfdestruct = !!sd.selfdestruct;
    return readModifiers({ modifiers: m });
}

// ==================== Smogon wording ====================
// The move's description reads like Smogon's and Showdown's own:
// "10% chance to burn the target.", "Has 33% recoil.", "High critical hit ratio."

/** Showdown's stat names in a sentence: "the target's Sp. Def", "the target's accuracy". */
export const statWord = (id?: string) => (id === 'accuracy' ? 'accuracy' : id === 'evasion' ? 'evasiveness' : STATS.find(s => s[0] === id)?.[1] || id || '');

// [after "N% chance to", on its own (a Status move)]
const STATUS_WORDS: Record<StatusId, [string, string]> = {
    brn: ['burn the target', 'Burns the target.'],
    par: ['paralyze the target', 'Paralyzes the target.'],
    psn: ['poison the target', 'Poisons the target.'],
    tox: ['badly poison the target', 'Badly poisons the target.'],
    slp: ['make the target fall asleep', 'Causes the target to fall asleep.'],
    frz: ['freeze the target', 'Freezes the target.']
};
const VOLATILE_WORDS: Record<VolatileId, [string, string]> = {
    flinch: ['make the target flinch', 'Makes the target flinch.'],
    confusion: ['confuse the target', 'Confuses the target.'],
    attract: ['infatuate the target', 'Infatuates the target.'],
    taunt: ['taunt the target', 'Target can\'t use status moves its next 3 turns.'],
    encore: ['encore the target', 'Target repeats its last move for its next 3 turns.'],
    torment: ['torment the target', 'Target can\'t select the same move twice in a row.'],
    healblock: ['stop the target from healing', 'For 5 turns, the target is prevented from healing.'],
    embargo: ['stop the target\'s item', 'For 5 turns, the target\'s item has no effect.'],
    leechseed: ['seed the target', '1/8 of target\'s HP is restored to user every turn.'],
    yawn: ['make the target drowsy', 'Puts the target to sleep after 1 turn.'],
    partiallytrapped: ['trap the target', 'Traps and damages the target for 4-5 turns.'],
    nightmare: ['give the target nightmares', 'A sleeping target is hurt by 1/4 max HP per turn.'],
    curse: ['curse the target', 'Curses the target.']
};

/** "lower the target's Defense by 1" (Showdown: stat names joined with "and"). */
function boostPhrase(who: Who, stats: string[], stages: number): string {
    const names = stats.map(statWord);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    return `${stages > 0 ? 'raise' : 'lower'} the ${who === 'self' ? 'user' : 'target'}'s ${list} by ${Math.abs(stages)}`;
}
const upper = (s: string) => s.replace(/^./, c => c.toUpperCase());
/** "Raises the user's Attack by 2." */
const boostSentence = (who: Who, stats: string[], stages: number) => upper(boostPhrase(who, stats, stages)).replace(/^(Raise|Lower)/, '$1s') + '.';

/**
 * One effect as Smogon writes it. A Status move does it outright ("Burns the
 * target."). A damaging move has a chance ("10% chance to burn the target."),
 * and a sure stat change reads outright too ("Lowers the user's Defense by 1.").
 */
export function effectSentence(e: { kind: string; who?: Who; status?: string; volatile?: string; stat?: string; stages?: number }, chance: number, statusMove: boolean): string {
    const sure = statusMove || chance >= 100;
    if (e.kind === 'boost') {
        const stats = [e.stat || 'atk'];
        return sure ? boostSentence(e.who || 'target', stats, e.stages || 0) : `${chance}% chance to ${boostPhrase(e.who || 'target', stats, e.stages || 0)}.`;
    }
    const words = e.kind === 'status' ? STATUS_WORDS[e.status as StatusId] : VOLATILE_WORDS[e.volatile as VolatileId];
    const phrase = words?.[0] || `give the target ${e.status || e.volatile}`;
    if (statusMove) return words?.[1] || upper(phrase) + '.';
    return `${chance}% chance to ${phrase}.`;
}

/** Drain, recoil, healing and critical hits, in Smogon's words. */
export const drainSentence = (p: number) => `User recovers ${p}% of the damage dealt.`;
export const recoilSentence = (p: number) => `Has ${p}% recoil.`;
export const healSentence = (p: number) => `Heals the user by ${p}% of its max HP.`;
export const critSentence = (level: CritLevel | number) => (level === 'always' ? 'Always results in a critical hit.'
    : level === 'veryhigh' || Number(level) >= 3 ? 'Very high critical hit ratio.' : 'High critical hit ratio.');

/** The yes/no modifiers in Smogon's words. */
const TOGGLE_WORDS: Partial<Record<keyof MoveModifiers, string>> = {
    forceSwitch: 'Forces the target to switch to a random ally.',
    breaksProtect: 'Nullifies Detect, Protect, and Quick/Wide Guard.',
    ohko: 'OHKOs the target. Fails if user is a lower level.',
    selfdestruct: 'The user faints.',
    thawsTarget: 'Thaws target.',
    sleepUsable: 'Can be used while asleep.'
};

const times = (x: number) => `${x}x`;
/** Knock Off, Pursuit and Gigaton Hammer in Smogon's words, with your numbers. */
export const knockOffSentence = (x: number) => `${times(x)} damage if foe holds an item. Removes item.`;
export const pursuitSentence = (x: number) => `If a foe is switching out, hits it at ${times(x)} power.`;
export const noRepeatSentence = (n: number) => (n <= 2 ? 'Cannot be selected the turn after it\'s used.' : `Cannot be selected after ${n - 1} uses in a row.`);

/** One line for each modifier, for the editor and the move's description, in Smogon's words. */
export function modifierSummary(mods: MoveModifiers, category: string, behavesLikeName = ''): string[] {
    const m = readModifiers({ modifiers: mods });
    const status = category === 'Status';
    const lines: string[] = [];
    // sure stat changes for the same Pokémon by the same amount share a line:
    // "Lowers the user's Defense and Sp. Def by 1." (Close Combat)
    const merged = new Map<string, { who: Who; stages: number; stats: string[] }>();
    for (const e of m.effects) {
        if (e.kind === 'boost' && (status || e.chance >= 100)) {
            const key = `${e.who}|${e.stages}`;
            const at = merged.get(key);
            if (at) { at.stats.push(e.stat!); continue; }
            const group = { who: e.who, stages: e.stages || 0, stats: [e.stat!] };
            merged.set(key, group);
            lines.push(`\u0000${key}`);
            continue;
        }
        lines.push(effectSentence(e, e.chance, status));
    }
    const out = lines.map(l => {
        if (!l.startsWith('\u0000')) return l;
        const g = merged.get(l.slice(1))!;
        return boostSentence(g.who, g.stats, g.stages);
    });
    if (!status && m.drain) out.push(drainSentence(m.drain));
    if (!status && m.recoil) out.push(recoilSentence(m.recoil));
    if (m.heal) out.push(healSentence(m.heal));
    if (!status && m.crit !== 'normal') out.push(critSentence(m.crit));
    if (!status && (m.ignoreDefensive || m.ignoreEvasion)) {
        out.push(m.ignoreDefensive ? 'Ignores the target\'s stat stage changes.' : 'Ignores the target\'s evasiveness.');
    }
    for (const [key, words] of Object.entries(TOGGLE_WORDS) as Array<[keyof MoveModifiers, string]>) {
        if (!m[key] || (status && (key === 'ohko' || key === 'thawsTarget'))) continue;
        out.push(words);
    }
    if (!status && m.knockOff) out.push(knockOffSentence(m.knockOff));
    if (!status && m.pursuit) out.push(pursuitSentence(m.pursuit));
    if (m.noRepeat) out.push(noRepeatSentence(m.noRepeat));
    if (m.behavesLike) out.push(`Behaves like ${behavesLikeName || m.behavesLike}.`);
    return out;
}

// ==================== the detailed description ====================
// Smogon's long descriptions (Showdown's `desc`): whole sentences, the full
// stat names and the edge cases a player asks about. The short ones above
// are Showdown's `shortDesc`.

const LONG_STAT: Record<string, string> = {
    atk: 'Attack', def: 'Defense', spa: 'Special Attack', spd: 'Special Defense', spe: 'Speed', accuracy: 'accuracy', evasion: 'evasiveness'
};
const LONG_STATUS: Record<StatusId, string> = {
    brn: 'burn the target', par: 'paralyze the target', psn: 'poison the target', tox: 'badly poison the target', slp: 'cause the target to fall asleep', frz: 'freeze the target'
};
const LONG_VOLATILE: Record<VolatileId, string> = {
    flinch: 'make the target flinch', confusion: 'confuse the target', attract: 'cause the target to become infatuated',
    taunt: 'taunt the target for 3 turns', encore: 'make the target repeat its last move for 3 turns', torment: 'torment the target',
    healblock: 'prevent the target from healing for 5 turns', embargo: 'prevent the target from using its item for 5 turns',
    leechseed: 'seed the target, which drains 1/8 of its maximum HP each turn', yawn: 'make the target drowsy, so it falls asleep at the end of the next turn',
    partiallytrapped: 'trap the target for 4 or 5 turns and deal 1/8 of its maximum HP at the end of each turn',
    nightmare: 'give a sleeping target a nightmare, which deals 1/4 of its maximum HP each turn', curse: 'curse the target, which deals 1/4 of its maximum HP each turn'
};
const longList = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
const stageWord = (n: number) => `${Math.abs(n)} stage${Math.abs(n) === 1 ? '' : 's'}`;
const longBoost = (who: Who, stats: string[], stages: number) =>
    `${stages > 0 ? 'raise' : 'lower'} the ${who === 'self' ? 'user' : 'target'}'s ${longList(stats.map(s => LONG_STAT[s] || s))} by ${stageWord(stages)}`;

/** One effect in Smogon's long words: "Has a 10% chance to burn the target." */
export function effectDetail(e: { kind: string; who?: Who; status?: string; volatile?: string; stat?: string; stages?: number }, chance: number, statusMove: boolean): string {
    const phrase = e.kind === 'boost' ? longBoost(e.who || 'target', [e.stat || 'atk'], e.stages || 0)
        : e.kind === 'status' ? LONG_STATUS[e.status as StatusId] || `give the target ${e.status}`
        : LONG_VOLATILE[e.volatile as VolatileId] || `give the target ${e.volatile}`;
    // "burn the target" becomes "Burns the target." and "badly poison" becomes "Badly poisons"
    if (statusMove || chance >= 100) return `${upper(phrase).replace(/^(Badly )?([A-Za-z]+)/, (_, badly = '', verb) => `${badly}${verb}s`)}.`;
    return `Has a ${chance}% chance to ${phrase}.`;
}
export const drainDetail = (p: number) => `The user recovers ${p}% of the HP lost by the target, rounded half up. If Big Root is held by the user, the HP recovered is 1.3x normal, rounded half down.`;
export const recoilDetail = (p: number) => `If the target lost HP, the user takes recoil damage equal to ${p}% of the HP lost by the target, rounded half up, but not less than 1 HP.`;
export const healDetail = (p: number, statusMove: boolean) => (statusMove
    ? `The user restores ${p}% of its maximum HP, rounded half up.`
    : `After it hits, the user restores ${p}% of its maximum HP, rounded half up.`);
export const critDetail = (level: CritLevel | number) => (level === 'always' ? 'This move is always a critical hit unless the target is under the effect of Lucky Chant or has the Battle Armor or Shell Armor Abilities.'
    : level === 'veryhigh' || Number(level) >= 3 ? 'Has a very high chance for a critical hit.' : 'Has a higher chance for a critical hit.');
const TOGGLE_DETAIL: Partial<Record<keyof MoveModifiers, string>> = {
    forceSwitch: 'The target is forced to switch out and be replaced with a random unfainted ally. Fails if the target is the last unfainted Pokémon in its party, or if the target used Ingrain previously or has the Suction Cups Ability.',
    breaksProtect: 'If this move is successful, it breaks through the target\'s Baneful Bunker, Detect, King\'s Shield, Protect, or Spiky Shield for this turn, allowing other Pokémon to attack the target normally. Quick Guard and Wide Guard on the target\'s side also break for this turn.',
    ohko: 'Deals damage to the target equal to the target\'s maximum HP. Ignores accuracy and evasiveness modifiers. This attack\'s accuracy is equal to (user\'s level - target\'s level + 30)%, and fails if the target is at a higher level. Pokémon with the Sturdy Ability are immune.',
    selfdestruct: 'The user faints after using this move, even if this move fails for having no target.',
    thawsTarget: 'The target thaws out if it is frozen.',
    sleepUsable: 'This move can be used while the user is asleep.'
};
export const knockOffDetail = (x: number) => `If the target is holding an item that can be removed, it is lost and this move's power is multiplied by ${x}. This move cannot cause Pokémon with the Sticky Hold Ability to lose their held item. Items like Mega Stones and Z-Crystals cannot be removed.`;
export const pursuitDetail = (x: number) => `If an opposing Pokémon switches out this turn, this move hits that Pokémon before it leaves the field, even if it was not the original target. Power is multiplied by ${x} and no accuracy check is done if the user hits an opponent switching out.`;
export const noRepeatDetail = (n: number) => (n <= 2 ? 'This move cannot be selected if it was the last move used by the user.'
    : `This move cannot be selected if the user used it in each of its last ${n - 1} turns. Switching out resets the count.`);

/** Each modifier in Smogon's long words, for the detailed description. */
export function modifierDetail(mods: MoveModifiers, category: string, behavesLikeName = ''): string[] {
    const m = readModifiers({ modifiers: mods });
    const status = category === 'Status';
    const out: string[] = [];
    // sure stat changes for the same Pokémon by the same amount share a sentence (Close Combat)
    const merged = new Map<string, { who: Who; stages: number; stats: string[]; at: number }>();
    for (const e of m.effects) {
        if (e.kind === 'boost' && (status || e.chance >= 100)) {
            const key = `${e.who}|${e.stages}`;
            const g = merged.get(key);
            if (g) { g.stats.push(e.stat!); continue; }
            merged.set(key, { who: e.who, stages: e.stages || 0, stats: [e.stat!], at: out.length });
            out.push('');
            continue;
        }
        out.push(effectDetail(e, e.chance, status));
    }
    for (const g of merged.values()) out[g.at] = `${upper(longBoost(g.who, g.stats, g.stages)).replace(/^(Raise|Lower)/, '$1s')}.`;
    if (!status && m.drain) out.push(drainDetail(m.drain));
    if (!status && m.recoil) out.push(recoilDetail(m.recoil));
    if (m.heal) out.push(healDetail(m.heal, status));
    if (!status && m.crit !== 'normal') out.push(critDetail(m.crit));
    if (!status && m.ignoreDefensive) out.push('Ignores the target\'s stat stage changes, including evasiveness.');
    else if (!status && m.ignoreEvasion) out.push('Ignores the target\'s evasiveness.');
    for (const [key, words] of Object.entries(TOGGLE_DETAIL) as Array<[keyof MoveModifiers, string]>) {
        if (!m[key] || (status && (key === 'ohko' || key === 'thawsTarget'))) continue;
        out.push(words);
    }
    if (!status && m.knockOff) out.push(knockOffDetail(m.knockOff));
    if (!status && m.pursuit) out.push(pursuitDetail(m.pursuit));
    if (m.noRepeat) out.push(noRepeatDetail(m.noRepeat));
    if (m.behavesLike) out.push(`Has the same effects as ${behavesLikeName || m.behavesLike}.`);
    return out;
}

const SKIP_WHEN_WRITTEN = ['secondaries', 'status', 'volatileStatus', 'boosts', 'self', 'drain', 'recoil', 'heal', 'critRatio', 'willCrit',
    'breaksProtect', 'ohko', 'selfSwitch', 'forceSwitch', 'ignoreDefensive', 'ignoreEvasion', 'thawsTarget', 'sleepUsable', 'selfdestruct'];

/** The Showdown fields for a custom move's modifiers. It skips a field the move's own code already sets. */
export function showdownModifierLines(move: any, written = ''): string[] {
    const fields = modifierFields(readModifiers(move), move?.category || 'Status');
    const has = (word: string) => new RegExp(`\\b${word}\\b`).test(written);
    const lines: string[] = [];
    for (const key of SKIP_WHEN_WRITTEN) {
        if (fields[key] === undefined || has(key)) continue;
        lines.push(`\t\t${key}: ${JSON.stringify(fields[key])},`);
    }
    return lines;
}

/**
 * Knock Off, Pursuit and "not N times in a row" as Showdown handlers, for the
 * export. They follow Showdown's own Knock Off, Pursuit and Gigaton Hammer,
 * with the move's id and numbers in place of theirs. A handler the move's own
 * code already has is left out.
 */
export function showdownModifierHandlers(move: any, id: string, written = ''): string[] {
    const m = readModifiers(move);
    const damaging = (move?.category || 'Status') !== 'Status';
    const has = (word: string) => new RegExp(`\\b${word}\\b`).test(written);
    const from = JSON.stringify(`[from] move: ${String(move?.name || id)}`);
    const streak = `pokemon.m[${JSON.stringify(`${id}Streak`)}]`;
    const out: string[] = [];
    const add = (hook: string, code: string) => { if (!has(hook) && !out.some(l => l.startsWith(`\t\t${hook}(`))) out.push(code); };
    if (damaging && m.knockOff) {
        add('onBasePower', `\t\tonBasePower(basePower, source, target, move) {\n\t\t\tconst item = target.getItem();\n\t\t\tif (!this.singleEvent('TakeItem', item, target.itemState, target, target, move, item)) return;\n\t\t\tif (item.id) return this.chainModify(${m.knockOff});\n\t\t},`);
        add('onAfterHit', `\t\tonAfterHit(target, source) {\n\t\t\tif (source.hp) {\n\t\t\t\tconst item = target.takeItem();\n\t\t\t\tif (item) this.add('-enditem', target, item.name, ${from}, '[of] ' + source);\n\t\t\t}\n\t\t},`);
    }
    if (damaging && m.pursuit) {
        add('basePowerCallback', `\t\tbasePowerCallback(pokemon, target, move) {\n\t\t\tif (target.beingCalledBack || target.switchFlag) return move.basePower * ${m.pursuit};\n\t\t\treturn move.basePower;\n\t\t},`);
        add('beforeTurnCallback', `\t\tbeforeTurnCallback(pokemon) {\n\t\t\tfor (const side of this.sides) {\n\t\t\t\tif (side.hasAlly(pokemon)) continue;\n\t\t\t\tside.addSideCondition('${id}', pokemon);\n\t\t\t\tconst data = side.getSideConditionData('${id}');\n\t\t\t\tif (!data.sources) data.sources = [];\n\t\t\t\tdata.sources.push(pokemon);\n\t\t\t}\n\t\t},`);
        add('onModifyMove', `\t\tonModifyMove(move, source, target) {\n\t\t\tif (target?.beingCalledBack || target?.switchFlag) move.accuracy = true;\n\t\t},`);
        add('onTryHit', `\t\tonTryHit(target, pokemon) {\n\t\t\ttarget.side.removeSideCondition('${id}');\n\t\t},`);
        add('condition', `\t\tcondition: {\n\t\t\tduration: 1,\n\t\t\tonBeforeSwitchOut(pokemon) {\n\t\t\t\tfor (const source of this.effectState.sources) {\n\t\t\t\t\tif (!source.isAdjacent(pokemon) || !this.queue.cancelMove(source) || !source.hp) continue;\n\t\t\t\t\tthis.actions.runMove('${id}', source, source.getLocOf(pokemon));\n\t\t\t\t}\n\t\t\t},\n\t\t},`);
    }
    if (m.noRepeat) {
        // the streak counts this move's uses in a row; switching out clears lastMove, so it starts over
        add('onDisableMove', `\t\tonDisableMove(pokemon) {\n\t\t\tif (pokemon.lastMove?.id === '${id}' && (${streak} || 0) >= ${m.noRepeat - 1}) pokemon.disableMove('${id}');\n\t\t},`);
        add('beforeMoveCallback', `\t\tbeforeMoveCallback(pokemon) {\n\t\t\t${streak} = pokemon.lastMove?.id === '${id}' ? (${streak} || 1) + 1 : 1;\n\t\t},`);
    }
    return out;
}

/** The Showdown move a custom move copies its code from, or ''. */
export const behavesLikeOf = (move: any) => readModifiers(move).behavesLike;

/** True when the modifiers give the export something to write. */
export const hasModifiers = (move: any) => modifierFields(readModifiers(move), move?.category || 'Status').modifiers !== undefined;

export type EffectSource = 'modifiers' | 'blocks' | 'code';
export type EffectKind = 'move' | 'ability' | 'item' | 'condition';

const hasBlockProgram = (entry: any): boolean => {
    const b = entry?.blocks;
    return Array.isArray(b?.triggers) ? b.triggers.length > 0 : !!b?.trigger;
};
const hasRawCode = (entry: any): boolean => !!String(entry?.rawCode || '').trim();

/**
 * Which one of the Battle effect's tabs runs in battle and goes into the
 * export: only the one the editor's switch picked (saved as effectSource).
 * A move picks from Modifiers, Blocks and Code. An ability, item or condition
 * picks from Blocks and Code. An entry saved before the switch existed uses
 * what it holds, in this order: modifiers (moves), blocks, code.
 */
export function effectSourceOf(entry: any, kind: EffectKind = 'move'): EffectSource {
    const saved = entry?.effectSource;
    if (saved === 'blocks' || saved === 'code' || (saved === 'modifiers' && kind === 'move')) return saved;
    // a move made before modifiers keeps its Showdown fields: those count as modifiers
    if (kind === 'move' && (hasModifiers(entry) || hasModifiers({ ...entry, modifiers: modifiersFromShowdown(entry) }))) return 'modifiers';
    if (hasBlockProgram(entry)) return 'blocks';
    if (hasRawCode(entry)) return 'code';
    return kind === 'move' ? 'modifiers' : 'blocks';
}

/**
 * A copy of the entry that holds only the picked effect: the others are
 * emptied, so the battle and the exports cannot run them. Read only: the
 * editor keeps the saved entry, so a switch back finds its work again.
 */
export function onlyPickedEffect<T extends Record<string, any>>(entry: T, kind: EffectKind): T {
    if (!entry) return entry;
    const source = effectSourceOf(entry, kind);
    const out: Record<string, any> = { ...entry, effectSource: source };
    if (source !== 'blocks') out.blocks = null;
    if (source !== 'code') out.rawCode = '';
    if (kind === 'move' && source !== 'modifiers') Object.assign(out, modifierFields(null, entry.category || 'Status'));
    return out as T;
}

/** The Showdown data fields the modifiers set, for turning them into blocks. */
export function modifierDataFields(mods: MoveModifiers | null | undefined, category: string): Record<string, any> {
    const { modifiers, behavesLike, knockOff, pursuit, noRepeat, ...fields } = modifierFields(mods, category);
    return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
}
