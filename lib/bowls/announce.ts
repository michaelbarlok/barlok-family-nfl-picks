import { ADMIN_EMAIL } from '@/lib/constants'
import { bowlMailer } from '@/lib/bowls/server'
import { loadSeason } from '@/lib/bowls/season'
import { onSheet } from '@/lib/bowls/sheet'
import { announceFooter, announcementBody, bowlEmailFrame, withBowlPicks, type AnnounceInfo, type AnnounceScope } from '@/lib/bowls/announceTemplate'

/*
 * The admin's email to everyone with a Bowl Pick'em account: from the admin
 * (their name, replies to them), "Bowl Picks" in the subject, their message
 * on top of the template (when picks are due, the rules). One email per
 * person, so nobody sees anyone else's address.
 *
 * Everyone with an account means every bowl player with an email address —
 * this season's or not. Managed players have no address (the people who
 * pick for them have their own). Or just the people the admin picks — new
 * players, say, who joined after it went out.
 *
 * With migration 27, the email is kept after it's sent (bowl_email_template)
 * and every send is logged per person (bowl_email_sends), so the same email
 * can go to whoever's added later, from any device, and the page can say
 * who's had it. Without it, sending works the same; there's just no memory.
 * Never logged with the automatic reminders, so it never holds those back.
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

export const EMAIL_MIGRATION_HINT = 'Run supabase/migrations/27_bowl_emails.sql in the Supabase SQL editor to keep this email for next time and see who\'s had it.'

/** Migration 27's tables missing. */
export function isMissingEmailTables(err: { message?: string } | null | undefined): boolean {
  return !!err?.message && /bowl_email_(template|sends)/.test(err.message) && /does not exist|schema cache|relation/i.test(err.message)
}

export interface EmailMemory {
  /** Migration 27 is in: the email is kept and sends are logged. */
  ready: boolean
  saved: (Draft & { updated_at: string }) | null
  /** Each player's latest send. */
  lastSent: Map<string, string>
}

export async function emailMemory(supabase: Db): Promise<EmailMemory> {
  const [t, s] = await Promise.all([
    supabase.from('bowl_email_template').select('subject, message, greet, updated_at').eq('id', 'main').maybeSingle(),
    supabase.from('bowl_email_sends').select('player_id, sent_at'),
  ])
  const err = t.error ?? s.error
  if (err) {
    if (isMissingEmailTables(err)) return { ready: false, saved: null, lastSent: new Map() }
    throw new Error(err.message)
  }
  const lastSent = new Map<string, string>()
  for (const r of (s.data ?? []) as { player_id: string; sent_at: string }[]) {
    if (!lastSent.has(r.player_id) || r.sent_at > lastSent.get(r.player_id)!) lastSent.set(r.player_id, r.sent_at)
  }
  return { ready: true, saved: (t.data as EmailMemory['saved']) ?? null, lastSent }
}

/** Keep the email (after a test or a send), and log who it went to. Quietly does nothing before migration 27. */
export async function rememberEmail(supabase: Db, draft: Draft, sentTo: Recipient[] = [], now = new Date()): Promise<void> {
  const at = now.toISOString()
  const { error } = await supabase.from('bowl_email_template')
    .upsert({ id: 'main', subject: draft.subject, message: draft.message, greet: draft.greet, updated_at: at }, { onConflict: 'id' })
  if (error) {
    if (isMissingEmailTables(error)) return
    throw new Error(error.message)
  }
  if (!sentTo.length) return
  const subject = withBowlPicks(draft.subject)
  const { error: logErr } = await supabase.from('bowl_email_sends').insert(sentTo.map(r => ({ player_id: r.id, email: r.email, subject, sent_at: at })))
  if (logErr && !isMissingEmailTables(logErr)) throw new Error(logErr.message)
}
export interface AnnounceResult { sent: number; failed: { name: string; email: string }[] }

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

/** Send it to `to` — everyone, a few chosen, or just the admin for a test. */
export async function sendAnnouncement(info: AnnounceInfo, draft: Draft, from: { name: string }, to: Recipient[], scope: AnnounceScope = 'everyone'): Promise<AnnounceResult> {
  const subject = `${scope === 'test' ? '[Test] ' : ''}${withBowlPicks(draft.subject)}`
  const footer = announceFooter(from.name, scope)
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
