import { fetchRoster, fetchTeams, type RosterEntry } from '@/lib/fantasy/espn'
import type { Fetcher } from '@/lib/fantasy/http'
import { fetchSleeper, matchSleeper } from '@/lib/fantasy/sleeper'

/*
 * The player pool: every QB, RB, WR and TE on the playoff teams' ESPN
 * rosters (injured ones too, tagged), ranked by Sleeper. Points come from
 * Sleeper's stats, so a player Sleeper doesn't know can't be scored — he's
 * left out, and named in the result. Building it again refreshes rosters,
 * ranks and injuries; a player who's left those rosters comes off the pool
 * unless someone already drafted him.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export interface PoolResult { teams: number; players: number; ranked: number; removed: number; unranked: number; leftOut: string[] }

export async function buildPool(supabase: Db, season: number, teams: string[], espn: Fetcher, sleeper: Fetcher): Promise<PoolResult> {
  if (!teams.length) throw new Error('Choose the playoff teams first.')
  const dir = await fetchTeams(espn)
  const unknown = teams.filter(t => !dir.has(t))
  if (unknown.length) throw new Error(`ESPN doesn't know ${unknown.join(', ')}.`)
  const rosters = (await Promise.all(teams.map(t => fetchRoster(dir.get(t)!.id, t, espn)))).flat()
  const seen = new Set<string>()
  const pool: RosterEntry[] = rosters.filter(r => !seen.has(r.espn_id) && !!seen.add(r.espn_id))
  if (!pool.length) throw new Error("ESPN didn't return any players for those teams.")

  const { players, stats } = await fetchSleeper(season, sleeper)
  const ranks = matchSleeper(pool, players, stats)
  const leftOut = pool.filter(r => !ranks.has(r.espn_id)).map(r => `${r.name} (${r.position}, ${r.team})`)
  const now = new Date().toISOString()
  const rows = pool.filter(r => ranks.has(r.espn_id)).map(r => {
    const k = ranks.get(r.espn_id)!
    return {
      season, espn_id: r.espn_id, sleeper_id: k.sleeper_id, name: r.name, position: r.position, team: r.team,
      jersey: r.jersey, headshot: r.headshot, rank: k.rank, pos_rank: k.pos_rank,
      season_pts: k.season_pts, games: k.games,
      injury: k.injury ?? (r.injured ? 'Out' : null), updated_at: now,
    }
  })
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from('fantasy_players').upsert(rows.slice(i, i + 200), { onConflict: 'season,espn_id' })
    if (error) throw new Error(`Saving players failed: ${error.message}`)
  }

  // Gone from the rosters (cut, traded, or a team taken off): off the pool, unless drafted.
  const [{ data: had }, { data: drafted }] = await Promise.all([
    supabase.from('fantasy_players').select('espn_id').eq('season', season),
    supabase.from('fantasy_picks').select('espn_id').eq('season', season),
  ])
  const keep = new Set([...rows.map(r => r.espn_id), ...((drafted ?? []) as { espn_id: string }[]).map(d => d.espn_id)])
  const gone = ((had ?? []) as { espn_id: string }[]).map(h => h.espn_id).filter(id => !keep.has(id))
  for (let i = 0; i < gone.length; i += 200) {
    const { error } = await supabase.from('fantasy_players').delete().eq('season', season).in('espn_id', gone.slice(i, i + 200))
    if (error) throw new Error(error.message)
  }

  const { error } = await supabase.from('fantasy_seasons').update({ playoff_teams: teams, pool_built_at: now, ranks_pulled_at: now }).eq('season', season)
  if (error) throw new Error(error.message)
  const ranked = rows.filter(r => r.rank !== null).length
  return { teams: teams.length, players: rows.length, ranked, removed: gone.length, unranked: rows.length - ranked, leftOut }
}
