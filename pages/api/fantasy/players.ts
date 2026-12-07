import type { NextApiRequest, NextApiResponse } from 'next'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { fantasyGate, loadMembers } from '@/lib/fantasy/server'
import { loadPicks } from '@/lib/fantasy/draft'
import { isPreviewStage } from '@/lib/fantasy/constants'
import { webFetch } from '@/lib/fantasy/http'
import { loadSample, previewMine, previewPlayers } from '@/lib/fantasy/preview'

/**
 * GET /api/fantasy/players — the player pool for the draft board: every
 * player with his Sleeper rank, season points and injury, and who drafted
 * him (if anyone). Members and the admin only. With `?preview=` (the admin
 * only), the sample pool from last season's playoffs (see lib/fantasy/preview).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const caller = await fantasyGate(req, res)
  if (!caller) return
  const supabase = getAdminClient()
  try {
    if (caller.isAdmin && isPreviewStage(req.query.preview)) {
      const [members, sample] = await Promise.all([loadMembers(supabase, caller.season.season), loadSample(caller.season.season - 1, webFetch, webFetch)])
      return res.status(200).json(previewPlayers(sample, members, caller.userId, req.query.preview, previewMine(req.query.mine)))
    }
    const [{ data, error }, picks] = await Promise.all([
      supabase.from('fantasy_players').select('espn_id, name, position, team, jersey, headshot, rank, pos_rank, season_pts, games, injury').eq('season', caller.season.season),
      loadPicks(supabase, caller.season.season),
    ])
    if (error) throw new Error(error.message)
    const taken = new Map(picks.map(p => [p.espn_id, { member_id: p.member_id, pick_no: p.pick_no }]))
    const players = ((data ?? []) as { espn_id: string; rank: number | null; season_pts: number | null; name: string }[])
      .map(p => ({ ...p, season_pts: p.season_pts === null ? null : Number(p.season_pts), drafted: taken.get(p.espn_id) ?? null }))
      .sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || (b.season_pts ?? 0) - (a.season_pts ?? 0) || a.name.localeCompare(b.name))
    return res.status(200).json({ players, teams: caller.season.playoff_teams })
  } catch (err) {
    console.error('fantasy/players error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
