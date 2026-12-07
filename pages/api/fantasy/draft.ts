import type { NextApiRequest, NextApiResponse } from 'next'
import { isValidOrigin } from '@/lib/validation'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { originOf } from '@/lib/bowls/server'
import { fantasyGate, loadMembers } from '@/lib/fantasy/server'
import { DraftError, makePick, tellOnClock, undoPick } from '@/lib/fantasy/draft'

/**
 * POST /api/fantasy/draft
 *   { action: 'pick', espnId, pickNo } → draft a player. The member on the
 *       clock, or the admin for whoever's on the clock. pickNo is the pick the
 *       page showed, so two taps at once can't both land.
 *   { action: 'undo' } → the admin takes back the last pick.
 *
 * After a pick, whoever's up next gets a push and an email.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })
  const caller = await fantasyGate(req, res)
  if (!caller) return
  const supabase = getAdminClient()
  const body = req.body ?? {}
  try {
    if (body.action === 'pick') {
      const espnId = String(body.espnId ?? '')
      if (!espnId) return res.status(400).json({ error: 'Choose a player.' })
      const pickNo = body.pickNo === undefined ? undefined : Number(body.pickNo)
      const r = await makePick(supabase, caller.season, { userId: caller.userId, isAdmin: caller.isAdmin }, espnId, pickNo)
      let told = null
      if (r.next) {
        const members = await loadMembers(supabase, caller.season.season)
        const by = members.find(m => m.player_id === r.pick.member_id)?.name.split(' ')[0] ?? 'Someone'
        told = await tellOnClock(supabase, r.next, { player: r.player, by }, originOf(req))
      }
      return res.status(200).json({ pick: r.pick, done: r.done, told })
    }
    if (body.action === 'undo') {
      if (!caller.isAdmin) return res.status(403).json({ error: 'Only the admin can undo a pick.' })
      const undone = await undoPick(supabase, caller.season)
      return res.status(200).json({ undone })
    }
    return res.status(400).json({ error: 'Unknown action' })
  } catch (err) {
    if (err instanceof DraftError) return res.status(err.code).json({ error: err.message })
    console.error('fantasy/draft error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
