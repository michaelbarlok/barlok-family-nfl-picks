import { fetchPlayoffGames, fetchSummary, normName, parseBoxScore, type PlayoffGame } from '@/lib/fantasy/espn'
import type { Fetcher } from '@/lib/fantasy/http'
import { EMPTY_LINE, pointsFor, type StatLine } from '@/lib/fantasy/rules'

/*
 * Keeping the points current, from ESPN's gamecast — the same live feed the
 * NFL app's gamecast reads: the playoff games (scores, who won), and every
 * pool player's line in each game from its box score and scoring plays.
 *
 * Games under way are read every sync: every 10 seconds while anyone has
 * the league open (liveSync), every 10 minutes otherwise (the cron). A finished game is read again for
 * three days after it ends — that's when the NFL's stat corrections land —
 * and once a day after that (`sweep`). When a finished game's line changes,
 * the change is logged as a stat correction, so the league can see why a
 * score moved.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

const CORRECTION_WINDOW_MS = 3 * 24 * 60 * 60_000
const STAT_KEYS = Object.keys(EMPTY_LINE) as (keyof StatLine)[]
const STAT_WORD: Record<keyof StatLine, string> = {
  pass_yd: 'pass yds', pass_td: 'pass TD', pass_int: 'INT', rush_yd: 'rush yds', rush_td: 'rush TD',
  rec: 'rec', rec_yd: 'rec yds', rec_td: 'rec TD', fum_lost: 'fum lost', two_pt: '2-pt',
}

export interface SyncResult { games: number; read: string[]; lines: number; corrections: number }

interface GameRow extends PlayoffGame { final_at: string | null }
interface StatRow extends StatLine { espn_id: string; team: string | null; points: number }

/**
 * `live`: only the games being played (and any that just ended) — what a
 * viewer needs every few seconds. The stat-correction re-reads of finished
 * games are left to the 10-minute job.
 */
