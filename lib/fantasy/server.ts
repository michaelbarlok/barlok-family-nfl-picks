import type { NextApiRequest, NextApiResponse } from 'next'
import nodemailer from 'nodemailer'
import { getAuthUser } from '@/lib/apiAuth'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { isBowlAdminEmail } from '@/lib/bowls/server'
import { FANTASY_NAME } from '@/lib/fantasy/constants'

/*
 * Playoff Fantasy on the server: who may see it, and the current league.
 *
 * Only the league's members — and the site admin, who runs it — get
 * anything back. Everyone else, signed in or not, gets the same "not found"
 * a page that doesn't exist gives, so nothing gives the league away.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export type FantasyStatus = 'setup' | 'drafting' | 'drafted' | 'complete'

export interface FantasySeason {
  season: number
  status: FantasyStatus
  playoff_teams: string[]
  pool_built_at: string | null
  ranks_pulled_at: string | null
  draft_started_at: string | null
  stats_synced_at: string | null
}

export const FANTASY_MIGRATION_HINT =
  "Playoff Fantasy isn't set up yet. Run supabase/migrations/26_playoff_fantasy.sql in the Supabase SQL editor."

export function isMissingFantasyTables(err: { message?: string } | null | undefined): boolean {
  return !!err?.message && /fantasy_\w+/.test(err.message) && /does not exist|schema cache|relation|column/i.test(err.message)
}

export async function currentFantasySeason(supabase: Db): Promise<FantasySeason | null> {
  const { data, error } = await supabase.from('fantasy_seasons')
    .select('season, status, playoff_teams, pool_built_at, ranks_pulled_at, draft_started_at, stats_synced_at')
    .eq('is_current', true).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return { ...data, playoff_teams: data.playoff_teams ?? [] } as FantasySeason
}

export interface FantasyCaller { userId: string; email: string; isAdmin: boolean; member: boolean; season: FantasySeason }

/**
 * The signed-in member (or the admin) and the current league — or null after
 * answering for them: 404 for anyone else, so the league stays invisible.
 */
export async function fantasyGate(req: NextApiRequest, res: NextApiResponse): Promise<FantasyCaller | null> {
  const user = await getAuthUser(req)
  const notFound = () => { res.status(404).json({ error: 'Not found' }); return null }
  if (!user) return notFound()
  const supabase = getAdminClient()
  let season: FantasySeason | null
  try {
    season = await currentFantasySeason(supabase)
  } catch (err) {
    // Before the migration, only the admin hears why.
    if (isBowlAdminEmail(user.email) && isMissingFantasyTables(err as Error)) { res.status(500).json({ error: FANTASY_MIGRATION_HINT }); return null }
    return notFound()
  }
  if (!season) return notFound()
  const { data: row } = await supabase.from('fantasy_members').select('player_id').eq('season', season.season).eq('player_id', user.id).maybeSingle()
  const isAdmin = isBowlAdminEmail(user.email)
  if (!row && !isAdmin) return notFound()
  return { userId: user.id, email: user.email ?? '', isAdmin, member: !!row, season }
}

export interface Member {
  player_id: string
  name: string
  avatar_url: string | null
  email: string | null
  draft_slot: number | null
  team_name: string | null
}

/** The league's members, in draft order (anyone without a slot last). */
export async function loadMembers(supabase: Db, season: number): Promise<Member[]> {
  const { data, error } = await supabase.from('fantasy_members').select('player_id, draft_slot, team_name').eq('season', season)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as { player_id: string; draft_slot: number | null; team_name: string | null }[]
  if (!rows.length) return []
  const { data: people, error: pErr } = await supabase.from('bowl_players').select('id, name, avatar_url, email').in('id', rows.map(r => r.player_id))
  if (pErr) throw new Error(pErr.message)
  const byId = new Map(((people ?? []) as { id: string; name: string; avatar_url: string | null; email: string | null }[]).map(p => [p.id, p]))
  return rows
    .map(r => ({ ...r, name: byId.get(r.player_id)?.name ?? 'Member', avatar_url: byId.get(r.player_id)?.avatar_url ?? null, email: byId.get(r.player_id)?.email ?? null }))
    .sort((a, b) => (a.draft_slot ?? 99) - (b.draft_slot ?? 99) || a.name.localeCompare(b.name))
}

/** Email in the league's own name — nothing about it reads as the NFL or Bowl pick'em. */
export async function sendFantasyEmail(to: string, subject: string, bodyHtml: string): Promise<void> {
  const gmailAddress = process.env.GMAIL_ADDRESS
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD
  if (!gmailAddress || !gmailAppPassword) throw new Error('Gmail credentials not configured — cannot send email.')
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: gmailAddress, pass: gmailAppPassword } })
  await transporter.sendMail({
    from: `${FANTASY_NAME} <${gmailAddress}>`,
    to,
    subject,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #14181f;">
        <p style="font-size: 28px; margin: 0 0 8px;">🏈</p>
        ${bodyHtml}
        <p style="font-size: 12px; color: #8a93a0; margin: 24px 0 0; border-top: 1px solid #e0e3e9; padding-top: 16px;">${FANTASY_NAME} · just the five of you</p>
      </div>`,
  })
}

export function fantasyButton(href: string, label: string): string {
  return `<p style="margin: 0 0 24px;"><a href="${href}" style="display: inline-block; background: #FF8200; color: #14181f; text-decoration: none; font-weight: 600; font-size: 15px; padding: 12px 24px; border-radius: 10px;">${label}</a></p>`
}
