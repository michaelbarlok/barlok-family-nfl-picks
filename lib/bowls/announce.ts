import { ADMIN_EMAIL } from '@/lib/constants'
import { bowlMailer } from '@/lib/bowls/server'
import { loadSeason } from '@/lib/bowls/season'
import { onSheet } from '@/lib/bowls/sheet'
import { announceFooter, announcementBody, bowlEmailFrame, withBowlPicks, type AnnounceInfo } from '@/lib/bowls/announceTemplate'

/*
 * The admin's email to everyone with a Bowl Pick'em account: from the admin
 * (their name, replies to them), "Bowl Picks" in the subject, their message
 * on top of the template (when picks are due, the rules). One email per
 * person, so nobody sees anyone else's address.
 *
 * Everyone with an account means every bowl player with an email address —
 * this season's or not. Managed players have no address (the people who
 * pick for them have their own). Not logged with the automatic reminders,
 * so it never holds those back.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export interface Recipient { id: string; name: string; email: string }

export async function announceRecipients(supabase: Db): Promise<Recipient[]> {
  const { data, error } = await supabase.from('bowl_players').select('id, name, email')
  if (error) throw new Error(error.message)
  const seen = new Set<string>()
  return ((data ?? []) as { id: string; name: string; email: string | null }[])
    .filter(p => p.email && /\S+@\S+\.\S+/.test(p.email))
    .filter(p => { const k = p.email!.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
    .map(p => ({ id: p.id, name: p.name, email: p.email!.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Where the season stands, for the template. */
export async function announceInfo(supabase: Db, origin: string): Promise<AnnounceInfo | null> {
  const loaded = await loadSeason(supabase)
  if (!loaded) return null
  const { state, games } = loaded
  return { season: state.season, status: state.status, lockAt: state.lockAt, games: games.filter(onSheet).length, origin }
}

export interface Draft { subject: string; message: string; greet: boolean }
export interface AnnounceResult { sent: number; failed: { name: string; email: string }[] }

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

/** Send it to `to` — everyone, or just the admin for a test. */
export async function sendAnnouncement(info: AnnounceInfo, draft: Draft, from: { name: string }, to: Recipient[], test = false): Promise<AnnounceResult> {
  const subject = `${test ? '[Test] ' : ''}${withBowlPicks(draft.subject)}`
  const footer = announceFooter(from.name, test)
  const mailer = bowlMailer(from.name, ADMIN_EMAIL)
  try {
    const results = await Promise.allSettled(to.map(r =>
      mailer.send(r.email, subject, bowlEmailFrame(announcementBody(info, draft.message, draft.greet ? firstName(r.name) : null), footer))))
    const failed = to.filter((_, i) => results[i].status === 'rejected').map(r => ({ name: r.name, email: r.email }))
    results.forEach((x, i) => { if (x.status === 'rejected') console.error('bowl announcement to', to[i].email, 'failed:', (x.reason as Error)?.message) })
    return { sent: to.length - failed.length, failed }
  } finally {
    mailer.close()
  }
}
