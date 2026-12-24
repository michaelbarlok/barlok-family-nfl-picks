import { useState } from 'react'
import NextError from 'next/error'
import type { Pos } from '@/lib/fantasy/rules'

/* Small pieces shared by the Playoff Fantasy pages. */

/** Each position's colors (here, where Tailwind looks for class names) — none of them the league's orange. */
export const POS_TONE: Record<Pos, { chip: string; card: string; text: string }> = {
  QB: { chip: 'bg-rose-500/15 text-rose-200 border-rose-500/30', card: 'bg-rose-500/[0.12] border-rose-500/30', text: 'text-rose-300' },
  RB: { chip: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30', card: 'bg-emerald-500/[0.12] border-emerald-500/30', text: 'text-emerald-300' },
  WR: { chip: 'bg-zinc-300/15 text-zinc-100 border-zinc-300/30', card: 'bg-white/[0.07] border-zinc-400/30', text: 'text-zinc-200' },
  TE: { chip: 'bg-yellow-400/15 text-yellow-100 border-yellow-400/30', card: 'bg-yellow-400/[0.10] border-yellow-400/30', text: 'text-yellow-300' },
}

/** The site's ordinary 404 — what anyone outside the league sees. */
export function NotFound() {
  return <NextError statusCode={404} />
}

export const nflLogo = (team: string) => `https://a.espncdn.com/i/teamlogos/nfl/500/${team.toLowerCase()}.png`

export function NflLogo({ team, size = 20 }: { team: string; size?: number }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <span className="inline-flex items-center justify-center rounded-full bg-white/[0.08] text-[8px] font-bold text-zinc-300 shrink-0" style={{ width: size, height: size }}>{team}</span>
  return <img src={nflLogo(team)} alt="" onError={() => setBroken(true)} className="object-contain shrink-0" style={{ width: size, height: size }} />
}

export function PosChip({ pos, rank, small }: { pos: Pos; rank?: number | null; small?: boolean }) {
  return (
    <span className={`inline-flex items-center rounded-md border font-bold tabular-nums shrink-0 ${POS_TONE[pos].chip} ${small ? 'px-1 text-[9px] leading-[14px]' : 'px-1.5 text-[10px] leading-4'}`}>
      {pos}{rank ? rank : ''}
    </span>
  )
}

const INJ: Record<string, string> = { Questionable: 'Q', Doubtful: 'D', Out: 'O', IR: 'IR', PUP: 'PUP', Suspended: 'SUS', 'Non Football Injury': 'NFI', NA: 'NA' }

export function InjuryTag({ injury }: { injury: string | null }) {
  if (!injury) return null
  const short = INJ[injury] ?? injury.slice(0, 3).toUpperCase()
  const bad = short !== 'Q'
  return (
    <span title={injury} className={`inline-flex items-center rounded px-1 text-[9px] font-bold leading-[14px] shrink-0 ${bad ? 'bg-red-500/20 text-red-300' : 'bg-amber-500/20 text-amber-200'}`}>
      {short}
    </span>
  )
}

export function Headshot({ url, name, size = 32 }: { url: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState(false)
  if (url && !broken) return <img src={url} alt="" onError={() => setBroken(true)} className="rounded-full object-cover bg-zinc-800 shrink-0" style={{ width: size, height: size }} />
  return (
    <span className="rounded-full bg-zinc-800 text-zinc-400 font-bold flex items-center justify-center shrink-0" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {name.split(' ').map(w => w[0]).slice(0, 2).join('')}
    </span>
  )
}

/** A member's photo, or their initial on light gray. */
export function MemberAvatar({ name, url, size = 28 }: { name: string; url: string | null; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  if (url && broken !== url) return <img src={url} alt="" onError={() => setBroken(url)} className="rounded-full object-cover border border-white/[0.08] shrink-0" style={{ width: size, height: size }} />
  return (
    <span className="rounded-full flex items-center justify-center font-bold border border-white/[0.08] shrink-0 bg-gradient-to-br from-zinc-200 to-zinc-400 text-zinc-900" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

/** The league API already sends first names; "Mike B." (two Mikes) stays as is. */
export const firstName = (name: string) => (/^\S+ \S\.$/.test(name) ? name : name.split(' ')[0])

/** Points by round, all four always readable: equal columns, never cut short. */
export function RoundPoints({ items, className = '' }: { items: { label: string; value: string }[]; className?: string }) {
  return (
    <span className={`grid grid-cols-4 gap-x-2 text-[10px] tabular-nums ${className}`} data-rounds>
      {items.map(i => <span key={i.label} className="whitespace-nowrap text-zinc-500">{i.label} <span className="text-zinc-300">{i.value}</span></span>)}
    </span>
  )
}
