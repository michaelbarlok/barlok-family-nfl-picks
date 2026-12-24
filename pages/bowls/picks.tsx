import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { PHASES, offSheetLabel, pickSections, sectionOfPhase, type BowlGame, type BowlTeam, type PickSection, type SectionKey } from '@/lib/bowls/sheet'
import { isDecided } from '@/lib/bowls/scoring'
import { cleanPicks, indexGames, optionsFor, progress, type PickMap, type Progress } from '@/lib/bowls/bracket'
import { countdown, kickoffText, lockText } from '@/lib/bowls/format'
import { useToast } from '@/components/Toast'
import BowlHeader from '@/components/bowls/BowlHeader'
import BowlRules from '@/components/bowls/BowlRules'
import { PHASE_TONE, TeamLogo, fullTeamName } from '@/components/bowls/ui'
import { LiveTag } from '@/components/bowls/live'
import { scoreOf, type BowlLive } from '@/lib/bowls/live'
import { useBowlLive } from '@/lib/bowls/useBowlLive'

interface SheetData {
  season: number
  status: 'setup' | 'open' | 'locked' | 'complete'
  lockAt: string | null
  inSeason: boolean
  player?: { id: string; name: string }
  proxy?: boolean
  /** Sample teams are on — a preview everyone in the season can try. */
  sample?: boolean
  /** Picking for a managed player you make picks for. */
  managed?: boolean
  /** The admin, who may change someone's picks after the lock. */
  override?: boolean
  canEdit?: boolean
  managing?: Managed[]
  games: BowlGame[]
  picks?: PickMap
  best5?: string[]
  titleTotal?: number | null
  enteredByAdmin?: number
  /** Bowls that came off the pick'em, with this player's pick and Best 5 star on them. */
  canceled?: CanceledGame[]
}

interface CanceledGame { game: BowlGame; pick: string | null; best5: boolean }

interface Managed { id: string; name: string; avatar_url: string | null }

interface Pending { picks: Record<string, string | null>; best5?: string[]; titleTotal?: number | null }
const emptyPending = (): Pending => ({ picks: {} })
const hasChanges = (p: Pending) => Object.keys(p.picks).length > 0 || p.best5 !== undefined || p.titleTotal !== undefined
/** A save that didn't go through (no connection, server hiccup) goes back in line under anything tapped since. */
const putBack = (failed: Pending, later: Pending): Pending => ({
  picks: { ...failed.picks, ...later.picks },
  best5: later.best5 !== undefined ? later.best5 : failed.best5,
  titleTotal: later.titleTotal !== undefined ? later.titleTotal : failed.titleTotal,
})
// How long to wait before trying a failed save again: 2s, 5s, 10s, then every 20s.
const RETRY_MS = [2000, 5000, 10000, 20000]

/**
 * My Picks — the Bowl Pick'em sheet.
 *
 * Pick a winner for every game, star your Best 5, and guess the title game's
 * total. The playoff is your own bracket: a quarterfinal is the bye team
 * against whoever you picked in the first round, and so on to the champion.
 * Everything saves as you go and locks at the first kickoff.
 *
 * Someone who makes a managed player's picks (a kid without a phone) gets a
 * tab for each, like the NFL side: My Picks | 👤 Dani. The bowl admin can open
 * anyone's picks (?for=) to enter picks they sent in.
 *
 * Each player's picks get their own instance of the page (keyed on ?for=), so
 * a save still on its way when you switch tabs goes to the player it was for.
 */
export default function BowlPicks() {
  const router = useRouter()
  const forId = typeof router.query.for === 'string' && router.query.for ? router.query.for : undefined
  const [managing, setManaging] = useState<Managed[]>([])
  return <PicksFor key={forId ?? 'me'} forId={forId} managing={managing} onManaging={setManaging} />
}

