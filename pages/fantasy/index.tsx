import Link from 'next/link'
import { useState } from 'react'
import FantasyHeader, { Loading } from '@/components/fantasy/FantasyHeader'
import { useLeague } from '@/components/fantasy/useLeague'
import { MemberAvatar, NflLogo, NotFound, firstName } from '@/components/fantasy/ui'
import { ROUND_LABEL, ROUND_ORDER, ROUND_SHORT, ptsText } from '@/lib/fantasy/rules'
import type { FGame, League } from '@/components/fantasy/types'

/**
 * Playoff Fantasy's home: where the league stands. Before the draft, who's
 * in and the order; during it, who's on the clock; after it, the standings,
 * the playoff games and any stat corrections.
 */
export default function FantasyHome() {
  const { league, state, error } = useLeague()
  if (state === 'notfound') return <NotFound />
  if (!league) return state === 'error' ? <div className="min-h-screen bg-zinc-950 p-6 text-sm text-red-400">{error}</div> : <Loading />

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <FantasyHeader league={league} title="Home" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        {league.status === 'setup' && <BeforeDraft league={league} />}
        {league.status === 'drafting' && <DraftOn league={league} />}
        {(league.status === 'drafted' || league.status === 'complete') && <Standings league={league} />}
        {league.games.length > 0 && <Games games={league.games} />}
        {league.corrections.length > 0 && <Corrections league={league} />}
        <Rules />
      </main>
    </div>
  )
}

