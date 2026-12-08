import { useEffect, useMemo, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { useToast } from '@/components/Toast'
import FantasyHeader, { Loading } from '@/components/fantasy/FantasyHeader'
import { useLeague } from '@/components/fantasy/useLeague'
import { previewQuery, setPreview, usePreview } from '@/components/fantasy/preview'
import { Headshot, InjuryTag, MemberAvatar, NflLogo, NotFound, POS_TONE, PosChip, firstName } from '@/components/fantasy/ui'
import { POSITIONS, ROUNDS, SLOTS, assignSlots, ptsText, whyNot, type Pos } from '@/lib/fantasy/rules'
import type { FPick, League, PoolPlayer } from '@/components/fantasy/types'

/**
 * The draft: the big board (a column per manager, a row per round, snaking),
 * who's on the clock, your roster so far, and every player still available —
 * by position or team, ranked by Sleeper's season-long rankings. The board
 * moves on its own as people pick.
 */

type Sort = 'rank' | 'position' | 'team'
const pickLabel = (pickNo: number, n: number) => `${Math.ceil(pickNo / n)}.${String(((pickNo - 1) % n) + 1).padStart(2, '0')}`

// The pool as last read, so coming back to Draft shows it straight away (read again behind the scenes).
let keptPool: { key: string; players: PoolPlayer[] } | null = null

export default function FantasyDraft() {
  const { league, state, error, reload } = useLeague()
  const { token, account } = useBowlAuth()
  // The preview's pool is its own (who's drafted comes from the league either way).
  const preview = usePreview()
  const query = preview.stage ? previewQuery({ stage: preview.stage, mine: [] }) : ''
  const poolKey = `${account?.id ?? ''}${query}`
  const [pool, setPool] = useState<PoolPlayer[] | null>(() => (keptPool?.key === poolKey ? keptPool.players : null))

  useEffect(() => {
    if (state !== 'ok') return
    let off = false
    ;(async () => {
      try {
        const res = await fetch(`/api/fantasy/players${query}`, { headers: { Authorization: `Bearer ${await token()}` } })
        if (res.ok && !off) {
          const players = (await res.json()).players
          keptPool = { key: poolKey, players }
          setPool(players)
        }
      } catch { /* the board still shows */ }
    })()
    return () => { off = true }
  }, [state, token, query, poolKey])

  if (state === 'notfound') return <NotFound />
  if (!league) return state === 'error' ? <div className="min-h-screen bg-zinc-950 p-6 text-sm text-red-400">{error}</div> : <Loading />

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <FantasyHeader league={league} title="Draft" />
      <main className="max-w-5xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        <OnClock league={league} />
        <Board league={league} />
        {league.status === 'drafting' && <MyRoster league={league} />}
        {league.status !== 'setup' || league.isAdmin
          ? <Available league={league} pool={pool} onPicked={reload} />
          : null}
      </main>
    </div>
  )
}

function memberName(league: League, id: string | undefined) {
  const m = league.members.find(x => x.player_id === id)
  return m ? firstName(m.name) : ''
}

function OnClock({ league }: { league: League }) {
  const order = league.members.filter(m => m.draft_slot !== null)
  if (league.status === 'setup') {
    return (
      <section className="glass-card rounded-2xl p-4">
        <p className="text-sm font-bold text-white">The draft hasn&apos;t started</p>
        <p className="text-xs text-zinc-400 mt-1">
          {order.length === league.members.length && order.length
            ? <>The order: {order.map((m, i) => <span key={m.player_id}>{i ? ', ' : ''}<strong className="text-zinc-200">{m.draft_slot}. {firstName(m.name)}</strong></span>)}. It snakes — the order flips every round.</>
            : 'Michael is setting the order. It snakes — the order flips every round.'}
        </p>
      </section>
    )
  }
  if (!league.onClock) {
    return (
      <section className="glass-card rounded-2xl p-4">
        <p className="text-sm font-bold text-white">✓ The draft is done</p>
        <p className="text-xs text-zinc-400 mt-1">Every roster is set. Points start with the Wild Card round — see Home and Teams.</p>
      </section>
    )
  }
  const mine = league.onClock.member_id === league.me
  const n = order.length
  return (
    <section data-on-clock={league.onClock.member_id}
      className={`rounded-2xl p-4 border ${mine ? 'bg-gradient-to-br from-fantasy-400 to-fantasy-600 text-zinc-950 border-fantasy-300 motion-safe:animate-fantasy-nudge' : 'glass-card border-white/[0.08]'}`}>
      <div className="flex items-center gap-3">
        {!mine && (() => { const m = league.members.find(x => x.player_id === league.onClock!.member_id); return m ? <MemberAvatar name={m.name} url={m.avatar_url} size={36} /> : null })()}
        <div className="min-w-0">
          <p className={`text-[11px] font-semibold uppercase tracking-wider ${mine ? 'text-zinc-900/70' : 'text-zinc-500'}`}>
            Round {league.onClock.round} · pick {pickLabel(league.onClock.pick_no, n)} · {league.onClock.pick_no} of {league.totalPicks}
          </p>
          <p className={`text-lg font-extrabold leading-tight ${mine ? '' : 'text-white'}`}>
            {mine ? "You're on the clock!" : `${memberName(league, league.onClock.member_id)} is picking…`}
          </p>
          {mine && <p className="text-xs font-semibold text-zinc-900/75 mt-0.5">Pick from the list below — one player per NFL team.</p>}
        </div>
      </div>
    </section>
  )
}

