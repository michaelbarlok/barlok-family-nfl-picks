import { useEffect, useRef, useState } from 'react'
import { getTeam } from '@/lib/nflTeams'
import { leaderOf, type LiveGame } from '@/lib/liveScores'
import { parseUTC } from '@/lib/lockTime'

/*
 * All Picks as one table: a row per game, a column per player — you first,
 * then by rank — with the names, the games and the records along the bottom
 * pinned. It fills the screen and is the one thing that scrolls.
 */

interface Game {
  id: string
  away_team: string
  home_team: string
  kickoff_time: string
  winning_team: string | null
  away_score: number | null
  home_score: number | null
}

export interface GridPlayer { id: string; name: string; avatar_url: string | null; rank: number | null; isTied: boolean }

export interface GridRecord {
  priorW: number; priorL: number; priorT: number
  weekW: number; weekL: number; weekT: number
  totalW: number; totalL: number; totalT: number
  priorB3W: number; priorB3L: number; priorB3T: number
  weekB3W: number; weekB3L: number; weekB3T: number
  totalB3W: number; totalB3L: number; totalB3T: number
}

const rec = (w: number, l: number, t: number) => `${w}–${l}${t ? `–${t}` : ''}`
const HEAD = 77, FOOT = 32, ROW = 50

function Logo({ team, size }: { team: string; size: number }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return <img src={getTeam(team).logo} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="logo-edge object-contain shrink-0" style={{ width: size, height: size }} />
}

