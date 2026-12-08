import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { useToast } from '@/components/Toast'
import FantasyHeader, { Loading } from '@/components/fantasy/FantasyHeader'
import { useLeague } from '@/components/fantasy/useLeague'
import { setPreview, usePreview } from '@/components/fantasy/preview'
import { MemberAvatar, NflLogo, NotFound } from '@/components/fantasy/ui'
import { totalPicks } from '@/lib/fantasy/rules'

/**
 * Running the league (the site admin only): who's in, the draft order, the
 * playoff teams, the player pool, the draft itself and the stats — and the
 * preview with sample players. This page always shows the real league.
 */

interface Person { id: string; name: string; email: string | null; avatar_url: string | null }
interface AdminView {
  season: number
  status: 'setup' | 'drafting' | 'drafted' | 'complete'
  playoffTeams: string[]
  poolBuiltAt: string | null
  statsSyncedAt: string | null
  pool: { players: number; ranked: number }
  picks: number
  members: { player_id: string; name: string; email: string | null; avatar_url: string | null; draft_slot: number | null }[]
  people: Person[]
  teams: { abbr: string; name: string; logo: string | null }[]
  seeds: { conference: string; seed: number; team: string }[]
  result?: unknown
}

const when = (iso: string | null) => iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'

// Admin as last read, so coming back to it shows it straight away (read again behind the scenes).
let keptView: { who: string; view: AdminView } | null = null

export default function FantasyAdmin() {
  const { league, state, reload } = useLeague({ real: true })
  const { token, account } = useBowlAuth()
  const toast = useToast()
  const who = account?.id ?? ''
  const [view, setViewState] = useState<AdminView | null>(() => (keptView?.who === who ? keptView.view : null))
  const setView = useCallback((v: AdminView) => { keptView = { who, view: v }; setViewState(v) }, [who])
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/fantasy/admin', { headers: { Authorization: `Bearer ${await token()}` } })
    if (res.ok) setView(await res.json())
  }, [token, setView])
  useEffect(() => { if (league?.isAdmin) load() }, [league?.isAdmin, load])

  const act = async (action: string, body: Record<string, unknown> = {}, done?: (v: AdminView) => string | null) => {
    setBusy(action)
    try {
      const res = await fetch('/api/fantasy/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ action, ...body }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
      setView(json)
      const msg = done?.(json)
      if (msg) toast.show(msg, 'success')
      reload()
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Something went wrong', 'error')
    } finally {
      setBusy('')
    }
  }

  if (state === 'notfound' || (league && !league.isAdmin)) return <NotFound />
  if (!league) return <Loading />

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <FantasyHeader league={league} title="Admin" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        {!view ? <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="skeleton h-32 rounded-2xl" />)}</div> : (
          <>
            <Status view={view} />
            <SamplePlayers season={view.season} />
            <Members view={view} me={league.me} busy={busy} act={act} />
            <Order view={view} busy={busy} act={act} />
            <Teams view={view} busy={busy} act={act} />
            <Pool view={view} busy={busy} act={act} />
            <Draft view={view} busy={busy} act={act} undo={async () => {
              setBusy('undo')
              try {
                const res = await fetch('/api/fantasy/draft', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ action: 'undo' }) })
                const json = await res.json()
                if (!res.ok) throw new Error(json.error ?? 'Could not undo')
                toast.show('Last pick taken back', 'success')
                await load(); reload()
              } catch (err) { toast.show(err instanceof Error ? err.message : 'Could not undo', 'error') } finally { setBusy('') }
            }} />
            <Stats view={view} busy={busy} act={act} />
          </>
        )}
      </main>
    </div>
  )
}

type Act = (action: string, body?: Record<string, unknown>, done?: (v: AdminView) => string | null) => Promise<void>
const card = 'glass-card rounded-2xl p-4'
const btn = 'press h-9 px-4 rounded-xl text-sm font-semibold transition disabled:opacity-50'
const primary = `${btn} bg-gradient-to-b from-fantasy-400 to-fantasy-600 text-zinc-950 hover:brightness-110`
const quiet = `${btn} bg-white/[0.06] text-zinc-200 hover:bg-white/[0.1]`

