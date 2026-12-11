import { useCallback, useEffect, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { useToast } from '@/components/Toast'

/**
 * Admin › Players: remind the players whose picks aren't done, by hand —
 * by email, push or both, to all of them or just the ones left ticked.
 * Each shows how far along they are and how they can be reached: an email
 * address with reminder emails on, and devices with pick-reminder push on
 * (a managed player's come through the people who pick for them). Only
 * while picks are open.
 */

interface Person { id: string; name: string; progress: string; picked: number; total: number; via: string[]; email: boolean; devices: number }
interface View { open: boolean; pushReady: boolean; players: Person[]; last: { kind: string; sent_at: string } | null }

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export default function RemindCard({ onSent }: { onSent?: () => void }) {
  const { token } = useBowlAuth()
  const toast = useToast()
  const [view, setView] = useState<View | null>(null)
  const [email, setEmail] = useState(true)
  const [push, setPush] = useState(true)
  const [left, setLeft] = useState<Set<string>>(new Set())
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/bowls/admin/remind', { headers: { Authorization: `Bearer ${await token()}` } })
      if (res.ok) {
        const v: View = await res.json()
        setView(v)
        if (!v.pushReady) setPush(false)
      }
    } catch { /* the rest of the page still works */ }
  }, [token])
  useEffect(() => { load() }, [load])

  if (!view?.open) return null
  const players = view.players
  const chosen = players.filter(p => !left.has(p.id))
  const reached = (p: Person) => (email && p.email) || (push && p.devices > 0)
  const unreachable = chosen.filter(p => !reached(p))
  const how = email && push ? 'an email and a push' : email ? 'an email' : 'a push'

  const send = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/bowls/admin/remind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ email, push, only: chosen.length === players.length ? undefined : chosen.map(p => p.id) }),
      })
      const r = await res.json()
      if (!res.ok) throw new Error(r.error ?? 'Reminder failed')
      const parts = [email && plural(r.emails, 'email'), push && `${r.pushes} push`].filter(Boolean).join(', ')
      toast.show(r.players
        ? `Reminded ${plural(r.players, 'player')} (${parts})${r.failed ? ` — ${plural(r.failed, 'email')} failed` : ''}`
        : 'Everyone has finished — nobody to remind.', r.failed ? 'error' : 'success')
      setSure(false)
      await load()
      onSent?.()
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Reminder failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const chip = (on: boolean, disabled = false) => `h-9 px-3 rounded-xl border text-sm font-semibold transition flex items-center gap-1.5 disabled:opacity-40 ${on
    ? 'border-yellow-500/50 bg-yellow-500/15 text-yellow-200'
    : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'}${disabled ? ' cursor-not-allowed' : ''}`

  return (
    <section className="glass-card rounded-2xl p-4 space-y-3" aria-label="Reminders">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">Remind who isn&apos;t done</h2>
        {view.last && <span className="text-[11px] text-zinc-500 text-right">Last reminder {when(view.last.sent_at)}{view.last.kind === 'nudge' ? ' (by you)' : ''}</span>}
      </div>

      {!players.length ? (
        <p className="text-sm text-emerald-300">✓ Everyone&apos;s picks are in — nobody to remind.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Send by">
            <button type="button" aria-pressed={email} onClick={() => { setEmail(e => !e); setSure(false) }} className={chip(email)}>
              <span aria-hidden="true">✉</span> Email
            </button>
            <button type="button" aria-pressed={push} disabled={!view.pushReady} onClick={() => { setPush(x => !x); setSure(false) }} className={chip(push, !view.pushReady)}>
              <span aria-hidden="true">🔔</span> Push
            </button>
            {!view.pushReady && <span className="text-[11px] text-zinc-500">Push isn&apos;t set up on the site.</span>}
          </div>

          <ul className="rounded-xl bg-white/[0.03] border border-white/[0.06] divide-y divide-white/[0.04] max-h-80 overflow-y-auto" aria-label="Not done yet">
            {players.map(p => {
              const on = !left.has(p.id)
              const can = reached(p)
              return (
                <li key={p.id} data-remind={p.id}>
                  <label className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-white/[0.02]">
                    <input type="checkbox" checked={on} onChange={() => { setLeft(s => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n }); setSure(false) }}
                      className="accent-yellow-500 w-4 h-4 shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-white truncate">{p.name}{p.via.length > 0 && <span className="text-[11px] text-sky-300"> · via {p.via.map(n => n.split(' ')[0]).join(', ')}</span>}</span>
                      <span className="block text-[11px] text-zinc-500 truncate">{p.progress}</span>
                    </span>
                    <span className="shrink-0 flex items-center gap-1.5 text-[11px] tabular-nums" aria-label={`${p.email ? 'email' : 'no email'}, ${p.devices ? plural(p.devices, 'device') : 'no push'}`}>
                      {/* Lit: reachable that way and it's on. Faded: reachable but that way's off. Gone: can't be reached that way. */}
                      <span className={`text-zinc-200 ${p.email ? (email ? '' : 'opacity-40') : 'opacity-15'}`} title={p.email ? 'Reminder emails on' : 'No email, or reminder emails off'}>✉</span>
                      <span className={p.devices ? (push ? '' : 'opacity-40 grayscale') : 'opacity-15 grayscale'} title={p.devices ? `Push on ${plural(p.devices, 'device')}` : 'No device with pick reminders on'}>🔔{p.devices > 1 ? p.devices : ''}</span>
                      {on && !can && <span className="text-amber-300" title="Can't be reached that way">!</span>}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          <p className="text-[11px] text-zinc-500 leading-snug">
            Push reaches only phones where they&apos;ve turned on pick reminders; email skips anyone who&apos;s turned reminder emails off.
            A managed player&apos;s reminder goes to the people who pick for them.
          </p>

          {sure ? (
            <div className="rounded-xl bg-yellow-500/10 border border-yellow-500/25 p-3">
              <p className="text-sm text-white font-semibold">Send {how} to {plural(chosen.length, 'player')} now?</p>
              {unreachable.length > 0 && (
                <p className="text-xs text-amber-200 mt-0.5">{unreachable.map(p => p.name.split(' ')[0]).join(', ')} can&apos;t be reached that way.</p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button type="button" onClick={send} disabled={busy}
                  className="press h-10 px-5 rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 text-sm font-bold hover:brightness-110 disabled:opacity-50">
                  {busy ? 'Sending…' : 'Yes, send it'}
                </button>
                <button type="button" onClick={() => setSure(false)} disabled={busy} className="h-10 px-4 rounded-xl text-sm text-zinc-300 hover:text-white">Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setSure(true)} disabled={!chosen.length || (!email && !push)}
              className="press h-10 px-5 rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 text-sm font-bold hover:brightness-110 disabled:opacity-40">
              {!email && !push ? 'Choose email or push' : !chosen.length ? 'Choose who to remind' : `Remind ${plural(chosen.length, 'player')}…`}
            </button>
          )}
        </>
      )}
      <p className="text-[11px] text-zinc-500 leading-snug">
        Automatic reminders still go out when picks open, then 3 days, 1 day, 1 hour and 15 minutes before the lock — only to players who aren&apos;t done.
      </p>
    </section>
  )
}
