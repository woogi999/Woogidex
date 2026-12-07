// Words from a Fakémon's name, species and Pokédex entries, matched against
// move and ability names and descriptions. "It bites with burning fangs"
// suggests Fire Fang, and a Fakémon called Flamecub suggests Flame Wheel.
// The move and ability recommendations use it (js/editor/editor.ts).

const STOP = new Set([
    'that', 'this', 'with', 'from', 'they', 'them', 'their', 'there', 'then', 'than', 'when', 'what', 'which', 'while',
    'will', 'would', 'into', 'onto', 'have', 'has', 'were', 'been', 'being', 'also', 'only', 'very', 'more', 'most',
    'some', 'such', 'each', 'other', 'others', 'about', 'after', 'before', 'over', 'under', 'even', 'just', 'like',
    'pokemon', 'pokémon', 'its', 'it', 'the', 'and', 'for', 'are', 'can', 'not', 'any', 'all', 'one', 'two', 'out',
    'user', 'target', 'targets', 'move', 'moves', 'turn', 'turns', 'chance', 'damage', 'power', 'stage', 'stages',
    'ability', 'abilities', 'attack', 'attacks', 'raises', 'lowers', 'holder', 'battle', 'foe', 'foes', 'opponent',
    'said', 'often', 'known', 'people', 'body', 'that', 'once', 'where', 'because', 'through', 'around', 'always',
    'never', 'still', 'make', 'makes', 'made', 'uses', 'used', 'using', 'lives', 'live', 'living', 'found', 'away'
]);

/** A rough stem: "fangs" and "fang", "burning" and "burn" meet. */
export function stem(word: string): string {
    let w = word.toLowerCase();
    if (w.length > 5 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
    else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
    // "boxes", "bushes", "lunches" lose "es"; "bites" and "hides" only lose the "s"
    else if (w.length > 4 && /(x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    // "burnn" from "burnning" is rare; "runn" from "running" is common
    if (w.length > 4 && w[w.length - 1] === w[w.length - 2]) w = w.slice(0, -1);
    return w;
}

/** The words of a text worth matching: 4 letters or more, no filler words. */
export function wordsOf(text: string): string[] {
    return String(text || '').toLowerCase().split(/[^a-zé]+/).filter(w => w.length >= 4 && !STOP.has(w));
}

export interface Keywords {
    /** stem to the word as written, from the species and the dex entries */
    words: Map<string, string>;
    /** the Fakémon's own name, lower case, for "Flamecub" holds "flame" */
    name: string;
}

export function keywordsOf(f: { name?: string; species?: string; dexEntry1?: string; dexEntry2?: string }): Keywords {
    const words = new Map<string, string>();
    for (const w of wordsOf([f.species, f.dexEntry1, f.dexEntry2].join(' '))) if (!words.has(stem(w))) words.set(stem(w), w);
    return { words, name: String(f.name || '').toLowerCase().replace(/[^a-z]/g, '') };
}

export const hasKeywords = (k: Keywords) => k.words.size > 0 || k.name.length >= 4;

/**
 * How well a move or an ability fits the words, and why. A word in its name
 * counts most, a word only in its description counts when there are two.
 */
export function keywordFit(k: Keywords, name: string, desc: string): { score: number; reason: string } | null {
    const nameWords = wordsOf(name);
    const inName = nameWords.find(w => k.words.has(stem(w)));
    if (inName) return { score: 3, reason: `Matches "${k.words.get(stem(inName))}" in its entry` };
    const inOwnName = k.name.length >= 4 ? nameWords.find(w => w.length >= 4 && k.name.includes(w)) : undefined;
    if (inOwnName) return { score: 3, reason: `Its name holds "${inOwnName}"` };
    const descHits = [...new Set(wordsOf(desc).map(stem).filter(s => k.words.has(s)))];
    if (descHits.length >= 2) return { score: descHits.length, reason: `Its effect mentions "${descHits.slice(0, 2).map(s => k.words.get(s)).join('" and "')}"` };
    return null;
}
