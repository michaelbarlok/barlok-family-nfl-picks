import { APP_URL } from '@/lib/constants'

/*
 * The Bowl Pick'em is its own app inside the site, under /bowls. These names
 * are what it calls itself on screen, in emails and on the home screen — the
 * NFL side keeps its own and never shows these.
 */

export const BOWL_NAME = "Barlok Family Bowl Pick'em"
export const BOWL_SHORT_NAME = "Bowl Pick'em"

/** 2026 → "2026–27", the way a bowl season is written. */
export function bowlSeasonLabel(season: number): string {
  return `${season}–${String(season + 1).slice(-2)}`
}

/**
 * What a bowl link shows when it's shared in a text or chat: the bowl
 * picture (CFP trophy, no NFL), name and line. Pages may swap the title and
 * line (the join link does) — the picture stays. Bump ?v= when the picture
 * changes, so apps that cached the old one fetch it again.
 *
 * The picture is addressed at www: Vercel sends barlokfootballpicks.app on to
 * www.barlokfootballpicks.app, and some apps won't follow that hop for a
 * preview image.
 */
const SHARE_ORIGIN = APP_URL.replace('://', '://www.')
export const BOWL_SHARE = {
  image: `${SHARE_ORIGIN}/og/bowls.jpg?v=1`,
  imageAlt: "Barlok Family Bowl Pick'em — pick every bowl game and the College Football Playoff",
  description: 'Pick every bowl game and the College Football Playoff with the Barlok family.',
}

/** Where the bowl app lives. */
export const BOWL_HOME = '/bowls'
