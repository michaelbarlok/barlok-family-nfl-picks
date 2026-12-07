import { useEffect, useState } from 'react'
import FantasyHeader, { Loading } from '@/components/fantasy/FantasyHeader'
import { useLeague } from '@/components/fantasy/useLeague'
import { Headshot, InjuryTag, MemberAvatar, NflLogo, NotFound, PosChip } from '@/components/fantasy/ui'
import { ROUND_LABEL, ROUND_ORDER, ROUND_SHORT, SLOTS, ptsText, scoreItems } from '@/lib/fantasy/rules'
import type { FTeam, FTeamPlayer, League } from '@/components/fantasy/types'

/**
 * Every manager's roster, in standings order: each player in his slot with
 * his points by round, whether he's still alive (or playing right now), and
 * a tap for exactly how he scored in each game.
 */
export default function FantasyTeams() {
  const { league, state, error } = useLeague()
  // Coming from the standings (#member): open at that team.
  useEffect(() => {
    if (!league || typeof window === 'undefined' || !window.location.hash) return
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [league])

  if (state === 'notfound') return <NotFound />
  if (!league) return state === 'error' ? <div className="min-h-screen bg-zinc-950 p-6 text-sm text-red-400">{error}</div> : <Loading />

  const teams: FTeam[] = league.teams.length ? league.teams : []
  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <FantasyHeader league={league} title="Teams" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        {!teams.length ? (
          <section className="glass-card rounded-2xl p-5 text-center">
            <p className="text-white font-semibold">Rosters show up once the draft starts.</p>
          </section>
        ) : teams.map(t => <TeamCard key={t.member_id} team={t} league={league} />)}
      </main>
    </div>
  )
}

function TeamCard({ team: t, league }: { team: FTeam; league: League }) {
  const rounds = ROUND_ORDER.filter(r => league.teams.some(x => x.byRound[r] !== undefined))
  return (
    <section id={t.member_id} className={`glass-card rounded-2xl overflow-hidden scroll-mt-28 ${t.member_id === league.me ? 'ring-1 ring-fantasy-400/40' : ''}`} aria-label={`${t.name}'s team`}>
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/[0.06]">
        {league.status !== 'drafting' && <span className={`w-6 text-center text-sm font-extrabold tabular-nums ${t.rank === 1 ? 'text-fantasy-400' : 'text-zinc-400'}`}>{t.tied ? 'T' : ''}{t.rank}</span>}
        <MemberAvatar name={t.name} url={t.avatar_url} size={34} />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-white truncate">{t.name}{t.member_id === league.me ? ' (you)' : ''}</span>
          <span className="block text-[11px] text-zinc-500">{t.alive} of {t.slots.filter(Boolean).length} alive{t.live ? ` · ${t.live} playing now` : ''}</span>
        </span>
        <span className="text-xl font-extrabold text-white tabular-nums">{ptsText(t.total)}</span>
      </div>
      <ul className="divide-y divide-white/[0.05]">
        {t.slots.map((p, i) => <PlayerRow key={i} slot={SLOTS[i]} p={p} rounds={rounds} />)}
      </ul>
    </section>
  )
}

function PlayerRow({ slot, p, rounds }: { slot: string; p: FTeamPlayer | null; rounds: typeof ROUND_ORDER }) {
  const [open, setOpen] = useState(false)
  if (!p) {
    return (
      <li className="flex items-center gap-3 px-4 py-2.5">
        <span className="w-9 text-[10px] font-bold text-zinc-500">{slot}</span>
        <span className="text-xs text-zinc-600">Not drafted yet</span>
      </li>
    )
  }
  const games = p.playoffGames
  return (
    <li data-player={p.espn_id}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} disabled={!games.length}
        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition enabled:hover:bg-white/[0.03] ${p.alive ? '' : 'opacity-55'}`}>
        <span className="w-9 text-[10px] font-bold text-zinc-500 shrink-0">{slot}</span>
        <Headshot url={p.headshot} name={p.name} size={32} />
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={`text-sm font-semibold truncate ${p.alive ? 'text-white' : 'text-zinc-400 line-through decoration-zinc-600'}`}>{p.name}</span>
            <InjuryTag injury={p.alive ? p.injury : null} />
            {p.live && <span className="flex items-center gap-1 text-[10px] font-bold text-red-400 shrink-0"><span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />LIVE</span>}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-500 min-w-0 whitespace-nowrap">
            <PosChip pos={p.position} small /><NflLogo team={p.team} size={13} />{p.team}
            {!p.alive && <span className="text-red-300/80">· out</span>}
          </span>
          {rounds.length > 0 && (
            <span className="block text-[10px] text-zinc-500 tabular-nums truncate mt-0.5">
              {rounds.map(r => `${ROUND_SHORT[r]} ${p.byRound[r] !== undefined ? ptsText(p.byRound[r]!) : '–'}`).join(' · ')}
            </span>
          )}
        </span>
        <span className="text-base font-bold text-white tabular-nums shrink-0">{ptsText(p.points)}</span>
      </button>
      {open && (
        <div className="px-4 pb-3 pl-[4.25rem] space-y-2">
          {games.map(g => (
            <div key={g.event_id} className="rounded-lg bg-white/[0.03] border border-white/[0.05] px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <span className="font-semibold text-zinc-200">{ROUND_LABEL[g.round]}</span>
                {g.opponent && <>· {g.home ? 'vs' : '@'} <NflLogo team={g.opponent} size={12} />{g.opponent}</>}
                {g.status === 'in_progress' && <span className="text-red-400 font-semibold">· {g.detail ?? 'Live'}</span>}
                <span className="ml-auto font-bold text-white tabular-nums">{ptsText(g.points)}</span>
              </p>
              {g.line ? (
                <ul className="mt-1 text-[11px] text-zinc-400 grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                  {scoreItems(g.line).map(it => (
                    <li key={it.label} className="flex justify-between gap-2">
                      <span>{it.label}{/^\d+\+/.test(it.label) ? '' : <span className="text-zinc-200 tabular-nums"> {it.count}</span>}</span>
                      <span className={`tabular-nums ${it.points < 0 ? 'text-red-300' : 'text-zinc-200'}`}>{it.points > 0 ? '+' : ''}{ptsText(it.points)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-1 text-[11px] text-zinc-500">No stats in this game.</p>}
            </div>
          ))}
        </div>
      )}
    </li>
  )
}
