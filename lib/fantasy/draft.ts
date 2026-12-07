import { roundOfPick, slotForPick, totalPicks, whyNot, type Pos } from '@/lib/fantasy/rules'
import { fantasyButton, loadMembers, sendFantasyEmail, type FantasySeason, type Member } from '@/lib/fantasy/server'
import { FANTASY_NAME } from '@/lib/fantasy/constants'
import { devicesFor, pushTo } from '@/lib/bowls/notify'

/*
 * The draft: a snake through the members' draft slots, eight rounds, one
 * pick at a time. Whoever's on the clock picks (or the admin, for anyone);
 * the server checks every rule, and the next person hears they're up.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export interface PickRow { pick_no: number; member_id: string; espn_id: string; picked_by: string | null; picked_at: string }
export interface PoolPlayer { espn_id: string; name: string; position: Pos; team: string; rank: number | null; pos_rank: number | null; injury: string | null }

export async function loadPicks(supabase: Db, season: number): Promise<PickRow[]> {
  const { data, error } = await supabase.from('fantasy_picks').select('pick_no, member_id, espn_id, picked_by, picked_at').eq('season', season)
  if (error) throw new Error(error.message)
  return ((data ?? []) as PickRow[]).sort((a, b) => a.pick_no - b.pick_no)
}

/** The draft order: members with a slot, by slot. */
export const draftOrder = (members: Member[]) => members.filter(m => m.draft_slot !== null).sort((a, b) => a.draft_slot! - b.draft_slot!)

/** Why the draft can't start yet — or null when it can. */
export function cantStart(members: Member[], poolSize: number): string | null {
  if (members.length < 2) return 'Add the members first.'
  const slots = members.map(m => m.draft_slot)
  if (slots.some(s => s === null)) return 'Give everyone a draft slot.'
  const sorted = (slots as number[]).slice().sort((a, b) => a - b)
  if (sorted.some((s, i) => s !== i + 1)) return `Draft slots should be 1 to ${members.length}, each used once.`
  if (poolSize < totalPicks(members.length)) return 'Build the player pool first.'
  return null
}

export interface OnClock { pickNo: number; round: number; member: Member }

/** Who's picking now, or null once every pick is made. */
export function onClock(members: Member[], picks: PickRow[]): OnClock | null {
  const order = draftOrder(members)
  if (!order.length) return null
  const pickNo = picks.length + 1
  if (pickNo > totalPicks(order.length)) return null
  const slot = slotForPick(pickNo, order.length)
  const member = order.find(m => m.draft_slot === slot)
  return member ? { pickNo, round: roundOfPick(pickNo, order.length), member } : null
}

export class DraftError extends Error {
  code: number
  constructor(message: string, code = 400) { super(message); this.code = code }
}

/**
 * Make the pick on the clock. `by` is who tapped it: the member on the clock,
 * or the admin (for anyone). Every rule is checked here, whatever the page
 * showed: the right person, an undrafted pool player, one per NFL team, and
 * a roster spot for his position.
 */