/* ── the big board ─────────────────────────────────────────────────── */

function Board({ league }: { league: League }) {
  const order = league.members.filter(m => m.draft_slot !== null).sort((a, b) => a.draft_slot! - b.draft_slot!)
  if (!order.length) return null
  const n = order.length
  const byPick = new Map(league.picks.map(p => [p.pick_no, p]))
  return (
    <section aria-label="Draft board" role="region" className="-mx-4 px-4 overflow-x-auto pb-1">
      <table className="border-separate border-spacing-1 w-full min-w-[640px] table-fixed">
        <thead>
          <tr>
            <th className="w-8" />
            {order.map(m => (
              <th key={m.player_id} scope="col" className={`text-left font-normal align-bottom ${m.player_id === league.me ? 'text-fantasy-200' : 'text-zinc-300'}`}>
                <span className="flex items-center gap-1.5 px-1 pb-1 min-w-0">
                  <MemberAvatar name={m.name} url={m.avatar_url} size={22} />
                  <span className="text-xs font-semibold truncate">{firstName(m.name)}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: ROUNDS }, (_, r) => r + 1).map(round => (
            <tr key={round}>
              <th scope="row" className="text-[10px] font-semibold text-zinc-500 text-center">
                <span className="block">R{round}</span>
                <span aria-hidden="true" className="block text-zinc-600">{round % 2 ? '→' : '←'}</span>
              </th>
              {order.map((m, col) => {
                const inRound = round % 2 ? col + 1 : n - col
                const pickNo = (round - 1) * n + inRound
                return <BoardCell key={m.player_id} pickNo={pickNo} n={n} pick={byPick.get(pickNo)} live={league.onClock?.pick_no === pickNo} mine={m.player_id === league.me} />
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function BoardCell({ pickNo, n, pick, live, mine }: { pickNo: number; n: number; pick?: FPick; live: boolean; mine: boolean }) {
  const p = pick?.player
  if (p) {
    const last = p.name.split(' ').slice(1).join(' ') || p.name
    return (
      <td className={`h-14 rounded-lg border px-1.5 py-1 align-top ${POS_TONE[p.position].card}`} data-pick={pickNo}>
        <span className="block text-[9px] text-zinc-400 tabular-nums">{pickLabel(pickNo, n)}</span>
        <span className="block text-[12px] font-bold text-white leading-tight truncate" title={p.name}>{last}</span>
        <span className="flex items-center gap-1 text-[10px] text-zinc-300 leading-tight">
          <span className={`font-bold ${POS_TONE[p.position].text}`}>{p.position}</span>{p.team}
        </span>
      </td>
    )
  }
  return (
    <td className={`h-14 rounded-lg border px-1.5 py-1 align-top ${live ? 'border-fantasy-400 bg-fantasy-500/10 motion-safe:animate-pulse' : `border-dashed ${mine ? 'border-fantasy-400/25' : 'border-white/[0.07]'}`}`} data-pick={pickNo} data-live={live || undefined}>
      <span className="block text-[9px] text-zinc-500 tabular-nums">{pickLabel(pickNo, n)}</span>
      {live && <span className="block text-[10px] font-bold text-fantasy-300 mt-1">On the clock</span>}
    </td>
  )
}

/* ── your roster ───────────────────────────────────────────────────── */

function rosterOf(league: League, memberId: string) {
  return league.picks.filter(p => p.member_id === memberId && p.player).map(p => p.player!)
}

function MyRoster({ league }: { league: League }) {
  const mine = rosterOf(league, league.me)
  if (!league.members.some(m => m.player_id === league.me)) return null
  const slots = assignSlots(mine)
  return (
    <section className="glass-card rounded-2xl p-4" aria-label="Your roster">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-white">Your roster</h2>
        <span className="text-[11px] text-zinc-500">{mine.length} of {ROUNDS}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {SLOTS.map((s, i) => {
          const p = slots[i]
          return (
            <div key={i} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 min-w-0 ${p ? POS_TONE[p.position].card : 'border-dashed border-white/[0.08]'}`}>
              <span className="text-[9px] font-bold text-zinc-400 w-8 shrink-0">{s}</span>
              {p ? <><NflLogo team={p.team} size={14} /><span className="text-[11px] font-semibold text-white truncate">{p.name}</span></>
                : <span className="text-[11px] text-zinc-600">—</span>}
            </div>
          )
        })}
      </div>
      {mine.length > 0 && (
        <p className="mt-2 text-[11px] text-zinc-500 flex flex-wrap items-center gap-1">
          NFL teams used: {mine.map(p => <span key={p.espn_id} className="inline-flex items-center gap-0.5 text-zinc-300"><NflLogo team={p.team} size={12} />{p.team}</span>)}
        </p>
      )}
    </section>
  )
}

/* ── available players ─────────────────────────────────────────────── */

function Available({ league, pool, onPicked }: { league: League; pool: PoolPlayer[] | null; onPicked: () => void }) {
  const { token } = useBowlAuth()
  const toast = useToast()
  const [pos, setPos] = useState<'ALL' | Pos>('ALL')
  const [team, setTeam] = useState('ALL')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('rank')
  const [showTaken, setShowTaken] = useState(false)
  const [confirm, setConfirm] = useState<PoolPlayer | null>(null)
  const [busy, setBusy] = useState(false)

  const taken = useMemo(() => new Map(league.picks.map(p => [p.player?.espn_id, p])), [league.picks])
  const n = league.members.filter(m => m.draft_slot !== null).length || league.members.length
  const clock = league.onClock
  const canPick = !!clock && (clock.member_id === league.me || league.isAdmin)
  const forWhom = clock ? league.members.find(m => m.player_id === clock.member_id) : undefined
  const clockRoster = clock ? rosterOf(league, clock.member_id) : []
  const teams = useMemo(() => Array.from(new Set((pool ?? []).map(p => p.team))).sort(), [pool])

  const list = useMemo(() => {
    const posOrder = (p: Pos) => POSITIONS.indexOf(p)
    const byRank = (a: PoolPlayer, b: PoolPlayer) => (a.rank ?? 9999) - (b.rank ?? 9999) || (b.season_pts ?? 0) - (a.season_pts ?? 0) || a.name.localeCompare(b.name)
    const needle = q.trim().toLowerCase()
    return (pool ?? [])
      .filter(p => (pos === 'ALL' || p.position === pos) && (team === 'ALL' || p.team === team) && (!needle || p.name.toLowerCase().includes(needle)))
      .filter(p => showTaken || !taken.has(p.espn_id))
      .sort((a, b) => sort === 'position' ? posOrder(a.position) - posOrder(b.position) || (a.pos_rank ?? 9999) - (b.pos_rank ?? 9999) || byRank(a, b)
        : sort === 'team' ? a.team.localeCompare(b.team) || posOrder(a.position) - posOrder(b.position) || byRank(a, b)
          : byRank(a, b))
  }, [pool, pos, team, q, sort, showTaken, taken])

  const [shown, setShown] = useState(60)
  useEffect(() => setShown(60), [pos, team, q, sort, showTaken])

  const draft = async (p: PoolPlayer) => {
    if (!clock) return
    // The preview's mock draft: the pick goes on this phone's list, and the
    // others pick on until it's your turn again. Nothing is saved.
    if (league.preview) {
      setPreview({ stage: 'draft', mine: [...league.preview.mine, p.espn_id] })
      toast.show(`You drafted ${p.name} (preview, not saved)`, 'success')
      setConfirm(null)
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/fantasy/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ action: 'pick', espnId: p.espn_id, pickNo: clock.pick_no }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not draft him')
      toast.show(`${forWhom && forWhom.player_id !== league.me ? `${firstName(forWhom.name)} drafted` : 'You drafted'} ${p.name}`, 'success')
      setConfirm(null)
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not draft him', 'error')
      setConfirm(null)
    } finally {
      setBusy(false)
      onPicked()
    }
  }

  return (
    <section className="glass-card rounded-2xl p-4" aria-label="Available players">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-white">{showTaken ? 'All players' : 'Available players'}</h2>
        <span className="text-[11px] text-zinc-500">Ranked by Sleeper&apos;s season-long fantasy rank</span>
      </div>

      <div className="mt-3 space-y-2">
        <div role="tablist" aria-label="Position" className="grid grid-cols-5 gap-1">
          {(['ALL', ...POSITIONS] as const).map(p => (
            <button key={p} type="button" role="tab" aria-selected={pos === p} onClick={() => setPos(p)}
              className={`h-8 rounded-lg text-xs font-bold transition ${pos === p ? (p === 'ALL' ? 'bg-fantasy-500/20 text-fantasy-100 ring-1 ring-fantasy-400/40' : `${POS_TONE[p].chip} border`) : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'}`}>
              {p === 'ALL' ? 'All' : p}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search players" aria-label="Search players"
            className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-white/[0.04] border border-white/[0.08] text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-fantasy-500/40" />
          <select value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"
            className="h-9 px-2 rounded-lg bg-zinc-900 border border-white/[0.08] text-sm text-zinc-200">
            <option value="ALL">All teams</option>
            {teams.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort by"
            className="h-9 px-2 rounded-lg bg-zinc-900 border border-white/[0.08] text-sm text-zinc-200">
            <option value="rank">Sort: Rank</option>
            <option value="position">Sort: Position</option>
            <option value="team">Sort: Team</option>
          </select>
          <label className="h-9 flex items-center gap-1.5 text-xs text-zinc-400 select-none">
            <input type="checkbox" checked={showTaken} onChange={e => setShowTaken(e.target.checked)} className="accent-fantasy-500" />Show drafted
          </label>
        </div>
      </div>

      {!pool ? (
        <div className="mt-3 space-y-1.5">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-12 rounded-xl" />)}</div>
      ) : !pool.length ? (
        <p className="mt-4 text-sm text-zinc-500 text-center py-6">The player pool isn&apos;t built yet.{league.isAdmin ? ' Build it from Admin.' : ''}</p>
      ) : (
        <ul className="mt-3 divide-y divide-white/[0.05]">
          {list.slice(0, shown).map(p => {
            const t = taken.get(p.espn_id)
            const why = !t && clock ? whyNot(clockRoster, p) : null
            return (
              <li key={p.espn_id} data-player={p.espn_id} className={`flex items-center gap-2.5 py-2 ${t ? 'opacity-45' : ''}`}>
                <span className="w-8 text-right text-[11px] font-semibold text-zinc-500 tabular-nums shrink-0">{p.rank ?? '—'}</span>
                <Headshot url={p.headshot} name={p.name} size={34} />
                <div className="flex-1 min-w-0">
                  <p className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-semibold text-white truncate">{p.name}</span>
                    <InjuryTag injury={p.injury} />
                  </p>
                  <p className="flex items-center gap-1.5 text-[11px] text-zinc-400 min-w-0">
                    <PosChip pos={p.position} rank={p.pos_rank} small />
                    <NflLogo team={p.team} size={14} /><span>{p.team}</span>
                    {p.season_pts !== null && <span className="truncate">· {ptsText(p.season_pts)} pts{p.games ? ` · ${ptsText(p.season_pts / p.games)}/g` : ''}</span>}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  {t ? (
                    <span className="text-[10px] text-zinc-400">{memberName(league, t.member_id)} · {pickLabel(t.pick_no, n)}</span>
                  ) : canPick ? (
                    why ? <span className="block max-w-[110px] text-[10px] leading-tight text-zinc-500">{why}</span>
                      : <button type="button" onClick={() => setConfirm(p)} disabled={busy}
                          className="press h-8 px-3 rounded-lg bg-gradient-to-b from-fantasy-400 to-fantasy-600 text-zinc-950 text-xs font-bold hover:brightness-110 disabled:opacity-50">
                          Draft
                        </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {pool && list.length > shown && (
        <button type="button" onClick={() => setShown(s => s + 100)} className="mt-2 w-full h-9 rounded-lg bg-white/[0.04] text-xs font-semibold text-zinc-300 hover:bg-white/[0.08]">
          Show more ({list.length - shown} more)
        </button>
      )}
      {pool && !list.length && <p className="mt-4 text-sm text-zinc-500 text-center py-4">Nobody matches.</p>}

      {confirm && clock && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Confirm pick" onClick={() => !busy && setConfirm(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/[0.1] p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3">
              <Headshot url={confirm.headshot} name={confirm.name} size={48} />
              <div className="min-w-0">
                <p className="text-base font-bold text-white truncate">{confirm.name}</p>
                <p className="flex items-center gap-1.5 text-xs text-zinc-400"><PosChip pos={confirm.position} rank={confirm.pos_rank} small /><NflLogo team={confirm.team} size={14} />{confirm.team}<InjuryTag injury={confirm.injury} /></p>
              </div>
            </div>
            <p className="text-sm text-zinc-300 mt-4">
              Pick {pickLabel(clock.pick_no, n)}{forWhom && forWhom.player_id !== league.me ? <> for <strong className="text-white">{firstName(forWhom.name)}</strong></> : ''}. {league.preview ? 'Preview only: nothing is saved.' : 'Picks are final unless Michael undoes one.'}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirm(null)} disabled={busy} className="h-11 rounded-xl bg-white/[0.06] text-sm font-semibold text-zinc-200">Cancel</button>
              <button type="button" onClick={() => draft(confirm)} disabled={busy} className="press h-11 rounded-xl bg-gradient-to-b from-fantasy-400 to-fantasy-600 text-sm font-bold text-zinc-950 disabled:opacity-60">
                {busy ? 'Drafting…' : 'Draft him'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

