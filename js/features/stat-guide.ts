// The stat guide: a rule that limits a Fakemon's base stats.
//
// A rule limits each stat (Ultra Beast: primes, Past Paradox: odd numbers,
// Future Paradox: even numbers) and sets which BST fits it. A Paradox
// Pokemon uses 570, 590 or 670. A Mega gets its base form's BST plus 100,
// read from the evolution board, so the person types no BST for it. The BST
// target caps the total, and Apply moves the stats until the total is
// exactly on it. Pure functions: the editor
// (js/app/components/editor/StatsTab.tsx) and the tests use them.

export type StatGuideRule = 'none' | 'mega' | 'ultra-beast' | 'past-paradox' | 'future-paradox';
export interface StatGuide { rule: StatGuideRule; bst: number | null }
type Stats = Record<string, number>;

/** bsts: the totals the games use for that kind of Pokemon, offered as suggestions. */
export const STAT_GUIDE_RULES: Array<{ id: StatGuideRule; label: string; hint: string; bsts: number[] }> = [
    { id: 'none', label: 'No rule', hint: '', bsts: [] },
    { id: 'mega', label: 'Mega Evolution', hint: 'The BST is the base form\'s BST plus 100. Connect the two on the evolution board first.', bsts: [] },
    { id: 'ultra-beast', label: 'Ultra Beast', hint: 'Every stat is a prime number, like 2, 71 or 97. Most Ultra Beasts have 570 BST.', bsts: [570, 540, 420] },
    { id: 'past-paradox', label: 'Past Paradox', hint: 'Every stat is an odd number. The BST is 570, 590 or 670.', bsts: [570, 590, 670] },
    { id: 'future-paradox', label: 'Future Paradox', hint: 'Every stat is an even number. The BST is 570, 590 or 670.', bsts: [570, 590, 670] }
];
export const BST_MIN = 6, BST_MAX = 1530;
export const MEGA_BST_BONUS = 100;
export const NO_GUIDE: StatGuide = { rule: 'none', bst: null };

const MIN = 1, MAX = 255;

export const bstSuggestions = (rule: StatGuideRule): number[] => STAT_GUIDE_RULES.find(r => r.id === rule)?.bsts || [];

/** A saved guide, or no guide when it is missing or wrong. A Mega keeps no typed BST: its base form sets it. */
export function cleanStatGuide(value: unknown): StatGuide {
    const v = value as Partial<StatGuide> | null;
    const rule = STAT_GUIDE_RULES.some(r => r.id === v?.rule) ? v!.rule! : 'none';
    const raw: unknown = v?.bst;
    const n = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
    const bst = rule !== 'mega' && Number.isInteger(n) && n >= BST_MIN && n <= BST_MAX ? n : null;
    return { rule, bst };
}

export const isGuideOn = (g: StatGuide): boolean => g.rule !== 'none' || g.bst !== null;

function isPrime(n: number): boolean {
    if (n < 2) return false;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
    return true;
}

/** Whether one stat value obeys the rule. */
export function statAllowed(rule: StatGuideRule, n: number): boolean {
    if (!Number.isInteger(n) || n < MIN || n > MAX) return false;
    if (rule === 'ultra-beast') return isPrime(n);
    if (rule === 'past-paradox') return n % 2 === 1;
    if (rule === 'future-paradox') return n % 2 === 0;
    return true;
}

/** Every value the rule allows for one stat, low to high. */
export function allowedValues(rule: StatGuideRule): number[] {
    const out: number[] = [];
    for (let n = MIN; n <= MAX; n++) if (statAllowed(rule, n)) out.push(n);
    return out;
}

/** The allowed value nearest to n. On a tie, the one in the direction of `prefer` (1 up, -1 down). */
export function snapStat(rule: StatGuideRule, n: number, prefer: 1 | -1 = 1): number {
    const target = Math.max(MIN, Math.min(MAX, Math.round(n)));
    let best = target, bestGap = Infinity;
    for (const v of allowedValues(rule)) {
        const gap = Math.abs(v - target);
        if (gap < bestGap || (gap === bestGap && Math.sign(v - target) === prefer)) { best = v; bestGap = gap; }
    }
    return best;
}

/** The next allowed value up (1) or down (-1) from n, or n when there is none. */
export function stepStat(rule: StatGuideRule, n: number, dir: 1 | -1): number {
    const list = allowedValues(rule);
    const next = dir > 0 ? list.find(v => v > n) : [...list].reverse().find(v => v < n);
    return next ?? n;
}

