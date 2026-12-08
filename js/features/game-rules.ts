// The game a region plays like, and the single mechanics it turns on.
// A game is a preset: picking one sets its mechanics, and each mechanic can
// then go on or off by itself. Pure: regions.ts stores the choice on the
// region (region.game), the battle engine reads the mechanics as caps.
//
// What each mechanic does:
//   frostbite    Legends: Arceus. Freeze becomes Frostbite: the Pokémon still
//                moves, loses 1/16 of its HP each turn, and its special
//                moves do half damage.
//   championsPP  Pokémon Champions. PP sits on 8, 12, 16 or 20 (from 5, 10,
//                15 and 20 or more), Protect-style moves have 8, and there
//                are no PP Ups.

export type GameKey = 'mainline' | 'champions' | 'legends-arceus' | 'bdsp';
export type MechanicKey = 'frostbite' | 'championsPP';
export type Mechanics = Record<MechanicKey, boolean>;
export interface GameRules { game: GameKey; mechanics: Mechanics }

export const GAMES: Array<{ key: GameKey; name: string; short: string; mechanics: Mechanics }> = [
    { key: 'mainline', name: 'Main series (Scarlet and Violet)', short: 'Main series', mechanics: { frostbite: false, championsPP: false } },
    { key: 'champions', name: 'Pokémon Champions', short: 'Champions', mechanics: { frostbite: false, championsPP: true } },
    { key: 'legends-arceus', name: 'Pokémon Legends: Arceus', short: 'Legends: Arceus', mechanics: { frostbite: true, championsPP: false } },
    { key: 'bdsp', name: 'Brilliant Diamond and Shining Pearl', short: 'BDSP', mechanics: { frostbite: false, championsPP: false } }
];

export const MECHANICS: Array<{ key: MechanicKey; name: string; help: string }> = [
    { key: 'frostbite', name: 'Frostbite in place of freeze', help: 'From Legends: Arceus. The Pokémon still moves, loses 1/16 of its HP each turn, and its special moves do half damage.' },
    { key: 'championsPP', name: 'Champions PP', help: 'From Pokémon Champions. PP becomes 8, 12, 16 or 20, Protect-style moves get 8, and PP Ups are gone.' }
];

const gameOf = (key: unknown) => GAMES.find(g => g.key === key) || GAMES[0];

/** A region's rules, cleaned: an unknown game is the main series, and each mechanic is a real boolean. */
export function rulesOf(region: any): GameRules {
    const saved = region?.game;
    const game = gameOf(saved?.game);
    const mechanics = { ...game.mechanics };
    for (const m of MECHANICS) if (typeof saved?.mechanics?.[m.key] === 'boolean') mechanics[m.key] = saved.mechanics[m.key];
    return { game: game.key, mechanics };
}

/** Picking a game resets the mechanics to that game's own. */
export const rulesForGame = (key: GameKey): GameRules => ({ game: gameOf(key).key, mechanics: { ...gameOf(key).mechanics } });

/** True when the mechanics differ from the game's own. */
export const isTweaked = (r: GameRules) => MECHANICS.some(m => r.mechanics[m.key] !== gameOf(r.game).mechanics[m.key]);

export function rulesSummary(r: GameRules): string {
    const on = MECHANICS.filter(m => r.mechanics[m.key]).map(m => m.key === 'frostbite' ? 'Frostbite' : 'Champions PP');
    return `${gameOf(r.game).short}${on.length ? ` · ${on.join(', ')}` : ''}${isTweaked(r) ? ' (changed)' : ''}`;
}

// Champions moves that break the 8/12/16/20 pattern
const CHAMPIONS_PP: Record<string, number> = {
    protect: 8, detect: 8, banefulbunker: 8, kingsshield: 8, spikyshield: 8,
    wish: 8, strengthsap: 8, sandstorm: 8, snowscape: 8, nightslash: 20
};

/** A move's PP under these mechanics. `id` is the move's Showdown id, when it has one. */
export function ppFor(basePP: number, id: string | undefined, m: Partial<Mechanics> | null | undefined): number {
    const pp = Math.max(1, Math.round(Number(basePP) || 0));
    if (!m?.championsPP) return pp;
    if (id && CHAMPIONS_PP[id]) return CHAMPIONS_PP[id];
    return pp <= 5 ? 8 : pp <= 10 ? 12 : pp <= 15 ? 16 : 20;
}

/** The most PP a move can have: PP Ups add 60%, except under Champions PP. */
export const maxPPFor = (basePP: number, id: string | undefined, m: Partial<Mechanics> | null | undefined) => {
    const pp = ppFor(basePP, id, m);
    return m?.championsPP ? pp : Math.floor(pp * 8 / 5);
};
