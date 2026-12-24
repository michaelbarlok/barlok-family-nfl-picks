import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { PHASES, offSheetLabel, pickSections } from '@/lib/bowls/sheet'
import { TIEBREAK_LABEL, eliminated, pickState, teamDirectory, type Standing } from '@/lib/bowls/scoring'
import type { BowlGame, BowlTeam } from '@/lib/bowls/sheet'
import BowlHeader, { BowlAvatar } from '@/components/bowls/BowlHeader'
import { PHASE_TONE, TeamLogo } from '@/components/bowls/ui'
import { DemoNote, HiddenUntilLock, ResultsLine, StreakBadge, UpdateResults, firstName, pts, sectionPoints, useBoard, winStreak } from '@/components/bowls/board'
import { useBowlLive } from '@/lib/bowls/useBowlLive'

const rankText = (s: Standing) => `${s.tied ? 'T' : ''}${s.rank}`
const MEDAL = ['from-yellow-300 to-yellow-600', 'from-zinc-200 to-zinc-400', 'from-amber-600 to-amber-800']

type B5State = 'won' | 'lost' | 'dead' | 'pending'
const B5_TONE: Record<B5State, string> = {
  won: 'bg-emerald-500/15 text-emerald-300',
  lost: 'bg-red-500/10 text-red-300/80 line-through decoration-red-400/70',
  dead: 'bg-white/[0.03] text-zinc-500 line-through',
  pending: 'bg-white/[0.06] text-zinc-200',
}
const B5_WORD: Record<B5State, string> = { won: 'won', lost: 'lost', dead: 'out', pending: 'to play' }

/**
 * A player's Best 5, small enough to share a line: each starred pick as its
 * team's logo and abbreviation, tinted by how it went — green won, red lost,
 * struck through if that team's already out, plain still to play — in kickoff
 * order. An empty spot (it counts as a loss) shows as ☆.
 */
function Best5Strip({ ids, picks, lookups }: {
  ids: string[]; picks: Record<string, string>
  lookups: { byId: Map<string, BowlGame>; teams: Map<string, BowlTeam>; out: Set<string> }
}) {
  const stars = ids
    .map(id => ({ g: lookups.byId.get(id), teamId: picks[id] }))
    .filter((x): x is { g: BowlGame; teamId: string } => !!x.g && !!x.teamId)
    .sort((a, b) => (a.g.kickoff_time ?? '').localeCompare(b.g.kickoff_time ?? ''))
    .map(({ g, teamId }) => ({ g, team: lookups.teams.get(teamId) ?? null, teamId, state: pickState(g, teamId, lookups.out) as B5State }))
  const empty = Math.max(0, 5 - stars.length)
  const label = `Best 5: ${stars.map(x => `${x.team?.name ?? 'Team'} (${B5_WORD[x.state]})`).join(', ')}${empty ? `, ${empty} empty` : ''}`
  return (
    <span data-best5-strip className="flex items-center gap-[3px] min-w-0 overflow-hidden" aria-label={label} title={label}>
      <span className="text-[10px] text-yellow-500/80 shrink-0 max-[379px]:hidden" aria-hidden="true">★</span>
      {stars.map(x => (
        <span key={x.g.id} data-b5={x.state} className={`inline-flex items-center gap-0.5 h-3.5 pl-px pr-[3px] max-[379px]:pr-0.5 rounded shrink-0 text-[9px] font-bold leading-none tracking-tight max-[379px]:tracking-tighter ${B5_TONE[x.state]}`}>
          <span className={x.state === 'lost' || x.state === 'dead' ? 'opacity-60' : ''}><TeamLogo team={x.team} size={12} /></span>
          <span className="max-[339px]:hidden">{x.team?.abbr ?? x.team?.name?.slice(0, 4) ?? '?'}</span>
        </span>
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <span key={`e${i}`} data-b5="empty" className="inline-flex items-center justify-center h-3.5 w-3.5 rounded border border-dashed border-white/15 text-[9px] text-zinc-600 shrink-0" aria-hidden="true">☆</span>
      ))}
    </span>
  )
}

/**
 * Standings: points, then Best 5, then semifinal picks, then the closest
 * title-game total (the guess under wins an equal miss). Results are as of
 * the last "Pull from ESPN".
 */
