import { ROUND_ORDER, assignSlots, round2, SLOTS, type Pos, type Round, type Slot, type StatLine } from '@/lib/fantasy/rules'
import type { Member } from '@/lib/fantasy/server'
import type { PickRow } from '@/lib/fantasy/draft'

/*
 * The standings: each member's eight players in their roster slots, with
 * the points each has scored — game by game and round by round — and who's
 * still alive (his team hasn't been knocked out).
 */

export interface PoolRow {
  espn_id: string
  name: string
  position: Pos
  team: string
  jersey: string | null
  headshot: string | null
  rank: number | null
  pos_rank: number | null
  season_pts: number | null
  games: number | null
  injury: string | null
}

export interface GameRow {
  event_id: string
  round: Round
  away: string | null
  home: string | null
  kickoff: string | null
  status: string
  detail: string | null
  away_score: number | null
  home_score: number | null
  winner: string | null
}

export interface StatRow extends StatLine { event_id: string; espn_id: string; team?: string | null; points: number }

export interface PlayerGame { event_id: string; round: Round; opponent: string | null; home: boolean; status: string; detail: string | null; points: number; line: StatLine | null }

export interface TeamPlayer extends PoolRow {
  slot: Slot
  pick_no: number
  points: number
  byRound: Partial<Record<Round, number>>
  /** His team's playoff games so far, with his points in each. */
  playoffGames: PlayerGame[]
  /** His team is still in the playoffs. */
  alive: boolean
  /** His team is playing right now. */
  live: boolean
}

export interface FantasyTeam {
  member_id: string
  name: string
  avatar_url: string | null
  draft_slot: number | null
  rank: number
  tied: boolean
  total: number
  byRound: Partial<Record<Round, number>>
  alive: number
  live: number
  slots: (TeamPlayer | null)[]
}

/** NFL teams knocked out: the loser of every finished playoff game. */
export function eliminatedTeams(games: GameRow[]): Set<string> {
  const out = new Set<string>()
  for (const g of games) {
    if (g.status !== 'final' || !g.winner) continue
    for (const t of [g.away, g.home]) if (t && t !== g.winner) out.add(t)
  }
  return out
}

export function buildTeams(members: Member[], picks: PickRow[], pool: Map<string, PoolRow>, stats: StatRow[], games: GameRow[]): FantasyTeam[] {
  const out = eliminatedTeams(games)
  const gameById = new Map(games.map(g => [g.event_id, g]))
  const liveTeams = new Set(games.filter(g => g.status === 'in_progress').flatMap(g => [g.away, g.home]).filter(Boolean) as string[])
  const statsBy = new Map<string, StatRow[]>()
  for (const s of stats) statsBy.set(s.espn_id, [...(statsBy.get(s.espn_id) ?? []), s])

  const player = (p: PoolRow, pick: PickRow): Omit<TeamPlayer, 'slot'> => {
    // Every playoff game his team has played or is playing, whether or not he
    // has a line — and any game he has a line in, whatever team he was on.
    const mine = new Map((statsBy.get(p.espn_id) ?? []).map(s => [s.event_id, s]))
    const evs = new Map<string, { g: GameRow; team: string }>()
    for (const g of games) if ((g.away === p.team || g.home === p.team) && (g.status === 'final' || g.status === 'in_progress')) evs.set(g.event_id, { g, team: p.team })
    for (const s of Array.from(mine.values())) { const g = gameById.get(s.event_id); if (g && !evs.has(s.event_id)) evs.set(s.event_id, { g, team: s.team || p.team }) }
    const pg: PlayerGame[] = Array.from(evs.values())
      .sort((a, b) => ROUND_ORDER.indexOf(a.g.round) - ROUND_ORDER.indexOf(b.g.round) || (a.g.kickoff ?? '').localeCompare(b.g.kickoff ?? ''))
      .map(({ g, team }) => {
        const s = mine.get(g.event_id)
        return {
          event_id: g.event_id, round: g.round, opponent: g.home === team ? g.away : g.home, home: g.home === team,
          status: g.status, detail: g.detail, points: s ? Number(s.points) : 0,
          line: s ? { pass_yd: s.pass_yd, pass_td: s.pass_td, pass_int: s.pass_int, rush_yd: s.rush_yd, rush_td: s.rush_td, rec: s.rec, rec_yd: s.rec_yd, rec_td: s.rec_td, fum_lost: s.fum_lost, two_pt: s.two_pt } : null,
        }
      })
    // A line from a game we don't have (shouldn't happen) still counts.
    for (const s of Array.from(mine.values())) if (!gameById.has(s.event_id)) pg.push({ event_id: s.event_id, round: 'wildcard', opponent: null, home: false, status: 'final', detail: null, points: Number(s.points), line: null })
    const byRound: Partial<Record<Round, number>> = {}
    for (const g of pg) byRound[g.round] = round2((byRound[g.round] ?? 0) + g.points)
    return { ...p, pick_no: pick.pick_no, points: round2(pg.reduce((n, g) => n + g.points, 0)), byRound, playoffGames: pg, alive: !out.has(p.team), live: liveTeams.has(p.team) }
  }

  const teams = members.map(m => {
    const mine = picks.filter(k => k.member_id === m.player_id).sort((a, b) => a.pick_no - b.pick_no)
    const players = mine.map(k => { const p = pool.get(k.espn_id); return p ? player(p, k) : null }).filter((x): x is Omit<TeamPlayer, 'slot'> => !!x)
    const placed = assignSlots(players)
    const slots = placed.map((p, i) => (p ? { ...p, slot: SLOTS[i] } as TeamPlayer : null))
    const byRound: Partial<Record<Round, number>> = {}
    for (const p of players) for (const r of ROUND_ORDER) if (p.byRound[r] !== undefined) byRound[r] = round2((byRound[r] ?? 0) + p.byRound[r]!)
    return {
      member_id: m.player_id, name: m.name, avatar_url: m.avatar_url, draft_slot: m.draft_slot, rank: 0, tied: false,
      total: round2(players.reduce((n, p) => n + p.points, 0)), byRound,
      alive: players.filter(p => p.alive).length, live: players.filter(p => p.live).length, slots,
    }
  })
  teams.sort((a, b) => b.total - a.total || b.alive - a.alive || a.name.localeCompare(b.name))
  for (const t of teams) {
    t.rank = teams.findIndex(o => o.total === t.total) + 1
    t.tied = teams.filter(o => o.total === t.total).length > 1
  }
  return teams
}
