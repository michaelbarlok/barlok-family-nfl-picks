import type { Pos, Round, Slot, StatLine } from '@/lib/fantasy/rules'
import type { PreviewStage } from '@/lib/fantasy/constants'

/* What /api/fantasy/league and /api/fantasy/players send. */

export interface FPlayer {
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

export interface FMember { player_id: string; name: string; avatar_url: string | null; draft_slot: number | null }

export interface FPick { pick_no: number; member_id: string; picked_at: string; player: FPlayer | null }

export interface FGame {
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

export interface FPlayerGame { event_id: string; round: Round; opponent: string | null; home: boolean; status: string; detail: string | null; points: number; line: StatLine | null }

export interface FTeamPlayer extends FPlayer {
  slot: Slot
  pick_no: number
  points: number
  byRound: Partial<Record<Round, number>>
  playoffGames: FPlayerGame[]
  alive: boolean
  live: boolean
}

export interface FTeam {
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
  slots: (FTeamPlayer | null)[]
}

export interface FCorrection { event_id: string; espn_id: string; before_points: number; after_points: number; what: string | null; found_at: string; player: string | null; team: string | null }

export interface League {
  season: number
  status: 'setup' | 'drafting' | 'drafted' | 'complete'
  me: string
  isAdmin: boolean
  members: FMember[]
  totalPicks: number
  picks: FPick[]
  onClock: { pick_no: number; round: number; member_id: string } | null
  teams: FTeam[]
  games: FGame[]
  corrections: FCorrection[]
  syncedAt: string | null
  /** The admin's preview: sample players from the `from` season's playoffs, nothing real. */
  preview?: { stage: PreviewStage; from: number; mine: string[] }
}

export interface PoolPlayer extends FPlayer { drafted: { member_id: string; pick_no: number } | null }