function Status({ view }: { view: AdminView }) {
  const steps = [
    { done: view.members.length >= 2, label: `Members (${view.members.length})` },
    { done: view.members.length > 0 && view.members.every(m => m.draft_slot), label: 'Draft order' },
    { done: view.playoffTeams.length > 0, label: `Playoff teams (${view.playoffTeams.length})` },
    { done: view.pool.players > 0, label: `Player pool (${view.pool.players})` },
    { done: view.status !== 'setup', label: view.status === 'setup' ? 'Start the draft' : view.status === 'drafting' ? `Drafting (${view.picks}/${totalPicks(view.members.length)})` : 'Draft done' },
  ]
  return (
    <section className={card} aria-label="Setup">
      <p className="text-sm font-bold text-white">Setting up the {view.season} playoffs</p>
      <ol className="mt-2 flex flex-wrap gap-1.5">
        {steps.map(s => <li key={s.label} className={`text-[11px] font-semibold px-2 py-1 rounded-full border ${s.done ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-white/[0.08] text-zinc-400'}`}>{s.done ? '✓ ' : ''}{s.label}</li>)}
      </ol>
    </section>
  )
}

function SamplePlayers({ season }: { season: number }) {
  const router = useRouter()
  const preview = usePreview()
  const last = `${season - 1}–${String(season).slice(-2)}`
  if (preview.stage) {
    return (
      <section aria-label="Preview with sample players" className="rounded-2xl p-4 space-y-3 border bg-fantasy-500/[0.06] border-fantasy-500/25">
        <div>
          <p className="text-sm font-semibold text-white">Sample players are on</p>
          <p className="text-xs text-zinc-400 mt-1">
            Every team is filled with players from the {last} playoffs, with their real stats and points, so you can see Home, Draft and Teams.
            Only you see it; everyone else still sees the real league, and nothing is saved. This page always shows the real league.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => router.push('/fantasy')} className={primary}>See the preview</button>
          <button type="button" onClick={() => setPreview({ stage: null, mine: [] })} className={quiet}>Remove sample players</button>
        </div>
      </section>
    )
  }
  return (
    <section aria-label="Preview with sample players" className={`${card} space-y-3`}>
      <div>
        <h2 className="text-sm font-bold text-white">Preview with sample players</h2>
        <p className="text-xs text-zinc-400 mt-1">
          Fill every team with players from the {last} playoffs, with their real stats and points, to see how Home, Draft and Teams look —
          mid-draft (try the draft yourself), mid-playoffs with a game live, and after the Super Bowl.
          Only you see it, nothing is saved, and the real league isn&apos;t touched.
        </p>
      </div>
      <button type="button" onClick={() => { setPreview({ stage: 'playoffs', mine: [] }); router.push('/fantasy') }} className={primary}>Fill sample players</button>
    </section>
  )
}

function Members({ view, me, busy, act }: { view: AdminView; me: string; busy: string; act: Act }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(view.members.map(m => m.player_id)))
  const [q, setQ] = useState('')
  useEffect(() => setPicked(new Set(view.members.map(m => m.player_id))), [view.members])
  const locked = view.status !== 'setup'
  const people = view.people.filter(p => !q.trim() || `${p.name} ${p.email ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  const changed = picked.size !== view.members.length || view.members.some(m => !picked.has(m.player_id))
  return (
    <section className={card} aria-label="Members">
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-bold text-white">Members</h2><span className="text-[11px] text-zinc-500">{picked.size} chosen · from Bowl Pick&apos;em accounts</span></div>
      <p className="text-[11px] text-zinc-500 mt-0.5">Only these people can see the league. Everyone else gets a &quot;page not found&quot;.</p>
      {!locked && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className="mt-2 w-full h-9 px-3 rounded-lg bg-white/[0.04] border border-white/[0.08] text-sm text-white placeholder-zinc-500" />}
      <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-white/[0.04]">
        {(locked ? view.people.filter(p => picked.has(p.id)) : people).map(p => (
          <li key={p.id}>
            <label className="flex items-center gap-2.5 py-2 cursor-pointer">
              <input type="checkbox" checked={picked.has(p.id)} disabled={locked || p.id === me}
                onChange={e => { const s = new Set(picked); if (e.target.checked) s.add(p.id); else s.delete(p.id); setPicked(s) }} className="accent-fantasy-500 w-4 h-4" />
              <MemberAvatar name={p.name} url={p.avatar_url} size={26} />
              <span className="min-w-0"><span className="block text-sm text-white truncate">{p.name}{p.id === me ? ' (you)' : ''}</span><span className="block text-[11px] text-zinc-500 truncate">{p.email}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {!locked && <button type="button" disabled={!changed || !!busy} onClick={() => act('members', { ids: Array.from(picked) }, v => `${v.members.length} members`)} className={`${primary} mt-3`}>{busy === 'members' ? 'Saving…' : 'Save members'}</button>}
    </section>
  )
}

function Order({ view, busy, act }: { view: AdminView; busy: string; act: Act }) {
  const initial = () => view.members.slice().sort((a, b) => (a.draft_slot ?? 99) - (b.draft_slot ?? 99) || a.name.localeCompare(b.name)).map(m => m.player_id)
  const [order, setOrder] = useState<string[]>(initial)
  useEffect(() => setOrder(initial()), [view.members]) // eslint-disable-line react-hooks/exhaustive-deps
  const locked = view.status !== 'setup'
  const byId = new Map(view.members.map(m => [m.player_id, m]))
  const move = (i: number, d: number) => { const o = order.slice(); [o[i], o[i + d]] = [o[i + d], o[i]]; setOrder(o) }
  const saved = view.members.every(m => m.draft_slot === order.indexOf(m.player_id) + 1)
  return (
    <section className={card} aria-label="Draft order">
      <h2 className="text-sm font-bold text-white">Draft order</h2>
      <p className="text-[11px] text-zinc-500 mt-0.5">First pick at the top. It snakes: the order flips every round.</p>
      <ol className="mt-2 space-y-1.5">
        {order.map((id, i) => {
          const m = byId.get(id)
          if (!m) return null
          return (
            <li key={id} className="flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5" data-order={id}>
              <span className="w-5 text-right text-sm font-bold text-fantasy-300 tabular-nums">{i + 1}</span>
              <MemberAvatar name={m.name} url={m.avatar_url} size={24} />
              <span className="flex-1 text-sm text-white truncate">{m.name}</span>
              {!locked && <>
                <button type="button" aria-label={`Move ${m.name} up`} disabled={!i} onClick={() => move(i, -1)} className="w-8 h-8 rounded-lg bg-white/[0.05] text-zinc-300 disabled:opacity-30">↑</button>
                <button type="button" aria-label={`Move ${m.name} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)} className="w-8 h-8 rounded-lg bg-white/[0.05] text-zinc-300 disabled:opacity-30">↓</button>
              </>}
            </li>
          )
        })}
      </ol>
      {!locked && <button type="button" disabled={(saved && view.members.every(m => m.draft_slot)) || !!busy} onClick={() => act('order', { ids: order }, () => 'Draft order saved')} className={`${primary} mt-3`}>{busy === 'order' ? 'Saving…' : 'Save order'}</button>}
    </section>
  )
}

