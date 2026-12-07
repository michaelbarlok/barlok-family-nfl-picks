import { useCallback, useEffect, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { BowlAvatar } from '@/components/bowls/BowlHeader'
import { firstName } from '@/components/bowls/board'

/**
 * All Picks while picks are open: everyone in the season and how far along
 * their picks are — a bar for the games picked, then Best 5 and the title
 * total. Counts only, from /api/bowls/status, which never sends anyone's
 * picks: those show up here at the first kickoff, as they always have.
 */

interface Progress { id: string; name: string; avatar_url: string | null; picked: number; best5: number; hasTotal: boolean; complete: boolean }
interface Status { status: string; totalGames: number; best5Needed: number; needsTotal: boolean; players: Progress[] }

export function PickProgress({ me }: { me?: string }) {
  const { token } = useBowlAuth()
  const [data, setData] = useState<Status | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/bowls/status', { headers: { Authorization: `Bearer ${await token()}` } })
      if (res.ok) setData(await res.json())
    } catch { /* the lock notice above still says what's what */ }
  }, [token])

  // Fresh when you come back to the tab: someone may have finished meanwhile.
  useEffect(() => {
    load()
    const again = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])

  if (!data || data.status !== 'open' || !data.totalGames || !data.players.length) return null
  const { totalGames: total, best5Needed, needsTotal } = data
  const done = data.players.filter(p => p.complete).length
  // All in first, then whoever's furthest along.
  const rows = [...data.players].sort((a, b) => Number(b.complete) - Number(a.complete) || b.picked - a.picked || a.name.localeCompare(b.name))

  return (
    <section className="glass-card rounded-2xl p-4" aria-label="Pick progress">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-white">Picks turned in</h2>
        <span className="text-[11px] text-zinc-400 tabular-nums">
          <span className={done === data.players.length ? 'text-emerald-300 font-semibold' : 'text-zinc-200 font-semibold'}>{done} of {data.players.length}</span> all in
        </span>
      </div>
      <p className="text-[11px] text-zinc-500 mt-0.5">How many each person has made — not what they picked.</p>

      <ul className="mt-3 space-y-2.5">
        {rows.map(p => {
          const pct = Math.round((Math.min(p.picked, total) / total) * 100)
          const mine = p.id === me
          return (
            <li key={p.id} data-progress={p.id}
              className={`flex items-center gap-3 rounded-xl px-2.5 py-2 ${mine ? 'bg-yellow-500/[0.07] ring-1 ring-inset ring-yellow-500/30' : ''}`}>
              <BowlAvatar name={p.name} url={p.avatar_url} size={32} />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`text-sm font-semibold truncate ${mine ? 'text-yellow-200' : 'text-white'}`}>
                    {firstName(p.name)}{mine && <span className="text-[11px] font-normal text-yellow-300/80"> · you</span>}
                  </span>
                  {p.complete
                    ? <span className="shrink-0 text-[11px] font-bold text-emerald-300">✓ All in</span>
                    : <span className="shrink-0 text-[11px] font-semibold text-zinc-300 tabular-nums">{p.picked}/{total}</span>}
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-white/[0.06] overflow-hidden"
                  role="progressbar" aria-label={`${firstName(p.name)}: ${p.picked} of ${total} picks`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(p.picked, total)}>
                  <div className={`h-full rounded-full transition-[width] duration-500 ${p.complete ? 'bg-emerald-500' : 'bg-gradient-to-r from-yellow-500 to-yellow-400'}`} style={{ width: `${pct}%` }} />
                </div>
                {!p.complete && (
                  <p className="mt-1 text-[10px] text-zinc-500 tabular-nums">
                    <span className={p.best5 >= best5Needed ? 'text-zinc-300' : ''}>Best 5: {p.best5}/{best5Needed}</span>
                    {needsTotal && <> · <span className={p.hasTotal ? 'text-zinc-300' : ''}>Title total {p.hasTotal ? '✓' : '—'}</span></>}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
