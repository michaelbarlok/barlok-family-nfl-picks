import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { BOWL_SHORT_NAME } from '@/lib/bowls/constants'
import { LeagueSwitch, useFantasyMember } from '@/components/bowls/LeagueSwitch'
import { refreshBowlDevice } from '@/lib/bowls/pushClient'

// Once per visit: keep this device's bowl notifications pointed at its current registration.
let deviceRefreshed = false

// Once picks lock, My Picks leaves the tab bar (everyone's picks, yours too,
// are in All Picks). Where the season stands is read once per visit and kept
// for the session, so the tabs don't jump about between pages.
type SeasonClock = { status: string; lockAt: string | null }
let seasonClock: SeasonClock | null = null
const CLOCK_KEY = 'bowls-season-clock'
function readClock(): SeasonClock | null {
  if (seasonClock) return seasonClock
  try { const v = sessionStorage.getItem(CLOCK_KEY); return v ? (seasonClock = JSON.parse(v)) : null } catch { return null }
}
const picksLocked = (c: SeasonClock | null) =>
  !!c && (c.status === 'locked' || c.status === 'complete' || (!!c.lockAt && Date.now() >= Date.parse(c.lockAt)))

export function BowlAvatar({ name, url, size = 32 }: { name: string; url?: string | null; size?: number }) {
  // The photo that failed, so a new one (after a change) gets its chance.
  const [broken, setBroken] = useState<string | null>(null)
  if (url && broken !== url) {
    return (
      <img src={url} alt="" onError={() => setBroken(url)}
        className="rounded-full object-cover border border-white/[0.08] shrink-0" style={{ width: size, height: size }} />
    )
  }
  return (
    <div className="rounded-full flex items-center justify-center font-bold border border-white/[0.08] shrink-0 bg-gradient-to-br from-yellow-500 to-yellow-700 text-zinc-950"
      style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name.charAt(0).toUpperCase()}
    </div>
  )
}

/**
 * The Bowl Pick'em's header: its own name and trophy mark, the NFL ⇄ Bowls
 * switch for people in both, an account menu and the page tabs. A page can
 * pin a bar of its own underneath (`children`) — My Picks keeps its progress
 * there.
 *
 * `collapsible`: scrolling down slides the name and tabs up out of sight,
 * leaving just the page's own bar pinned; scrolling back up (or reaching the
 * top) brings them back. It moves the header rather than resizing it, so the
 * page never jumps under your finger. `onCollapse` tells the page, which can
 * tighten its bar too.
 */
