import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { useToast } from '@/components/Toast'
import FantasyHeader, { Loading } from '@/components/fantasy/FantasyHeader'
import { useLeague } from '@/components/fantasy/useLeague'
import { previewQuery, setPreview, usePreview } from '@/components/fantasy/preview'
import { Headshot, InjuryTag, MemberAvatar, NflLogo, NotFound, POS_TONE, PosChip, firstName } from '@/components/fantasy/ui'
import { POSITIONS, ROUNDS, SLOTS, assignSlots, ptsText, whyNot, type Pos } from '@/lib/fantasy/rules'
import type { FPick, League, PoolPlayer } from '@/components/fantasy/types'

/**
 * The draft, on one screen — portrait or landscape, nothing to scroll: who's
 * on the clock, and the big board (a column per manager, a row per round,
 * snaking) filling the screen. The players are in a panel pinned to the
 * bottom: tap it open to browse every player still available (by position
 * or team, ranked by Sleeper's season-long rankings — the list scrolls
 * inside the panel) or your team so far; tap again to put it away. It opens
 * on its own when it's your pick. The board moves on its own as people pick.
 */

type Sort = 'rank' | 'position' | 'team'
type Tab = 'players' | 'team'
const pickLabel = (pickNo: number, n: number) => `${Math.ceil(pickNo / n)}.${String(((pickNo - 1) % n) + 1).padStart(2, '0')}`

// The pool as last read, so coming back to Draft shows it straight away (read again behind the scenes).
let keptPool: { key: string; players: PoolPlayer[] } | null = null

/** The closed panel's height (its grab handle and tabs) — `clear-panel` keeps the board above it. */
const BAR = 'h-14 [@media(max-height:560px)]:h-11'

export default function FantasyDraft() {
  const { league, state, error, reload } = useLeague()
  const { token, account } = useBowlAuth()
  // The preview's pool is its own (who's drafted comes from the league either way).
  const preview = usePreview()
  const query = preview.stage ? previewQuery({ stage: preview.stage, mine: [] }) : ''
  const poolKey = `${account?.id ?? ''}${query}`
  const [pool, setPool] = useState<PoolPlayer[] | null>(() => (keptPool?.key === poolKey ? keptPool.players : null))
  const [sheet, setSheet] = useState<Tab | null>(null)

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

  // Your pick: the players open on their own — once per pick, so closing them sticks.
  const myTurn = !!league && league.onClock?.member_id === league.me
  const clockPick = league?.onClock?.pick_no
  useEffect(() => { if (myTurn) setSheet(s => s ?? 'players') }, [myTurn, clockPick])

  if (state === 'notfound') return <NotFound />
  if (!league) return state === 'error' ? <div className="min-h-screen bg-zinc-950 p-6 text-sm text-red-400">{error}</div> : <Loading />

  return (
    <div className="fit-screen flex flex-col overflow-hidden bg-zinc-950">
      <FantasyHeader league={league} title="Draft" fit />
      <OnClock league={league} onPick={() => setSheet('players')} />
      <main className="flex-1 min-h-0 w-full max-w-6xl mx-auto px-1.5 sm:px-3 pt-1.5 clear-panel animate-fade-in">
        <Board league={league} />
      </main>
      <Panel tab={sheet} setTab={setSheet} league={league} pool={pool} onPicked={reload} />
    </div>
  )
}

function memberName(league: League, id: string | undefined) {
  const m = league.members.find(x => x.player_id === id)
  return m ? firstName(m.name) : ''
}

/* ── who's on the clock: one line ──────────────────────────────────── */

