// The stat guide: a rule that limits a Fakemon's base stats.
//
// A rule limits each stat (Ultra Beast: primes, Past Paradox: odd numbers,
// Future Paradox: even numbers) or the total (Mega Evolution: at most 100
// over its base form). A BST target (570, 590 or 670) caps the total, and
// "Fit" moves the stats until the total is exactly on it. Pure functions:
// the editor (js/app/components/editor/StatsTab.tsx) and the tests use them.

export type StatGuideRule = 'none' | 'mega' | 'ultra-beast' | 'past-paradox' | 'future-paradox';
export interface StatGuide { rule: StatGuideRule; bst: number | null }
type Stats = Record<string, number>;

export const STAT_GUIDE_RULES: Array<{ id: StatGuideRule; label: string; hint: string }> = [
    { id: 'none', label: 'No rule', hint: '' },
    { id: 'mega', label: 'Mega Evolution', hint: 'Up to 100 more BST than the base form. Connect the two on the evolution board first.' },
    { id: 'ultra-beast', label: 'Ultra Beast', hint: 'Every stat is a prime number, like 2, 71 or 97.' },
    { id: 'past-paradox', label: 'Past Paradox', hint: 'Every stat is an odd number.' },
    { id: 'future-paradox', label: 'Future Paradox', hint: 'Every stat is an even number.' }
];
/** BSTs the games use a lot: most Paradox Pokemon and Ultra Beasts, the stronger Paradox ones, box legends. */
export const STAT_GUIDE_BSTS = [570, 590, 670];
export const BST_MIN = 6, BST_MAX = 1530;
export const MEGA_BST_BONUS = 100;
export const NO_GUIDE: StatGuide = { rule: 'none', bst: null };

const MIN = 1, MAX = 255;

/** A saved guide, or no guide when it is missing or wrong. */
export function cleanStatGuide(value: unknown): StatGuide {
    const v = value as Partial<StatGuide> | null;
    const rule = STAT_GUIDE_RULES.some(r => r.id === v?.rule) ? v!.rule! : 'none';
    const raw: unknown = v?.bst;
    const n = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
    const bst = Number.isInteger(n) && n >= BST_MIN && n <= BST_MAX ? n : null;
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

/** The highest total the guide allows, or null when there is no cap. */
export function bstCap(g: StatGuide, baseBst: number | null): number | null {
    const caps: number[] = [];
    if (g.bst !== null) caps.push(g.bst);
    if (g.rule === 'mega' && baseBst !== null) caps.push(baseBst + MEGA_BST_BONUS);
    return caps.length ? Math.min(...caps) : null;
}

const total = (s: Stats): number => Object.values(s).reduce((a, b) => a + b, 0);

/**
 * One stat changed: the value snaps to the rule and stays low enough that the
 * total stays under the cap. `dir` is the way it moved (for a tie in the snap).
 */
export function limitStat(g: StatGuide, stats: Stats, key: string, value: number, baseBst: number | null, dir: 1 | -1 = 1): number {
    let v = snapStat(g.rule, value, dir);
    const cap = bstCap(g, baseBst);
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
    const sum = total(stats);
    if (g.rule === 'mega' && baseBst === null) out.push('Connect this Mega to its base form on the evolution board, so the guide knows its limit.');
    if (g.rule === 'mega' && baseBst !== null && sum > baseBst + MEGA_BST_BONUS) out.push(`The BST is ${sum - baseBst - MEGA_BST_BONUS} over the Mega limit.`);
    if (g.bst !== null && sum !== g.bst) out.push(sum > g.bst ? `The BST is ${sum - g.bst} over ${g.bst}.` : `The BST is ${g.bst - sum} under ${g.bst}.`);
    return out;
}

/**
 * The stats moved as little as possible to obey the guide: each one snaps to
 * the rule, then the total goes to the target (or under the Mega cap). The
 * shape stays: the largest stats give first, the smallest gain first.
 * exact: false only limits (snaps, and brings the total under the cap).
 * null when no fit exists (it always exists for the rules and targets above).
 */
export function fitStats(g: StatGuide, stats: Stats, baseBst: number | null, exact = true): Stats | null {
    const keys = Object.keys(stats);
    const out: Stats = Object.fromEntries(keys.map(k => [k, snapStat(g.rule, stats[k])]));
    const cap = bstCap(g, baseBst);
    const goal = g.bst !== null ? Math.min(g.bst, cap ?? g.bst) : cap;
    if (goal === null) return out;
    const onlyCap = !exact || g.bst === null;   // a Mega with no target: under the cap is enough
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
            // never overshoot the goal by more than this one step can fix later
            if (dir > 0 && total(out) - out[k] + next > goal && !onlyCap) continue;
            out[k] = next; moved = true; break;
        }
        if (!moved) break;
    }
    if (total(out) === goal || (onlyCap && total(out) <= goal)) return out;
    return closeTheGap(g.rule, out, goal);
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
