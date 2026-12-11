import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { bowlSeasonLabel } from '@/lib/bowls/constants'
import { lockText } from '@/lib/bowls/format'
import { PAST_CHAMPIONS, historyFacts, resultText, type Champion } from '@/lib/bowls/history'
import BowlHeader from '@/components/bowls/BowlHeader'

/**
 * History: every Bowl Pick'em champion, engraved like the trophy's plates —
 * gold on black, newest first, the defending champion up top. The seasons
 * before the app come from the trophy (lib/bowls/history); a season played
 * in the app adds its champion here on its own once the national title game
 * is final.
 */

interface AppSeason { season: number; champions: { name: string; points: number }[] }
interface HistoryData { seasons: AppSeason[]; current: { season: number; status: string; lockAt: string | null } | null }

const first = (name: string) => name.trim().split(/\s+/)[0]
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`
const GOLD = 'text-[#e8c766]'
const ENGRAVED = 'font-serif uppercase [text-shadow:0_1px_0_rgba(0,0,0,0.7)]'

export default function BowlHistory() {
  const router = useRouter()
  const { loading, account, token } = useBowlAuth()
  const [data, setData] = useState<HistoryData | null>(null)

  useEffect(() => { if (!loading && !account) router.replace('/bowls/login') }, [loading, account, router])
  useEffect(() => {
    if (!account) return
    let off = false
    ;(async () => {
      try {
        const res = await fetch('/api/bowls/history', { headers: { Authorization: `Bearer ${await token()}` } })
        if (res.ok && !off) setData(await res.json())
      } catch { /* the trophy's champions still show */ }
    })()
    return () => { off = true }
  }, [account, token])

  // The trophy's champions, and any season finished in the app (which wins if both have one).
  const champions: Champion[] = useMemo(() => {
    const fromApp: Champion[] = (data?.seasons ?? []).map(s => ({
      season: s.season,
      name: s.champions.map(c => first(c.name)).join(' & '),
      points: s.champions[0].points,
    }))
    const seasons = new Set(fromApp.map(c => c.season))
    return [...PAST_CHAMPIONS.filter(c => !seasons.has(c.season)), ...fromApp].sort((a, b) => b.season - a.season)
  }, [data])
  const facts = useMemo(() => historyFacts(champions), [champions])
  const defending = champions[0]
  const current = data?.current
  const upNext = current && !champions.some(c => c.season === current.season) && current.season > (defending?.season ?? 0) ? current : null

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <BowlHeader subtitle="History" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-5 animate-fade-in">
        <div>
          <h1 className="text-xl font-bold text-white">History</h1>
          <p className="text-sm text-zinc-500 mt-0.5">Every champion since the {bowlSeasonLabel(champions[champions.length - 1]?.season ?? 2010)} bowls.</p>
        </div>

        {defending && (
          <section aria-label="Defending champion" className="relative">
            <Plate c={defending} no={facts.titleNo.get(defending.season) ?? 1} big />
          </section>
        )}

        <section aria-label="Records" className="grid grid-cols-3 gap-2">
          {facts.mostTitles && <Fact label="Most titles" name={facts.mostTitles.names.join(' & ')} value={`${facts.mostTitles.titles} titles${facts.mostTitles.names.length > 1 ? ' each' : ''}`} />}
          {facts.mostPoints && <Fact label="Most points" name={facts.mostPoints.name} value={`${facts.mostPoints.points} · ${bowlSeasonLabel(facts.mostPoints.season)}`} />}
          {facts.bestRecord && <Fact label="Best record" name={facts.bestRecord.name} value={`${facts.bestRecord.record} · ${bowlSeasonLabel(facts.bestRecord.season)}`} />}
        </section>

        {upNext && (
          <section aria-label="This season" className="rounded-xl border border-dashed border-[#c9a54c]/40 px-4 py-3 text-center">
            <p className={`${ENGRAVED} ${GOLD} text-sm tracking-wide opacity-80`}>{bowlSeasonLabel(upNext.season)}</p>
            <p className={`${ENGRAVED} ${GOLD} text-lg font-bold tracking-[0.1em] opacity-90`}>Who&apos;s next?</p>
            <p className="text-xs text-zinc-500 mt-0.5">
              {(upNext.status === 'setup' || upNext.status === 'open') && upNext.lockAt
                ? `Picks are due ${lockText(upNext.lockAt)}. The trophy's decided at the national title game.`
                : 'The trophy is decided at the national title game.'}
            </p>
          </section>
        )}

        <section aria-label="Champions">
          <h2 className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2 px-0.5">Champions</h2>
          <ol className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {champions.map(c => (
              <li key={c.season} data-season={c.season}><Plate c={c} no={facts.titleNo.get(c.season) ?? 1} /></li>
            ))}
          </ol>
        </section>

        {facts.repeat.length > 0 && (
          <section aria-label="Repeat champions" className="glass-card rounded-2xl p-4">
            <h2 className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2">More than once</h2>
            <ul className="space-y-1.5">
              {facts.repeat.map(r => (
                <li key={r.name} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-white font-semibold">{r.name} <span className="text-[#e8c766]">{'🏆'.repeat(r.titles)}</span></span>
                  <span className="text-xs text-zinc-400 text-right">{r.seasons.map(bowlSeasonLabel).join(', ')}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-[11px] text-zinc-500 leading-relaxed px-0.5">
          Through 2017–18 the pick&apos;em was won on wins and losses; since 2018–19, on points. The trophy&apos;s plates show the year each
          season ended — its 2025 plate is the 2024–25 bowls. A season played here adds its champion on its own once the title game is final.
        </p>
      </main>
    </div>
  )
}

/** One champion, engraved: the season, the name, the winning total. `big` for the defending champion. */
function Plate({ c, no, big = false }: { c: Champion; no: number; big?: boolean }) {
  return (
    <div className={`relative rounded-xl bg-gradient-to-br from-zinc-800 via-zinc-950 to-black shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_8px_24px_rgba(0,0,0,0.45)] ${big ? 'p-2' : 'p-1.5'}`}>
      <div className={`rounded-lg border border-[#c9a54c]/70 text-center bg-[radial-gradient(ellipse_at_top,rgba(232,199,102,0.08),transparent_60%)] ${big ? 'px-4 py-5' : 'px-2 py-3'}`}>
        {big && <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9a54c] mb-1">🏆 Defending champion</p>}
        <p className={`${ENGRAVED} ${GOLD} tabular-nums tracking-wide ${big ? 'text-base' : 'text-[13px]'}`}>{bowlSeasonLabel(c.season)}</p>
        <p className={`${ENGRAVED} ${GOLD} font-bold leading-tight tracking-[0.08em] break-words ${big ? 'text-4xl my-1' : 'text-lg'}`}>{c.name}</p>
        <p className={`${ENGRAVED} text-[#e8c766]/85 tracking-wide ${big ? 'text-base' : 'text-[12px]'}`}>{resultText(c)}</p>
      </div>
      {no > 1 && (
        <span className={`absolute ${big ? 'top-3 right-3' : 'top-2 right-2'} rounded-full bg-[#e8c766] text-zinc-950 text-[9px] font-extrabold px-1.5 py-px`}>
          {ordinal(no)} title
        </span>
      )}
    </div>
  )
}

function Fact({ label, name, value }: { label: string; name: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] px-2.5 py-2 text-center min-w-0">
      <p className="text-[9px] font-semibold uppercase tracking-wider text-zinc-500">{label}</p>
      <p className="text-sm font-bold text-white truncate">{name}</p>
      <p className="text-[10px] text-[#e8c766] truncate">{value}</p>
    </div>
  )
}
