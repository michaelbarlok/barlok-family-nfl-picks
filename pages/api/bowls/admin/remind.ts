import type { NextApiRequest, NextApiResponse } from 'next'
import { isValidOrigin } from '@/lib/validation'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { pushConfigured } from '@/lib/push'
import { bowlCaller } from '@/lib/bowls/server'
import { loadSeason } from '@/lib/bowls/season'
import { isMissingTalkTables, TALK_MIGRATION_HINT } from '@/lib/bowls/notify'
import { reminderAudience, sendReminders, siteOrigin } from '@/lib/bowls/reminders'

/**
 * The bowl admin's reminders by hand, to players whose picks aren't finished.
 *
 *   GET → who isn't done (with how far along), and how each can be reached:
 *         an email (theirs, or their managers' for a managed player — with
 *         reminder emails on) and devices with pick-reminder push on
 *   POST { email?, push?, only? } → send by email, push or both (both if
 *         neither is said), to everyone not done or just `only` (player ids)
 *
 * Logged, so the automatic 72- and 24-hour reminders hold off for a while
 * after it rather than doubling up.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (req.method === 'POST' && !isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })
  const caller = await bowlCaller(req)
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Bowl admin access required' })
  const supabase = getAdminClient()

  try {
    const loaded = await loadSeason(supabase)
    if (!loaded) return res.status(400).json({ error: 'There is no bowl season yet.' })
    const open = loaded.state.status === 'open'

    if (req.method === 'GET') {
      const { data: log } = await supabase.from('bowl_reminder_log').select('kind, sent_at').eq('season', loaded.state.season)
      const last = ((log ?? []) as { kind: string; sent_at: string }[]).filter(l => l.kind !== 'receipt').sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0] ?? null
      return res.status(200).json({
        open,
        pushReady: pushConfigured(),
        players: open ? await reminderAudience(supabase) : [],
        last: last ? { kind: last.kind, sent_at: last.sent_at } : null,
      })
    }

    if (!open) {
      return res.status(400).json({ error: loaded.state.status === 'setup' ? 'Open picks first — there’s nothing to remind people about yet.' : 'Picks are locked.' })
    }
    const body = req.body ?? {}
    const email = body.email !== false
    const push = body.push !== false
    if (!email && !push) return res.status(400).json({ error: 'Choose email, push or both.' })
    const only = Array.isArray(body.only) ? (body.only as unknown[]).map(String) : undefined
    if (only && !only.length) return res.status(400).json({ error: 'Choose who to remind.' })

    const result = await sendReminders(supabase, 'nudge', siteOrigin(req), { email, push, only })
    if (result.players) {
      const { error } = await supabase.from('bowl_reminder_log')
        .upsert({ season: loaded.state.season, kind: 'nudge', sent_at: new Date(Date.now()).toISOString(), recipients: result.players }, { onConflict: 'season,kind' })
      if (error) throw new Error(error.message)
    }
    return res.status(200).json(result)
  } catch (err) {
    if (isMissingTalkTables(err as Error)) return res.status(500).json({ error: TALK_MIGRATION_HINT })
    console.error('bowls/admin/remind error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
