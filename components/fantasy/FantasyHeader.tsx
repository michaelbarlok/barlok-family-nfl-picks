import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { LeagueSwitch } from '@/components/bowls/LeagueSwitch'
import { FANTASY_NAME, fantasySeasonLabel } from '@/lib/fantasy/constants'
import { MemberAvatar } from '@/components/fantasy/ui'
import PreviewBar from '@/components/fantasy/PreviewBar'
import { PhotoEditor } from '@/components/bowls/PhotoEdit'
import type { League } from '@/components/fantasy/types'

/**
 * Playoff Fantasy's header: its name, the app switch (Bowls ⇄ Fantasy, and
 * NFL for members who play that too) and the page tabs. Only rendered once
 * the server has said you're a member.
 */
/**
 * `fit`: for a page that fills exactly one screen (Draft) — the header never
 * squeezes, and the preview bar is a single line.
 */
export default function FantasyHeader({ league, title, fit = false }: { league: League; title: string; fit?: boolean }) {
  const router = useRouter()
  const { player, nflProfile } = useBowlAuth()
  const me = league.members.find(m => m.player_id === league.me)
  const tabs = [
    { href: '/fantasy', label: 'Home' },
    { href: '/fantasy/draft', label: 'Draft' },
    { href: '/fantasy/teams', label: 'Teams' },
    ...(league.isAdmin ? [{ href: '/fantasy/admin', label: 'Admin' }] : []),
  ]
  return (
    <>
      <Head><title>{`${title} · ${FANTASY_NAME}`}</title></Head>
      <header className={`sticky top-0 z-30 border-b border-white/[0.06] bg-zinc-950/85 backdrop-blur-xl safe-top ${fit ? 'shrink-0' : ''}`}>
        <div className="max-w-5xl mx-auto px-4">
          {/* A phone on its side has little height: the header becomes one line —
              the icon, the page tabs, the app switch and your photo. */}
          <div className="flex flex-wrap items-center gap-x-2 pt-3 pb-2 [@media(max-height:560px)]:py-1.5 [@media(max-height:560px)]:flex-nowrap">
            <Link href="/fantasy" className="order-1 flex items-center gap-2.5 min-w-0" aria-label={FANTASY_NAME}>
              <span aria-hidden="true" className="w-8 h-8 rounded-xl bg-gradient-to-br from-fantasy-400 to-fantasy-700 flex items-center justify-center text-base shadow-lg shadow-fantasy-900/40 shrink-0">🏈</span>
              <span className="min-w-0 [@media(max-height:560px)]:hidden">
                <span className="block font-semibold text-white text-sm leading-tight truncate">{FANTASY_NAME}</span>
                <span className="block text-[11px] text-zinc-500 truncate">{fantasySeasonLabel(league.season)}</span>
              </span>
            </Link>
            <LeagueSwitch current="fantasy" nfl={!!nflProfile} bowls={!!player} fantasy className="order-2 ml-auto [@media(max-height:560px)]:order-3" />
            {me && <span className="order-3 shrink-0 [@media(max-height:560px)]:order-4"><You name={me.name} url={player ? player.avatar_url : me.avatar_url} /></span>}
          <nav aria-label={FANTASY_NAME} className="order-4 basis-full mt-2 flex items-center gap-1 overflow-x-auto no-scrollbar [@media(max-height:560px)]:order-2 [@media(max-height:560px)]:basis-auto [@media(max-height:560px)]:mt-0 [@media(max-height:560px)]:min-w-0">
            {tabs.map(t => {
              const on = t.href === '/fantasy' ? router.pathname === '/fantasy' : router.pathname.startsWith(t.href)
              return (
                <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
                  className={`shrink-0 h-8 flex items-center px-3 text-[13px] font-medium rounded-full whitespace-nowrap transition ${on ? 'bg-fantasy-500/15 text-fantasy-200' : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'}`}>
                  {t.label}
                  {t.href === '/fantasy/draft' && league.status === 'drafting' && (
                    <span className={`ml-1.5 w-2 h-2 rounded-full ${league.onClock?.member_id === league.me ? 'bg-fantasy-400 animate-pulse' : 'bg-zinc-300'}`} aria-label={league.onClock?.member_id === league.me ? "you're on the clock" : 'draft is on'} />
                  )}
                </Link>
              )
            })}
          </nav>
          </div>
        </div>
      </header>
      <PreviewBar league={league} compact={fit} />
    </>
  )
}

/** Your photo, top right — tap it to change it (the same photo as in the Bowl Pick'em). */
function You({ name, url }: { name: string; url: string | null }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent | TouchEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('touchstart', away)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away) }
  }, [open])
  return (
    <div className="relative shrink-0" ref={ref}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-label="Your photo" aria-expanded={open} className="block rounded-full">
        <MemberAvatar name={name} url={url} size={32} />
      </button>
      {open && (
        <div role="dialog" aria-label="Your photo" className="absolute right-0 top-full mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-2xl bg-zinc-900 border border-white/[0.1] shadow-2xl shadow-black/50 p-4 z-50 animate-fade-in">
          <PhotoEditor tone="fantasy" hasPhoto={!!url}
            avatar={<MemberAvatar name={name} url={url} size={52} />}
            label={<><p className="text-sm font-semibold text-white truncate">{name}</p><p className="text-[11px] text-zinc-500 leading-snug">Your photo here and in the Bowl Pick&apos;em.</p></>}
          />
        </div>
      )}
    </div>
  )
}

/** A page's frame: the dark background while it loads, the 404 for outsiders, the header for members. */
export function Loading() {
  return <div className="min-h-screen bg-zinc-950" aria-busy="true" />
}