function Teams({ view, busy, act }: { view: AdminView; busy: string; act: Act }) {
  const [chosen, setChosen] = useState<Set<string>>(new Set(view.playoffTeams))
  useEffect(() => setChosen(new Set(view.playoffTeams)), [view.playoffTeams])
  const locked = view.status !== 'setup'
  const changed = chosen.size !== view.playoffTeams.length || view.playoffTeams.some(t => !chosen.has(t))
  return (
    <section className={card} aria-label="Playoff teams">
      <div className="flex items-baseline justify-between gap-2"><h2 className="text-sm font-bold text-white">Playoff teams</h2><span className={`text-[11px] ${chosen.size === 14 ? 'text-emerald-300' : 'text-zinc-500'}`}>{chosen.size} of 14</span></div>
      {view.seeds.length > 0 && (
        <div className="mt-2 rounded-xl bg-white/[0.03] border border-white/[0.06] p-2.5">
          <p className="text-[11px] text-zinc-400">ESPN&apos;s seeds right now{view.status === 'setup' ? ' — final once Week 18 is played' : ''}:</p>
          {['AFC', 'NFC'].map(c => (
            <p key={c} className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300">
              <span className="font-bold text-zinc-400 w-8">{c}</span>
              {view.seeds.filter(s => s.conference === c).map(s => <span key={s.team} className="inline-flex items-center gap-1"><span className="text-zinc-500">{s.seed}</span><NflLogo team={s.team} size={14} />{s.team}</span>)}
            </p>
          ))}
          {!locked && <button type="button" onClick={() => setChosen(new Set(view.seeds.map(s => s.team)))} className={`${quiet} mt-2 h-8 text-xs`}>Use these 14</button>}
        </div>
      )}
      <div className="mt-2 grid grid-cols-4 sm:grid-cols-8 gap-1.5">
        {view.teams.map(t => {
          const on = chosen.has(t.abbr)
          return (
            <button key={t.abbr} type="button" disabled={locked} aria-pressed={on} title={t.name}
              onClick={() => { const s = new Set(chosen); if (on) s.delete(t.abbr); else s.add(t.abbr); setChosen(s) }}
              className={`flex flex-col items-center gap-0.5 rounded-lg border py-1.5 text-[10px] font-bold transition ${on ? 'border-fantasy-400/60 bg-fantasy-500/15 text-white' : 'border-white/[0.06] text-zinc-500 opacity-60 hover:opacity-100'}`}>
              <NflLogo team={t.abbr} size={22} />{t.abbr}
            </button>
          )
        })}
      </div>
      {!locked && <button type="button" disabled={!changed || !!busy} onClick={() => act('teams', { teams: Array.from(chosen) }, v => `${v.playoffTeams.length} playoff teams saved — now build the player pool`)} className={`${primary} mt-3`}>{busy === 'teams' ? 'Saving…' : 'Save teams'}</button>}
    </section>
  )
}