export async function makePick(supabase: Db, season: FantasySeason, by: { userId: string; isAdmin: boolean }, espnId: string, expectedPick?: number): Promise<{ pick: PickRow; done: boolean; next: OnClock | null; player: PoolPlayer }> {
  if (season.status !== 'drafting') throw new DraftError(season.status === 'setup' ? "The draft hasn't started." : 'The draft is over.')
  const members = await loadMembers(supabase, season.season)
  const picks = await loadPicks(supabase, season.season)
  const clock = onClock(members, picks)
  if (!clock) throw new DraftError('The draft is over.')
  if (expectedPick !== undefined && expectedPick !== clock.pickNo) throw new DraftError('Someone just picked — the board has moved on.', 409)
  if (clock.member.player_id !== by.userId && !by.isAdmin) throw new DraftError(`It's ${clock.member.name.split(' ')[0]}'s pick, not yours.`, 403)

  const { data: p, error } = await supabase.from('fantasy_players').select('espn_id, name, position, team, rank, pos_rank, injury').eq('season', season.season).eq('espn_id', espnId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!p) throw new DraftError("That player isn't in the player pool.", 404)
  const player = p as PoolPlayer
  if (picks.some(x => x.espn_id === espnId)) throw new DraftError(`${player.name} is already taken.`, 409)

  const mine = picks.filter(x => x.member_id === clock.member.player_id).map(x => x.espn_id)
  let roster: { espn_id: string; position: Pos; team: string }[] = []
  if (mine.length) {
    const { data: rows, error: rErr } = await supabase.from('fantasy_players').select('espn_id, position, team').eq('season', season.season).in('espn_id', mine)
    if (rErr) throw new Error(rErr.message)
    roster = mine.map(id => (rows ?? []).find((r: { espn_id: string }) => r.espn_id === id)).filter(Boolean)
  }
  const why = whyNot(roster, player)
  if (why) throw new DraftError(why)

  const row: PickRow = { pick_no: clock.pickNo, member_id: clock.member.player_id, espn_id: espnId, picked_by: by.userId, picked_at: new Date().toISOString() }
  const { error: insErr } = await supabase.from('fantasy_picks').insert({ season: season.season, ...row })
  if (insErr) {
    // Two taps at once: the pick number or the player is already taken.
    if (insErr.code === '23505') throw new DraftError('Someone just picked — the board has moved on.', 409)
    throw new Error(insErr.message)
  }
  const next = onClock(members, [...picks, row])
  const done = !next
  if (done) {
    const { error: sErr } = await supabase.from('fantasy_seasons').update({ status: 'drafted' }).eq('season', season.season)
    if (sErr) throw new Error(sErr.message)
  }
  return { pick: row, done, next, player }
}

/** Take back the last pick (admin). The draft reopens if it had finished. */
export async function undoPick(supabase: Db, season: FantasySeason): Promise<PickRow | null> {
  if (season.status !== 'drafting' && season.status !== 'drafted') throw new DraftError("There's no draft to undo.")
  const picks = await loadPicks(supabase, season.season)
  const last = picks[picks.length - 1]
  if (!last) throw new DraftError('No picks yet.')
  const { error } = await supabase.from('fantasy_picks').delete().eq('season', season.season).eq('pick_no', last.pick_no)
  if (error) throw new Error(error.message)
  if (season.status === 'drafted') {
    const { error: sErr } = await supabase.from('fantasy_seasons').update({ status: 'drafting' }).eq('season', season.season)
    if (sErr) throw new Error(sErr.message)
  }
  return last
}

/** Tell whoever's now on the clock: a push to their phones and an email. Never throws. */
export async function tellOnClock(supabase: Db, next: OnClock, last: { player: PoolPlayer; by: string } | null, origin: string): Promise<{ pushes: number; emailed: boolean }> {
  const first = next.member.name.split(' ')[0]
  const lead = last ? `${last.by} took ${last.player.name} (${last.player.position}, ${last.player.team}). ` : ''
  const body = `${lead}Round ${next.round}, pick ${next.pickNo} — you're on the clock.`
  let pushes = 0, emailed = false
  try {
    pushes = await pushTo(supabase, await devicesFor(supabase, 'reminders', [next.member.player_id]), {
      title: `🏈 You're up, ${first}!`, body, url: '/fantasy/draft', tag: 'fantasy-draft',
    })
  } catch { /* push is a nicety */ }
  if (next.member.email) {
    try {
      await sendFantasyEmail(next.member.email, `🏈 You're on the clock — ${FANTASY_NAME} draft`,
        `<h1 style="font-size: 22px; margin: 0 0 12px;">You're up, ${first}!</h1>
         <p style="font-size: 15px; line-height: 1.5; margin: 0 0 20px;">${lead}It's round ${next.round}, pick ${next.pickNo} of the draft, and it's yours.</p>
         ${fantasyButton(`${origin}/fantasy/draft`, 'Make your pick')}`)
      emailed = true
    } catch { /* the board still shows it */ }
  }
  return { pushes, emailed }
}

