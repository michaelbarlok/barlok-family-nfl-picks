import { normName, type RosterEntry } from '@/lib/fantasy/espn'
import type { Fetcher } from '@/lib/fantasy/http'

/*
 * Playoff Fantasy's rankings, from Sleeper's public API (no key): each
 * player's season-long fantasy rank — overall and at his position — by
 * points this regular season (PPR), plus his points, games and injury
 * status, for the draft board. That's all Sleeper is used for: the games
 * and every stat that scores come from ESPN's gamecast.
 */

const API = 'https://api.sleeper.app'

/** ESPN and Sleeper agree on every team but Washington. */
const SLEEPER_TEAM: Record<string, string> = { WSH: 'WAS' }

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

/* eslint-enable @typescript-eslint/no-explicit-any */
