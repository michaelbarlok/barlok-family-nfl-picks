import { fetchPlayoffGames, fetchSummary, normName, parseBoxScore } from '@/lib/fantasy/espn'
import type { Fetcher } from '@/lib/fantasy/http'
import { fetchSleeper } from '@/lib/fantasy/sleeper'
import { EMPTY_LINE, ROUND_ORDER, pointsFor, roundOfPick, slotForPick, totalPicks, whyNot, type Pos, type StatLine } from '@/lib/fantasy/rules'
import { buildTeams, type GameRow, type PoolRow, type StatRow } from '@/lib/fantasy/league'
import { onClock, type PickRow } from '@/lib/fantasy/draft'
import type { Member } from '@/lib/fantasy/server'
import type { PreviewStage } from '@/lib/fantasy/constants'
import { DEMO_PLAYERS } from '@/lib/bowls/demo'

/*
 * The admin's preview, like the Bowl Pick'em's sample teams: the league
 * filled with sample players, to see how Home, Draft and Teams look before
 * the real thing. The players are last season's playoff players — every
 * QB, RB, WR and TE who shows up in those games' ESPN box scores, ranked by
 * Sleeper for that season — and their stats and points are the real ones.
 *
 * Built fresh for each request from that sample (cached a few hours) and
 * never saved: the real league isn't touched, and only the admin sees it.
 * The members are the league's real ones, plus made-up managers up to five.
 * Everyone's roster is drafted for them, the same every time (a fixed
 * seed), and the admin can try the rest of the draft: from round 4 on their
 * picks are theirs (`mine`, kept on their phone), everyone else's follow.
 *
 * Three moments:
 *   draft    — the draft under way, the admin on the clock
 *   playoffs — the Wild Card and Divisional rounds played, one conference
 *              game live, the other and the Super Bowl still to come
 *   final    — every game played, the final standings
 */

export interface Sample { season: number; games: GameRow[]; stats: StatRow[]; pool: PoolRow[] }

