import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { onSheet, type BowlGame, type Phase, type SectionKey } from '@/lib/bowls/sheet'
import type { PickMap } from '@/lib/bowls/bracket'
import { isDecided, type Standing } from '@/lib/bowls/scoring'
import { countdown, lockText } from '@/lib/bowls/format'
import { useToast } from '@/components/Toast'
import { BowlAvatar } from '@/components/bowls/BowlHeader'
import { useOnReturn } from '@/lib/bowls/useOnReturn'

/* Shared by All Picks and Standings: the data, and a few small pieces. */

export interface BoardPlayer { id: string; name: string; avatar_url: string | null }
export interface Board {
  season: number
  status: 'setup' | 'open' | 'locked' | 'complete'
  lockAt: string | null
  pulledAt: string | null
  hidden: boolean
  /** The admin's made-up board while sample teams are on (see lib/bowls/demo). */
  demo?: boolean
  games?: BowlGame[]
  /** Bowls that came off the pick'em once people had picked them — they count for nobody. */
  canceled?: BowlGame[]
  players?: BoardPlayer[]
  picks?: Record<string, PickMap>
  best5?: Record<string, string[]>
  titleTotals?: Record<string, number | null>
  standings?: Standing[]
  decided?: number
  total?: number
  titleActual?: number | null
}

export function useBoard() {
  const { account, token } = useBowlAuth()
  const [board, setBoard] = useState<Board | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/bowls/board', { headers: { Authorization: `Bearer ${await token()}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not load the picks')
      setBoard(json)
      setError('')
    } catch (err) {
      // A refresh that fails (say, no signal on coming back) keeps what's showing.
      if (!hasBoard.current) setError(err instanceof Error ? err.message : 'Could not load the picks')
    }
  }, [token])
  const hasBoard = useRef(false)
  hasBoard.current = !!board
  useEffect(() => { if (account) load() }, [account, load])
  // Back in the app: fresh standings and picks.
  useOnReturn(load, !!account)
  return { board, error, reload: load }
}

/** On the made-up board: what it is, and that no one else sees it. */
export function DemoNote() {
  return (
    <div className="rounded-2xl px-4 py-3 bg-sky-500/10 border border-sky-500/20 text-sm text-sky-100">
      <strong>Preview with made-up players and results.</strong> Only you see this — it uses the sample teams to show
      how this page looks mid-season. Nothing here is real or saved, and it goes away when the sample teams come off.
    </div>
  )
}

/** A player's points in one phase as the tabs group them (the Playoff takes in the semifinals and title game). */
export function sectionPoints(s: Standing, key: SectionKey): number {
  return key === 'playoff' ? s.byPhase.playoff + s.byPhase.semi + s.byPhase.title : s.byPhase[key]
}

/**
 * How many picks in a row someone has got right, counting back from the most
 * recent game with a result. A wrong pick — or none — ends it.
 */
export function winStreak(games: BowlGame[], picks: PickMap | undefined): number {
  const done = games.filter(g => onSheet(g) && isDecided(g) && g.kickoff_time)
    .sort((a, b) => b.kickoff_time!.localeCompare(a.kickoff_time!) || b.id.localeCompare(a.id))
  let n = 0
  for (const g of done) {
    if (picks?.[g.id] && picks[g.id] === g.winner_team_id) n++
    else break
  }
  return n
}

/** 🔥5 — four or more right in a row. */
export function StreakBadge({ n }: { n: number }) {
  if (n < 4) return null
  return (
    <span className="shrink-0 text-[10px] font-bold text-orange-400 bg-orange-500/10 px-1.5 py-0.5 rounded-full leading-none tabular-nums" title={`${n} right in a row`}>
      🔥{n}
    </span>
  )
}

export const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
/** The name to show for someone. The APIs already send first names (lib/bowls/names); "Mike B." (two Mikes) stays as is. */
export const firstName = (name: string) => (/^\S+ \S\.$/.test(name.trim()) ? name.trim() : name.trim().split(/\s+/)[0])