function Pool({ view, busy, act }: { view: AdminView; busy: string; act: Act }) {
  return (
    <section className={card} aria-label="Player pool">
      <h2 className="text-sm font-bold text-white">Player pool</h2>
      <p className="text-xs text-zinc-400 mt-1">
        {view.pool.players
          ? <>{view.pool.players} players ({view.pool.ranked} ranked by Sleeper) from {view.playoffTeams.length} teams · built {when(view.poolBuiltAt)}</>
          : 'Not built yet.'}
      </p>
      <p className="text-[11px] text-zinc-500 mt-1">Every QB, RB, WR and TE on the playoff teams&apos; ESPN rosters — injured players too, tagged — ranked by Sleeper&apos;s season-long fantasy rank. Build it again any time before or during the draft to refresh rosters, ranks and injuries.</p>
      {(view.status === 'setup' || view.status === 'drafting') && (
        <button type="button" disabled={!view.playoffTeams.length || !!busy}
          onClick={() => act('pool', {}, v => { const r = v.result as { players: number; ranked: number } | null; return r ? `Pool: ${r.players} players, ${r.ranked} ranked` : null })}
          className={`${primary} mt-3`}>{busy === 'pool' ? 'Building… (about 20 seconds)' : view.pool.players ? 'Refresh the pool' : 'Build the pool'}</button>
      )}
    </section>
  )
}

function Draft({ view, busy, act, undo }: { view: AdminView; busy: string; act: Act; undo: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <section className={card} aria-label="Draft controls">
      <h2 className="text-sm font-bold text-white">The draft</h2>
      {view.status === 'setup' ? (
        <>
          <p className="text-xs text-zinc-400 mt-1">Starting tells whoever picks first that they&apos;re up (push and email). Members, order and teams lock once it starts.</p>
          <button type="button" disabled={!!busy} onClick={() => act('start', {}, () => 'The draft is on!')} className={`${primary} mt-3`}>{busy === 'start' ? 'Starting…' : 'Start the draft'}</button>
        </>
      ) : (
        <>
          <p className="text-xs text-zinc-400 mt-1">{view.picks} of {totalPicks(view.members.length)} picks made. On the Draft page you can pick for whoever&apos;s on the clock.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!view.picks || !!busy || view.status === 'complete'} onClick={undo} className={quiet}>{busy === 'undo' ? 'Undoing…' : 'Undo the last pick'}</button>
            {!sure
              ? <button type="button" disabled={!!busy} onClick={() => setSure(true)} className={`${btn} bg-red-500/10 text-red-300 hover:bg-red-500/20`}>Reset the draft…</button>
              : <button type="button" disabled={!!busy} onClick={() => { setSure(false); act('reset', {}, () => 'Draft reset — back to setup') }} className={`${btn} bg-red-600 text-white`}>Yes — clear every pick</button>}
          </div>
        </>
      )}
    </section>
  )
}

function Stats({ view, busy, act }: { view: AdminView; busy: string; act: Act }) {
  return (
    <section className={card} aria-label="Stats">
      <h2 className="text-sm font-bold text-white">Stats</h2>
      <p className="text-xs text-zinc-400 mt-1">Last read from ESPN: {when(view.statsSyncedAt)}. Once the draft is done this runs on its own: every 10 seconds while someone&apos;s watching a game, every 10 minutes otherwise, and finished games are re-checked for stat corrections.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={!!busy} onClick={() => act('sync', {}, v => { const r = v.result as { games: number; read: string[]; corrections: number } | null; return r ? `${r.games} playoff games · ${r.read.length} box scores read${r.corrections ? ` · ${r.corrections} corrections` : ''}` : null })} className={quiet}>{busy === 'sync' ? 'Reading…' : 'Read stats now'}</button>
        <button type="button" disabled={!!busy} onClick={() => act('sync', { sweep: true }, v => { const r = v.result as { read: string[]; corrections: number } | null; return r ? `Re-checked ${r.read.length} games${r.corrections ? ` · ${r.corrections} corrections` : ' · no changes'}` : null })} className={quiet}>Re-check every game</button>
      </div>
    </section>
  )
}