export default function BowlHeader({ subtitle, children, collapsible = false, onCollapse, wide = false }: {
  subtitle?: string; children?: React.ReactNode; collapsible?: boolean; onCollapse?: (collapsed: boolean) => void
  /** For a page wider than the rest (the picks grid): the header lines up with it. */
  wide?: boolean
}) {
  const router = useRouter()
  const { player, account, nflProfile, isAdmin, signOut, token } = useBowlAuth()
  const [unread, setUnread] = useState(0)
  const onTalk = router.pathname === '/bowls/talk'
  // In the private fantasy league too: its side of the switch (and nothing for anyone else).
  const fantasy = useFantasyMember(player?.id)

  // Bowl Talk's unread count, for the tab. Checked now and then, and whenever
  // the app comes back to the front.
  useEffect(() => {
    if (!player || onTalk) { setUnread(0); return }
    let cancelled = false
    const check = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const res = await fetch('/api/bowls/talk?unread=1', { headers: { Authorization: `Bearer ${await token()}` } })
        if (res.ok && !cancelled) setUnread((await res.json()).unread ?? 0)
      } catch { /* the badge is extra */ }
    }
    check()
    const id = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', check) }
  }, [player, onTalk, token])
  useEffect(() => {
    if (!player || deviceRefreshed) return
    deviceRefreshed = true
    token().then(refreshBowlDevice).catch(() => { /* best effort */ })
  }, [player, token])

  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const topRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [topHeight, setTopHeight] = useState(0)
  const collapsedRef = useRef(false)
  const onCollapseRef = useRef(onCollapse)
  onCollapseRef.current = onCollapse
  useEffect(() => {
    if (!collapsible) return
    let last = window.scrollY
    let travel = 0            // how far in the current direction
    let quietUntil = 0        // a moment's pause after each change
    const set = (c: boolean) => {
      if (c === collapsedRef.current) return
      collapsedRef.current = c
      setTopHeight(topRef.current?.offsetHeight ?? 0)
      setCollapsed(c)
      onCollapseRef.current?.(c)
      quietUntil = performance.now() + 350
      travel = 0
    }
    const onScroll = () => {
      const y = window.scrollY
      const d = y - last
      last = y
      if (performance.now() < quietUntil) return
      const top = topRef.current?.offsetHeight ?? 100
      if (y <= top) { set(false); travel = 0; return }
      travel = Math.sign(d) === Math.sign(travel) ? travel + d : d
      if (travel > 24) set(true)
      else if (travel < -48) set(false)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [collapsible])

  const [clock, setClock] = useState<SeasonClock | null>(null)
  useEffect(() => {
    const known = readClock()
    if (known) { setClock(known); return }
    if (!account) return
    let gone = false
    ;(async () => {
      try {
        const res = await fetch('/api/bowls/status', { headers: { Authorization: `Bearer ${await token()}` } })
        if (!res.ok) return
        const j = await res.json()
        seasonClock = { status: String(j.status ?? ''), lockAt: j.lockAt ?? null }
        try { sessionStorage.setItem(CLOCK_KEY, JSON.stringify(seasonClock)) } catch {}
        if (!gone) setClock(seasonClock)
      } catch { /* the tab just stays */ }
    })()
    return () => { gone = true }
  }, [account, token])
  // Still shown on the page itself (a link from an email), so the active tab isn't lost.
  const hideMyPicks = picksLocked(clock) && router.pathname !== '/bowls/picks'

  const name = player?.name ?? nflProfile?.name ?? account?.email ?? ''
  const tabs = [
    { href: '/bowls', label: 'Home' },
    ...(hideMyPicks ? [] : [{ href: '/bowls/picks', label: 'My Picks' }]),
    { href: '/bowls/all-picks', label: 'All Picks' },
    { href: '/bowls/standings', label: 'Standings' },
    { href: '/bowls/talk', label: 'Talk' },
    { href: '/bowls/history', label: 'History' },
    ...(isAdmin ? [{ href: '/bowls/admin', label: 'Admin' }] : []),
  ]
  const active = (href: string) => href === '/bowls/admin' ? router.pathname.startsWith('/bowls/admin') : router.pathname === href

  // The tabs scroll sideways when they don't fit (the admin has one more, and
  // Talk's unread badge takes room): keep the page you're on in view — also
  // when the badge arrives late — and fade the edge that has more behind it.
  const navRef = useRef<HTMLElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  const checkMore = () => {
    const nav = navRef.current
    if (!nav) return
    const left = nav.scrollLeft > 2, right = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2
    setMore(m => (m.left === left && m.right === right ? m : { left, right }))
  }
  const tabKey = tabs.map(t => t.href).join()
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const on = nav.querySelector<HTMLElement>('[aria-current="page"]')
    if (on) {
      const left = on.offsetLeft - nav.offsetLeft
      if (left < nav.scrollLeft || left + on.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = left - (nav.clientWidth - on.offsetWidth) / 2
    }
    checkMore()
    window.addEventListener('resize', checkMore)
    return () => window.removeEventListener('resize', checkMore)
  }, [router.pathname, tabKey, unread])
  const fade = more.left || more.right
    ? `linear-gradient(to right, ${more.left ? 'transparent, #000 28px' : '#000 0'}, ${more.right ? '#000 calc(100% - 28px), transparent' : '#000 100%'})`
    : undefined

  return (
    <>
    {/* Under the phone's status bar: always covered, so a collapsed header's
        edge never shows through there. */}
    {collapsible && <div aria-hidden="true" className="fixed inset-x-0 top-0 z-40 bg-zinc-950" style={{ height: 'env(safe-area-inset-top)' }} />}
    <header data-collapsed={collapsible ? String(collapsed) : undefined}
      className={`sticky top-0 z-30 border-b border-white/[0.06] bg-zinc-950/80 backdrop-blur-xl safe-top ${collapsible ? 'transition-transform duration-200 ease-out' : ''}`}
      style={collapsible && collapsed ? { transform: `translateY(-${topHeight}px)` } : undefined}>
      <div ref={topRef} className={`${wide ? 'max-w-6xl' : 'max-w-3xl'} mx-auto px-4`}>
        <div className="flex items-center justify-between gap-2 py-3">
          <Link href="/bowls" className="flex items-center gap-2.5 min-w-0">
            <img src="/logos/cfp-trophy.svg" alt="" className="w-7 h-8 object-contain shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold text-white text-sm leading-tight truncate">{BOWL_SHORT_NAME}</p>
              {subtitle && <p className="text-[11px] text-zinc-500 truncate">{subtitle}</p>}
            </div>
          </Link>

          {player && (nflProfile || fantasy) && <LeagueSwitch current="bowls" nfl={!!nflProfile} fantasy={fantasy} className="ml-auto" />}

          {account && (
            <div className="relative shrink-0" ref={menuRef}>
              <button onClick={() => setOpen(o => !o)} aria-label="Account" className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-white/[0.04] transition">
                <span className="text-sm text-zinc-400 hidden sm:inline">{name}</span>
                <BowlAvatar name={name || '?'} url={player?.avatar_url} />
              </button>
              {open && (
                <div className="absolute right-0 top-full mt-1.5 w-48 bg-zinc-900 border border-white/[0.08] rounded-xl shadow-2xl shadow-black/40 overflow-hidden animate-fade-in z-50">
                  {isAdmin && (
                    <>
                      <Link href="/bowls/admin/sheet" onClick={() => setOpen(false)} className="block px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition">
                        Admin · Games
                      </Link>
                      <Link href="/bowls/admin" onClick={() => setOpen(false)} className="block px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition">
                        Admin · Players
                      </Link>
                    </>
                  )}
                  {player && (
                    <Link href="/bowls/settings" onClick={() => setOpen(false)} className="block px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition">
                      Photo &amp; notifications
                    </Link>
                  )}
                  <button
                    onClick={async () => { setOpen(false); await signOut(); router.push('/bowls/login') }}
                    className="w-full text-left px-4 py-2.5 text-sm text-red-400 hover:bg-white/[0.06] transition border-t border-white/[0.06]"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {(player || isAdmin) && (
          <nav ref={navRef} aria-label="Bowl Pick'em" onScroll={checkMore} style={{ maskImage: fade, WebkitMaskImage: fade }}
            className="flex items-center gap-0 min-[380px]:gap-0.5 sm:gap-1 pb-2 -mt-1 overflow-x-auto no-scrollbar">
            {tabs.map(t => {
              const on = active(t.href)
              return (
                <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
                  className={`shrink-0 h-8 flex items-center px-[7px] min-[380px]:px-2.5 sm:px-3 text-[13px] font-medium rounded-full whitespace-nowrap transition ${on ? 'bg-white/[0.10] text-white' : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'}`}>
                  {t.label}
                  {t.href === '/bowls/talk' && unread > 0 && (
                    <span className="ml-1 min-w-[17px] h-[17px] px-1 rounded-full bg-yellow-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center" aria-label={`${unread} unread`}>
                      {unread > 9 ? '9+' : unread}
                    </span>
                  )}
                </Link>
              )
            })}
          </nav>
        )}
      </div>
      {children}
    </header>
    </>
  )
}
