import type { NextApiRequest, NextApiResponse } from 'next'
import { isValidOrigin } from '@/lib/validation'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { ADMIN_EMAIL } from '@/lib/constants'
import { bowlCaller, originOf } from '@/lib/bowls/server'
import { EMAIL_MIGRATION_HINT, announceInfo, announceRecipients, emailMemory, rememberEmail, sendAnnouncement, type Draft, type Recipient } from '@/lib/bowls/announce'
import { isMissingSheetTables, SHEET_MIGRATION_HINT } from '@/lib/bowls/season'

/**
 * The bowl admin's email to players (admin only).
 *
 *   GET → who it can go to (everyone with a Bowl Pick'em account, each with
 *         when they last got it), who it's from, the email as last saved,
 *         and where the season stands (for the template)
 *   POST { action: 'test', subject, message, greet } → to the admin only
 *   POST { action: 'send', subject, message, greet, count, to? } → to
 *         everyone, or just the players in `to` (ids). `count` is how many
 *         the page said it would go to — if that's changed since (someone
 *         joined, someone chosen is gone), nothing is sent and the page
 *         shows the new list first.
 *
 * A test or a send keeps the email for next time; a send logs who got it.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST' && !isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const caller = await bowlCaller(req)
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Bowl admin access required' })
  const supabase = getAdminClient()

  try {
    const [info, recipients, memory, { data: me }, { data: nfl }] = await Promise.all([
      announceInfo(supabase, originOf(req)),
      announceRecipients(supabase),
      emailMemory(supabase),
      supabase.from('bowl_players').select('name').eq('id', caller.user.id).maybeSingle(),
      supabase.from('users').select('name').eq('id', caller.user.id).maybeSingle(),
    ])
    if (!info) return res.status(400).json({ error: 'There is no bowl season yet.' })
    const from = { name: (me?.name || nfl?.name || 'Michael').trim() }
    const list = () => recipients.map(r => ({ id: r.id, name: r.name, email: r.email, lastSent: memory.lastSent.get(r.id) ?? null }))

    if (req.method === 'GET') {
      return res.status(200).json({
        info, from, replyTo: ADMIN_EMAIL, recipients: list(),
        saved: memory.saved, historyReady: memory.ready, historyHint: memory.ready ? null : EMAIL_MIGRATION_HINT,
      })
    }

    const body = req.body ?? {}
    const draft: Draft = {
      subject: String(body.subject ?? '').slice(0, 200),
      message: String(body.message ?? '').slice(0, 10_000),
      greet: body.greet !== false,
    }
    if (body.action === 'test') {
      const to = caller.user.email ?? ADMIN_EMAIL
      const result = await sendAnnouncement(info, draft, from, [{ id: caller.user.id, name: from.name, email: to }], 'test')
      if (result.failed.length) return res.status(502).json({ error: 'The test email didn\'t go — check the Gmail settings.' })
      await rememberEmail(supabase, draft)
      return res.status(200).json({ sent: 1, to })
    }
    if (body.action === 'send') {
      // Everyone, or the players chosen.
      const chosen = Array.isArray(body.to) ? Array.from(new Set((body.to as unknown[]).map(String))) : null
      let targets: Recipient[] = recipients
      if (chosen) {
        if (!chosen.length) return res.status(400).json({ error: 'Choose who to send it to.' })
        targets = recipients.filter(r => chosen.includes(r.id))
        if (targets.length !== chosen.length) {
          return res.status(409).json({ error: 'Someone you chose isn\'t on the list any more — check who it\'s going to and send again.', recipients: list() })
        }
      }
      if (!targets.length) return res.status(400).json({ error: 'Nobody has an email address yet.' })
      if (Number(body.count) !== targets.length) {
        return res.status(409).json({ error: `The list changed — it's ${recipients.length} people now. Check it and send again.`, recipients: list() })
      }
      const result = await sendAnnouncement(info, draft, from, targets, chosen ? 'some' : 'everyone')
      const failedEmails = new Set(result.failed.map(f => f.email))
      await rememberEmail(supabase, draft, targets.filter(t => !failedEmails.has(t.email)))
      return res.status(200).json(result)
    }
    return res.status(400).json({ error: 'Unknown action' })
  } catch (err) {
    if (isMissingSheetTables(err as Error)) return res.status(500).json({ error: SHEET_MIGRATION_HINT })
    console.error('bowls/admin/announce error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