/** "After 23 of 48 games · results as of Dec 20, 9:41 PM" */
export function ResultsLine({ board }: { board: Board }) {
  const when = board.pulledAt
    ? new Date(board.pulledAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null
  return (
    <p className="text-xs text-zinc-500">
      {board.decided ? `After ${board.decided} of ${board.total} games` : `${board.total} games · none final yet`}
      {when && ` · results as of ${when}`}
    </p>
  )
}

/** For the bowl admin: bring in the latest scores now. (The results job also does it every 10 minutes while games are on.) */
export function UpdateResults({ onDone }: { onDone: () => void }) {
  const { isAdmin, token } = useBowlAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!isAdmin) return null
  const pull = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/bowls/admin/sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ action: 'pull' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not reach ESPN')
      const finals = json.result?.finals?.length ?? 0
      toast.show(finals ? `${finals} new ${finals === 1 ? 'final' : 'finals'} from ESPN` : 'Up to date with ESPN', 'success')
      onDone()
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not reach ESPN', 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button onClick={pull} disabled={busy}
      className="press shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 hover:brightness-110 disabled:opacity-50 transition">
      <span aria-hidden="true">↻</span>{busy ? 'Updating…' : 'Update results'}
    </button>
  )
}

/** Before the first kickoff: nobody sees anyone's picks. */
export function HiddenUntilLock({ board, what }: { board: Board; what: string }) {
  const left = board.lockAt ? countdown(board.lockAt) : null
  return (
    <div className="relative overflow-hidden rounded-2xl border border-yellow-600/25 bg-gradient-to-br from-zinc-800/80 via-zinc-900 to-zinc-950 p-6 text-center">
      <img src="/logos/cfp-trophy.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-6 -bottom-8 h-44 w-auto opacity-[0.10]" />
      <p className="text-3xl mb-2" aria-hidden="true">🔒</p>
      <p className="relative text-white font-semibold">{what} show up at the first kickoff</p>
      <p className="relative text-sm text-zinc-400 mt-2">
        {board.status === 'setup'
          ? 'Picks open once the College Football Playoff field is set.'
          : <>Until then nobody can see anyone else&apos;s picks. They lock {board.lockAt ? <strong className="text-zinc-200">{lockText(board.lockAt)}</strong> : 'at the first kickoff'}{left ? ` — ${left} from now` : ''}.</>}
      </p>
      <Link href="/bowls/picks" className="relative press inline-block mt-4 px-5 py-2.5 rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 text-sm font-bold hover:brightness-110 transition">
        Go to My Picks
      </Link>
    </div>
  )
}

/** A player in a pick list: photo, first name, ★ for a Best 5 pick. */
export function PlayerChip({ player, star, me }: { player: BoardPlayer; star?: boolean; me?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 pl-0.5 pr-2 py-0.5 rounded-full text-[11px] font-medium border ${me ? 'bg-yellow-500/10 border-yellow-500/40 text-yellow-200' : 'bg-white/[0.04] border-white/[0.06] text-zinc-300'}`}>
      <BowlAvatar name={player.name} url={player.avatar_url} size={18} />
      {firstName(player.name)}
      {star && <span className="text-yellow-400" title="Best 5">★</span>}
    </span>
  )
}

export const PHASE_FILTERS: { key: 'all' | Phase; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'little', label: 'Little Ones' },
  { key: 'between', label: 'In Betweeners' },
  { key: 'big', label: 'Big Ones' },
  { key: 'playoff', label: 'Playoff' },
  { key: 'semi', label: 'Semis' },
  { key: 'title', label: 'Champion' },
]

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="flex p-0.5 rounded-full bg-white/[0.05] border border-white/[0.08]">
      {options.map(o => (
        <button key={o.key} role="tab" aria-selected={value === o.key} onClick={() => onChange(o.key)}
          className={`flex-1 px-3 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition ${value === o.key ? 'bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950' : 'text-zinc-400 hover:text-white'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Chips<T extends string>({ value, options, onChange, label }: {
  value: T; options: { key: T; label: string; count?: number }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
      {options.map(o => (
        <button key={o.key} aria-pressed={value === o.key} onClick={() => onChange(o.key)}
          className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border transition ${value === o.key ? 'bg-white/[0.12] border-white/[0.2] text-white' : 'border-white/[0.06] text-zinc-400 hover:text-zinc-200'}`}>
          {o.label}{o.count !== undefined && <span className="text-zinc-500 ml-1">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}
