import { BOWL_NAME, bowlSeasonLabel } from '@/lib/bowls/constants'
import { RULE_LINES, RULE_PHASES, ruleParts } from '@/lib/bowls/rules'

/*
 * The admin's email to everyone in the Bowl Pick'em — built here, as plain
 * strings, so the admin page's preview and the email that goes out are the
 * same thing: an optional greeting, the admin's own message on top, when
 * picks are due (the first kickoff) with a button, and the rules.
 *
 * Also the frame every bowl email sits in (the trophy, the name at the
 * bottom) — sendBowlEmail uses it too.
 */

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (s: string) => s.replace(/[&<>"']/g, c => ESC[c])

/** The frame every bowl email sits in. `footer` adds a line above the name. */
export function bowlEmailFrame(bodyHtml: string, footer = ''): string {
  return `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #14181f;">
        <p style="font-size: 28px; margin: 0 0 8px;">🏆</p>
        ${bodyHtml}
        <p style="font-size: 12px; color: #8a93a0; margin: 24px 0 0; border-top: 1px solid #e0e3e9; padding-top: 16px;">
          ${footer ? `${footer}<br>` : ''}${BOWL_NAME}
        </p>
      </div>`
}

export type AnnounceScope = 'everyone' | 'some' | 'test'

/** The line at the bottom of the admin's email: to everyone, to a few (just who sent it), or a test. */
export function announceFooter(fromName: string, scope: AnnounceScope = 'everyone'): string {
  if (scope === 'test') return 'A test — only you got this one.'
  return scope === 'some' ? `Sent by ${esc(fromName)}.` : `Sent by ${esc(fromName)} to everyone in the Bowl Pick&#39;em.`
}

/** "Sat, Dec 20, 12:00 PM ET" — an email isn't in the reader's time zone, so say which. */
export function dueText(iso: string): string {
  return `${new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`
}

/** "Bowl Picks 2026–27 — picks are due Sat, Dec 20" (or without the date until there is one). */
export function defaultSubject(season: number, lockAt: string | null): string {
  const day = lockAt ? new Date(lockAt).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }) : null
  return `Bowl Picks ${bowlSeasonLabel(season)}${day ? ` — picks are due ${day}` : ''}`
}

/** Every subject says Bowl Picks: if it doesn't, it's put in front. */
export function withBowlPicks(subject: string): string {
  const s = subject.replace(/\s+/g, ' ').trim()
  if (!s) return 'Bowl Picks'
  return /bowl picks/i.test(s) ? s : `Bowl Picks — ${s}`
}

/** The admin's message: blank lines make paragraphs, line breaks stay, web addresses become links. */
export function messageHtml(message: string): string {
  const linkify = (s: string) => s.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)'"]/g, u => `<a href="${u}" style="color: #a16207;">${u}</a>`)
  return message.replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/).filter(Boolean)
    .map(p => `<p style="font-size: 15px; line-height: 1.55; margin: 0 0 12px;">${linkify(esc(p.trim())).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

export interface AnnounceInfo {
  season: number
  status: 'setup' | 'open' | 'locked' | 'complete'
  /** The first kickoff on the sheet; null until there's a game with a time. */
  lockAt: string | null
  /** Games on this year's sheet. */
  games: number
  origin: string
}

/** The email's body for one person (`greetName`: "Hi Amy," on top, or none). */
export function announcementBody(info: AnnounceInfo, message: string, greetName: string | null): string {
  const { status, lockAt, games, origin } = info
  const closed = status === 'locked' || status === 'complete'
  const due = lockAt ? dueText(lockAt) : 'At the first bowl kickoff'
  const dueNote = closed
    ? 'Picks are locked — the games are on.'
    : `${lockAt ? 'That’s the first kickoff — ' : 'The day and time are set once the matchups are. '}after that, picks can’t change.${games ? ` ${games} games this year.` : ''}${status === 'setup' ? ' Picks open soon — you’ll get an email when they do.' : ''}`
  const button = closed
    ? { href: `${origin}/bowls/standings`, label: 'See the standings' }
    : status === 'open'
      ? { href: `${origin}/bowls/picks`, label: 'Make your picks' }
      : { href: `${origin}/bowls`, label: "Open the Bowl Pick'em" }
  const phases = RULE_PHASES.map(p => `
        <tr>
          <td style="padding: 5px 0; font-size: 14px; color: #14181f; border-bottom: 1px solid #f0f1f4;">${esc(p.name)}</td>
          <td style="padding: 5px 0; font-size: 13px; color: #57606a; text-align: right; white-space: nowrap; border-bottom: 1px solid #f0f1f4;">${esc(p.points)}</td>
        </tr>`).join('')
  const rules = RULE_LINES.map(line => `<li style="margin: 0 0 6px;">${ruleParts(line).map((part, i) => (i % 2 ? `<strong>${esc(part)}</strong>` : esc(part))).join('')}</li>`).join('')
  return `
        ${greetName ? `<p style="font-size: 15px; line-height: 1.55; margin: 0 0 12px;">Hi ${esc(greetName)},</p>` : ''}
        ${messageHtml(message)}
        <div style="margin: 20px 0; padding: 16px 18px; border-radius: 12px; background: #fefce8; border: 1px solid #fde68a;">
          <p style="font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #a16207; margin: 0 0 4px;">${closed ? 'Picks locked' : 'Picks are due'}</p>
          <p style="font-size: 20px; font-weight: 700; margin: 0;">${esc(due)}</p>
          <p style="font-size: 13px; line-height: 1.45; color: #57534e; margin: 6px 0 0;">${dueNote}</p>
        </div>
        <p style="margin: 0 0 24px;">
          <a href="${button.href}" style="display: inline-block; background: #a16207; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 15px; padding: 12px 24px; border-radius: 10px;">${button.label}</a>
        </p>
        <h2 style="font-size: 16px; margin: 0 0 8px;">How it works</h2>
        <table role="presentation" style="width: 100%; border-collapse: collapse; margin: 0 0 14px;">${phases}
        </table>
        <ul style="font-size: 14px; line-height: 1.5; color: #374151; margin: 0; padding-left: 20px;">${rules}
        </ul>`
}