function OnClock({ league, onPick }: { league: League; onPick: () => void }) {
  const order = league.members.filter(m => m.draft_slot !== null).sort((a, b) => a.draft_slot! - b.draft_slot!)
  const wrap = 'shrink-0 w-full max-w-6xl mx-auto px-1.5 sm:px-3 pt-1.5'
  const quiet = 'rounded-xl bg-white/[0.04] border border-white/[0.07] px-3 py-1.5 text-[11px] text-zinc-400 truncate'
  if (league.status === 'setup') {
    return (
      <div className={wrap}>
        <p className={quiet}>
          <strong className="text-zinc-200">The draft hasn&apos;t started.</strong>{' '}
          {order.length === league.members.length && order.length
            ? <>The order: {order.map(m => `${m.draft_slot}. ${firstName(m.name)}`).join(', ')} — it snakes.</>
            : 'Michael is setting the order. It snakes: the order flips every round.'}
        </p>
      </div>
    )
  }
  if (!league.onClock) {
    return (
      <div className={wrap}>
        <p className={quiet}><strong className="text-zinc-200">✓ The draft is done.</strong> Every roster is set — points start with the Wild Card round.</p>
      </div>
    )
  }
  const c = league.onClock
  const n = order.length
  const where = `Round ${c.round} · pick ${pickLabel(c.pick_no, n)} · ${c.pick_no} of ${league.totalPicks}`
  if (c.member_id === league.me) {
    return (
      <div className={wrap}>
        <button type="button" onClick={onPick} data-on-clock={c.member_id}
          className="w-full flex items-center gap-2 rounded-xl px-3 py-1.5 text-left bg-gradient-to-r from-fantasy-400 to-fantasy-600 text-zinc-950 motion-safe:animate-fantasy-nudge">
          <span className="text-sm font-extrabold shrink-0">You&apos;re on the clock!</span>
          <span className="text-[11px] font-semibold text-zinc-900/75 truncate">{where}</span>
          <span className="ml-auto shrink-0 rounded-lg bg-zinc-950/15 px-2 py-0.5 text-[11px] font-bold">Pick a player</span>
        </button>
      </div>
    )
  }
  const who = league.members.find(m => m.player_id === c.member_id)
  return (
    <div className={wrap}>
      <div data-on-clock={c.member_id} className="flex items-center gap-2 rounded-xl px-3 py-1.5 bg-white/[0.04] border border-white/[0.08]">
        {who && <MemberAvatar name={who.name} url={who.avatar_url} size={20} />}
        <span className="text-sm font-bold text-white truncate">{memberName(league, c.member_id)} is picking…</span>
        <span className="ml-auto shrink-0 text-[11px] text-zinc-400">{where}</span>
      </div>
    </div>
  )
}

/* ── the big board: exactly the space it's given ──────────────────── */

function Board({ league }: { league: League }) {
  const order = league.members.filter(m => m.draft_slot !== null).sort((a, b) => a.draft_slot! - b.draft_slot!)
  if (!order.length) {
    return <div className="h-full flex items-center justify-center px-6 text-center text-sm text-zinc-500">The board fills in once Michael sets the draft order.</div>
  }
  const n = order.length
  const byPick = new Map(league.picks.map(p => [p.pick_no, p]))
  return (
    <section aria-label="Draft board" className="h-full grid gap-[3px]"
      style={{ gridTemplateColumns: `1.25rem repeat(${n}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${ROUNDS}, minmax(0, 1fr))` }}>
      <span aria-hidden="true" />
      {order.map(m => (
        <div key={m.player_id} className={`flex items-center gap-1 min-w-0 px-0.5 pb-0.5 ${m.player_id === league.me ? 'text-fantasy-200' : 'text-zinc-300'}`}>
          <MemberAvatar name={m.name} url={m.avatar_url} size={18} />
          <span className="text-[11px] font-semibold truncate">{firstName(m.name)}</span>
        </div>
      ))}
      {Array.from({ length: ROUNDS }, (_, r) => r + 1).map(round => (
        <Fragment key={round}>
          <span className="flex flex-col items-center justify-center text-[9px] font-semibold leading-tight text-zinc-500">
            <span>R{round}</span>
            <span aria-hidden="true" className="text-zinc-600 [@media(max-height:560px)]:hidden">{round % 2 ? '→' : '←'}</span>
          </span>
          {order.map((m, col) => {
            const pickNo = (round - 1) * n + (round % 2 ? col + 1 : n - col)
            return <BoardCell key={m.player_id} round={round} pickNo={pickNo} n={n} pick={byPick.get(pickNo)} who={firstName(m.name)}
              live={league.onClock?.pick_no === pickNo} mine={m.player_id === league.me} />
          })}
        </Fragment>
      ))}
    </section>
  )
}

// Text that grows with the screen's height (the rows do), within limits.
const SMALL = 'text-[clamp(8px,1.25vh,10px)]'

