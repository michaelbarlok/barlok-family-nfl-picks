/** What the private playoff league calls itself, on screen and in its emails. */
export const FANTASY_NAME = 'Playoff Fantasy'
export const FANTASY_LONG_NAME = 'NFL Playoffs Fantasy League'
export const FANTASY_HOME = '/fantasy'

/** 2026 → "2026", the NFL season whose playoffs these are (January–February 2027). */
export const fantasySeasonLabel = (season: number) => `${season}–${String(season + 1).slice(-2)} playoffs`
