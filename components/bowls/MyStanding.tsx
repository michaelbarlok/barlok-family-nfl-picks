import Link from 'next/link'
import type { BowlLive } from '@/lib/bowls/live'
import { isDecided, TIEBREAK_LABEL } from '@/lib/bowls/scoring'
import { lockText } from '@/lib/bowls/format'
import { TeamLogo } from '@/components/bowls/ui'
import { firstName, pts, type Board } from '@/components/bowls/board'
import { todaysGames } from '@/components/bowls/TodaysGames'

const ordinal = (n: number) => {
  const v = n % 100
  return n + (v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
}

/**
 * The top of the Bowl home once picks lock: how you're doing — your place,
 * your points, how far off the lead you are — and your picks in today's games
 * (or the next ones), each marked won or lost as it finishes.
 */
export function MyStanding({ board, me, label, live, lockAt }: {
  board: Board; me: string; label: string; live: Map<string, BowlLive>; lockAt?: string | null
}) {
  const all = board.standings ?? []
  const s = all.find(x => x.id === me)
  if (!s) return null
  const started = (board.decided ?? 0) > 0
  const over = started && board.decided === board.total
  const top = all[0]
  const next = all.find(x => x.id !== me)
  const points = (n: number) => `${pts(n)} ${n === 1 ? 'point' : 'points'}`

  // Against the leader — or, in front, against whoever's next.
  const other = s.rank === 1 ? next : top
  const gap = other ? Math.abs(s.points - other.points) : 0
  const where = !started || !other ? 'No results yet — everyone starts level.'
    : s.rank === 1
      ? gap ? `${points(gap)} ahead of ${firstName(other.name)}`
        : s.tied ? `Level with ${firstName(other.name)}`
          : `Level with ${firstName(other.name)} on points${s.aheadOn ? `, ahead on ${TIEBREAK_LABEL[s.aheadOn]}` : ''}`
      : gap ? `${points(gap)} behind ${firstName(other.name)}` : `Level with ${firstName(other.name)} on points, behind on the tiebreaker`

  const day = todaysGames(board, live)
  const teams = new Map((board.games ?? []).flatMap(g => [g.away, g.home]).filter(t => !!t).map(t => [t!.id, t!]))
  const mine = (day?.games ?? []).map(g => ({ g, team: teams.get(board.picks?.[me]?.[g.id] ?? '') })).filter(x => !!x.team)

  return (
    <section aria-label="How you're doing" data-my-standing
      className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-zinc-800/90 via-zinc-900 to-zinc-950 border border-yellow-600/25 p-4 shadow-lg shadow-black/40">
      <img src="/logos/cfp-trophy.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-4 -bottom-6 h-40 w-auto opacity-[0.08]" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-yellow-500 text-xs font-semibold uppercase tracking-wider">{over ? `${label} final` : `${label} season`}</p>
          <h1 className="text-2xl font-bold text-white mt-0.5">{started ? `${s.tied ? 'Tied for ' : ''}${ordinal(s.rank)} place` : `You're in, ${firstName(s.name)}!`}</h1>
          <p className="text-sm text-zinc-300 mt-0.5">{where}</p>
        </div>
        {started && (
          <div className="shrink-0 text-right">
            <p className="text-3xl font-extrabold text-yellow-400 tabular-nums leading-none">{pts(s.points)}</p>
            <p className="text-[11px] text-zinc-500 tabular-nums mt-1.5">{s.wins}–{s.losses} · max {pts(s.maxPoints)}</p>
          </div>
        )}
      </div>
      {s.out && <p className="relative mt-2 text-xs text-zinc-400"><span className="font-semibold text-red-400/90">Eliminated</span> · {s.out.text}</p>}

      {mine.length > 0 && (
        <div className="relative mt-3">
          <p className="text-[11px] font-medium text-zinc-500">{day!.title === "Today's games" ? 'Your picks today' : 'Your next picks'}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {mine.map(({ g, team }) => {
              const won = isDecided(g) ? g.winner_team_id === team!.id : null
              return (
                <span key={g.id} title={g.name} className={`inline-flex items-center gap-1.5 pl-1 pr-2 h-6 rounded-full border text-xs font-semibold ${won === null ? 'border-white/[0.10] bg-white/[0.05] text-white' : won ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300 line-through'}`}>
                  <TeamLogo team={team!} size={16} />{team!.abbr ?? team!.name}
                  {board.best5?.[me]?.includes(g.id) && <span className="text-yellow-400" title="Best 5">★</span>}
                </span>
              )
            })}
          </div>
        </div>
      )}

      <div className="relative mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-3">
        <span className="text-[11px] text-zinc-500 truncate">{lockAt ? `Picks locked ${lockText(lockAt)}` : 'Picks are locked'}</span>
        <Link href={`/bowls/all-picks?view=player&player=${me}`} className="shrink-0 text-xs font-semibold text-yellow-500 hover:text-yellow-400">Your picks →</Link>
      </div>
    </section>
  )
}
