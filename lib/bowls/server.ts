import type { NextApiRequest } from 'next'
import type { User } from '@supabase/supabase-js'
import nodemailer from 'nodemailer'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { getAuthUser } from '@/lib/apiAuth'
import { ADMIN_EMAIL, APP_URL } from '@/lib/constants'
import { BOWL_NAME } from '@/lib/bowls/constants'
import { bowlEmailFrame } from '@/lib/bowls/announceTemplate'

/*
 * Server helpers for the Bowl Pick'em's API routes (/api/bowls/*).
 *
 * Admin here means the bowl admin, and that's you alone, by email
 * (ADMIN_EMAIL). Nobody else is, whatever the database says: the
 * bowl_players.is_admin column is not used, and neither is the NFL's admin
 * flag — the two apps are run separately.
 */

// Minimal shape so these work with the service-role client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export async function currentBowlSeason(supabase: Db): Promise<{ season: number; status: string } | null> {
  const { data } = await supabase.from('bowl_seasons').select('season, status').eq('is_current', true).maybeSingle()
  return (data as { season: number; status: string } | null) ?? null
}

/** Is this the bowl admin's address? Only one is. */
export function isBowlAdminEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === ADMIN_EMAIL
}

/** The signed-in account, and whether it runs the Bowl Pick'em (only you do). */
export async function bowlCaller(req: NextApiRequest): Promise<{ user: User; isAdmin: boolean } | null> {
  const user = await getAuthUser(req)
  if (!user) return null
  return { user, isAdmin: isBowlAdminEmail(user.email) }
}

/** Where links in bowl emails point: the app's own address, never the one a request came in on. */
export function originOf(_req?: NextApiRequest): string {
  return APP_URL
}

/** The table-missing error Postgres/PostgREST gives before migration 20 is run. */
export function isMissingBowlTables(err: { message?: string } | null | undefined): boolean {
  return !!err?.message && /bowl_(players|seasons|entries)/.test(err.message) && /does not exist|schema cache|relation/i.test(err.message)
}

export const MIGRATION_HINT = 'The Bowl Pick\'em tables are not set up yet. Run supabase/migrations/20_bowl_pickem.sql in the Supabase SQL editor.'

/**
 * Email in the Bowl Pick'em's own name — the sender name, heading and footer
 * all say Bowl Pick'em, so nothing about it reads as the NFL league. Sent over
 * the same Gmail account the NFL emails use; only the branding differs.
 */
export async function sendBowlEmail(to: string, subject: string, bodyHtml: string): Promise<void> {
  const gmailAddress = process.env.GMAIL_ADDRESS
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD
  if (!gmailAddress || !gmailAppPassword) throw new Error('Gmail credentials not configured — cannot send email.')
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: gmailAddress, pass: gmailAppPassword } })
  await transporter.sendMail({
    from: `${BOWL_NAME} <${gmailAddress}>`,
    to,
    subject,
    html: bowlEmailFrame(bodyHtml),
  })
}

/**
 * For sending a batch as a person (the admin's email to everyone): one
 * Gmail connection pool for the lot, the sender shown by `fromName`, and
 * replies going to `replyTo`. Close it when done.
 */
export function bowlMailer(fromName: string, replyTo: string) {
  const gmailAddress = process.env.GMAIL_ADDRESS
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD
  if (!gmailAddress || !gmailAppPassword) throw new Error('Gmail credentials not configured — cannot send email.')
  const transporter = nodemailer.createTransport({ service: 'gmail', pool: true, maxConnections: 3, auth: { user: gmailAddress, pass: gmailAppPassword } })
  const name = fromName.replace(/["<>\r\n]/g, '').trim() || BOWL_NAME
  return {
    send: (to: string, subject: string, html: string) =>
      transporter.sendMail({ from: `"${name}" <${gmailAddress}>`, replyTo, to, subject, html }).then(() => undefined),
    close: () => { (transporter as { close?: () => void }).close?.() },
  }
}

/** A big call-to-action button in a bowl email. */
export function emailButton(href: string, label: string): string {
  return `<p style="margin: 0 0 24px;">
    <a href="${href}" style="display: inline-block; background: #a16207; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 15px; padding: 12px 24px; border-radius: 10px;">${label}</a>
  </p>`
}

/**
 * A one-time link to the bowl app's own password page. Same approach as the
 * NFL invites and resets: a recovery link whose hashed token is verified from
 * JavaScript on our page, so mail scanners that follow links can't burn it.
 * The password chosen is the person's one login — shared with the NFL side if
 * they're there too.
 */
export async function bowlPasswordLink(origin: string, email: string, invite: boolean): Promise<string> {
  const supabase = getAdminClient()
  const { data, error } = await supabase.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: { redirectTo: `${origin}/bowls/reset-password` },
  })
  if (error || !data?.properties?.hashed_token) throw new Error(error?.message ?? 'Could not generate a link for that address')
  return `${origin}/bowls/reset-password?${invite ? 'invite=1&' : ''}token_hash=${encodeURIComponent(data.properties.hashed_token)}`
}

/** The Bowl Pick'em "choose a new password" email — from Forgot password, or sent by the admin. */
export async function sendBowlResetEmail(origin: string, email: string): Promise<void> {
  const link = await bowlPasswordLink(origin, email, false)
  await sendBowlEmail(email, `Reset your ${BOWL_NAME} password`, `
    <h1 style="font-size: 20px; margin: 0 0 16px;">Reset your password</h1>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 20px;">
      Someone asked to reset the password for this address. Click below to choose a new one.
    </p>
    ${emailButton(link, 'Choose a new password')}
    <p style="font-size: 12px; color: #8a93a0; margin: 0;">
      This link expires in 24 hours and can only be used once. If you didn't ask for this, you can ignore this email — your password won't change.
    </p>`)
}

/** Find a login by email, whichever side made it. */
export async function findAuthUserByEmail(email: string): Promise<User | null> {
  const supabase = getAdminClient()
  const target = email.toLowerCase()
  // Small league: one page covers everyone. Paged anyway, to be safe.
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const found = data.users.find((u: User) => (u.email ?? '').toLowerCase() === target)
    if (found) return found
    if (data.users.length < 200) break
  }
  return null
}