function BeforeDraft({ league }: { league: League }) {
  const ordered = league.members.slice().sort((a, b) => (a.draft_slot ?? 99) - (b.draft_slot ?? 99))
  return (
    <section className="relative overflow-hidden rounded-2xl border border-fantasy-500/25 bg-gradient-to-br from-fantasy-950/60 via-zinc-900 to-zinc-950 p-5">
      <p className="text-fantasy-300 text-xs font-semibold uppercase tracking-wider">Before the draft</p>
      <h1 className="text-2xl font-bold text-white mt-0.5">You&apos;re in.</h1>
      <p className="text-sm text-zinc-300 mt-2">
        Five managers draft offensive players from the NFL playoff teams — one player per team. Points pile up through the Super Bowl.
      </p>
      <ol className="mt-4 space-y-1.5">
        {ordered.map(m => (
          <li key={m.player_id} className="flex items-center gap-2.5">
            <span className="w-5 text-right text-xs font-bold text-fantasy-300 tabular-nums">{m.draft_slot ?? '·'}</span>
            <MemberAvatar name={m.name} url={m.avatar_url} size={26} />
            <span className={`text-sm ${m.player_id === league.me ? 'text-fantasy-100 font-semibold' : 'text-zinc-200'}`}>{m.name}</span>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-zinc-500 mt-3">{ordered.every(m => m.draft_slot) ? 'Draft order set. It snakes: the order flips every round.' : 'The draft order is still to be set.'}</p>
    </section>
  )
}

function DraftOn({ league }: { league: League }) {
  const mine = league.onClock?.member_id === league.me
  const who = league.members.find(m => m.player_id === league.onClock?.member_id)
  return (
    <section className="relative overflow-hidden rounded-2xl border border-fantasy-500/25 bg-gradient-to-br from-fantasy-950/60 via-zinc-900 to-zinc-950 p-5">
      <p className="text-fantasy-300 text-xs font-semibold uppercase tracking-wider">The draft is on</p>
      <h1 className="text-2xl font-bold text-white mt-0.5">{mine ? "You're on the clock!" : `${who ? firstName(who.name) : 'Someone'} is picking`}</h1>
      <p className="text-sm text-zinc-300 mt-2">Round {league.onClock?.round} · pick {league.onClock?.pick_no} of {league.totalPicks}.</p>
      <Link href="/fantasy/draft"
        className={`press inline-block mt-4 w-full sm:w-auto text-center px-6 py-3 rounded-xl font-bold text-sm transition ${mine ? 'bg-gradient-to-b from-fantasy-400 to-fantasy-600 text-zinc-950 motion-safe:animate-fantasy-nudge' : 'bg-gradient-to-b from-fantasy-400 to-fantasy-600 text-zinc-950 hover:brightness-110'}`}>
        {mine ? 'Make your pick' : 'Watch the draft board'}
      </Link>
    </section>
  )
}

function Standings({ league }: { league: League }) {
  const played = ROUND_ORDER.filter(r => league.teams.some(t => t.byRound[r] !== undefined))
  const live = league.games.some(g => g.status === 'in_progress')
  return (
    <section className="glass-card rounded-2xl p-4" aria-label="Standings">
      <div className="flex items-baseline justify-between gap-2">
        <h1 className="text-base font-bold text-white">{league.status === 'complete' ? 'Final standings' : 'Standings'}</h1>
        {live && <span className="flex items-center gap-1.5 text-[11px] font-semibold text-red-400"><span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />Live</span>}
      </div>
      <ol className="mt-3 space-y-2">
        {league.teams.map(t => (
          <li key={t.member_id}>
            <Link href={`/fantasy/teams#${t.member_id}`} data-team={t.member_id}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-white/[0.05] ${t.member_id === league.me ? 'bg-fantasy-500/[0.08] ring-1 ring-inset ring-fantasy-400/30' : 'bg-white/[0.02]'}`}>
              <span className={`w-6 text-center text-sm font-extrabold tabular-nums ${t.rank === 1 ? 'text-fantasy-400' : 'text-zinc-400'}`}>{t.tied ? 'T' : ''}{t.rank}</span>
              <MemberAvatar name={t.name} url={t.avatar_url} size={34} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-white truncate">{t.name}</span>
                <span className="block text-[11px] text-zinc-500 truncate">
                  {t.alive} of 8 still alive{t.live ? <span className="text-red-400"> · {t.live} playing now</span> : ''}
                </span>
                {played.length > 0 && (
                  <span className="block text-[10px] text-zinc-500 tabular-nums truncate mt-0.5">
                    {played.map(r => `${ROUND_SHORT[r]} ${ptsText(t.byRound[r] ?? 0)}`).join(' · ')}
                  </span>
                )}
              </span>
              <span className="text-xl font-extrabold text-white tabular-nums shrink-0">{ptsText(t.total)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

const gameTime = (iso: string | null) => iso ? new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'TBD'

function Games({ games }: { games: FGame[] }) {
  const [open, setOpen] = useState(false)
  const rounds = ROUND_ORDER.filter(r => games.some(g => g.round === r))
  return (
    <section className="glass-card rounded-2xl p-4" aria-label="Playoff games">
      <h2 className="text-sm font-bold text-white">Playoff games</h2>
      <div className="mt-2 space-y-3">
        {(open ? rounds : rounds.slice(-2)).map(r => (
          <div key={r}>
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1">{ROUND_LABEL[r]}</p>
            <ul className="space-y-1">
              {games.filter(g => g.round === r).map(g => {
                const on = g.status === 'in_progress', done = g.status === 'final'
                const side = (t: string | null, s: number | null) => (
                  <span className={`flex items-center gap-1.5 ${done && g.winner && g.winner !== t ? 'text-zinc-500' : 'text-white'}`}>
                    {t ? <NflLogo team={t} size={16} /> : null}<span className="font-semibold">{t ?? 'TBD'}</span>
                    {(on || done) && <span className="tabular-nums">{s}</span>}
                  </span>
                )
                return (
                  <li key={g.event_id} className="flex items-center gap-3 text-xs rounded-lg bg-white/[0.02] px-2.5 py-1.5">
                    {side(g.away, g.away_score)}<span className="text-zinc-600">@</span>{side(g.home, g.home_score)}
                    <span className={`ml-auto shrink-0 ${on ? 'text-red-400 font-semibold' : 'text-zinc-500'}`}>{on ? `● ${g.detail ?? 'Live'}` : done ? 'Final' : gameTime(g.kickoff)}</span>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
      {rounds.length > 2 && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-2 text-xs font-semibold text-fantasy-300 hover:text-fantasy-200">{open ? 'Show fewer' : 'Show every round'}</button>
      )}
    </section>
  )
}

function Corrections({ league }: { league: League }) {
  return (
    <section className="glass-card rounded-2xl p-4" aria-label="Stat corrections">
      <h2 className="text-sm font-bold text-white">Stat corrections</h2>
      <p className="text-[11px] text-zinc-500 mt-0.5">The NFL sometimes fixes a stat after a game. When it does, the points follow — here&apos;s what changed.</p>
      <ul className="mt-2 space-y-1.5">
        {league.corrections.map((c, i) => {
          const diff = c.after_points - c.before_points
          return (
            <li key={i} className="flex items-center gap-2 text-xs">
              <span className="text-zinc-200 font-semibold">{c.player ?? 'A player'}</span>
              {c.team && <span className="text-zinc-500">{c.team}</span>}
              <span className="text-zinc-500 truncate">{c.what}</span>
              <span className={`ml-auto shrink-0 font-bold tabular-nums ${diff >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{diff >= 0 ? '+' : ''}{ptsText(diff)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Rules() {
  const [open, setOpen] = useState(false)
  return (
    <section className="glass-card rounded-2xl p-4">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center justify-between text-left">
        <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">How it works</span>
        <span className="text-zinc-500 text-xs">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="mt-3 text-sm text-zinc-300 space-y-3">
          <p><strong className="text-white">Rosters:</strong> QB, 2 RB, 3 WR, TE and a FLEX (RB, WR or TE) — eight players, drafted in a snake, and only one from each playoff team. Rosters stay as drafted; all eight score every game their team plays.</p>
          <div>
            <p className="font-semibold text-white mb-1">Scoring</p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-0.5 text-[13px]">
              {[
                ['Passing yards', '0.05 per yard'], ['Passing TD', '5'], ['Interception thrown', '−2'], ['Rushing or receiving yards', '0.1 per yard'],
                ['Reception', '1'], ['Rushing or receiving TD', '6'], ['Fumble lost', '−2'], ['2-point conversion (thrown, run or caught)', '2'],
                ['300+ passing yards in a game', '+2'], ['100+ rushing yards in a game', '+2'], ['100+ receiving yards in a game', '+2'],
              ].map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span className="text-zinc-400">{k}</span><span className="font-semibold text-white tabular-nums">{v}</span></li>)}
            </ul>
          </div>
          <p className="text-[12px] text-zinc-500">Stats come from ESPN&apos;s gamecast — live during games (every 10 seconds while you&apos;re watching) — and are re-checked after each game for the NFL&apos;s stat corrections.</p>
        </div>
      )}
    </section>
  )
}
