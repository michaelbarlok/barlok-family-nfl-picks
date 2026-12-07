import { normName, type RosterEntry } from '@/lib/fantasy/espn'
import { EMPTY_LINE, ROUND_ORDER, type Round, type StatLine } from '@/lib/fantasy/rules'
import type { Fetcher } from '@/lib/fantasy/http'

/*
 * Playoff Fantasy's Sleeper reads (public API, no key):
 *   - rankings: each player's season-long fantasy rank, overall and at his
 *     position, by points this regular season (PPR) — for the draft board
 *   - the playoff games: scores, quarter and clock, live
 *   - each playoff round's player stats, live — what every fantasy point is
 *     scored from (checked against ESPN's box scores: identical, every
 *     player in every game of last season's playoffs)
 * Sleeper ids are matched to ESPN's roster by Sleeper's own ESPN id where it
 * has one, otherwise by name and team.
 */

const API = 'https://api.sleeper.app'

/** Sleeper's postseason weeks: Wild Card 1 … Super Bowl 4. */
export const SLEEPER_WEEK: Record<Round, number> = { wildcard: 1, divisional: 2, conference: 3, superbowl: 4 }

/** ESPN and Sleeper agree on every team but Washington. */
const SLEEPER_TEAM: Record<string, string> = { WSH: 'WAS' }
const ESPN_TEAM: Record<string, string> = { WAS: 'WSH' }
export const espnTeam = (t: string) => ESPN_TEAM[t] ?? t