export async function syncStats(supabase: Db, season: number, fetcher: Fetcher, opts: { sweep?: boolean; live?: boolean; now?: number } = {}): Promise<SyncResult> {
  const now = opts.now ?? Date.now()
  const nowIso = new Date(now).toISOString()
  const espnGames = await fetchPlayoffGames(season, fetcher)

  const { data: storedGames, error: gErr } = await supabase.from('fantasy_games').select('event_id, status, final_at').eq('season', season)
  if (gErr) throw new Error(gErr.message)
  const stored = new Map(((storedGames ?? []) as { event_id: string; status: string; final_at: string | null }[]).map(g => [g.event_id, g]))

  const games: GameRow[] = espnGames.map(g => {
    const was = stored.get(g.event_id)
    return { ...g, final_at: g.status === 'final' ? (was?.final_at ?? nowIso) : null }
  })
  if (games.length) {
    const { error } = await supabase.from('fantasy_games').upsert(games.map(g => ({ season, ...g, synced_at: nowIso })), { onConflict: 'season,event_id' })
    if (error) throw new Error(`Saving games failed: ${error.message}`)
  }

  // Which box scores to read.
  const toRead = games.filter(g => {
    if (g.status === 'in_progress') return true
    if (g.status !== 'final') return false
    if (opts.sweep) return true
    const was = stored.get(g.event_id)
    if (!was || was.status !== 'final') return true // just finished
    if (opts.live) return false
    return now - Date.parse(g.final_at!) < CORRECTION_WINDOW_MS
  })
  if (!toRead.length) {
    await supabase.from('fantasy_seasons').update({ stats_synced_at: nowIso }).eq('season', season)
    return { games: games.length, read: [], lines: 0, corrections: 0 }
  }

  // The pool, for 2-point conversions by players with nothing else in the box score.
  const { data: pool, error: pErr } = await supabase.from('fantasy_players').select('espn_id, name, team').eq('season', season)
  if (pErr) throw new Error(pErr.message)
  const inPool = new Set(((pool ?? []) as { espn_id: string }[]).map(p => p.espn_id))
  const roster = new Map<string, Map<string, string>>()
  for (const p of (pool ?? []) as { espn_id: string; name: string; team: string }[]) {
    if (!roster.has(p.team)) roster.set(p.team, new Map())
    roster.get(p.team)!.set(normName(p.name), p.espn_id)
  }

  let lines = 0, corrections = 0
  for (const g of toRead) {
    const summary = await fetchSummary(g.event_id, fetcher)
    const fresh = parseBoxScore(summary, roster).filter(l => inPool.has(l.espn_id))
    const { data: before, error: bErr } = await supabase.from('fantasy_stats').select(`espn_id, team, points, ${STAT_KEYS.join(', ')}`).eq('season', season).eq('event_id', g.event_id)
    if (bErr) throw new Error(bErr.message)
    const old = new Map(((before ?? []) as StatRow[]).map(r => [r.espn_id, r]))
    const rows = fresh.map(l => {
      const line = Object.fromEntries(STAT_KEYS.map(k => [k, l[k]])) as unknown as StatLine
      return { season, event_id: g.event_id, espn_id: l.espn_id, team: l.team, ...line, points: pointsFor(line), updated_at: nowIso }
    })
    // A player whose whole line was taken away by a correction goes back to zero.
    for (const [id, o] of Array.from(old)) {
      if (!rows.some(r => r.espn_id === id) && Number(o.points) !== 0) rows.push({ season, event_id: g.event_id, espn_id: id, team: o.team ?? '', ...EMPTY_LINE, points: 0, updated_at: nowIso })
    }
    // Corrections: only for a game that was already final when last read.
    const wasFinal = stored.get(g.event_id)?.status === 'final'
    if (wasFinal) {
      const changes = rows.flatMap(r => {
        const o = old.get(r.espn_id)
        const beforePts = o ? Number(o.points) : 0
        if (beforePts === r.points) return []
        const what = STAT_KEYS.filter(k => (o ? Number(o[k]) : 0) !== r[k]).map(k => `${STAT_WORD[k]} ${o ? Number(o[k]) : 0}→${r[k]}`).join(', ')
        return [{ season, event_id: g.event_id, espn_id: r.espn_id, before_points: beforePts, after_points: r.points, what, found_at: nowIso }]
      })
      if (changes.length) {
        const { error } = await supabase.from('fantasy_corrections').insert(changes)
        if (error) throw new Error(error.message)
        corrections += changes.length
      }
    }
    if (rows.length) {
      const { error } = await supabase.from('fantasy_stats').upsert(rows, { onConflict: 'season,event_id,espn_id' })
      if (error) throw new Error(`Saving stats failed: ${error.message}`)
    }
    lines += rows.length
  }
  await supabase.from('fantasy_seasons').update({ stats_synced_at: nowIso }).eq('season', season)
  return { games: games.length, read: toRead.map(g => g.event_id), lines, corrections }
}

/** How often the games under way are read while someone's watching. */
export const LIVE_EVERY_MS = 10_000

/**
 * Live points while someone's watching: read the games under way, at most
 * once every 10 seconds however many people have the page open. Returns
 * false when there was nothing to do (or someone else just did it).
 */
export async function liveSync(supabase: Db, season: number, fetcher: Fetcher, now = Date.now()): Promise<boolean> {
  const { data: games } = await supabase.from('fantasy_games').select('status, kickoff').eq('season', season)
  const on = ((games ?? []) as { status: string; kickoff: string | null }[]).some(g =>
    g.status === 'in_progress' || (g.status === 'scheduled' && g.kickoff && Date.parse(g.kickoff) <= now && Date.parse(g.kickoff) > now - 6 * 3600_000))
  if (!on) return false
  // Claim the read: only if nobody synced in the last 10 seconds, and only
  // one of several viewers arriving together (the update matches the time
  // just read, so a second claimant's update matches nothing).
  const { data: s } = await supabase.from('fantasy_seasons').select('stats_synced_at').eq('season', season).maybeSingle()
  const last: string | null = s?.stats_synced_at ?? null
  if (last && now - Date.parse(last) < LIVE_EVERY_MS) return false
  const claim = supabase.from('fantasy_seasons').update({ stats_synced_at: new Date(now).toISOString() }).eq('season', season)
  const { data: claimed } = await (last ? claim.eq('stats_synced_at', last) : claim.is('stats_synced_at', null)).select('season')
  if (!claimed || !claimed.length) return false
  await syncStats(supabase, season, fetcher, { now, live: true })
  return true
}