export default function BowlStandings() {
  const router = useRouter()
  const { loading, account, player } = useBowlAuth()
  const { board, error, reload } = useBoard()
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => { if (!loading && !account) router.replace('/bowls/login') }, [loading, account, router])
  // While games are on, reload every few minutes: results, standings and who's eliminated stay current.
  useBowlLive(board && !board.hidden && !board.demo ? board.games : undefined, reload)

  const rows = board?.standings ?? []
  const anyFinal = (board?.decided ?? 0) > 0
  const sections = pickSections(board?.games ?? [])
  const podium = anyFinal && rows.length >= 3 ? rows.slice(0, 3) : []
  const lookups = useMemo(() => {
    const games = board?.games ?? []
    return { byId: new Map(games.map(g => [g.id, g])), teams: teamDirectory(games), out: eliminated(games) }
  }, [board?.games])

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <BowlHeader subtitle="Standings" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-white">Standings</h1>
            {board && !board.hidden && <ResultsLine board={board} />}
          </div>
          {board && !board.hidden && !board.demo && <UpdateResults onDone={reload} />}
        </div>
        {board?.demo && <DemoNote />}

        {error ? <div className="glass-card rounded-2xl p-4 text-sm text-red-400">{error}</div>
          : !board ? <div className="space-y-2">{[0, 1, 2, 3, 4].map(i => <div key={i} className="skeleton h-16 rounded-2xl" />)}</div>
          : board.hidden ? <HiddenUntilLock board={board} what="Standings and everyone's picks" />
          : (
            <>
              {podium.length === 3 && (
                <div className="grid grid-cols-3 gap-2 items-end" aria-label="Top three">
                  {[podium[1], podium[0], podium[2]].map((s, i) => {
                    const place = [1, 0, 2][i]
                    return (
                      <div key={s.id} className={`relative rounded-2xl border text-center px-2 pt-3 pb-3 ${place === 0 ? 'bg-gradient-to-b from-yellow-500/[0.14] to-zinc-900/60 border-yellow-500/40 pb-5' : 'bg-white/[0.03] border-white/[0.07]'}`}>
                        <span className={`absolute -top-2.5 left-1/2 -translate-x-1/2 min-w-[28px] h-6 px-1.5 rounded-full bg-gradient-to-b ${MEDAL[Math.min(s.rank, 3) - 1]} text-zinc-950 text-xs font-extrabold flex items-center justify-center shadow`}>{rankText(s)}</span>
                        <div className={`mx-auto mt-2 rounded-full p-0.5 bg-gradient-to-b ${MEDAL[Math.min(s.rank, 3) - 1]} w-fit`}>
                          <BowlAvatar name={s.name} url={s.avatar_url} size={place === 0 ? 60 : 46} />
                        </div>
                        <p className={`mt-1.5 text-sm font-semibold truncate ${s.id === player?.id ? 'text-yellow-300' : 'text-white'}`}>{firstName(s.name)}</p>
                        <p className={`font-extrabold tabular-nums ${place === 0 ? 'text-2xl text-yellow-400' : 'text-lg text-zinc-100'}`}>{pts(s.points)}</p>
                        <p className="text-[10px] text-zinc-500 tabular-nums">{s.wins}–{s.losses}</p>
                      </div>
                    )
                  })}
                </div>
              )}

              <div className="glass-card rounded-2xl overflow-hidden" role="list" aria-label="Standings">
                <div className="hidden sm:grid grid-cols-[3rem_1fr_4.5rem_4.5rem_4rem] gap-2 px-4 py-2 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-white/[0.06]">
                  <span>Rank</span><span>Player</span><span className="text-right">W–L</span><span className="text-right">Max</span><span className="text-right">Pts</span>
                </div>
                {rows.map(s => {
                  const me = s.id === player?.id
                  const isOpen = open === s.id
                  return (
                    <div key={s.id} role="listitem" className={`border-b border-white/[0.04] last:border-0 ${me ? 'bg-yellow-500/[0.06]' : ''}`}>
                      <button onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}
                        className="w-full text-left px-3 sm:px-4 py-2.5 grid grid-cols-[2.25rem_1fr_auto] sm:grid-cols-[3rem_1fr_4.5rem_4.5rem_4rem] gap-x-2 gap-y-0.5 items-center hover:bg-white/[0.03] transition">
                        <span className={`text-base font-extrabold tabular-nums text-center ${s.rank === 1 && anyFinal ? 'text-yellow-400' : 'text-zinc-300'}`}>{rankText(s)}</span>
                        <span className="flex items-center gap-2.5 min-w-0">
                          <BowlAvatar name={s.name} url={s.avatar_url} size={34} />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-x-1.5">
                              <span className={`text-sm font-semibold truncate ${me ? 'text-yellow-300' : 'text-white'}`}>{s.name}</span>
                              {me && <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-yellow-400/90">You</span>}
                              <StreakBadge n={winStreak(board.games ?? [], board.picks?.[s.id])} />
                              {s.aheadOn && (
                                <span className="shrink-0 whitespace-nowrap text-[10px] text-yellow-500/80" title={`Ahead on ${TIEBREAK_LABEL[s.aheadOn]}`}>
                                  <span className="max-[379px]:sr-only">Ahead on </span><span aria-hidden="true" className="min-[380px]:hidden">▲ </span>{TIEBREAK_LABEL[s.aheadOn]}
                                </span>
                              )}
                            </span>
                            <span className="flex items-center gap-1.5 max-[379px]:gap-1 text-[11px] text-zinc-500 min-w-0">
                              <span className="sm:hidden shrink-0 whitespace-nowrap tabular-nums">{s.wins}–{s.losses} ·</span>
                              <span className="shrink-0 whitespace-nowrap tabular-nums">★ {s.best5Wins}–{s.best5Losses}</span>
                              {s.champion && (
                                <span className={`inline-flex items-center gap-1 min-w-0 ${s.championState === 'lost' || s.championState === 'dead' ? 'line-through opacity-60' : ''}`}>
                                  · <TeamLogo team={s.champion} size={14} /><span className="truncate">{s.champion.name}</span>
                                </span>
                              )}
                            </span>
                            {s.out && (
                              <span className="block text-[10px] leading-snug mt-0.5" data-eliminated={s.id}>
                                <span className="font-semibold text-red-400/90">Eliminated</span>
                                <span className="text-zinc-500"> · {s.out.text}</span>
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="hidden sm:block text-right text-sm text-zinc-300 tabular-nums">{s.wins}–{s.losses}</span>
                        <span className="hidden sm:block text-right text-sm text-zinc-500 tabular-nums">{pts(s.maxPoints)}</span>
                        <span className="text-right">
                          <span className={`block text-lg font-extrabold tabular-nums leading-tight ${s.out ? 'text-zinc-400' : 'text-white'}`}>{pts(s.points)}</span>
                          <span className="sm:hidden block text-[10px] text-zinc-500 tabular-nums">max {pts(s.maxPoints)}</span>
                        </span>
                        {/* Last line, the row's full width: points by phase (in the
                            phases' colors) on the left, the Best 5 picks on the right. */}
                        <span className="col-span-3 sm:col-span-4 sm:col-start-2 flex items-center justify-between gap-2 max-[379px]:gap-1.5 min-w-0">
                          <span className="flex items-center gap-1.5 max-[379px]:gap-1 shrink-0 text-[10px] text-zinc-400 tabular-nums" aria-label={sections.map(sec => `${sec.short} ${pts(sectionPoints(s, sec.key))}`).join(', ')}>
                            {sections.map(sec => (
                              <span key={sec.key} className="inline-flex items-center gap-1 max-[379px]:gap-0.5" title={`${sec.title}: ${pts(sectionPoints(s, sec.key))} points`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${PHASE_TONE[sec.key].dot}`} aria-hidden="true" />{pts(sectionPoints(s, sec.key))}
                              </span>
                            ))}
                          </span>
                          <Best5Strip ids={board.best5?.[s.id] ?? []} picks={board.picks?.[s.id] ?? {}} lookups={lookups} />
                        </span>
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-3 pt-1 space-y-2.5 animate-fade-in">
                          <div className="flex flex-wrap gap-1.5">
                            {PHASES.map(p => (
                              <span key={p.key} className={`text-[11px] px-2 py-1 rounded-full border ${PHASE_TONE[p.key].badge}`}>
                                {p.key === 'semi' || p.key === 'title' ? p.label : p.label.replace('The ', '')} · {pts(s.byPhase[p.key])}
                              </span>
                            ))}
                          </div>
                          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                            {[
                              ['Record', `${s.wins}–${s.losses}${s.pending ? ` · ${s.pending} to play` : ''}`],
                              ['Best 5', `${s.best5Wins}–${s.best5Losses}`],
                              ['Semifinals', `${s.semiWins}–${s.semiLosses}`],
                              ['Title total', s.titleTotal === null ? '—' : `${s.titleTotal}${s.titleMiss !== null ? ` (off by ${s.titleMiss})` : ''}`],
                            ].map(([k, v]) => (
                              <div key={k} className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-2.5 py-2">
                                <dt className="text-[10px] text-zinc-500 uppercase tracking-wider">{k}</dt>
                                <dd className="text-zinc-100 font-semibold tabular-nums mt-0.5">{v}</dd>
                              </div>
                            ))}
                          </dl>
                          <Link href={`/bowls/all-picks?view=player&player=${s.id}`} className="inline-block text-xs font-semibold text-yellow-500 hover:text-yellow-400">
                            See {firstName(s.name)}&apos;s picks →
                          </Link>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <p className="text-[11px] text-zinc-500 px-1 leading-relaxed">
                Ties go to the better Best 5 record, then semifinal picks, then the closest guess at the title game&apos;s total points — on an equal miss, the guess under wins.
                &ldquo;Max&rdquo; is the most points still possible, counting only picks still alive.
                Eliminated means no way the games left can go puts that player first — or tied for first going into the title-game total.
                {(board.canceled ?? []).length > 0 && (
                  <> {(board.canceled ?? []).map(g => g.status === 'canceled' || g.status === 'postponed' ? `${g.name} (${offSheetLabel(g).toLowerCase()})` : g.name).join(', ')}{' '}
                    {(board.canceled ?? []).length === 1 ? 'is off the pick’em and counts' : 'are off the pick’em and count'} for nobody.</>
                )}
              </p>
            </>
          )}
      </main>
    </div>
  )
}