export default function PicksGrid({ games, players, pickOf, bestOf, recordOf, live, week, meId }: {
  games: Game[]
  /** In the order to show them. */
  players: GridPlayer[]
  pickOf: (userId: string, gameId: string) => string | undefined
  bestOf: (userId: string) => Set<string> | undefined
  recordOf: (userId: string) => GridRecord
  live: Map<string, LiveGame>
  week: number
  meId: string
}) {
  // How many of the record rows stay pinned depends on the room: on a phone
  // all six would cover the games, so just this week and the season do (and
  // the Best 3 total on a taller one). The rest are at the end of the scroll.
  const boxRef = useRef<HTMLDivElement>(null)
  const [boxH, setBoxH] = useState(1000)
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setBoxH(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const records = new Map(players.map(p => [p.id, recordOf(p.id)]))
  const foot: { key: string; label: string; show: (r: GridRecord) => string; cls: string; keep?: boolean }[] = [
    { key: 'prior', label: 'Before', show: r => rec(r.priorW, r.priorL, r.priorT), cls: 'text-slate-400 font-medium' },
    { key: 'week', label: `Week ${week}`, show: r => rec(r.weekW, r.weekL, r.weekT), cls: 'text-slate-200 font-semibold', keep: true },
    { key: 'total', label: 'Season', show: r => rec(r.totalW, r.totalL, r.totalT), cls: 'text-white font-extrabold', keep: true },
    { key: 'b3prior', label: 'Best 3 before', show: r => rec(r.priorB3W, r.priorB3L, r.priorB3T), cls: 'text-amber-400/70 font-medium' },
    { key: 'b3week', label: `Best 3 wk ${week}`, show: r => rec(r.weekB3W, r.weekB3L, r.weekB3T), cls: 'text-amber-300/90 font-semibold' },
    { key: 'b3total', label: 'Best 3 season', show: r => rec(r.totalB3W, r.totalB3L, r.totalB3T), cls: 'text-amber-400 font-extrabold', keep: boxH >= 480 },
  ]
  const pinAll = boxH >= HEAD + foot.length * FOOT + 6 * ROW
  const pins = foot.filter(f => pinAll || f.keep).map(f => f.key)
  const bottomOf = (key: string) => (pins.length - 1 - pins.indexOf(key)) * FOOT

  const label = 'min-w-[104px] max-w-[104px] sm:min-w-[172px] sm:max-w-[172px]'

  return (
    <div ref={boxRef} role="region" aria-label="Picks grid" tabIndex={0}
      className="glass-card rounded-2xl overflow-auto overscroll-contain flex-1 min-h-0 [@media(max-height:500px)]:flex-none [@media(max-height:500px)]:h-[calc(100dvh-80px)]">
      <table className="border-separate border-spacing-0 text-xs min-w-full">
        <thead>
          <tr>
            <th className={`sticky top-0 left-0 z-30 bg-[#141a26] ${label} px-2.5 sm:px-3 py-2 text-left text-[10px] font-semibold text-slate-500 uppercase tracking-wider border-b border-r border-white/[0.08]`}>Game</th>
            {players.map(p => {
              const you = p.id === meId
              return (
                <th key={p.id} scope="col" className={`sticky top-0 z-20 min-w-[56px] px-1 py-2 border-b border-white/[0.08] ${you ? 'bg-[#1b2740]' : 'bg-[#141a26]'}`}>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] font-semibold text-slate-500 tabular-nums leading-[13px]">{p.rank === null ? '–' : `${p.isTied ? 'T' : ''}${p.rank}`}</span>
                    {p.avatar_url
                      ? <img src={p.avatar_url} alt="" className="w-6 h-6 rounded-full object-cover border border-white/[0.08]" />
                      : <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white bg-gradient-to-br ${you ? 'from-blue-500 to-indigo-600' : 'from-slate-600 to-slate-700'}`}>{p.name.charAt(0).toUpperCase()}</span>}
                    <span className={`text-[10px] font-semibold truncate max-w-[54px] ${you ? 'text-blue-300' : 'text-slate-200'}`}>{you ? 'You' : p.name}</span>
                  </div>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {games.map(g => {
            const lg = live.get(g.id)
            const on = !g.winning_team && lg?.state === 'in'
            const away = g.away_score ?? (lg && lg.state !== 'pre' ? lg.awayScore : null)
            const home = g.home_score ?? (lg && lg.state !== 'pre' ? lg.homeScore : null)
            const front = g.winning_team && g.winning_team !== 'TIE' ? g.winning_team : on && lg ? leaderOf(lg) : null
            const line = (team: string, score: number | null) => (
              <span className={`flex items-center gap-1.5 leading-[17px] ${front === team ? 'text-white font-bold' : front ? 'text-slate-500' : 'text-slate-200 font-semibold'}`}>
                <Logo team={team} size={14} />
                <span className="flex-1 min-w-0 truncate text-[11px]"><span className="sm:hidden">{team}</span><span className="hidden sm:inline">{getTeam(team).name || team}</span></span>
                {score !== null && <span className={`tabular-nums text-[11px] ${on ? 'text-red-200' : ''}`}>{score}</span>}
              </span>
            )
            return (
              <tr key={g.id}>
                <th scope="row" className={`sticky left-0 z-10 bg-[#111723] ${label} px-2.5 sm:px-3 py-1 text-left font-normal border-b border-r border-white/[0.06] ${on ? 'shadow-[inset_3px_0_0_rgba(239,68,68,0.8)]' : ''}`}>
                  <span className="block text-[9px] leading-3 mb-px truncate">
                    {on ? <span className="font-semibold text-red-400">● {lg!.label || 'Live'}</span>
                      : g.winning_team ? <span className="font-semibold text-slate-500">Final{g.winning_team === 'TIE' ? ' · tie' : ''}</span>
                      : <span className="text-slate-500">{parseUTC(g.kickoff_time).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
                  </span>
                  {line(g.away_team, away)}
                  {line(g.home_team, home)}
                </th>
                {players.map(p => {
                  const t = pickOf(p.id, g.id)
                  const best = !!t && !!bestOf(p.id)?.has(t)
                  const tie = g.winning_team === 'TIE'
                  const won = !!t && !!g.winning_team && !tie && t === g.winning_team
                  const lost = !!t && !!g.winning_team && !tie && t !== g.winning_team
                  return (
                    <td key={p.id} className={`px-1 py-1 border-b border-white/[0.04] ${p.id === meId ? 'bg-blue-500/[0.07]' : ''}`}>
                      {t ? (
                        <div title={`${p.name}: ${getTeam(t).name || t}${best ? ' ⭐ Best 3' : ''}`}
                          className={`relative mx-auto w-[48px] rounded-lg border flex flex-col items-center pt-1 pb-0.5 ${won ? 'border-emerald-500/40 bg-emerald-500/[0.13] text-emerald-200' : lost ? 'border-red-500/30 bg-red-500/[0.12] text-red-200' : 'border-white/[0.07] bg-white/[0.03] text-slate-200'}`}>
                          <Logo team={t} size={18} />
                          <span className="text-[9px] font-semibold leading-3 mt-0.5">{t}</span>
                          {best && <span className="absolute -top-1 -right-1 text-[10px] leading-none text-amber-400" aria-label="Best 3">★</span>}
                        </div>
                      ) : <div className="text-center text-slate-700">—</div>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          {foot.map((f, i) => {
            const pin = pins.includes(f.key)
            const style = pin ? { bottom: bottomOf(f.key), height: FOOT } : { height: FOOT }
            const line = i === 0 || pins[0] === f.key ? 'border-t border-t-blue-500/40' : ''
            return (
              <tr key={f.key}>
                <th scope="row" style={style} className={`sticky left-0 z-20 bg-[#141a26] ${label} px-2.5 sm:px-3 text-left text-[10px] uppercase tracking-wide whitespace-nowrap border-r border-white/[0.08] ${line} ${f.key.startsWith('b3') ? 'text-amber-400/80' : f.key === 'total' ? 'text-white' : 'text-slate-400'} font-semibold`}>{f.label}</th>
                {players.map(p => (
                  <td key={p.id} style={style} className={`${pin ? 'sticky z-10' : ''} px-0.5 text-center text-[11px] tabular-nums whitespace-nowrap ${line} ${p.id === meId ? 'bg-[#1b2740]' : 'bg-[#141a26]'} ${f.cls}`}>{f.show(records.get(p.id)!)}</td>
                ))}
              </tr>
            )
          })}
        </tfoot>
      </table>
    </div>
  )
}
