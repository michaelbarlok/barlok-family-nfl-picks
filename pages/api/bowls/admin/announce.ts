import type { NextApiRequest, NextApiResponse } from 'next'
import { isValidOrigin } from '@/lib/validation'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { ADMIN_EMAIL } from '@/lib/constants'
import { bowlCaller, originOf } from '@/lib/bowls/server'
import { announceInfo, announceRecipients, sendAnnouncement, type Draft } from '@/lib/bowls/announce'
import { isMissingSheetTables, SHEET_MIGRATION_HINT } from '@/lib/bowls/season'

/**
 * The bowl admin's email to everyone with a Bowl Pick'em account (admin only).
 *
 *   GET → who it goes to, who it's from, and where the season stands (for
 *         the template: when picks are due, how many games)
 *   POST { action: 'test', subject, message, greet } → to the admin only
 *   POST { action: 'send', subject, message, greet, count } → to everyone;
 *         `count` is how many the page said it would go to — if that's
 *         changed since (someone joined), nothing is sent and the page
 *         shows the new list first
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST' && !isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const caller = await bowlCaller(req)
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Bowl admin access required' })
  const supabase = getAdminClient()

  try {
    const [info, recipients, { data: me }, { data: nfl }] = await Promise.all([
      announceInfo(supabase, originOf(req)),
      announceRecipients(supabase),
      supabase.from('bowl_players').select('name').eq('id', caller.user.id).maybeSingle(),
      supabase.from('users').select('name').eq('id', caller.user.id).maybeSingle(),
    ])
    if (!info) return res.status(400).json({ error: 'There is no bowl season yet.' })
    const from = { name: (me?.name || nfl?.name || 'Michael').trim() }

    if (req.method === 'GET') {
      return res.status(200).json({ info, from, replyTo: ADMIN_EMAIL, recipients: recipients.map(r => ({ name: r.name, email: r.email })) })
    }

    const body = req.body ?? {}
    const draft: Draft = {
      subject: String(body.subject ?? '').slice(0, 200),
      message: String(body.message ?? '').slice(0, 10_000),
      greet: body.greet !== false,
    }
    if (body.action === 'test') {
      const to = caller.user.email ?? ADMIN_EMAIL
      const result = await sendAnnouncement(info, draft, from, [{ id: caller.user.id, name: from.name, email: to }], true)
      if (result.failed.length) return res.status(502).json({ error: 'The test email didn\'t go — check the Gmail settings.' })
      return res.status(200).json({ sent: 1, to })
    }
    if (body.action === 'send') {
      if (!recipients.length) return res.status(400).json({ error: 'Nobody has an email address yet.' })
      if (Number(body.count) !== recipients.length) {
        return res.status(409).json({ error: `The list changed — it's ${recipients.length} people now. Check it and send again.`, recipients: recipients.map(r => ({ name: r.name, email: r.email })) })
      }
      const result = await sendAnnouncement(info, draft, from, recipients)
      return res.status(200).json(result)
    }
    return res.status(400).json({ error: 'Unknown action' })
  } catch (err) {
    if (isMissingSheetTables(err as Error)) return res.status(500).json({ error: SHEET_MIGRATION_HINT })
    console.error('bowls/admin/announce error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
