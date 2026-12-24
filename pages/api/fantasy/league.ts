import type { NextApiRequest, NextApiResponse } from 'next'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { FANTASY_MIGRATION_HINT, fantasyGate, isMissingFantasyTables, loadMembers } from '@/lib/fantasy/server'
import { loadPicks, onClock } from '@/lib/fantasy/draft'
import { buildTeams, type GameRow, type PoolRow, type StatRow } from '@/lib/fantasy/league'
import { liveSync } from '@/lib/fantasy/sync'
import { webFetch } from '@/lib/fantasy/http'
import { totalPicks } from '@/lib/fantasy/rules'
import { isPreviewStage } from '@/lib/fantasy/constants'
import { loadSample, previewLeague, previewMine } from '@/lib/fantasy/preview'
import { shownNames } from '@/lib/bowls/names'

/** What the league sees: first names only, as in the Bowl Pick'em ("Mike B." when two share one). */
function firstNames<T extends { members: { player_id: string; name: string }[]; teams: { member_id: string; name: string }[] }>(league: T): T {
  const shown = shownNames(league.members.map(m => ({ id: m.player_id, name: m.name })))
  return {
    ...league,
    members: league.members.map(m => ({ ...m, name: shown.get(m.player_id) ?? m.name })),
    teams: league.teams.map(t => ({ ...t, name: shown.get(t.member_id) ?? t.name })),
  }
}

/**
 * GET /api/fantasy/league — the whole league for a member: who's in, the
 * draft so far and who's on the clock, the standings with every player's
 * points, the playoff games and any stat corrections. While a game is on,
 * reading it also refreshes the live points (at most every 10 seconds).
 *
 * Members and the admin only; anyone else gets "Not found".
 *
 * `?preview=draft|playoffs|final` (the admin only): the league filled with
 * sample players from last season's playoffs instead — nothing read from or
 * written to the real one but its members (see lib/fantasy/preview).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const caller = await fantasyGate(req, res)
  if (!caller) return
  const supabase = getAdminClient()
  try {
    const { season } = caller
    // The admin runs the league and plays in it: in from the first visit.
    if (caller.isAdmin && !caller.member) {
      const { data: me } = await supabase.from('bowl_players').select('id').eq('id', caller.userId).maybeSingle()
      if (me) await supabase.from('fantasy_members').upsert({ season: season.season, player_id: caller.userId }, { onConflict: 'season,player_id', ignoreDuplicates: true })
    }
    if (caller.isAdmin && isPreviewStage(req.query.preview)) {
      const [members, sample] = await Promise.all([loadMembers(supabase, season.season), loadSample(season.season - 1, webFetch, webFetch)])
      return res.status(200).json(firstNames(previewLeague(sample, members, caller.userId, req.query.preview, previewMine(req.query.mine))))
    }
    if (season.status === 'drafted') {
      try { await liveSync(supabase, season.season, webFetch) } catch (err) { console.error('fantasy live sync:', err) }
    }

    const [members, picks, { data: gameRows }, { data: statRows }, { data: corr }, { data: synced }] = await Promise.all([
      loadMembers(supabase, season.season),
      loadPicks(supabase, season.season),
      supabase.from('fantasy_games').select('event_id, round, away, home, kickoff, status, detail, away_score, home_score, winner').eq('season', season.season),
      supabase.from('fantasy_stats').select('event_id, espn_id, team, points, pass_yd, pass_td, pass_int, rush_yd, rush_td, rec, rec_yd, rec_td, fum_lost, two_pt').eq('season', season.season),
      supabase.from('fantasy_corrections').select('event_id, espn_id, before_points, after_points, what, found_at').eq('season', season.season),
      supabase.from('fantasy_seasons').select('stats_synced_at').eq('season', season.season).maybeSingle(),
    ])
    const picked = picks.map(p => p.espn_id)
    const corrIds = ((corr ?? []) as { espn_id: string }[]).map(c => c.espn_id)
    const ids = Array.from(new Set([...picked, ...corrIds]))
    const { data: poolRows, error: pErr } = ids.length
      ? await supabase.from('fantasy_players').select('espn_id, name, position, team, jersey, headshot, rank, pos_rank, season_pts, games, injury').eq('season', season.season).in('espn_id', ids)
      : { data: [], error: null }
    if (pErr) throw new Error(pErr.message)
    const pool = new Map(((poolRows ?? []) as PoolRow[]).map(p => [p.espn_id, p]))
    const games = ((gameRows ?? []) as GameRow[])
    const stats = ((statRows ?? []) as StatRow[]).map(s => ({ ...s, points: Number(s.points) }))
    const clock = season.status === 'drafting' ? onClock(members, picks) : null
    const order = members.filter(m => m.draft_slot !== null)

    return res.status(200).json(firstNames({
      season: season.season,
      status: season.status,
      me: caller.userId,
      isAdmin: caller.isAdmin,
      members: members.map(m => ({ player_id: m.player_id, name: m.name, avatar_url: m.avatar_url, draft_slot: m.draft_slot })),
      totalPicks: totalPicks(order.length || members.length),
      picks: picks.map(p => ({ pick_no: p.pick_no, member_id: p.member_id, picked_at: p.picked_at, player: pool.get(p.espn_id) ?? null })),
      onClock: clock ? { pick_no: clock.pickNo, round: clock.round, member_id: clock.member.player_id } : null,
      teams: season.status === 'setup' ? [] : buildTeams(members, picks, pool, stats, games),
      games: games.sort((a, b) => (a.kickoff ?? '').localeCompare(b.kickoff ?? '')),
      corrections: ((corr ?? []) as { event_id: string; espn_id: string; before_points: number; after_points: number; what: string | null; found_at: string }[])
        .sort((a, b) => b.found_at.localeCompare(a.found_at)).slice(0, 20)
        .map(c => ({ ...c, before_points: Number(c.before_points), after_points: Number(c.after_points), player: pool.get(c.espn_id)?.name ?? null, team: pool.get(c.espn_id)?.team ?? null })),
      syncedAt: synced?.stats_synced_at ?? null,
    }))
  } catch (err) {
    if (isMissingFantasyTables(err as Error)) return res.status(500).json({ error: FANTASY_MIGRATION_HINT })
    console.error('fantasy/league error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
