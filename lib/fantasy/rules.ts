/*
 * Playoff Fantasy — the league's rules, in one place.
 *
 * Rosters: QB, 2 RB, 3 WR, TE and a FLEX (RB, WR or TE) — eight players,
 * drafted in a snake, and never more than one from the same NFL team. All
 * eight score every playoff game their team plays; rosters don't change
 * after the draft.
 *
 * Scoring, per player per game:
 *   passing yards 0.05/yd · passing TD 5 · interception −2
 *   rushing and receiving yards 0.1/yd · reception 1
 *   rushing or receiving TD 6 · fumble lost −2
 *   2-point conversion (thrown, run or caught) 2
 *   bonuses: 300+ passing yards +2 · 100+ rushing yards +2 ·
 *            100+ receiving yards +2 (each its own; both in one game is +4)
 */

export type Pos = 'QB' | 'RB' | 'WR' | 'TE'
export type Slot = 'QB' | 'RB' | 'WR' | 'TE' | 'FLEX'

export const POSITIONS: Pos[] = ['QB', 'RB', 'WR', 'TE']
/** The roster, in the order it's shown. */
export const SLOTS: Slot[] = ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'FLEX']
export const ROUNDS = SLOTS.length
export const FLEX_POSITIONS: Pos[] = ['RB', 'WR', 'TE']

export interface StatLine {
  pass_yd: number
  pass_td: number
  pass_int: number
  rush_yd: number
  rush_td: number
  rec: number
  rec_yd: number
  rec_td: number
  fum_lost: number
  two_pt: number
}

export const EMPTY_LINE: StatLine = { pass_yd: 0, pass_td: 0, pass_int: 0, rush_yd: 0, rush_td: 0, rec: 0, rec_yd: 0, rec_td: 0, fum_lost: 0, two_pt: 0 }

export interface ScoreItem { label: string; count: number; points: number }

/** Every way a line scores, for the breakdown on a player — only the ones that happened. */
export function scoreItems(s: StatLine): ScoreItem[] {
  const items: ScoreItem[] = [
    { label: 'Passing yards', count: s.pass_yd, points: s.pass_yd * 0.05 },
    { label: 'Passing TDs', count: s.pass_td, points: s.pass_td * 5 },
    { label: 'Interceptions', count: s.pass_int, points: s.pass_int * -2 },
    { label: 'Rushing yards', count: s.rush_yd, points: s.rush_yd * 0.1 },
    { label: 'Rushing TDs', count: s.rush_td, points: s.rush_td * 6 },
    { label: 'Receptions', count: s.rec, points: s.rec },
    { label: 'Receiving yards', count: s.rec_yd, points: s.rec_yd * 0.1 },
    { label: 'Receiving TDs', count: s.rec_td, points: s.rec_td * 6 },
    { label: 'Fumbles lost', count: s.fum_lost, points: s.fum_lost * -2 },
    { label: '2-point conversions', count: s.two_pt, points: s.two_pt * 2 },
    { label: '300+ passing yards', count: s.pass_yd >= 300 ? 1 : 0, points: s.pass_yd >= 300 ? 2 : 0 },
    { label: '100+ rushing yards', count: s.rush_yd >= 100 ? 1 : 0, points: s.rush_yd >= 100 ? 2 : 0 },
    { label: '100+ receiving yards', count: s.rec_yd >= 100 ? 1 : 0, points: s.rec_yd >= 100 ? 2 : 0 },
  ]
  return items.filter(i => i.count !== 0).map(i => ({ ...i, points: round2(i.points) }))
}

/** A line's fantasy points, to the hundredth. */
export function pointsFor(s: StatLine): number {
  return round2(scoreItems(s).reduce((sum, i) => sum + i.points, 0))
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/** "15.2", "8", "−2.5" — points the way the board shows them. */
export const ptsText = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '').replace('-', '−')

/* ── rosters ───────────────────────────────────────────────────────── */

export interface RosterPlayer { espn_id: string; position: Pos; team: string }

/**
 * Who fills which slot, in draft order: a position's own slots first, then
 * the FLEX. Returns the slot index each player sits in.
 */
export function assignSlots<T extends RosterPlayer>(players: T[]): (T | null)[] {
  const out: (T | null)[] = SLOTS.map(() => null)
  for (const p of players) {
    const own = SLOTS.findIndex((s, i) => s === p.position && !out[i])
    const flex = FLEX_POSITIONS.includes(p.position) ? SLOTS.findIndex((s, i) => s === 'FLEX' && !out[i]) : -1
    const at = own >= 0 ? own : flex
    if (at >= 0) out[at] = p
  }
  return out
}

/** Why this player can't join this roster — or null when they can. */
export function whyNot(roster: RosterPlayer[], p: RosterPlayer): string | null {
  if (roster.length >= ROUNDS) return 'That roster is full.'
  const same = roster.find(r => r.team === p.team)
  if (same) return `Already has a ${p.team} player — one per team.`
  const slots = assignSlots(roster)
  const ownOpen = SLOTS.some((s, i) => s === p.position && !slots[i])
  const flexOpen = FLEX_POSITIONS.includes(p.position) && SLOTS.some((s, i) => s === 'FLEX' && !slots[i])
  if (!ownOpen && !flexOpen) return p.position === 'QB' ? 'Already has a QB.' : `No ${p.position} or FLEX spot left.`
  return null
}

/** Slots still open on a roster, e.g. ['RB', 'WR', 'FLEX']. */
export function openSlots(roster: RosterPlayer[]): Slot[] {
  const slots = assignSlots(roster)
  return SLOTS.filter((_, i) => !slots[i])
}

/* ── the draft ─────────────────────────────────────────────────────── */

/** Snake order: which draft slot (1…n) is on the clock at this pick (1-based). */
export function slotForPick(pickNo: number, members: number): number {
  const round = Math.ceil(pickNo / members)
  const i = (pickNo - 1) % members
  return round % 2 === 1 ? i + 1 : members - i
}

export const roundOfPick = (pickNo: number, members: number) => Math.ceil(pickNo / members)
export const totalPicks = (members: number) => members * ROUNDS

/* ── the playoffs ──────────────────────────────────────────────────── */

export type Round = 'wildcard' | 'divisional' | 'conference' | 'superbowl'
export const ROUND_ORDER: Round[] = ['wildcard', 'divisional', 'conference', 'superbowl']
export const ROUND_LABEL: Record<Round, string> = { wildcard: 'Wild Card', divisional: 'Divisional', conference: 'Conference', superbowl: 'Super Bowl' }
export const ROUND_SHORT: Record<Round, string> = { wildcard: 'WC', divisional: 'DIV', conference: 'CONF', superbowl: 'SB' }
/** ESPN's postseason week for each round (week 4 is the Pro Bowl). */
export const ROUND_WEEK: Record<Round, number> = { wildcard: 1, divisional: 2, conference: 3, superbowl: 5 }