function PicksFor({ forId, managing, onManaging }: { forId?: string; managing: Managed[]; onManaging: (m: Managed[]) => void }) {
  const router = useRouter()
  const { loading, account, token } = useBowlAuth()
  const toast = useToast()

  const [data, setData] = useState<SheetData | null>(null)
  const [error, setError] = useState('')
  const [picks, setPicks] = useState<PickMap>({})
  const [best5, setBest5] = useState<string[]>([])
  const [total, setTotal] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const pending = useRef<Pending>(emptyPending())
  const inFlight = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tries = useRef(0)

  useEffect(() => {
    if (!loading && !account) router.replace('/bowls/login')
  }, [loading, account, router])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bowls/sheet${forId ? `?for=${encodeURIComponent(forId)}` : ''}`, { headers: { Authorization: `Bearer ${await token()}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not load your picks')
      onManaging(json.managing ?? [])
      setData(json)
      setPicks(json.picks ?? {})
      setBest5(json.best5 ?? [])
      setTotal(json.titleTotal == null ? '' : String(json.titleTotal))
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your picks')
    }
  }, [forId, token, onManaging])

  useEffect(() => { if (account && router.isReady) load() }, [account, router.isReady, load])

  const games = useMemo(() => data?.games ?? [], [data])
  const byId = useMemo(() => indexGames(games), [games])
  // Once games are being played, each card shows its live score.
  const live = useBowlLive(data?.status === 'locked' ? games : undefined)

  // One phase at a time, by tab. Opens where you left off — the first phase
  // with a game still to pick — or, once picks lock, on the phase being
  // played. A link can ask for one (?phase=).
  const sections = useMemo(() => pickSections(games), [games])
  const [phaseTab, setPhaseTab] = useState<SectionKey | null>(null)
  useEffect(() => {
    if (phaseTab || !data || !sections.length) return
    const asked = router.query.phase
    if (typeof asked === 'string' && sections.some(sec => sec.key === asked)) { setPhaseTab(asked as SectionKey); return }
    if (data.status === 'setup' || data.status === 'open') {
      setPhaseTab((sections.find(sec => sec.games.some(g => !picks[g.id])) ?? sections[0]).key)
      return
    }
    const next = [...games].filter(g => !isDecided(g) && g.kickoff_time).sort((a, b) => a.kickoff_time!.localeCompare(b.kickoff_time!))[0]
    setPhaseTab((next && sections.find(sec => sec.games.some(g => g.id === next.id))?.key) ?? sections[sections.length - 1].key)
  }, [phaseTab, data, sections, games, picks, router.query.phase])
  const chooseTab = (key: SectionKey) => {
    setPhaseTab(key)
    router.replace({ pathname: router.pathname, query: { ...router.query, phase: key } }, undefined, { shallow: true, scroll: false })
    // Start the phase from its top, just under the pinned header.
    requestAnimationFrame(() => {
      const el = document.getElementById('phase-panel')
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
    })
  }
  const lockPassed = !!data?.lockAt && now >= Date.parse(data.lockAt)
  // Before picks open only the admin sees the games: a preview to tap around
  // in, where nothing is saved.
  const preview = data?.status === 'setup'
  const previewRef = useRef(false)
  previewRef.current = preview
  const editable = preview || (!!data?.canEdit && (!lockPassed || !!data?.override))

  // The moment the last game is picked, say what's still missing.
  const allPickedRef = useRef<boolean | null>(null)
  // Scrolled down: the header's name and tabs slide away, and the phase tabs
  // drop their points line, so more of the games show.
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    if (!data || !games.length) return
    const p = progress(games, picks, best5, total === '' ? null : Number(total))
    const all = p.total > 0 && p.picked === p.total
    if (allPickedRef.current === false && all && !p.complete && editable) {
      const need = [
        p.best5 < p.best5Needed && `star ${p.best5Needed - p.best5} more for your Best 5`,
        p.needsTotal && !p.hasTotal && 'enter the National Championship total',
      ].filter(Boolean)
      toast.show(`All ${p.total} games picked! Now ${need.join(' and ')}.`, 'success')
    }
    allPickedRef.current = all
  }, [data, games, picks, best5, total, editable, toast])

  // One save at a time; taps made meanwhile go in the next one.
  //
  // A save that can't get through (no signal, the app sent to the background
  // mid-save, a server hiccup) is never dropped: it goes back in line and is
  // tried again — on a timer, when the connection comes back, and when the
  // app is opened again — and the page says "Not saved" until it lands. Only
  // a save the server turns down (say, picks just locked) is let go, and then
  // the page reloads what's really saved.
  const flush = useCallback(async () => {
    if (inFlight.current) return
    const p = pending.current
    if (!hasChanges(p)) return
    if (retry.current) { clearTimeout(retry.current); retry.current = null }
    pending.current = emptyPending()
    inFlight.current = true
    setSaving(true)
    let again = false
    try {
      let res: Response
      try {
        res = await fetch('/api/bowls/picks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({
          ...(forId ? { for: forId } : {}),
          ...(Object.keys(p.picks).length ? { picks: p.picks } : {}),
          ...(p.best5 !== undefined ? { best5: p.best5 } : {}),
          ...(p.titleTotal !== undefined ? { titleTotal: p.titleTotal } : {}),
          }),
        })
      } catch {
        res = new Response(null, { status: 599 }) // never reached the server
      }
      const json = await res.json().catch(() => ({}))
      if (res.ok) {
        tries.current = 0
        setSaveFailed(false)
        if (!hasChanges(pending.current)) {
          setPicks(json.picks)
          setBest5(json.best5)
        }
      } else if (res.status >= 500 || res.status === 401 || res.status === 408 || res.status === 429) {
        // Didn't get through: keep it and try again.
        pending.current = putBack(p, pending.current)
        if (tries.current === 0) toast.show("Couldn't save — check your connection. Your picks are kept and will save on their own.", 'error')
        tries.current += 1
        setSaveFailed(true)
        again = true
      } else {
        // Turned down: show what's really saved.
        toast.show(json.error ?? 'Could not save', 'error')
        tries.current = 0
        setSaveFailed(false)
        pending.current = emptyPending()
        await load()
      }
    } finally {
      inFlight.current = false
      setSaving(false)
      if (again) {
        retry.current = setTimeout(flush, RETRY_MS[Math.min(tries.current - 1, RETRY_MS.length - 1)])
      } else if (hasChanges(pending.current)) flush()
    }
  }, [forId, token, toast, load])

  // Picks and stars save the moment you tap (like NFL picks); the total waits
  // for you to stop typing.
  const queue = useCallback((delay = 0) => {
    if (previewRef.current) { pending.current = emptyPending(); return }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, delay)
  }, [flush])

  const choose = (game: BowlGame, team: BowlTeam) => {
    if (!editable || picks[game.id] === team.id) return
    const { picks: next, cleared } = cleanPicks(games, { ...picks, [game.id]: team.id })
    setPicks(next)
    pending.current.picks[game.id] = team.id
    for (const id of cleared) pending.current.picks[id] = null
    // A star stays only on a picked game, so it comes off with a cleared pick.
    const unstarred = best5.filter(id => cleared.includes(id))
    if (unstarred.length) {
      const nextBest = best5.filter(id => !cleared.includes(id))
      setBest5(nextBest)
      pending.current.best5 = nextBest
    }
    if (cleared.length) {
      toast.show(`That changes your bracket — ${cleared.length} later playoff ${cleared.length === 1 ? 'pick was' : 'picks were'} cleared${unstarred.length ? ` (and ${unstarred.length === 1 ? 'its' : 'their'} Best 5 ${unstarred.length === 1 ? 'star' : 'stars'})` : ''}. Pick ${cleared.length === 1 ? 'it' : 'them'} again.`, 'info')
    }
    queue()
  }

  const toggleStar = (game: BowlGame) => {
    if (!editable) return
    const has = best5.includes(game.id)
    // Like Best 3: pick the game first, then star it.
    if (!has && !picks[game.id]) {
      toast.show('Pick a team in that game first, then star it.', 'info')
      return
    }
    if (!has && best5.length >= 5) {
      toast.show('You have your Best 5 — unstar one to swap it out.', 'info')
      document.getElementById('best5-bar')?.animate?.(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }],
        { duration: 380 })
      return
    }
    const next = has ? best5.filter(id => id !== game.id) : [...best5, game.id]
    setBest5(next)
    pending.current.best5 = next
    queue()
  }

  const changeTotal = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '').slice(0, 3)
    setTotal(clean)
    pending.current.titleTotal = clean === '' ? null : Math.min(250, parseInt(clean, 10))
    queue(700)
  }

  // Save anything waiting before the page goes away — or the app goes to the
  // background, where a phone may never come back to it.
  useEffect(() => {
    const now = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; flush() } }
    const onHide = () => { if (document.visibilityState === 'hidden') now() }
    // Back in the app, or back online: anything not saved goes now. With
    // nothing waiting, re-read what's saved, so a phone that sat in the
    // background never shows picks the server doesn't have.
    const onBack = () => {
      if (document.visibilityState !== 'visible') return
      if (hasChanges(pending.current)) flush()
      else if (!inFlight.current && !previewRef.current) load()
    }
    const onOnline = () => { if (hasChanges(pending.current)) flush() }
    document.addEventListener('visibilitychange', onHide)
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('online', onOnline)
    window.addEventListener('pagehide', now)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pagehide', now)
      if (retry.current) { clearTimeout(retry.current); retry.current = null }
      now()
    }
  }, [flush, load])

  // Not saved yet: closing or refreshing asks first, and tapping away to
  // another page checks too — the picks only live on this screen until then.
  useEffect(() => {
    if (!saveFailed) return
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || e.defaultPrevented || e.button !== 0) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      if (!window.confirm("Some of your picks aren't saved yet (no connection). Leave anyway? They'll be lost.")) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [saveFailed])

  // Leaving My Picks with the Best 5 or the title-game total still to do:
  // stop at a "before you go" sheet (in-app links), and ask the browser to
  // confirm on close or refresh. Once they choose "Leave anyway" it lets them
  // go for the rest of this visit. (A phone app swiped closed can't be
  // stopped — Home's "Finish your picks" and the reminders cover that.)
  const [leaveTo, setLeaveTo] = useState<string | null>(null)
  const letGo = useRef(false)
  const extrasLeft = useMemo(() => {
    if (!data || !games.length || !editable || preview || (data.proxy && !data.managed)) return false
    const p = progress(games, picks, best5, total === '' ? null : Number(total))
    return p.picked > 0 && (p.best5 < p.best5Needed || (p.needsTotal && !p.hasTotal))
  }, [data, games, picks, best5, total, editable, preview])
  useEffect(() => {
    if (!extrasLeft) return
    const onClick = (e: MouseEvent) => {
      if (letGo.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      e.preventDefault()
      e.stopPropagation()
      setLeaveTo(url.pathname + url.search + url.hash)
    }
    const onUnload = (e: BeforeUnloadEvent) => {
      if (letGo.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [extrasLeft])

  if (loading || !account || (!data && !error)) {
    return (
      <div className="min-h-screen bg-zinc-950">
        <BowlHeader subtitle="My Picks" />
        <main className="max-w-3xl mx-auto px-4 py-6 space-y-3">
          <PlayerTabs managing={managing} forId={forId} />
          <div className="skeleton h-14 rounded-2xl" />
          {[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-28 rounded-2xl" />)}
        </main>
      </div>
    )
  }

  const titleGame = games.find(g => g.phase === 'title')
  const tab = sections.find(sec => sec.key === phaseTab) ?? sections[0]
  // From the Best 5 list: open the game's phase and bring the game into view.
  const openGame = (id: string) => {
    const sec = sections.find(x => x.games.some(g => g.id === id))
    if (sec && sec.key !== tab?.key) chooseTab(sec.key)
    setTimeout(() => document.querySelector(`[data-game="${id}"]`)?.scrollIntoView({ block: 'center' }), 80)
  }
  const prog = progress(games, picks, best5, total === '' ? null : Number(total))
  // Every game picked, but the Best 5 or the title-game total still to do.
  const finishing = editable && prog.total > 0 && prog.picked === prog.total && !prog.complete
  // "Show me" / the tracker's label: the tracker is pinned, so flash it and say how.
  const showBest5 = () => {
    document.getElementById('best5-bar')?.animate?.(
      [{ boxShadow: '0 0 0 0 rgba(234,179,8,0)' }, { boxShadow: '0 0 0 3px rgba(234,179,8,0.75)' }, { boxShadow: '0 0 0 0 rgba(234,179,8,0)' }], { duration: 1400 })
    const left = prog.best5Needed - prog.best5
    toast.show(left > 0
      ? `Tap ☆ Best 5 on ${left === 1 ? 'one more game' : `${left} more games`} you've picked — your Best 5 record is the first tiebreaker.`
      : 'Your Best 5 is set — tap a star again to swap one out.', 'info')
  }
  const focusTotal = () => {
    const sec = sections.find(x => x.games.some(g => g.phase === 'title'))
    if (sec && sec.key !== tab?.key) chooseTab(sec.key)
    setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>('input[aria-label="Total points in the title game"]')
      el?.scrollIntoView({ block: 'center' })
      el?.focus({ preventScroll: true })
    }, 80)
  }
  const left = data?.lockAt ? countdown(data.lockAt, now) : null
  const firstName = data?.player?.name.split(' ')[0] ?? ''
  // A managed player's page reads like your own, in their name.
  const asManager = !!data?.managed

  const message = (icon: string, title: string, body?: React.ReactNode) => (
    <div className="glass-card rounded-2xl p-6 text-center">
      <p className="text-3xl mb-2">{icon}</p>
      <p className="text-white font-medium">{title}</p>
      {body && <div className="text-sm text-zinc-400 mt-2">{body}</div>}
    </div>
  )

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <BowlHeader subtitle={data?.proxy ? `Picks for ${data.player?.name}` : 'My Picks'} collapsible onCollapse={setCompact}>
      {data && data.inSeason && games.length > 0 && (
        <div className="border-t border-white/[0.06]">
          <div className="max-w-3xl mx-auto px-4 py-2 flex items-center gap-2 text-[11px]">
            <span className={`font-semibold px-2 py-1 rounded-full ${prog.picked === prog.total ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/[0.06] text-zinc-200'}`}>
              {prog.picked}/{prog.total} picks
            </span>
            {prog.needsTotal && (
              <button type="button" onClick={focusTotal} aria-label={prog.hasTotal ? 'Title-game total entered' : 'Title-game total not entered'}
                className={`press font-semibold px-2 py-1 rounded-full ${prog.hasTotal ? 'bg-emerald-500/15 text-emerald-300' : finishing ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/60' : 'bg-white/[0.06] text-zinc-200'}`}>
                Total {prog.hasTotal ? '✓' : '—'}
              </button>
            )}
            <span className="ml-auto text-zinc-500 truncate" aria-live="polite">
              {preview ? 'Preview' : saving ? 'Saving…' : saveFailed ? <span className="text-red-300 font-semibold">Not saved</span> : editable && left ? `Due in ${left}` : lockPassed ? 'Locked' : ''}
            </span>
          </div>
          {sections.length > 1 && tab && (
            <div className="max-w-3xl mx-auto px-4 pb-2.5">
              <PhaseTabs sections={sections} current={tab.key} picks={picks} onChange={chooseTab} compact={compact} />
            </div>
          )}
          {prog.best5Needed > 0 && (editable || best5.length > 0) && (
            <div className="max-w-3xl mx-auto px-4 pb-2.5 -mt-1">
              <Best5Bar games={games} byId={byId} picks={picks} best5={best5} needed={prog.best5Needed}
                warn={finishing && prog.best5 < prog.best5Needed} onOpen={openGame} onHelp={showBest5} />
            </div>
          )}
        </div>
      )}
      </BowlHeader>

      <main className="max-w-3xl mx-auto px-4 py-4 space-y-3 animate-fade-in">
        <PlayerTabs managing={managing} forId={forId} />
        {error ? message('⚠️', error) : !data ? null : !data.inSeason ? (
          message('🏆', "You're not in this year's Bowl Pick'em yet", <Link href="/bowls" className="text-yellow-400 hover:text-yellow-300">Go to the Bowl Pick&apos;em home to join</Link>)
        ) : games.length === 0 ? (
          message('🗓️', "Picks aren't open yet", 'They open once the College Football Playoff field is set on Selection Sunday. All picks are due at the first kickoff.')
        ) : (
          <>
            {asManager && (
              <div className="rounded-2xl px-4 py-2.5 bg-sky-500/10 border border-sky-500/20 flex items-center gap-2 text-sm text-sky-200">
                <span aria-hidden>👤</span>
                <span>Picking for <strong>{data.player?.name}</strong></span>
              </div>
            )}
            {data.proxy && !asManager && (
              <div className="rounded-2xl px-4 py-3 bg-yellow-500/10 border border-yellow-500/25 flex items-center gap-3">
                <p className="flex-1 text-sm text-yellow-100">
                  Entering picks for <strong>{data.player?.name}</strong>
                  {lockPassed && <span className="block text-xs text-yellow-200/80 mt-0.5">Picks are locked — you&apos;re changing them after the deadline.</span>}
                </p>
                <Link href="/bowls/admin" className="shrink-0 text-xs font-semibold text-yellow-300 hover:text-yellow-200">Done</Link>
              </div>
            )}
            {data.status === 'setup' && (
              data.sample ? (
                <div className="rounded-2xl px-4 py-3 bg-sky-500/10 border border-sky-500/20 text-sm text-sky-100">
                  <strong>Preview with sample teams.</strong> These are last season&apos;s bowl matchups, to show how the pick&apos;em works —
                  tap around all you like: nothing here is saved. Real picks open once the playoff field is set on Selection Sunday.
                </div>
              ) : (
                <div className="rounded-2xl px-4 py-3 bg-white/[0.04] border border-white/[0.08] text-sm text-zinc-300">
                  Preview — picks aren&apos;t open yet, and players can&apos;t see these games. Tap around all you like: nothing here is saved.
                </div>
              )
            )}
            {saveFailed && (
              <div role="alert" className="rounded-2xl px-4 py-3 bg-red-500/10 border border-red-500/30 text-sm text-red-100 flex items-center gap-3">
                <span className="flex-1">
                  <strong>⚠️ Some picks aren&apos;t saved yet.</strong> No connection — they&apos;re kept here and will save on their own. Keep the app open until this goes away.
                </span>
                <button type="button" onClick={() => flush()} disabled={saving}
                  className="press shrink-0 rounded-full bg-red-400/90 hover:bg-red-300 text-zinc-950 text-xs font-bold px-3 py-1.5 disabled:opacity-50">
                  {saving ? 'Saving…' : 'Try again'}
                </button>
              </div>
            )}
            {(!data.proxy || asManager) && data.status !== 'setup' && (
              lockPassed && !(asManager && data.override) ? (
                <div className="rounded-2xl px-4 py-3 bg-white/[0.04] border border-white/[0.08] text-sm text-zinc-300">
                  🔒 Picks locked {data.lockAt ? lockText(data.lockAt) : ''}. Here are {asManager ? `${firstName}'s` : 'yours'} — <Link href="/bowls/all-picks" className="font-semibold text-yellow-500 hover:text-yellow-400">see everyone&apos;s in All Picks</Link>.
                </div>
              ) : lockPassed ? (
                <div className="rounded-2xl px-4 py-3 bg-yellow-500/10 border border-yellow-500/25 text-sm text-yellow-100">
                  Picks are locked — you&apos;re changing {firstName}&apos;s after the deadline.
                </div>
              ) : finishing ? (
                <FinishUp prog={prog} onBest5={showBest5} onTotal={focusTotal} whose={asManager ? `${firstName}'s` : 'Your'} />
              ) : prog.complete && !saveFailed ? (
                <div className="rounded-2xl px-4 py-3 bg-emerald-500/10 border border-emerald-500/20 text-sm text-emerald-200">
                  {asManager
                    ? <>✓ {firstName}&apos;s picks are all in. You can change anything until {data.lockAt ? lockText(data.lockAt) : 'the first kickoff'}.</>
                    : <>✓ Your picks are all in, {firstName}. You can change anything until {data.lockAt ? lockText(data.lockAt) : 'the first kickoff'}.</>}
                </div>
              ) : prog.picked === 0 ? (
                // How it works — until the first pick. After that the tabs, the
                // Best 5 tracker and the countdown up top say it all.
                <div className="rounded-2xl px-4 py-3 bg-gradient-to-br from-yellow-500/[0.10] to-transparent border border-yellow-500/25 text-sm text-zinc-200 space-y-1">
                  <p>
                    Pick every game, star your <strong>Best 5</strong> and guess the title game&apos;s total. All picks are due{' '}
                    <strong>{data.lockAt ? lockText(data.lockAt) : 'at the first kickoff'}</strong>.
                  </p>
                  <p className="text-xs text-zinc-400">
                    Best 5: pick a game, then tap its ☆ Best 5 — any five games. Your Best 5 record is the first tiebreaker, and empty spots count as losses.
                  </p>
                </div>
              ) : null
            )}
            {!!data.enteredByAdmin && !data.proxy && (
              <p className="text-xs text-zinc-500 px-1">The bowl admin entered {data.enteredByAdmin} of these picks for you.</p>
            )}

            {tab && (() => {
              const name = tab.title.includes(' · ') ? tab.title.split(' · ').pop()! : tab.title
              const i = sections.findIndex(sec => sec.key === tab.key)
              const nextSec = sections[i + 1]
              const unfinished = sections.filter(sec => sec.key !== tab.key && sec.games.some(g => !picks[g.id]))
              return (
                <section id="phase-panel" aria-label={tab.title} className="space-y-4 pt-1 scroll-mt-[240px]">
                  {/* The tab above has the count, the fill and the points; here, just the phase's name
                      (the Playoff's rounds have their own headings). */}
                  {tab.key === 'playoff' ? <h2 className="sr-only">{name}</h2> : (
                    <div className="flex items-center gap-2 pt-1">
                      <span className={`w-1.5 h-1.5 rounded-full ${PHASE_TONE[tab.key].dot}`} />
                      <h2 className="text-xs font-bold text-white uppercase tracking-wider">{name}</h2>
                      <span className="flex-1 h-px bg-white/[0.08]" />
                    </div>
                  )}

                  {tab.rounds.map(r => (
                    <div key={r.key} className="space-y-3">
                      {r.label && (
                        <div className="flex items-center gap-2 pt-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${PHASE_TONE[r.games[0]?.phase ?? tab.key].dot}`} />
                          <h3 className="text-xs font-bold text-white uppercase tracking-wider">{r.label}</h3>
                          <span className="text-[11px] text-zinc-500">{r.points}</span>
                          <span className="flex-1 h-px bg-white/[0.08]" />
                        </div>
                      )}
                      {/* Phases 1–3 run over days: a heading for each day (the Playoff goes by round). */}
                      {(r.label ? [{ day: '', games: r.games }] : byDay(r.games)).map(d => (
                        <div key={d.day || 'all'} className="space-y-3">
                          {d.day && (
                            <div className="flex items-center gap-2 pt-1">
                              <h3 className="text-[11px] font-semibold text-zinc-300">{d.day}</h3>
                              <span className="text-[11px] text-zinc-500">{d.games.length} {d.games.length === 1 ? 'game' : 'games'}</span>
                              <span className="flex-1 h-px bg-white/[0.06]" />
                            </div>
                          )}
                          {d.games.map(g => (
                            <GameCard key={g.id} game={g} byId={byId} picks={picks} live={live.byGameId.get(g.id)}
                              starred={best5.includes(g.id)} editable={editable}
                              onPick={t => choose(g, t)} onStar={() => toggleStar(g)} />
                          ))}
                        </div>
                      ))}
                      {r.key === 'title' && titleGame && (
                        <div className="rounded-2xl border border-white/[0.09] border-l-4 border-l-yellow-500 bg-zinc-900 p-3.5 flex items-center gap-3">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-white">Total points in the National Championship</p>
                            <p className="text-[11px] text-zinc-500 mt-0.5">The last tiebreaker: closest guess wins. On an equal miss, the guess under wins.</p>
                          </div>
                          <input value={total} onChange={e => changeTotal(e.target.value)} disabled={!editable}
                            inputMode="numeric" pattern="[0-9]*" placeholder="—" aria-label="Total points in the title game"
                            className="w-20 shrink-0 text-center text-lg font-bold px-2 py-2 bg-white/[0.06] border border-white/[0.14] rounded-xl text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-yellow-500/40 disabled:opacity-60" />
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Bowls in this phase that came off the pick'em: shown, not just gone. */}
                  {(data.canceled ?? []).filter(c => sectionOfPhase(c.game.phase) === tab.key).map(c => (
                    <CanceledCard key={c.game.id} c={c} editable={editable} />
                  ))}

                  {finishing && (!data.proxy || asManager) && (
                    <FinishUp prog={prog} onBest5={showBest5} onTotal={focusTotal} whose={asManager ? `${firstName}'s` : 'Your'} />
                  )}
                  {/* On to the next phase — or what's still to pick. */}
                  {nextSec ? (
                    <button type="button" onClick={() => chooseTab(nextSec.key)}
                      className={`press w-full rounded-2xl border p-4 flex items-center gap-3 text-left transition hover:brightness-110 ${PHASE_TONE[nextSec.key].panel}`}>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[11px] text-zinc-400">Next</span>
                        <span className="block text-sm font-bold text-white truncate">{nextSec.title}</span>
                      </span>
                      <span className="shrink-0 text-xs text-zinc-300 tabular-nums">{nextSec.games.filter(g => picks[g.id]).length}/{nextSec.games.length}</span>
                      <span className="shrink-0 text-lg text-white" aria-hidden="true">→</span>
                    </button>
                  ) : editable && unfinished.length ? (
                    <div className="rounded-2xl border border-white/[0.09] bg-zinc-900 p-4 space-y-2">
                      <p className="text-sm font-semibold text-white">Still to pick</p>
                      <div className="flex flex-wrap gap-2">
                        {unfinished.map(sec => (
                          <button key={sec.key} type="button" onClick={() => chooseTab(sec.key)}
                            className={`press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${PHASE_TONE[sec.key].tab}`}>
                            {sec.short} · {sec.games.filter(g => !picks[g.id]).length} left →
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              )
            })()}

            <div className="pt-4"><BowlRules fold={lockPassed} /></div>
          </>
        )}
      </main>
      {leaveTo && extrasLeft && (
        <BeforeYouGo prog={prog} whose={asManager ? `${firstName}'s` : 'Your'} lockAt={data?.lockAt ?? null}
          onFinish={() => {
            setLeaveTo(null)
            if (prog.best5 < prog.best5Needed) showBest5()
            else focusTotal()
          }}
          onLeave={() => { letGo.current = true; const to = leaveTo; setLeaveTo(null); router.push(to) }} />
      )}
    </div>
  )
}

/**
 * Tapping away from My Picks with the Best 5 or the title-game total not
 * done: what's left, "Finish now" (straight to it) or "Leave anyway".
 */
function BeforeYouGo({ prog, whose, lockAt, onFinish, onLeave }: {
  prog: Progress; whose: string; lockAt: string | null; onFinish: () => void; onLeave: () => void
}) {
  const gamesLeft = prog.total - prog.picked
  const starsLeft = prog.best5Needed - prog.best5
  const needTotal = prog.needsTotal && !prog.hasTotal
  const yours = whose === 'Your' ? 'your' : whose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFinish() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onFinish])
  const item = (text: string, note: string) => (
    <li className="flex items-start gap-3">
      <span aria-hidden className="mt-0.5 shrink-0 w-5 h-5 rounded-full border-2 border-amber-300/70" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-white">{text}</span>
        <span className="block text-[11px] text-zinc-400">{note}</span>
      </span>
    </li>
  )
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in" onClick={onFinish}>
      <div role="dialog" aria-modal="true" aria-labelledby="before-you-go-title" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-zinc-900 border border-amber-400/40 rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl animate-slide-up">
        <p className="text-2xl" aria-hidden>🏁</p>
        <h2 id="before-you-go-title" className="text-lg font-bold text-white mt-1">Before you go…</h2>
        <p className="text-sm text-zinc-400 mt-0.5">{whose} picks aren&apos;t finished. Still to do:</p>
        <ul className="mt-4 space-y-3">
          {gamesLeft > 0 && item(`${gamesLeft} ${gamesLeft === 1 ? 'game' : 'games'} to pick`, `${prog.picked} of ${prog.total} picked`)}
          {starsLeft > 0 && item(`Star ${yours} Best 5`, `${prog.best5} of ${prog.best5Needed} — tap ☆ Best 5 on ${starsLeft === 1 ? 'one more game' : `${starsLeft} more games`}. It's the first tiebreaker.`)}
          {needTotal && item('Total points in the National Championship', "The tiebreaker — your guess at both teams' points combined")}
        </ul>
        {lockAt && <p className="text-[11px] text-zinc-500 mt-4">All picks are due {lockText(lockAt)}.</p>}
        <div className="mt-4 space-y-2">
          <button type="button" autoFocus onClick={onFinish}
            className="press w-full rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 font-semibold py-3">
            Finish now
          </button>
          <button type="button" onClick={onLeave} className="w-full rounded-xl py-2.5 text-sm font-medium text-zinc-400 hover:text-white">
            Leave anyway
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Which game a Best 5 pick is, when the team alone doesn't say: a playoff
 * game (a team can win its way through several), or a team that's on the
 * pick'em more than once (Army or Navy in a bowl as well as Army–Navy).
 * "CFP Quarterfinal · Rose Bowl" → "Rose Bowl", "CFP First Round" → "First Round".
 */
/** A phase's games by day, in your own time zone: "Sat, Dec 20". Undated games last. */
function byDay(games: BowlGame[]): { day: string; games: BowlGame[] }[] {
  const out: { day: string; games: BowlGame[] }[] = []
  const sorted = [...games].sort((a, b) => (a.kickoff_time ?? '9').localeCompare(b.kickoff_time ?? '9'))
  for (const g of sorted) {
    const day = g.kickoff_time ? new Date(g.kickoff_time).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Date to come'
    const last = out[out.length - 1]
    if (last && last.day === day) last.games.push(g)
    else out.push({ day, games: [g] })
  }
  return out
}

const ROUND_NAME: Record<string, string> = { first: 'First round', quarter: 'Quarterfinal', semi: 'Semifinal', title: 'National title' }
function best5Context(game: BowlGame, teamId: string, games: BowlGame[]): string | null {
  const again = games.some(g => g.id !== game.id && g.phase && !g.removed && (g.away?.id === teamId || g.home?.id === teamId))
  if (!game.playoff_round && !again) return null
  const name = (game.name.includes(' · ') ? game.name.split(' · ').pop()! : game.name).replace(/^CFP\s+/, '')
  // A playoff game: its round, and its bowl if it has one ("Quarterfinal · Rose Bowl").
  if (game.playoff_round) {
    const round = ROUND_NAME[game.playoff_round] ?? name
    return /bowl/i.test(name) ? `${round} · ${name}` : round
  }
  return name
}

/**
 * The tag under a Best 5 slot, so the same team starred in two games never
 * looks like one: a playoff game's round (R1, QF, SF, Title), or — for a
 * team on the pick'em twice outside the playoff — the game's day.
 */
const ROUND_TAG: Record<string, string> = { first: 'R1', quarter: 'QF', semi: 'SF', title: 'Title' }
function best5Tag(game: BowlGame, teamId: string, games: BowlGame[]): string | null {
  if (game.playoff_round) return ROUND_TAG[game.playoff_round] ?? null
  if (!best5Context(game, teamId, games) || !game.kickoff_time) return null
  return new Date(game.kickoff_time).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' })
}

/**
 * The Best 5, pinned under the phase tabs: five slots that fill in gold as
 * games are starred, each with the team you picked (tap one to go to its
 * game). Green with a ✓ at five; amber once every game is picked but the
 * five aren't; after the lock, each shows whether that pick won.
 */
function Best5Bar({ games, byId, picks, best5, needed, warn, onOpen, onHelp }: {
  games: BowlGame[]; byId: Map<string, BowlGame>; picks: PickMap; best5: string[]; needed: number
  warn: boolean; onOpen: (gameId: string) => void; onHelp: () => void
}) {
  const starred = best5.map(id => byId.get(id)).filter(Boolean) as BowlGame[]
  const done = starred.length >= needed
  const slots = Array.from({ length: needed }, (_, i) => starred[i] ?? null)
  return (
    <div id="best5-bar" role="group" aria-label={`Best 5: ${starred.length} of ${needed}`}
      className={`flex items-center gap-1.5 rounded-xl border px-1.5 py-1 transition-colors ${done
        ? 'border-emerald-500/40 bg-emerald-500/[0.06]'
        : warn ? 'border-amber-400/70 bg-amber-400/[0.10]' : 'border-white/[0.08] bg-white/[0.02]'}`}>
      <button type="button" onClick={onHelp} title="Your Best 5 — the first tiebreaker"
        className="press shrink-0 w-10 flex flex-col items-center leading-tight">
        <span className={`text-[10px] font-bold whitespace-nowrap ${done ? 'text-emerald-300' : warn ? 'text-amber-200' : 'text-yellow-400'}`}>Best 5</span>
        <span className={`text-[11px] font-bold tabular-nums whitespace-nowrap ${done ? 'text-emerald-200' : 'text-white'}`}>{done ? '✓' : '★'} {starred.length}/{needed}</span>
      </button>
      <ol className="flex-1 min-w-0 grid gap-1" style={{ gridTemplateColumns: `repeat(${needed}, minmax(0, 1fr))` }}>
        {slots.map((g, i) => {
          if (!g) {
            return (
              <li key={`empty-${i}`} aria-label="Empty Best 5 spot"
                className={`h-7 rounded-lg border border-dashed flex items-center justify-center text-[11px] ${warn ? 'border-amber-300/50 text-amber-200/70' : 'border-white/[0.15] text-zinc-600'}`}>☆</li>
            )
          }
          const team = optionsFor(g, byId, picks).find(t => t && t.id === picks[g.id]) ?? null
          const context = team ? best5Context(g, team.id, games) : null
          const decided = isDecided(g)
          const won = decided && team && g.winner_team_id === team.id
          const label = team ? `${team.name}${context ? ` (${context})` : ''}` : g.name
          const short = team ? (team.abbr || team.name.split(' ')[0]) : '★'
          const tag = team ? best5Tag(g, team.id, games) : null
          return (
            <li key={g.id} className="min-w-0">
              <button type="button" onClick={() => onOpen(g.id)} title={`${label} — ${g.name}`}
                aria-label={`Best 5: ${label}${decided ? (won ? ', won' : ', lost') : ''}. Go to the game`}
                className={`press w-full h-7 rounded-lg border flex items-center justify-center gap-[3px] px-0.5 transition-colors ${decided
                  ? won ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-50' : 'bg-red-500/10 border-red-500/40 text-zinc-400'
                  : 'bg-yellow-500/20 border-yellow-500/60 text-yellow-50'}`}>
                <span className="flex flex-col items-center min-w-0 leading-none">
                  <span className="flex items-center gap-[3px] min-w-0 max-w-full">
                    {team && <span className="max-[359px]:hidden shrink-0"><TeamLogo team={team} size={tag ? 11 : 13} /></span>}
                    <span className={`truncate text-[10px] font-bold uppercase tracking-tight ${decided && !won ? 'line-through' : ''}`}>{short}</span>
                  </span>
                  {tag && <span data-best5-tag className="mt-px text-[8px] font-bold tracking-tight opacity-75">{tag}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/**
 * Phase 1 · Phase 2 · Phase 3 · Playoff — pinned under the progress bar, all
 * four always in view (even on a small phone). Each tab fills with its color
 * as you pick, so it doubles as that phase's progress bar; tap one to open it.
 */
/** "1 pt", "1.5 pts" — a win in that phase (every playoff game is 3). */
const ptsText = (key: SectionKey) => {
  const n = PHASES.find(p => p.key === key)?.points ?? 0
  return `${n} pt${n === 1 ? '' : 's'}`
}

function PhaseTabs({ sections, current, picks, onChange, compact = false }: { sections: PickSection[]; current: SectionKey; picks: PickMap; onChange: (k: SectionKey) => void; compact?: boolean }) {
  return (
    <div role="tablist" aria-label="Phase" className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }}>
      {sections.map(sec => {
        const done = sec.games.filter(g => picks[g.id]).length
        const all = done === sec.games.length
        const on = sec.key === current
        const pct = Math.round((done / Math.max(1, sec.games.length)) * 100)
        return (
          <button key={sec.key} type="button" role="tab" aria-selected={on} onClick={() => onChange(sec.key)}
            title={`${sec.title}: ${done} of ${sec.games.length} picked · ${sec.points}`}
            className={`press relative overflow-hidden min-w-0 flex flex-col items-center justify-center rounded-xl border px-1 ${compact ? 'py-1' : 'py-1.5'} transition bg-white/[0.03] ${on
              ? `${PHASE_TONE[sec.key].on} text-white`
              : 'border-white/[0.10] text-zinc-300 hover:text-white hover:border-white/[0.2]'}`}>
            {/* The fill: how much of this phase is picked. */}
            <span aria-hidden="true" data-fill={pct}
              className={`absolute inset-y-0 left-0 ${PHASE_TONE[sec.key].fill} transition-[width] duration-500 ease-out`} style={{ width: `${pct}%` }} />
            <span className="relative flex items-center gap-1 text-xs font-semibold whitespace-nowrap">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${PHASE_TONE[sec.key].dot}`} />{sec.short}
            </span>
            <span className={`relative text-[11px] tabular-nums leading-tight ${all ? 'text-white font-bold' : on ? 'text-white/80' : 'text-zinc-400'}`}>{all ? '✓' : `${done}/${sec.games.length}`}</span>
            {/* What each win is worth (not while scrolled down: the tabs keep to two lines). */}
            <span className={`relative text-[10px] font-semibold leading-tight whitespace-nowrap ${compact ? 'hidden' : ''} ${on || all ? 'text-white/75' : PHASE_TONE[sec.key].text}`}>
              {ptsText(sec.key)}<span className="hidden sm:inline"> each</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * Every game picked but the Best 5 or the title-game total still missing:
 * what's left, each with a way straight to it.
 */
function FinishUp({ prog, onBest5, onTotal, whose }: { prog: Progress; onBest5: () => void; onTotal: () => void; whose: string }) {
  const starsLeft = prog.best5Needed - prog.best5
  const needTotal = prog.needsTotal && !prog.hasTotal
  const left = (starsLeft > 0 ? 1 : 0) + (needTotal ? 1 : 0)
  const row = (done: boolean, title: string, note: string, action: string, onClick: () => void) => (
    <li className="flex items-center gap-3">
      <span className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${done ? 'bg-emerald-500 text-zinc-950' : 'border-2 border-amber-300/70 text-amber-200'}`}>{done ? '✓' : ''}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${done ? 'text-zinc-400 line-through decoration-zinc-600' : 'text-white'}`}>{title}</span>
        <span className="block text-[11px] text-zinc-400">{note}</span>
      </span>
      {!done && (
        <button type="button" onClick={onClick}
          className="press shrink-0 rounded-full bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold px-3 py-1.5">{action}</button>
      )}
    </li>
  )
  return (
    <div role="status" aria-label="Finish your picks" className="rounded-2xl border border-amber-400/50 bg-gradient-to-br from-amber-500/[0.18] via-amber-500/[0.06] to-zinc-900 p-4 shadow-lg shadow-amber-500/5">
      <p className="text-sm font-bold text-white">🏁 All {prog.total} games picked — {left === 1 ? 'one last thing' : 'two last things'}</p>
      <p className="text-[11px] text-zinc-400 mt-0.5">{whose} picks aren&apos;t complete without these.</p>
      <ul className="mt-3 space-y-3">
        {row(starsLeft <= 0, `Star ${whose === 'Your' ? 'your' : whose} Best 5`,
          starsLeft > 0 ? `${prog.best5} of ${prog.best5Needed} — tap ☆ Best 5 on ${starsLeft === 1 ? 'one more game' : `${starsLeft} more games`}` : `${prog.best5Needed} of ${prog.best5Needed}`,
          'Show me', onBest5)}
        {prog.needsTotal && row(!needTotal, 'Total points in the National Championship', 'The tiebreaker — your guess at both teams\' points combined', 'Enter it', onTotal)}
      </ul>
    </div>
  )
}

/**
 * My Picks | 👤 Dani | 👤 Maddie — for someone who makes a managed player's
 * picks. Hidden while the admin has someone else's picks open.
 */
/**
 * A bowl that came off the pick'em (canceled, postponed, or taken off by the
 * admin): it counts for nobody. Says what the player had on it, and — if it
 * was one of their Best 5 — what that means now.
 */
function CanceledCard({ c, editable }: { c: CanceledGame; editable: boolean }) {
  const g = c.game
  const picked = c.pick ? [g.away, g.home].find(t => t?.id === c.pick) ?? null : null
  return (
    <div className="rounded-2xl border border-dashed border-white/[0.12] bg-zinc-900/50 p-3.5" data-canceled={g.id}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-bold text-zinc-400 truncate line-through decoration-zinc-600">{g.name}</p>
          <p className="text-[11px] text-zinc-500 truncate">{g.away?.name ?? 'TBD'} vs {g.home?.name ?? 'TBD'}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-red-300 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full">{offSheetLabel(g)}</span>
      </div>
      <p className="text-xs text-zinc-400 mt-2">Off the pick&apos;em — this game counts for nobody.</p>
      {picked && <p className="text-xs text-zinc-500 mt-0.5">Your pick, {picked.name}, doesn&apos;t count either way.</p>}
      {c.best5 && (
        <p className="text-xs text-yellow-300/90 mt-1.5">
          ★ It was one of your Best 5 — {editable ? 'star another game to fill that spot.' : 'that spot is empty now, and an empty spot counts as a loss.'}
        </p>
      )}
    </div>
  )
}

function PlayerTabs({ managing, forId }: { managing: Managed[]; forId?: string }) {
  const router = useRouter()
  if (!managing.length || (forId && !managing.some(m => m.id === forId))) return null
  const go = (id?: string) => {
    if (id === forId) return
    router.replace({ pathname: '/bowls/picks', query: id ? { for: id } : {} }, undefined, { shallow: true })
  }
  const tab = (on: boolean, managed: boolean) => `press shrink-0 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-full transition whitespace-nowrap ${on
    ? managed ? 'bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/30' : 'bg-white/[0.10] text-white'
    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'}`
  return (
    <div role="tablist" aria-label="Whose picks" className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
      <button type="button" role="tab" aria-selected={!forId} onClick={() => go()} className={tab(!forId, false)}>My Picks</button>
      {managing.map(m => (
        <button key={m.id} type="button" role="tab" aria-selected={forId === m.id} onClick={() => go(m.id)} className={tab(forId === m.id, true)}>
          <span aria-hidden className="text-xs">👤</span>{m.name}
        </button>
      ))}
    </div>
  )
}

/** What a bracket slot says before you've picked the game that fills it. */
function feederText(feeder: BowlGame | undefined, byId: Map<string, BowlGame>, picks: PickMap): string {
  if (!feeder) return 'TBD'
  if (feeder.playoff_round === 'first' || !feeder.playoff_round) {
    const [a, h] = optionsFor(feeder, byId, picks)
    return `${a?.name ?? 'TBD'} / ${h?.name ?? 'TBD'} winner`
  }
  const bowl = feeder.name.includes(' · ') ? feeder.name.split(' · ').pop() : feeder.name
  return `Your ${bowl} winner`
}

function GameCard({ game, byId, picks, live, starred, editable, onPick, onStar }: {
  game: BowlGame
  live?: BowlLive
  byId: Map<string, BowlGame>
  picks: PickMap
  starred: boolean
  editable: boolean
  onPick: (t: BowlTeam) => void
  onStar: () => void
}) {
  const options = optionsFor(game, byId, picks)
  const picked = picks[game.id]
  const decided = game.status === 'final' && game.winner_team_id
  return (
    <div className={`rounded-2xl border border-l-4 ${game.phase ? PHASE_TONE[game.phase].stripe : 'border-l-zinc-600'} bg-zinc-900 p-3 sm:p-3.5 shadow-lg shadow-black/30 ${picked ? 'border-white/[0.10]' : 'border-white/[0.07]'}`} data-game={game.id}>
      <div className="flex items-start gap-2 mb-3">
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-bold text-white truncate">{game.name}</p>
          <p className="text-[11px] text-zinc-400 truncate">
            {!picked && editable && <span className="font-semibold text-amber-300">Pick one · </span>}
            {game.status !== 'final' && live && live.state !== 'pre' ? (() => {
              const sc = scoreOf(game, live)
              return <><LiveTag live={live} /> · <span className="font-semibold text-white tabular-nums">{sc.away ?? 0}–{sc.home ?? 0}</span></>
            })() : <>
              {kickoffText(game.kickoff_time, game.time_tbd)}{game.tv ? ` · ${game.tv}` : ''}
              {game.status === 'final' && game.away_score !== null && ` · Final ${game.away_score}–${game.home_score}`}
            </>}
          </p>
        </div>
        {/* "☆ Best 5" — says what the star is for. After the lock, only your starred games show it. */}
        {(editable || starred) && (
          <button onClick={onStar} disabled={(!editable || !picks[game.id]) && !starred} aria-pressed={starred}
            aria-label={starred ? `Remove ${game.name} from your Best 5` : `Add ${game.name} to your Best 5`}
            title={!starred && !picks[game.id] ? 'Pick a team first' : undefined}
            className={`press shrink-0 -mr-0.5 inline-flex items-center gap-1 rounded-full border pl-1.5 pr-2 py-1 text-[11px] font-semibold whitespace-nowrap transition disabled:cursor-default ${starred
              ? 'bg-yellow-500/15 border-yellow-500/50 text-yellow-300'
              : picks[game.id] ? 'border-white/[0.16] text-zinc-300 hover:text-white hover:border-white/[0.3]' : 'border-white/[0.08] text-zinc-600'}`}>
            <span className={`text-sm leading-none ${starred ? 'text-yellow-400' : ''}`} aria-hidden="true">{starred ? '★' : '☆'}</span>Best 5
          </button>
        )}
      </div>
      <div className="relative grid grid-cols-2 gap-2.5 sm:gap-3">
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-zinc-950 border border-white/[0.15] flex items-center justify-center text-[8px] sm:text-[9px] font-bold text-zinc-400">VS</span>
        {(['away', 'home'] as const).map((side, i) => {
          const team = options[i]
          if (!team) {
            const from = side === 'away' ? game.away_from : game.home_from
            return (
              <div key={side} className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.02] px-2.5 h-14 flex flex-col justify-center">
                <p className="text-xs text-zinc-400 leading-tight">{from ? feederText(byId.get(from), byId, picks) : 'TBD'}</p>
                {from && <p className="text-[10px] text-zinc-600 mt-0.5">Pick that game first</p>}
              </div>
            )
          }
          const selected = picked === team.id
          const right = decided && selected && game.winner_team_id === team.id
          const wrong = decided && selected && game.winner_team_id !== team.id
          return (
            <button key={side} onClick={() => onPick(team)} disabled={!editable} aria-pressed={selected}
              aria-label={`Pick ${fullTeamName(team)}`}
              className={`press relative flex items-center gap-1.5 sm:gap-2 rounded-xl px-2 sm:px-2.5 h-14 text-left border transition disabled:cursor-default ${selected
                ? right ? 'bg-emerald-500/15 border-emerald-500/50' : wrong ? 'bg-red-500/10 border-red-500/40' : 'bg-yellow-500/15 border-yellow-500/60 ring-1 ring-yellow-500/30'
                : `bg-white/[0.06] border-white/[0.14] ${editable ? 'hover:bg-white/[0.10] hover:border-white/[0.24]' : 'opacity-60'}`}`}>
              {/* The logo steps aside on the narrowest phones, so the school's name fits. */}
              <span className="max-[359px]:hidden shrink-0"><TeamLogo team={team} size={28} /></span>
              {/* Two lines on every team, so every game is the same height:
                  the school bold, then its rank, nickname and record small. */}
              <span className="min-w-0 flex-1" title={`${team.rank ? `#${team.rank} ` : ''}${fullTeamName(team)}${team.record ? ` (${team.record})` : ''}`}>
                <span className="block text-[13px] font-bold leading-[17px] text-white truncate tracking-tight">{team.name}</span>
                <span className="block text-[11px] leading-[14px] text-zinc-400 truncate">
                  {team.rank && <span className="font-semibold text-zinc-300">#{team.rank} </span>}
                  {[team.nickname, team.record].filter(Boolean).join(' · ') || (team.rank ? '' : '\u00a0')}
                </span>
              </span>
              {selected && (
                <span className={`absolute -top-2 -right-2 w-5 h-5 rounded-full ring-2 ring-zinc-900 text-[10px] font-bold flex items-center justify-center ${right ? 'bg-emerald-500 text-white' : wrong ? 'bg-red-500 text-white' : 'bg-yellow-500 text-zinc-950'}`}>
                  {wrong ? '✗' : '✓'}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
