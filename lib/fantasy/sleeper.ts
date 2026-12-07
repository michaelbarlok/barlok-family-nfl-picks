import { normName, type Fetcher, type RosterEntry } from '@/lib/fantasy/espn'

/*
 * Playoff Fantasy's rankings, from Sleeper's public API (no key): each
 * player's season-long fantasy rank — overall and at his position — by
 * points this regular season (PPR), plus his points, games and injury
 * status. Sleeper ids are matched to ESPN's roster by Sleeper's own ESPN id
 * where it has one, otherwise by name and team.
 */

const API = 'https://api.sleeper.app/v1'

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
    getJson(fetcher, `${API}/players/nfl`),
    getJson(fetcher, `${API}/stats/nfl/regular/${season}`),
  ])
  return { players: players ?? {}, stats: stats ?? {} }
}

/** ESPN and Sleeper agree on every team but Washington. */
const SLEEPER_TEAM: Record<string, string> = { WSH: 'WAS' }
const SLEEPER_POS: Record<string, string> = { QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE' }

/** Sleeper's rank for each pool player it can find, by ESPN id. */
export function matchSleeper(pool: RosterEntry[], players: Record<string, any>, stats: Record<string, any>): Map<string, SleeperRank> {
  const byEspn = new Map<string, any>()
  const byTeamName = new Map<string, any>()
  const byPosName = new Map<string, any[]>()
  for (const p of Object.values(players)) {
    const pos = SLEEPER_POS[String(p?.position ?? '')]
    if (!pos || !p?.full_name) continue
    if (p.espn_id) byEspn.set(String(p.espn_id), p)
    const n = normName(String(p.full_name))
    if (p.team) byTeamName.set(`${p.team}|${n}`, p)
    byPosName.set(`${pos}|${n}`, [...(byPosName.get(`${pos}|${n}`) ?? []), p])
  }
  const out = new Map<string, SleeperRank>()
  for (const e of pool) {
    const n = normName(e.name)
    const only = byPosName.get(`${e.position}|${n}`)
    const p = byEspn.get(e.espn_id)
      ?? byTeamName.get(`${SLEEPER_TEAM[e.team] ?? e.team}|${n}`)
      ?? (only && only.length === 1 ? only[0] : undefined)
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
