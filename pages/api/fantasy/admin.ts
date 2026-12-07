import type { NextApiRequest, NextApiResponse } from 'next'
import { isValidOrigin } from '@/lib/validation'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { originOf } from '@/lib/bowls/server'
import { FANTASY_MIGRATION_HINT, currentFantasySeason, fantasyGate, isMissingFantasyTables, loadMembers, type FantasySeason } from '@/lib/fantasy/server'
import { cantStart, loadPicks, onClock, tellOnClock } from '@/lib/fantasy/draft'
import { buildPool } from '@/lib/fantasy/pool'
import { syncStats } from '@/lib/fantasy/sync'
import { fetchPlayoffSeeds, fetchTeams } from '@/lib/fantasy/espn'
import { webFetch } from '@/lib/fantasy/http'

/**
 * Playoff Fantasy admin (the site admin only).
 *
 *   GET → the league as the admin sets it up: members (and everyone with a
 *         Bowl Pick'em account to choose from), the draft order, the playoff
 *         teams (and ESPN's current seeds), the player pool
 *   POST { action, ... }:
 *     members { ids }   → who's in (setup only); the admin always is
 *     order { ids }     → the draft order, first pick first (setup only)
 *     teams { teams }   → the playoff teams, ESPN abbreviations (setup only)
 *     pool              → build / refresh the pool: rosters from ESPN, ranks from Sleeper
 *     start             → start the draft; the first pick hears they're up
 *     reset             → back to setup, every pick cleared
 *     sync { sweep? }   → read the playoff games and stats from Sleeper now
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST' && !isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const caller = await fantasyGate(req, res)
  if (!caller) return
  if (!caller.isAdmin) return res.status(404).json({ error: 'Not found' })
  const supabase = getAdminClient()
  const { season } = caller
  const fail = (msg: string, code = 400) => res.status(code).json({ error: msg })

  try {
    if (req.method === 'POST') {
      const body = req.body ?? {}
      const setup = season.status === 'setup'
      let result: unknown = null
      switch (body.action) {
        case 'members': {
          if (!setup) return fail('Members are set once the draft starts.')
          const ids = Array.from(new Set([...(Array.isArray(body.ids) ? body.ids.map(String) : []), caller.userId]))
          if (ids.length > 12) return fail('Twelve members at most.')
          const { data: people, error } = await supabase.from('bowl_players').select('id').in('id', ids)
          if (error) throw new Error(error.message)
          const real = new Set(((people ?? []) as { id: string }[]).map(p => p.id))
          const bad = ids.filter((id: string) => !real.has(id))
          if (bad.length) return fail('Members need a Bowl Pick\'em account.')
          const current = await loadMembers(supabase, season.season)
          const gone = current.filter(m => !ids.includes(m.player_id)).map(m => m.player_id)
          if (gone.length) {
            const { error: dErr } = await supabase.from('fantasy_members').delete().eq('season', season.season).in('player_id', gone)
            if (dErr) throw new Error(dErr.message)
          }
          const add = ids.filter((id: string) => !current.some(m => m.player_id === id))
          if (add.length) {
            const { error: iErr } = await supabase.from('fantasy_members').insert(add.map((id: string) => ({ season: season.season, player_id: id })))
            if (iErr) throw new Error(iErr.message)
          }
          // Someone left: the order needs setting again.
          if (gone.length || add.length) {
            const { error: oErr } = await supabase.from('fantasy_members').update({ draft_slot: null }).eq('season', season.season)
            if (oErr) throw new Error(oErr.message)
          }
          break
        }
        case 'order': {
          if (!setup) return fail('The draft order is set once the draft starts.')
          const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : []
          const members = await loadMembers(supabase, season.season)
          if (ids.length !== members.length || members.some(m => !ids.includes(m.player_id))) return fail('Put every member in the order, once each.')
          // Clear first, so no two members share a slot on the way.
          const { error: cErr } = await supabase.from('fantasy_members').update({ draft_slot: null }).eq('season', season.season)
          if (cErr) throw new Error(cErr.message)
          for (const [i, id] of ids.entries()) {
            const { error } = await supabase.from('fantasy_members').update({ draft_slot: i + 1 }).eq('season', season.season).eq('player_id', id)
            if (error) throw new Error(error.message)
          }
          break
        }
        case 'teams': {
          if (!setup) return fail('The playoff teams are set once the draft starts.')
          const teams: string[] = Array.from(new Set((Array.isArray(body.teams) ? body.teams : []).map((t: unknown) => String(t).toUpperCase())))
          if (teams.length > 16) return fail('Sixteen teams at most.')
          const known = await fetchTeams(webFetch)
          if (teams.some(t => !known.has(t))) return fail('Choose teams from the list.')
          const { error } = await supabase.from('fantasy_seasons').update({ playoff_teams: teams }).eq('season', season.season)
          if (error) throw new Error(error.message)
          break
        }
        case 'pool': {
          if (season.status !== 'setup' && season.status !== 'drafting') return fail('The pool is set — the draft is done.')
          result = await buildPool(supabase, season.season, season.playoff_teams, webFetch, webFetch)
          break
        }
        case 'start': {
          if (!setup) return fail(season.status === 'drafting' ? 'The draft is already on.' : 'The draft is done.')
          const members = await loadMembers(supabase, season.season)
          const { count } = await supabase.from('fantasy_players').select('espn_id', { count: 'exact', head: true }).eq('season', season.season)
          const why = cantStart(members, count ?? 0)
          if (why) return fail(why)
          const { error } = await supabase.from('fantasy_seasons').update({ status: 'drafting', draft_started_at: new Date().toISOString() }).eq('season', season.season)
          if (error) throw new Error(error.message)
          const first = onClock(members, await loadPicks(supabase, season.season))
          if (first) result = await tellOnClock(supabase, first, null, originOf(req))
          break
        }
        case 'reset': {
          if (setup) return fail('The draft hasn\'t started.')
          const { error: pErr } = await supabase.from('fantasy_picks').delete().eq('season', season.season)
          if (pErr) throw new Error(pErr.message)
          const { error } = await supabase.from('fantasy_seasons').update({ status: 'setup', draft_started_at: null }).eq('season', season.season)
          if (error) throw new Error(error.message)
          break
        }
        case 'sync': {
          result = await syncStats(supabase, season.season, webFetch, { sweep: !!body.sweep })
          break
        }
        default:
          return fail('Unknown action')
      }
      const fresh = (await currentFantasySeason(supabase)) ?? season
      return res.status(200).json({ ...(await adminView(supabase, fresh)), result })
    }
    return res.status(200).json(await adminView(supabase, season))
  } catch (err) {
    if (isMissingFantasyTables(err as Error)) return res.status(500).json({ error: FANTASY_MIGRATION_HINT })
    console.error('fantasy/admin error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function adminView(supabase: any, season: FantasySeason) {
  const [members, { data: people }, { count: poolCount }, { count: rankedCount }, { count: pickCount }] = await Promise.all([
    loadMembers(supabase, season.season),
    supabase.from('bowl_players').select('id, name, email, avatar_url'),
    supabase.from('fantasy_players').select('espn_id', { count: 'exact', head: true }).eq('season', season.season),
    supabase.from('fantasy_players').select('espn_id', { count: 'exact', head: true }).eq('season', season.season).not('rank', 'is', null),
    supabase.from('fantasy_picks').select('pick_no', { count: 'exact', head: true }).eq('season', season.season),
  ])
  // ESPN's teams and current seeds, for choosing the playoff field. Extras: the page works without them.
  let teams: { abbr: string; name: string; logo: string | null }[] = []
  let seeds: { conference: string; seed: number; team: string }[] = []
  try {
    const [dir, s] = await Promise.all([fetchTeams(webFetch), fetchPlayoffSeeds(season.season, webFetch)])
    teams = Array.from(dir.entries()).map(([abbr, t]) => ({ abbr, name: t.name, logo: t.logo })).sort((a, b) => a.name.localeCompare(b.name))
    seeds = s
  } catch { /* ESPN down: the saved teams still show */ }
  return {
    season: season.season,
    status: season.status,
    playoffTeams: season.playoff_teams,
    poolBuiltAt: season.pool_built_at,
    statsSyncedAt: season.stats_synced_at,
    pool: { players: poolCount ?? 0, ranked: rankedCount ?? 0 },
    picks: pickCount ?? 0,
    members: members.map(m => ({ player_id: m.player_id, name: m.name, email: m.email, avatar_url: m.avatar_url, draft_slot: m.draft_slot })),
    people: ((people ?? []) as { id: string; name: string; email: string | null; avatar_url: string | null }[]).sort((a, b) => a.name.localeCompare(b.name)),
    teams,
    seeds,
  }
}
