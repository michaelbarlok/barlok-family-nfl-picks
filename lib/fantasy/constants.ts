/** What the private playoff league calls itself, on screen and in its emails. */
export const FANTASY_NAME = 'Playoff Fantasy'
export const FANTASY_LONG_NAME = 'NFL Playoffs Fantasy League'
export const FANTASY_HOME = '/fantasy'

/** 2026 → "2026", the NFL season whose playoffs these are (January–February 2027). */
export const fantasySeasonLabel = (season: number) => `${season}–${String(season + 1).slice(-2)} playoffs`

/**
 * The admin's preview: the league filled with sample players from last
 * season's playoffs (see lib/fantasy/preview), at one of three moments.
 */
export type PreviewStage = 'draft' | 'playoffs' | 'final'
export const PREVIEW_STAGES: { id: PreviewStage; label: string }[] = [
  { id: 'draft', label: 'Mid-draft' },
  { id: 'playoffs', label: 'Mid-playoffs' },
  { id: 'final', label: 'After the Super Bowl' },
]
export const isPreviewStage = (v: unknown): v is PreviewStage => v === 'draft' || v === 'playoffs' || v === 'final'