const SKILL: Record<string, Pos> = { QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE' }

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A box-score player's position: Sleeper's, else from his stats. */
function positionOf(p: any, line: StatLine): Pos | null {
  if (p) return SKILL[String(p.position)] ?? (Array.isArray(p.fantasy_positions) ? p.fantasy_positions.map((x: string) => SKILL[x]).find(Boolean) : undefined) ?? null
  if (line.pass_yd > 0 && line.pass_yd >= line.rec_yd) return 'QB'
  return line.rush_yd > line.rec_yd ? 'RB' : 'WR'
}

/** Last season's playoffs, read from ESPN (games and box scores) and Sleeper (ranks). */
export async function buildSample(season: number, espn: Fetcher, sleeper: Fetcher): Promise<Sample> {
  const games = (await fetchPlayoffGames(season, espn)).filter(g => g.status === 'final' && g.away && g.home)
  if (!games.length) throw new Error(`ESPN has no ${season} playoff games to borrow players from.`)
  const [summaries, sl] = await Promise.all([
    Promise.all(games.map(g => fetchSummary(g.event_id, espn))),
    fetchSleeper(season, sleeper),
  ])
  // Sleeper's player for each box-score one: by ESPN id, else by name (on his
  // team if more than one has it — Sleeper's team is today's, so not always).
  const byEspn = new Map<string, any>()
  const byName = new Map<string, any[]>()
  for (const p of Object.values(sl.players) as any[]) {
    if (!p?.full_name) continue
    if (p.espn_id) byEspn.set(String(p.espn_id), p)
    const k = normName(String(p.full_name))
    byName.set(k, [...(byName.get(k) ?? []), p])
  }
  const sleeperFor = (id: string, name: string, team: string) => {
    const all = byName.get(normName(name)) ?? []
    const named = all.filter(p => SKILL[String(p.position)] || (Array.isArray(p.fantasy_positions) && p.fantasy_positions.some((x: string) => SKILL[x])))
    const onTeam = named.filter(p => p.team === (team === 'WSH' ? 'WAS' : team))
    // Only a lineman (say) by that name: him, so he's left out.
    return byEspn.get(id) ?? (named.length === 1 ? named[0] : onTeam.length === 1 ? onTeam[0] : !named.length ? all[0] : undefined)
  }

  const pool = new Map<string, PoolRow>()
  const stats: StatRow[] = []
  games.forEach((g, i) => {
    for (const l of parseBoxScore(summaries[i])) {
      const line = Object.fromEntries(Object.keys(EMPTY_LINE).map(k => [k, l[k as keyof StatLine]])) as unknown as StatLine
      if (!pool.has(l.espn_id)) {
        const p = sleeperFor(l.espn_id, l.name, l.team)
        const position = positionOf(p, line)
        if (!position) continue
        const s = p ? sl.stats[String(p.player_id)] ?? {} : {}
        const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
        pool.set(l.espn_id, {
          espn_id: l.espn_id, name: l.name, position, team: l.team, jersey: null,
          headshot: `https://a.espncdn.com/i/headshots/nfl/players/full/${l.espn_id}.png`,
          rank: num(s.rank_ppr), pos_rank: num(s.pos_rank_ppr), season_pts: num(s.pts_ppr), games: num(s.gp),
          injury: p?.injury_status ? String(p.injury_status) : null,
        })
      }
      stats.push({ event_id: g.event_id, espn_id: l.espn_id, team: l.team, ...line, points: pointsFor(line) })
    }
  })
  const rows = Array.from(pool.values())
  return {
    season,
    games: games.map(g => ({ event_id: g.event_id, round: g.round, away: g.away, home: g.home, kickoff: g.kickoff, status: g.status, detail: g.detail, away_score: g.away_score, home_score: g.home_score, winner: g.winner })),
    stats: stats.filter(s => pool.has(s.espn_id)),
    pool: rows,
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// Kept a few hours: last season's playoffs don't change, and it takes a few seconds to read.
const KEEP_MS = 6 * 3600_000
let cached: { season: number; at: number; sample: Promise<Sample> } | null = null

export function loadSample(season: number, espn: Fetcher, sleeper: Fetcher, now = Date.now()): Promise<Sample> {
  if (cached && cached.season === season && now - cached.at < KEEP_MS) return cached.sample
  const sample = buildSample(season, espn, sleeper)
  const mine = { season, at: now, sample }
  cached = mine
  sample.catch(() => { if (cached === mine) cached = null })
  return sample
}

/** A small seeded random number generator (mulberry32): the same draft every time. */
function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The league's members in their draft order, plus made-up managers up to five. */
export function previewManagers(members: Member[]): Member[] {
  const real = members.slice().sort((a, b) => (a.draft_slot ?? 99) - (b.draft_slot ?? 99) || a.name.localeCompare(b.name))
  const fakes = DEMO_PLAYERS.filter(n => !real.some(m => m.name === n)).slice(0, Math.max(0, 5 - real.length))
    .map((name, i): Member => ({ player_id: `sample-${i + 1}`, name, avatar_url: null, email: null, draft_slot: null, team_name: null }))
  return [...real, ...fakes].map((m, i) => ({ ...m, draft_slot: i + 1 }))
}

/** The admin's own picks start here; before it, theirs are made for them too. */
export const MY_PICKS_FROM_ROUND = 4

const byRank = (a: PoolRow, b: PoolRow) => (a.rank ?? 9999) - (b.rank ?? 9999) || (b.season_pts ?? 0) - (a.season_pts ?? 0) || a.name.localeCompare(b.name)

/**
 * The sample draft. Everyone takes about the best player left by rank
 * (now and then the next one or two), within the rules. From round 4 the
 * admin's turns take their own picks (`mine`, in order) — and with
 * `waitForMe`, the draft stops at the admin's turn once those run out.
 * `used` is how many of `mine` went in (a pick that's no longer possible
 * ends them).
 */
export function previewDraft(pool: PoolRow[], order: Member[], me: string, mine: string[], waitForMe: boolean): { picks: PickRow[]; used: string[] } {
  const rnd = seeded(20270110)
  const n = order.length
  const ranked = pool.slice().sort(byRank)
  const byId = new Map(pool.map(p => [p.espn_id, p]))
  const taken = new Set<string>()
  const rosters = new Map<string, PoolRow[]>(order.map(m => [m.player_id, []]))
  const picks: PickRow[] = []
  const used: string[] = []
  let left = mine.length > 0
  const start = Date.UTC(2026, 0, 6, 1, 0)
  for (let pickNo = 1; pickNo <= totalPicks(n); pickNo++) {
    const m = order.find(o => o.draft_slot === slotForPick(pickNo, n))
    if (!m) break
    const roster = rosters.get(m.player_id)!
    const legal = (p: PoolRow) => !taken.has(p.espn_id) && !whyNot(roster, p)
    let choice: PoolRow | undefined
    if (m.player_id === me && roundOfPick(pickNo, n) >= MY_PICKS_FROM_ROUND) {
      const want = left ? byId.get(mine[used.length]) : undefined
      if (want && legal(want)) {
        choice = want
        used.push(want.espn_id)
        if (used.length >= mine.length) left = false
      } else {
        left = false
        if (waitForMe) break
      }
    }
    if (!choice) {
      const options = ranked.filter(legal)
      if (!options.length) break
      const r = rnd()
      choice = options[Math.min(r < 0.6 ? 0 : r < 0.85 ? 1 : 2, options.length - 1)]
    }
    taken.add(choice.espn_id)
    roster.push(choice)
    picks.push({ pick_no: pickNo, member_id: m.player_id, espn_id: choice.espn_id, picked_by: null, picked_at: new Date(start + pickNo * 95_000).toISOString() })
  }
  return { picks, used }
}

/** A live game's line so far: about half of what he ended with. */
function partial(s: StatRow, f: number): StatRow {
  const line = Object.fromEntries(Object.keys(EMPTY_LINE).map(k => [k, Math.floor(Number(s[k as keyof StatLine]) * f)])) as unknown as StatLine
  return { ...s, ...line, points: pointsFor(line) }
}

/** The games and stats at this moment of the sample playoffs. */
export function stageGames(sample: Sample, stage: PreviewStage): { games: GameRow[]; stats: StatRow[] } {
  if (stage === 'draft') return { games: [], stats: [] }
  if (stage === 'final') return { games: sample.games, stats: sample.stats }
  const LIVE = 0.55
  const conf = sample.games.filter(g => g.round === 'conference').sort((a, b) => (a.kickoff ?? '').localeCompare(b.kickoff ?? ''))
  const live = conf[0]?.event_id
  const games = sample.games.map((g): GameRow => {
    if (g.round === 'wildcard' || g.round === 'divisional') return g
    if (g.event_id === live) {
      return { ...g, status: 'in_progress', detail: '3rd - 6:42', winner: null, away_score: Math.floor((g.away_score ?? 0) * LIVE), home_score: Math.floor((g.home_score ?? 0) * LIVE) }
    }
    const tbd = g.round === 'superbowl'
    return { ...g, status: 'scheduled', detail: null, winner: null, away_score: null, home_score: null, away: tbd ? null : g.away, home: tbd ? null : g.home }
  })
  const done = new Set(games.filter(g => g.status === 'final').map(g => g.event_id))
  const stats = sample.stats.flatMap(s => (done.has(s.event_id) ? [s] : s.event_id === live ? [partial(s, LIVE)] : []))
  return { games, stats }
}

/** One made-up stat correction on a drafted player, to show how they look. */
function sampleCorrection(sample: Sample, picks: PickRow[], stats: StatRow[], games: GameRow[]) {
  const drafted = new Set(picks.map(p => p.espn_id))
  const final = new Map(games.filter(g => g.status === 'final').map(g => [g.event_id, g]))
  const s = stats
    .filter(x => drafted.has(x.espn_id) && final.has(x.event_id) && x.rec_yd >= 25)
    .sort((a, b) => ROUND_ORDER.indexOf(final.get(b.event_id)!.round) - ROUND_ORDER.indexOf(final.get(a.event_id)!.round) || a.espn_id.localeCompare(b.espn_id))[0]
  if (!s) return []
  const before = { ...s, rec_yd: s.rec_yd - 10 }
  const p = sample.pool.find(x => x.espn_id === s.espn_id)
  const kick = Date.parse(final.get(s.event_id)!.kickoff ?? '') || Date.now()
  return [{
    event_id: s.event_id, espn_id: s.espn_id, before_points: pointsFor(before), after_points: s.points,
    what: `rec yds ${before.rec_yd}→${s.rec_yd}`, found_at: new Date(kick + 40 * 3600_000).toISOString(),
    player: p?.name ?? null, team: p?.team ?? null,
  }]
}

/** The league as /api/fantasy/league sends it — filled with the sample. */
export function previewLeague(sample: Sample, members: Member[], me: string, stage: PreviewStage, mine: string[], now = new Date()) {
  const order = previewManagers(members)
  const { picks, used } = previewDraft(sample.pool, order, me, mine, stage === 'draft')
  const { games, stats } = stageGames(sample, stage)
  const pool = new Map(sample.pool.map(p => [p.espn_id, p]))
  const status = stage === 'draft' ? 'drafting' : stage === 'playoffs' ? 'drafted' : 'complete'
  const clock = status === 'drafting' ? onClock(order, picks) : null
  return {
    season: sample.season,
    status,
    me,
    isAdmin: true,
    preview: { stage, from: sample.season, mine: used },
    members: order.map(m => ({ player_id: m.player_id, name: m.name, avatar_url: m.avatar_url, draft_slot: m.draft_slot })),
    totalPicks: totalPicks(order.length),
    picks: picks.map(p => ({ pick_no: p.pick_no, member_id: p.member_id, picked_at: p.picked_at, player: pool.get(p.espn_id) ?? null })),
    onClock: clock ? { pick_no: clock.pickNo, round: clock.round, member_id: clock.member.player_id } : null,
    teams: buildTeams(order, picks, pool, stats, games),
    games: games.slice().sort((a, b) => (a.kickoff ?? '').localeCompare(b.kickoff ?? '')),
    corrections: stage === 'draft' ? [] : sampleCorrection(sample, picks, stats, games),
    syncedAt: now.toISOString(),
  }
}

/** The sample pool as /api/fantasy/players sends it, with who drafted whom. */
export function previewPlayers(sample: Sample, members: Member[], me: string, stage: PreviewStage, mine: string[]) {
  const { picks } = previewDraft(sample.pool, previewManagers(members), me, mine, stage === 'draft')
  const taken = new Map(picks.map(p => [p.espn_id, { member_id: p.member_id, pick_no: p.pick_no }]))
  return {
    players: sample.pool.slice().sort(byRank).map(p => ({ ...p, drafted: taken.get(p.espn_id) ?? null })),
    teams: Array.from(new Set(sample.pool.map(p => p.team))).sort(),
  }
}

/** `?mine=` from the admin's phone: ESPN ids, in the order they picked them. */
export function previewMine(v: unknown): string[] {
  return String(Array.isArray(v) ? v[0] : v ?? '').split(',').map(s => s.trim()).filter(s => /^\d{1,12}$/.test(s)).slice(0, 8)
}