/** The BST the guide asks for: a Mega's comes from its base form, the others from the typed target. null: any. */
export function guideBst(g: StatGuide, baseBst: number | null): number | null {
    if (g.rule === 'mega') return baseBst === null ? null : Math.min(BST_MAX, baseBst + MEGA_BST_BONUS);
    return g.bst;
}

const total = (s: Stats): number => Object.values(s).reduce((a, b) => a + b, 0);

/**
 * One stat changed: the value snaps to the rule and stays low enough that the
 * total stays under the target. `dir` is the way it moved (for a tie in the snap).
 */
export function limitStat(g: StatGuide, stats: Stats, key: string, value: number, baseBst: number | null, dir: 1 | -1 = 1): number {
    let v = snapStat(g.rule, value, dir);
    const cap = guideBst(g, baseBst);
    if (cap === null) return v;
    const room = cap - (total(stats) - (stats[key] || 0));
    while (v > room && v > MIN) {
        const lower = stepStat(g.rule, v, -1);
        if (lower === v) break;
        v = lower;
    }
    return v;
}

/** Problems with the stats as they are, as short sentences. Empty when the stats obey the guide. */
export function guideProblems(g: StatGuide, stats: Stats, baseBst: number | null): string[] {
    const out: string[] = [];
    const bad = Object.keys(stats).filter(k => !statAllowed(g.rule, stats[k]));
    if (bad.length) out.push(`${bad.length === 1 ? 'One stat breaks' : `${bad.length} stats break`} the rule.`);
    if (g.rule === 'mega' && baseBst === null) out.push('Connect this Mega to its base form on the evolution board, so the guide knows its BST.');
    const goal = guideBst(g, baseBst), sum = total(stats);
    if (goal !== null && sum !== goal) out.push(sum > goal ? `The BST is ${sum - goal} over ${goal}.` : `The BST is ${goal - sum} under ${goal}.`);
    return out;
}

/**
 * The stats moved as little as possible to obey the guide: each one snaps to
 * the rule, then the total goes to the target. The shape stays: the largest
 * stats give first, the smallest gain first.
 * exact: false only limits (snaps, and brings the total under the target).
 * null when no fit exists (it always exists for the rules and targets above).
 */
export function fitStats(g: StatGuide, stats: Stats, baseBst: number | null, exact = true): Stats | null {
    const keys = Object.keys(stats);
    const out: Stats = Object.fromEntries(keys.map(k => [k, snapStat(g.rule, stats[k])]));
    const goal = guideBst(g, baseBst);
    if (goal === null) return out;
    const onlyCap = !exact;
    for (let guard = 0; guard < 4000; guard++) {
        const diff = goal - total(out);
        if (diff === 0 || (onlyCap && diff > 0)) return out;
        const dir: 1 | -1 = diff > 0 ? 1 : -1;
        // the stat to move: going down, the largest; going up, the smallest
        const order = [...keys].sort((a, b) => dir < 0 ? out[b] - out[a] : out[a] - out[b]);
        let moved = false;
        for (const k of order) {
            const next = stepStat(g.rule, out[k], dir);
            if (next === out[k]) continue;
            // going up, never past the goal: the last points come from closeTheGap
            if (dir > 0 && total(out) - out[k] + next > goal) continue;
            out[k] = next; moved = true; break;
        }
        if (!moved) break;
    }
    if (total(out) === goal || (onlyCap && total(out) <= goal)) return out;
    return closeTheGap(g.rule, out, goal);
}

// ---- templates, and random variation from a seed ----