export interface SleeperRank {
  sleeper_id: string
  rank: number | null
  pos_rank: number | null
  season_pts: number | null
  games: number | null
  injury: string | null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function getJson(fetcher: Fetcher, url: string): Promise<any> {
  const res = await fetcher(url)
  if (!res.ok) throw new Error(`Sleeper didn't answer (HTTP ${res.status}). Try again in a minute.`)
  return res.json()
}

/** Sleeper's players (every NFL player) and this regular season's stats. */
export async function fetchSleeper(season: number, fetcher: Fetcher): Promise<{ players: Record<string, any>; stats: Record<string, any> }> {
  const [players, stats] = await Promise.all([
    getJson(fetcher, `${API}/v1/players/nfl`),
    getJson(fetcher, `${API}/v1/stats/nfl/regular/${season}`),
  ])
  return { players: players ?? {}, stats: stats ?? {} }
}

const SLEEPER_POS: Record<string, string> = { QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE' }

/**
 * Sleeper's rank for each pool player it can find, by ESPN id: Sleeper's own
 * ESPN id first, then name and team, then name and position (if only one
 * player has it), then last name and first initial on the team ("Irv" is
 * "Irvin" on Sleeper). A player counts at any of his fantasy positions —
 * Travis Hunter is a DB to Sleeper, and a WR too.
 */
export function matchSleeper(pool: RosterEntry[], players: Record<string, any>, stats: Record<string, any>): Map<string, SleeperRank> {
  const byEspn = new Map<string, any>()
  const byTeamName = new Map<string, any>()
  const byPosName = new Map<string, any[]>()
  const byTeamInitial = new Map<string, any[]>()
  const initialKey = (team: string, name: string) => { const w = normName(name).split(' '); return `${team}|${w[w.length - 1]}|${w[0]?.[0] ?? ''}` }
  for (const p of Object.values(players)) {
    const positions = new Set([p?.position, ...(Array.isArray(p?.fantasy_positions) ? p.fantasy_positions : [])].map((x: string) => SLEEPER_POS[String(x)]).filter(Boolean))
    if (!positions.size || !p?.full_name) continue
    if (p.espn_id) byEspn.set(String(p.espn_id), p)
    const n = normName(String(p.full_name))
    if (p.team) {
      byTeamName.set(`${p.team}|${n}`, p)
      const k = initialKey(p.team, String(p.full_name))
      byTeamInitial.set(k, [...(byTeamInitial.get(k) ?? []), p])
    }
    for (const pos of Array.from(positions)) byPosName.set(`${pos}|${n}`, [...(byPosName.get(`${pos}|${n}`) ?? []), p])
  }
  const out = new Map<string, SleeperRank>()
  for (const e of pool) {
    const n = normName(e.name)
    const team = SLEEPER_TEAM[e.team] ?? e.team
    const only = byPosName.get(`${e.position}|${n}`)
    const near = byTeamInitial.get(initialKey(team, e.name))
    const p = byEspn.get(e.espn_id)
      ?? byTeamName.get(`${team}|${n}`)
      ?? (only && only.length === 1 ? only[0] : undefined)
      ?? (near && near.length === 1 ? near[0] : undefined)
    if (!p) continue
    const s = stats[String(p.player_id)] ?? {}
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    out.set(e.espn_id, {
      sleeper_id: String(p.player_id),
      rank: num(s.rank_ppr),
      pos_rank: num(s.pos_rank_ppr),
      season_pts: num(s.pts_ppr),
      games: num(s.gp),
      injury: p.injury_status ? String(p.injury_status) : null,
    })
  }
  return out
}

/* ── the playoff games ─────────────────────────────────────────────── */

export type GameStatus = 'scheduled' | 'in_progress' | 'final' | 'postponed' | 'canceled'

export interface PlayoffGame {
  /** Sleeper's game id. */
  event_id: string
  round: Round
  /** ESPN abbreviations, like the player pool. */
  away: string | null
  home: string | null
  kickoff: string | null
  status: GameStatus
  /** "Q3 4:12", "Halftime", "Final", "Final/OT"; null before kickoff. */
  detail: string | null
  away_score: number | null
  home_score: number | null
  winner: string | null
}

export function parseSleeperGame(g: any, round: Round): PlayoffGame | null {
  const m = g?.metadata ?? {}
  const team = (t: unknown) => (typeof t === 'string' && /^[A-Z]{2,3}$/.test(t) ? espnTeam(t) : null)
  const away = team(m.away_team), home = team(m.home_team)
  if (!g?.game_id || (!away && !home)) return null
  const raw = String(g.status ?? '')
  const status: GameStatus = m.canceled || raw === 'canceled' ? 'canceled'
    : raw === 'postponed' ? 'postponed'
      : raw === 'complete' || m.is_over ? 'final'
        : raw === 'in_progress' || m.is_in_progress ? 'in_progress'
          : 'scheduled'
  const played = status === 'in_progress' || status === 'final'
  const num = (v: unknown) => (played && typeof v === 'number' && Number.isFinite(v) ? v : null)
  const as = num(m.away_score), hs = num(m.home_score)
  const q = String(m.quarter ?? '')
  const detail = status === 'final' ? (m.is_overtime ? 'Final/OT' : 'Final')
    : status === 'in_progress'
      ? (/^H/i.test(q) ? 'Halftime' : `${Number(m.quarter_num) > 4 ? 'OT' : `Q${m.quarter_num || q}`} ${m.time_remaining ?? ''}`.trim())
      : status === 'postponed' ? 'Postponed' : status === 'canceled' ? 'Canceled' : null
  const kick = m.date_time ?? (g.start_time ? new Date(Number(g.start_time)).toISOString() : null)
  return {
    event_id: String(g.game_id),
    round,
    away, home,
    kickoff: kick ? new Date(kick).toISOString() : null,
    status,
    detail,
    away_score: as,
    home_score: hs,
    winner: status === 'final' && as !== null && hs !== null && as !== hs ? (as > hs ? away : home) : null,
  }
}

/** Every playoff game Sleeper has for the season (2026 → the January 2027 playoffs). */
export async function fetchPlayoffGames(season: number, fetcher: Fetcher, rounds: Round[] = ROUND_ORDER): Promise<PlayoffGame[]> {
  const weeks = await Promise.all(rounds.map(r =>
    getJson(fetcher, `${API}/scores/nfl/post/${season}/${SLEEPER_WEEK[r]}`).then(d => ({ r, d }))))
  return weeks.flatMap(({ r, d }) => ((Array.isArray(d) ? d : []) as any[]).map(g => parseSleeperGame(g, r)).filter((g): g is PlayoffGame => !!g))
}

/* ── player stats ──────────────────────────────────────────────────── */

/** One playoff round's stats for every player, by Sleeper id — live while games are on. */
export async function fetchRoundStats(season: number, round: Round, fetcher: Fetcher): Promise<Record<string, any>> {
  const d = await getJson(fetcher, `${API}/v1/stats/nfl/post/${season}/${SLEEPER_WEEK[round]}`)
  return d && typeof d === 'object' ? d : {}
}

/** A Sleeper stat row → the stats the league scores on. */
export function sleeperLine(s: any): StatLine {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    ...EMPTY_LINE,
    pass_yd: n(s?.pass_yd), pass_td: n(s?.pass_td), pass_int: n(s?.pass_int),
    rush_yd: n(s?.rush_yd), rush_td: n(s?.rush_td),
    rec: n(s?.rec), rec_yd: n(s?.rec_yd), rec_td: n(s?.rec_td),
    fum_lost: n(s?.fum_lost),
    two_pt: n(s?.pass_2pt) + n(s?.rush_2pt) + n(s?.rec_2pt),
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
