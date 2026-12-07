import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { LeagueSwitch } from '@/components/bowls/LeagueSwitch'
import { FANTASY_NAME, fantasySeasonLabel } from '@/lib/fantasy/constants'
import { MemberAvatar } from '@/components/fantasy/ui'
import PreviewBar from '@/components/fantasy/PreviewBar'
import type { League } from '@/components/fantasy/types'

/**
 * Playoff Fantasy's header: its name, the app switch (Bowls ⇄ Fantasy, and
 * NFL for members who play that too) and the page tabs. Only rendered once
 * the server has said you're a member.
 */
export default function FantasyHeader({ league, title }: { league: League; title: string }) {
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
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-zinc-950/85 backdrop-blur-xl safe-top">
        <div className="max-w-5xl mx-auto px-4">
          <div className="flex items-center justify-between gap-2 py-3">
            <Link href="/fantasy" className="flex items-center gap-2.5 min-w-0">
              <span aria-hidden="true" className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-700 flex items-center justify-center text-base shadow-lg shadow-indigo-900/40 shrink-0">🏈</span>
              <span className="min-w-0">
                <span className="block font-semibold text-white text-sm leading-tight truncate">{FANTASY_NAME}</span>
                <span className="block text-[11px] text-zinc-500 truncate">{fantasySeasonLabel(league.season)}</span>
              </span>
            </Link>
            <LeagueSwitch current="fantasy" nfl={!!nflProfile} bowls={!!player} fantasy className="ml-auto" />
            {me && <MemberAvatar name={me.name} url={me.avatar_url} size={32} />}
          </div>
          <nav aria-label={FANTASY_NAME} className="flex items-center gap-1 pb-2 -mt-1 overflow-x-auto no-scrollbar">
            {tabs.map(t => {
              const on = t.href === '/fantasy' ? router.pathname === '/fantasy' : router.pathname.startsWith(t.href)
              return (
                <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
                  className={`shrink-0 h-8 flex items-center px-3 text-[13px] font-medium rounded-full whitespace-nowrap transition ${on ? 'bg-indigo-500/20 text-indigo-100' : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'}`}>
                  {t.label}
                  {t.href === '/fantasy/draft' && league.status === 'drafting' && (
                    <span className={`ml-1.5 w-2 h-2 rounded-full ${league.onClock?.member_id === league.me ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} aria-label={league.onClock?.member_id === league.me ? "you're on the clock" : 'draft is on'} />
                  )}
                </Link>
              )
            })}
          </nav>
        </div>
      </header>
      <PreviewBar league={league} />
    </>
  )
}

/** A page's frame: the dark background while it loads, the 404 for outsiders, the header for members. */
export function Loading() {
  return <div className="min-h-screen bg-zinc-950" aria-busy="true" />
}