function BoardCell({ round, pickNo, n, pick, who, live, mine }: { round: number; pickNo: number; n: number; pick?: FPick; who: string; live: boolean; mine: boolean }) {
  const p = pick?.player
  const label = pickLabel(pickNo, n)
  const box = 'min-w-0 min-h-0 overflow-hidden rounded-md border px-1 py-0.5 flex flex-col justify-center'
  if (p) {
    const words = p.name.split(' ')
    const last = words.slice(1).join(' ') || p.name
    return (
      <div data-pick={pickNo} data-round={round} title={`${label} · ${p.name} · ${p.position} ${p.team}`} aria-label={`Pick ${label}, ${who}: ${p.name}, ${p.position}, ${p.team}`}
        className={`${box} gap-px ${POS_TONE[p.position].card}`}>
        <span className={`flex items-center gap-1 min-w-0 leading-none text-zinc-300 ${SMALL} [@media(max-height:560px)]:hidden`}>
          <span className={`font-bold ${POS_TONE[p.position].text}`}>{p.position}</span>
          <span className="truncate">{p.team}</span>
          <span className="ml-auto text-zinc-500 tabular-nums max-[460px]:hidden">{label}</span>
        </span>
        {/* Tall enough (a phone upright): the first name too. */}
        <span className={`block truncate leading-tight text-zinc-300 ${SMALL} [@media(max-height:700px)]:hidden`}>{words.length > 1 ? words[0] : ''}</span>
        {/* Little height (a phone on its side): one line — position, then the name. */}
        <span className="block truncate font-bold leading-tight text-white text-[clamp(9px,1.7vh,14px)]">
          <span className={`hidden [@media(max-height:560px)]:inline mr-1 font-bold ${POS_TONE[p.position].text}`}>{p.position}</span>{last}
        </span>
      </div>
    )
  }
  return (
    <div data-pick={pickNo} data-round={round} data-live={live || undefined} aria-label={`Pick ${label}, ${who}${live ? ': on the clock' : ''}`}
      className={`${box} ${live ? 'border-fantasy-400 bg-fantasy-500/10 motion-safe:animate-pulse' : `border-dashed ${mine ? 'border-fantasy-400/25 bg-fantasy-500/[0.03]' : 'border-white/[0.07]'}`}`}>
      <span className={`tabular-nums leading-none text-zinc-500 ${SMALL}`}>{label}</span>
      {live && <span className="block truncate font-bold leading-tight text-fantasy-300 text-[clamp(8px,1.4vh,11px)]">On the clock</span>}
    </div>
  )
}

/* ── the panel pinned to the bottom ────────────────────────────────── */