/** Stat shapes named for their competitive role. Apply scales one to the BST target. */
export const STAT_TEMPLATES: Array<{ id: string; label: string; stats: Stats }> = [
    { id: 'fast-physical', label: 'Fast physical attacker', stats: { hp: 70, atk: 125, def: 65, spa: 55, spd: 65, spe: 120 } },
    { id: 'fast-special', label: 'Fast special attacker', stats: { hp: 70, atk: 55, def: 65, spa: 125, spd: 75, spe: 110 } },
    { id: 'bulky-physical', label: 'Bulky physical attacker', stats: { hp: 100, atk: 125, def: 95, spa: 55, spd: 80, spe: 45 } },
    { id: 'bulky-special', label: 'Bulky special attacker', stats: { hp: 100, atk: 55, def: 80, spa: 125, spd: 95, spe: 45 } },
    { id: 'mixed', label: 'Mixed attacker', stats: { hp: 75, atk: 105, def: 65, spa: 105, spd: 65, spe: 85 } },
    { id: 'trick-room', label: 'Trick Room attacker', stats: { hp: 105, atk: 125, def: 90, spa: 90, spd: 85, spe: 25 } },
    { id: 'physical-wall', label: 'Physical wall', stats: { hp: 100, atk: 60, def: 140, spa: 55, spd: 85, spe: 60 } },
    { id: 'special-wall', label: 'Special wall', stats: { hp: 100, atk: 55, def: 85, spa: 60, spd: 140, spe: 60 } },
    { id: 'bulky-support', label: 'Bulky support', stats: { hp: 105, atk: 65, def: 100, spa: 70, spd: 100, spe: 60 } },
    { id: 'fast-support', label: 'Fast support', stats: { hp: 75, atk: 70, def: 75, spa: 70, spd: 80, spe: 130 } },
    { id: 'fast-pivot', label: 'Fast pivot', stats: { hp: 80, atk: 90, def: 70, spa: 70, spd: 70, spe: 120 } },
    { id: 'all-rounder', label: 'All-rounder', stats: { hp: 85, atk: 85, def: 85, spa: 85, spd: 85, spe: 85 } }
];
export const VARY_MAX = 50;
export const SEED_MAX = 99999;

/** A seed is a whole number from 0 to SEED_MAX, like a random seed in After Effects. */
export const cleanSeed = (value: unknown): number => Math.max(0, Math.min(SEED_MAX, Math.trunc(Number(value)) || 0));

/** A new seed for the dice. */
export const newSeed = (random: () => number = Math.random): number => Math.floor(random() * (SEED_MAX + 1));

/** A random number source that gives the same numbers for the same seed (mulberry32). */
export function seededRandom(seed: number): () => number {
    let a = Math.imul(cleanSeed(seed) ^ 0x9E3779B9, 0x85EBCA6B) >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Stats scaled to a total, each from 1 to 255, rounded so the sum is exact when it can be. */
export function scaleToTotal(stats: Stats, goal: number): Stats {
    const keys = Object.keys(stats);
    const from = total(stats) || 1;
    const raw = keys.map(k => Math.max(MIN, Math.min(MAX, stats[k] * goal / from)));
    const out: Stats = Object.fromEntries(keys.map((k, i) => [k, Math.floor(raw[i])]));
    let diff = goal - total(out);
    const byFraction = keys.map((k, i) => [k, raw[i] - Math.floor(raw[i])] as const).sort((a, b) => b[1] - a[1]);
    for (let pass = 0; pass < 300 && diff !== 0; pass++) {
        let moved = false;
        for (const [k] of byFraction) {
            if (diff > 0 && out[k] < MAX) { out[k]++; diff--; moved = true; }
            else if (diff < 0 && out[k] > MIN) { out[k]--; diff++; moved = true; }
            if (diff === 0) break;
        }
        if (!moved) break;
    }
    return out;
}

/**
 * Each stat moved by a random amount, at most `percent` up or down, then the
 * total put back where it was. The same seed always gives the same stats.
 */
export function varyStats(stats: Stats, percent: number, seed: number): Stats {
    const p = Math.max(0, Math.min(VARY_MAX, Number(percent) || 0)) / 100;
    if (!p) return { ...stats };
    const random = seededRandom(seed);
    const varied: Stats = Object.fromEntries(Object.keys(stats).map(k => [k, stats[k] * (1 + (random() * 2 - 1) * p)]));
    return scaleToTotal(varied, total(stats));
}

/** The last few points: change one or two stats to other allowed values so the total is exact. */
function closeTheGap(rule: StatGuideRule, stats: Stats, goal: number): Stats | null {
    const keys = Object.keys(stats), values = allowedValues(rule), sum = total(stats);
    let best: { change: Stats; cost: number } | null = null;
    for (const a of keys) for (const va of values) {
        const restA = sum - stats[a] + va;
        if (restA === goal) {
            const cost = Math.abs(va - stats[a]);
            if (!best || cost < best.cost) best = { change: { [a]: va }, cost };
            continue;
        }
        for (const b of keys) {
            if (b <= a) continue;
            const vb = goal - (restA - stats[b]);
            if (!statAllowed(rule, vb)) continue;
            const cost = Math.abs(va - stats[a]) + Math.abs(vb - stats[b]);
            if (!best || cost < best.cost) best = { change: { [a]: va, [b]: vb }, cost };
        }
    }
    return best ? { ...stats, ...best.change } : null;
}
