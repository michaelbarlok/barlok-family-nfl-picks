import type { NextApiRequest, NextApiResponse } from 'next'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { bowlCaller } from '@/lib/bowls/server'
import { isMissingSheetTables, loadGames, loadSeason, SHEET_MIGRATION_HINT } from '@/lib/bowls/season'
import { cleanBest5, cleanPicks } from '@/lib/bowls/bracket'
import { isDecided, score, type Entry } from '@/lib/bowls/scoring'
import { onSheet } from '@/lib/bowls/sheet'
import { withShownNames } from '@/lib/bowls/names'

/**
 * GET /api/bowls/history — the champions of seasons played in the app (the
 * ones before it are in lib/bowls/history): any season whose national title
 * game is final, with whoever's first in its standings (co-champions if
 * still tied after every tiebreaker). Plus where this season stands, so the
 * page can say what's next.
 *
 * Only a finished season is scored — nothing about one in progress (or its
 * picks) is given out here.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const caller = await bowlCaller(req)
  if (!caller) return res.status(401).json({ error: 'Sign in first' })
  const supabase = getAdminClient()
  try {
    const [loaded, { data: seasonRows, error }] = await Promise.all([
      loadSeason(supabase),
      supabase.from('bowl_seasons').select('season').order('season'),
    ])
    if (error) throw new Error(error.message)
    const seasons: { season: number; champions: { name: string; points: number }[] }[] = []
    for (const { season } of (seasonRows ?? []) as { season: number }[]) {
      const games = await loadGames(supabase, season)
      const title = games.find(g => onSheet(g) && g.phase === 'title')
      if (!title || !isDecided(title)) continue
      const { data: entryRows } = await supabase.from('bowl_entries').select('player_id').eq('season', season)
      const ids = ((entryRows ?? []) as { player_id: string }[]).map(e => e.player_id)
      if (!ids.length) continue
      const [{ data: players }, { data: pickRows }, { data: extraRows }] = await Promise.all([
        supabase.from('bowl_players').select('id, name, avatar_url').in('id', ids),
        supabase.from('bowl_picks').select('player_id, game_id, team_id').eq('season', season),
        supabase.from('bowl_extras').select('player_id, best5, title_total').eq('season', season),
      ])
      const raw = new Map<string, Record<string, string>>()
      for (const p of (pickRows ?? []) as { player_id: string; game_id: string; team_id: string }[]) {
        raw.set(p.player_id, { ...(raw.get(p.player_id) ?? {}), [p.game_id]: p.team_id })
      }
      const extras = new Map(((extraRows ?? []) as { player_id: string; best5: string[]; title_total: number | null }[]).map(x => [x.player_id, x]))
      const entries: Entry[] = withShownNames((players ?? []) as { id: string; name: string; avatar_url: string | null }[]).map(p => ({
        id: p.id, name: p.name, avatar_url: p.avatar_url,
        picks: cleanPicks(games, raw.get(p.id) ?? {}).picks,
        best5: cleanBest5(games, extras.get(p.id)?.best5),
        titleTotal: extras.get(p.id)?.title_total ?? null,
      }))
      const top = score(games, entries).standings.filter(s => s.rank === 1)
      if (top.length) seasons.push({ season, champions: top.map(s => ({ name: s.name, points: s.points })) })
    }
    return res.status(200).json({
      seasons,
      current: loaded ? { season: loaded.state.season, status: loaded.state.status, lockAt: loaded.state.lockAt } : null,
    })
  } catch (err) {
    if (isMissingSheetTables(err as Error)) return res.status(500).json({ error: SHEET_MIGRATION_HINT })
    console.error('bowls/history error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