function Panel({ tab, setTab, league, pool, onPicked }: { tab: Tab | null; setTab: (t: Tab | null) => void; league: League; pool: PoolPlayer[] | null; onPicked: () => void }) {
  const open = tab !== null
  const member = league.members.some(m => m.player_id === league.me)
  const mine = rosterOf(league, league.me).length
  const taken = new Set(league.picks.map(p => p.player?.espn_id))
  const left = pool ? pool.filter(p => !taken.has(p.espn_id)).length : null
  const toggle = (t: Tab) => setTab(open && tab === t ? null : t)
  const tabCls = (on: boolean) => `h-9 px-3.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition ${on ? 'bg-fantasy-500/20 text-fantasy-100 ring-1 ring-fantasy-400/40' : 'text-zinc-300 hover:text-white hover:bg-white/[0.05]'}`
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center pointer-events-none">
      <section aria-label="Players and your team" data-panel={open ? 'open' : 'closed'}
        className={`pointer-events-auto w-full max-w-3xl flex flex-col rounded-t-2xl border border-b-0 border-white/[0.1] bg-zinc-900 shadow-[0_-16px_40px_rgba(0,0,0,0.6)] safe-bottom ${open ? 'h-[64dvh] [@media(max-height:560px)]:h-[calc(100dvh-3rem)]' : ''}`}>
        <div className={`shrink-0 ${BAR}`}>
          <button type="button" onClick={() => setTab(open ? null : 'players')} aria-label={open ? 'Put the players away' : 'Show the players'} aria-expanded={open}
            className="w-full h-3.5 flex items-center justify-center [@media(max-height:560px)]:h-1.5">
            <span aria-hidden="true" className="w-10 h-1 rounded-full bg-white/25" />
          </button>
          <div role="tablist" aria-label="Players or your team" className="flex items-center gap-1 px-2 [@media(max-height:560px)]:[&>button]:h-8">
            <button type="button" role="tab" aria-selected={open && tab === 'players'} onClick={() => toggle('players')} className={tabCls(open && tab === 'players')}>
              Players{left !== null && <span className="ml-1.5 text-[11px] font-medium text-zinc-500">{left}</span>}
            </button>
            {member && (
              <button type="button" role="tab" aria-selected={open && tab === 'team'} onClick={() => toggle('team')} className={tabCls(open && tab === 'team')}>
                Your team<span className="ml-1.5 text-[11px] font-medium text-zinc-500">{mine}/{ROUNDS}</span>
              </button>
            )}
            <button type="button" onClick={() => setTab(open ? null : 'players')} aria-label={open ? 'Close' : 'Open'}
              className="ml-auto w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06]">
              <svg aria-hidden="true" viewBox="0 0 20 20" className={`w-4 h-4 transition-transform ${open ? '' : 'rotate-180'}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
            </button>
          </div>
        </div>
        {open && (
          <div className="flex-1 min-h-0 flex flex-col border-t border-white/[0.06]">
            {tab === 'team'
              ? <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3"><MyRoster league={league} /></div>
              : <Available league={league} pool={pool} onPicked={onPicked} />}
          </div>
        )}
      </section>
    </div>
  )
}

/* ── your team ─────────────────────────────────────────────────────── */

function rosterOf(league: League, memberId: string) {
  return league.picks.filter(p => p.member_id === memberId && p.player).map(p => p.player!)
}

function MyRoster({ league }: { league: League }) {
  const mine = rosterOf(league, league.me)
  const slots = assignSlots(mine)
  return (
    <section aria-label="Your roster">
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

/* ── available players: filters on top, the list scrolls ──────────── */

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
  const scroller = useRef<HTMLDivElement>(null)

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
  // A new filter: back to the top of the list.
  useEffect(() => { setShown(60); scroller.current?.scrollTo({ top: 0 }) }, [pos, team, q, sort, showTaken])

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
    <section className="flex-1 min-h-0 flex flex-col" aria-label="Available players">
      <div className="shrink-0 px-3 pt-2.5 pb-2 flex flex-wrap items-center gap-1.5 border-b border-white/[0.05]">
        <div role="tablist" aria-label="Position" className="grid grid-cols-5 gap-1 w-full sm:w-auto sm:flex">
          {(['ALL', ...POSITIONS] as const).map(p => (
            <button key={p} type="button" role="tab" aria-selected={pos === p} onClick={() => setPos(p)}
              className={`h-8 sm:w-11 rounded-lg text-xs font-bold transition ${pos === p ? (p === 'ALL' ? 'bg-fantasy-500/20 text-fantasy-100 ring-1 ring-fantasy-400/40' : `${POS_TONE[p].chip} border`) : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'}`}>
              {p === 'ALL' ? 'All' : p}
            </button>
          ))}
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search players" aria-label="Search players"
          className="flex-1 min-w-[120px] h-8 px-3 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[16px] sm:text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-fantasy-500/40" />
        <select value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"
          className="h-8 px-1.5 rounded-lg bg-zinc-900 border border-white/[0.08] text-xs text-zinc-200">
          <option value="ALL">All teams</option>
          {teams.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort by"
          className="h-8 px-1.5 rounded-lg bg-zinc-900 border border-white/[0.08] text-xs text-zinc-200">
          <option value="rank">Rank</option>
          <option value="position">Position</option>
          <option value="team">Team</option>
        </select>
        <label className="h-8 flex items-center gap-1 text-[11px] text-zinc-400 select-none">
          <input type="checkbox" checked={showTaken} onChange={e => setShowTaken(e.target.checked)} className="accent-fantasy-500" />Drafted
        </label>
      </div>

      <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3">
        {!pool ? (
          <div className="mt-3 space-y-1.5">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-12 rounded-xl" />)}</div>
        ) : !pool.length ? (
          <p className="mt-4 text-sm text-zinc-500 text-center py-6">The player pool isn&apos;t built yet.{league.isAdmin ? ' Build it from Admin.' : ''}</p>
        ) : (
          <>
            <p className="pt-2 text-[10px] text-zinc-500">{showTaken ? 'All players' : 'Still available'} · ranked by Sleeper&apos;s season-long fantasy rank</p>
            <ul className="divide-y divide-white/[0.05]">
              {list.slice(0, shown).map(p => {
                const t = taken.get(p.espn_id)
                const why = !t && clock ? whyNot(clockRoster, p) : null
                return (
                  <li key={p.espn_id} data-player={p.espn_id} className={`flex items-center gap-2.5 py-2 ${t ? 'opacity-45' : ''}`}>
                    <span className="w-7 text-right text-[11px] font-semibold text-zinc-500 tabular-nums shrink-0">{p.rank ?? '—'}</span>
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
            {list.length > shown && (
              <button type="button" onClick={() => setShown(s => s + 100)} className="mt-2 w-full h-9 rounded-lg bg-white/[0.04] text-xs font-semibold text-zinc-300 hover:bg-white/[0.08]">
                Show more ({list.length - shown} more)
              </button>
            )}
            {!list.length && <p className="mt-4 text-sm text-zinc-500 text-center py-4">Nobody matches.</p>}
          </>
        )}
      </div>

      {/* Fixed to the screen, in the middle. (It used to sit in a card with a
          blur behind it, which pins "fixed" to the card instead — so it showed
          up at the bottom of the long list. The panel has no blur on purpose.) */}
      {confirm && clock && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Confirm pick" onClick={() => !busy && setConfirm(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/[0.1] p-5 shadow-2xl animate-fade-in" onClick={e => e.stopPropagation()}>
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
