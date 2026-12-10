import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { bowlSeasonLabel } from '@/lib/bowls/constants'
import { announceFooter, announcementBody, bowlEmailFrame, defaultSubject, withBowlPicks, type AnnounceInfo } from '@/lib/bowls/announceTemplate'
import { useToast } from '@/components/Toast'
import AdminTabs from '@/components/bowls/AdminTabs'
import BowlHeader from '@/components/bowls/BowlHeader'

/**
 * Bowl admin: email the players — everyone with a Bowl Pick'em account, or
 * just the people you choose (someone you've added since it went out). From
 * you (your name; replies come to you), "Bowl Picks" in the subject, your
 * message on top of the template — when picks are due and the rules. A live
 * preview of exactly what goes out, a test to yourself first, and a confirm
 * before it goes.
 *
 * The email stays after it's sent, ready for whoever you add next (with
 * migration 27 it's kept on the server, from any device, and each person
 * shows when they last got it; until then, on this device). Edits you haven't
 * sent are kept on this device. ?to=<player id> opens with that person
 * chosen (Admin › Players › Email).
 */

interface Person { id: string; name: string; email: string; lastSent: string | null }
interface View {
  info: AnnounceInfo
  from: { name: string }
  replyTo: string
  recipients: Person[]
  saved: { subject: string; message: string; greet: boolean; updated_at: string } | null
  historyReady: boolean
  historyHint: string | null
}

const DRAFT_KEY = 'bowl-email-draft'
const readDraft = (): { subject?: string; message?: string; greet?: boolean; at?: string } => {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') ?? {} } catch { return {} }
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export default function BowlEmail() {
  const router = useRouter()
  const { loading, account, isAdmin, token } = useBowlAuth()
  const toast = useToast()
  const [view, setView] = useState<View | null>(null)
  const [loadError, setLoadError] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [greet, setGreet] = useState(true)
  const [busy, setBusy] = useState<'test' | 'send' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [showList, setShowList] = useState(false)
  const [result, setResult] = useState<{ sent: number; failed: { name: string; email: string }[]; to: string } | null>(null)
  // Everyone, or the people chosen.
  const [mode, setMode] = useState<'everyone' | 'some'>('everyone')
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [find, setFind] = useState('')
  const restored = useRef(false)
  const edited = useRef(false)

  useEffect(() => {
    if (loading) return
    if (!account) router.replace('/bowls/login')
    else if (!isAdmin) router.replace('/bowls')
  }, [loading, account, isAdmin, router])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/bowls/admin/announce', { headers: { Authorization: `Bearer ${await token()}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not load')
      setView(json)
      setLoadError('')
      // First load: your unsent edits on this device if they're newer than
      // the saved email, else the saved email, else the template's subject.
      if (!restored.current) {
        restored.current = true
        const d = readDraft()
        const saved = (json as View).saved
        const local = d.subject !== undefined || d.message !== undefined
        const use = local && (!saved || !d.at || d.at > saved.updated_at) ? d : saved
        setSubject(use?.subject || defaultSubject(json.info.season, json.info.lockAt))
        setMessage(use?.message ?? '')
        setGreet(use?.greet !== false)
        // Sent here from a player's "Email" (Admin › Players): just them.
        const ids = String(router.query.to ?? '').split(',').filter(Boolean)
        const known = ids.filter(id => (json as View).recipients.some(r => r.id === id))
        if (known.length) { setMode('some'); setChosen(new Set(known)) }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load')
    }
  }, [token, router.query.to])
  useEffect(() => { if (isAdmin && router.isReady) load() }, [isAdmin, router.isReady, load])

  // Keep your edits on this device as you type (not the first fill-in).
  useEffect(() => {
    if (!restored.current) return
    if (!edited.current) { edited.current = true; return }
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ subject, message, greet, at: new Date().toISOString() })) } catch { /* fine without */ }
  }, [subject, message, greet])

  const targets = useMemo(() => (view ? (mode === 'everyone' ? view.recipients : view.recipients.filter(r => chosen.has(r.id))) : []), [view, mode, chosen])
  const notYet = useMemo(() => (view?.historyReady ? view.recipients.filter(r => !r.lastSent) : []), [view])

  const post = async (action: 'test' | 'send') => {
    if (!view) return
    setBusy(action)
    try {
      const res = await fetch('/api/bowls/admin/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ action, subject, message, greet, count: targets.length, to: mode === 'some' ? targets.map(t => t.id) : undefined }),
      })
      const json = await res.json()
      if (res.status === 409 && json.recipients) {
        const fresh = json.recipients as Person[]
        setView({ ...view, recipients: fresh })
        setChosen(c => new Set(Array.from(c).filter(id => fresh.some(r => r.id === id))))
        setConfirming(false)
        throw new Error(json.error)
      }
      if (!res.ok) throw new Error(json.error ?? 'Could not send')
      if (action === 'test') {
        toast.show(`Test sent to ${json.to}`, 'success')
      } else {
        const to = mode === 'everyone' ? `all ${targets.length}` : targets.length === 1 ? targets[0].name : `${targets.length} people`
        setResult({ ...json, to })
        setConfirming(false)
        toast.show(json.failed.length ? `Sent to ${json.sent} — ${json.failed.length} didn't go` : `Sent to ${to}`, json.failed.length ? 'error' : 'success')
        // Kept on the server now (migration 27): your edits here are done with.
        // Without it, they stay on this device — the email for next time.
        if (view.historyReady) { try { localStorage.removeItem(DRAFT_KEY) } catch { /* fine */ } }
        setChosen(new Set())
        load()
      }
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not send', 'error')
    } finally {
      setBusy(null)
    }
  }

  if (loading || !isAdmin) return <div className="min-h-screen bg-zinc-950"><BowlHeader /></div>

  const count = targets.length
  const everyone = view?.recipients.length ?? 0
  const firstOfMine = view?.from.name.split(' ')[0] ?? ''
  const finalSubject = withBowlPicks(subject)
  const whom = mode === 'everyone' ? `all ${count} ${count === 1 ? 'person' : 'people'}` : count === 1 ? targets[0].name : `these ${count} people`
  const shown = view ? view.recipients.filter(r => !find.trim() || `${r.name} ${r.email}`.toLowerCase().includes(find.trim().toLowerCase())) : []
  const toggle = (id: string) => setChosen(c => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <BowlHeader subtitle="Admin · Email" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="sr-only">Email players</h1>
          <AdminTabs />
          {view && (
            <span className="whitespace-nowrap text-[11px] font-semibold text-yellow-300 bg-yellow-500/10 border border-yellow-500/20 px-2.5 py-1 rounded-full">
              {bowlSeasonLabel(view.info.season)} · {view.info.status === 'setup' ? 'Setting up' : view.info.status === 'open' ? 'Picks open' : view.info.status === 'locked' ? 'Locked' : 'Complete'}
            </span>
          )}
        </div>

        {loadError && <div className="glass-card rounded-2xl p-4 text-sm text-red-400">{loadError}</div>}
        {!view && !loadError && <div className="skeleton h-64 rounded-2xl" />}

        {view && (
          <>
            <section className="glass-card rounded-2xl p-4 space-y-3.5" aria-label="Write the email">
              <div>
                <h2 className="text-sm font-semibold text-white">Email players</h2>
                <p className="text-xs text-zinc-500 mt-0.5">One email to each person — nobody sees anyone else&apos;s address. It stays here after it&apos;s sent, ready for anyone you add later.</p>
              </div>
              {view.historyHint && <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">{view.historyHint} Until then, it&apos;s kept on this device.</p>}

              <dl className="text-xs grid grid-cols-[3.5rem_1fr] gap-x-2 gap-y-1">
                <dt className="text-zinc-500">From</dt>
                <dd className="text-zinc-200 min-w-0 truncate">{view.from.name} <span className="text-zinc-500">· replies come to {view.replyTo}</span></dd>
              </dl>

              <div className="space-y-2">
                <div role="radiogroup" aria-label="Who it goes to" className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                  {([['everyone', `Everyone · ${everyone}`], ['some', mode === 'some' && chosen.size ? `Chosen · ${chosen.size}` : 'Choose people']] as const).map(([m, label]) => (
                    <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => { setMode(m); setConfirming(false) }}
                      className={`h-9 rounded-[10px] text-xs font-semibold transition ${mode === m ? 'bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950' : 'text-zinc-300 hover:text-white'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                {mode === 'everyone' ? (
                  <p className="text-xs text-zinc-400">
                    {everyone ? <>Everyone with a Bowl Pick&apos;em account — <strong className="text-white">{everyone} {everyone === 1 ? 'person' : 'people'}</strong>.</> : 'Nobody has an email address yet.'}
                    {everyone > 0 && (
                      <button type="button" onClick={() => setShowList(s => !s)} aria-expanded={showList} className="ml-2 font-medium text-yellow-400 hover:text-yellow-300">
                        {showList ? 'Hide' : 'See who'}
                      </button>
                    )}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={find} onChange={e => setFind(e.target.value)} placeholder="Find someone" aria-label="Find someone"
                      className="flex-1 min-w-[150px] h-9 px-3 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[16px] sm:text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-yellow-500/40" />
                    {notYet.length > 0 && (
                      <button type="button" onClick={() => setChosen(new Set(notYet.map(r => r.id)))} className="h-9 px-3 rounded-lg bg-white/[0.06] text-xs font-semibold text-zinc-200 hover:bg-white/[0.1]">
                        Who hasn&apos;t gotten it ({notYet.length})
                      </button>
                    )}
                    {chosen.size > 0 && <button type="button" onClick={() => setChosen(new Set())} className="h-9 px-2 text-xs font-medium text-zinc-400 hover:text-white">Clear</button>}
                  </div>
                )}
                {(mode === 'some' || showList) && (
                  <ul className="max-h-64 overflow-y-auto rounded-xl bg-white/[0.03] border border-white/[0.06] divide-y divide-white/[0.04]" aria-label="People">
                    {(mode === 'some' ? shown : view.recipients).map(r => {
                      const sent = view.historyReady ? (r.lastSent ? `Sent ${day(r.lastSent)}` : 'Not sent yet') : null
                      const inner = (
                        <>
                          <span className="min-w-0 flex-1">
                            <span className="block text-zinc-200 truncate">{r.name}</span>
                            <span className="block text-[11px] text-zinc-500 truncate">{r.email}</span>
                          </span>
                          {sent && <span className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${r.lastSent ? 'text-zinc-400 bg-white/[0.05]' : 'text-yellow-300 bg-yellow-500/10'}`}>{sent}</span>}
                        </>
                      )
                      return (
                        <li key={r.id} data-person={r.id}>
                          {mode === 'some' ? (
                            <label className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-white/[0.03]">
                              <input type="checkbox" checked={chosen.has(r.id)} onChange={() => toggle(r.id)} className="accent-yellow-500 w-4 h-4 shrink-0" />
                              {inner}
                            </label>
                          ) : <div className="flex items-center gap-2.5 px-3 py-2 text-xs">{inner}</div>}
                        </li>
                      )
                    })}
                    {mode === 'some' && !shown.length && <li className="px-3 py-3 text-xs text-zinc-500">Nobody matches.</li>}
                  </ul>
                )}
              </div>

              <label className="block">
                <span className="text-xs font-medium text-zinc-300">Subject</span>
                <input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[16px] sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-500/40" />
                <span className="block text-[11px] text-zinc-500 mt-1">
                  {finalSubject !== subject.replace(/\s+/g, ' ').trim()
                    ? <>Goes out as <span className="text-zinc-300">&ldquo;{finalSubject}&rdquo;</span> — every subject says Bowl Picks.</>
                    : 'Every subject says Bowl Picks — it’s put in front if you take it out.'}
                  {' '}
                  {subject !== defaultSubject(view.info.season, view.info.lockAt) && (
                    <button type="button" onClick={() => setSubject(defaultSubject(view.info.season, view.info.lockAt))} className="font-medium text-yellow-400 hover:text-yellow-300">Use the usual subject</button>
                  )}
                </span>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-zinc-300">Your message <span className="text-zinc-500 font-normal">(optional — it goes at the top)</span></span>
                <textarea value={message} onChange={e => setMessage(e.target.value)} rows={6} maxLength={10000}
                  placeholder="It's bowl season again! Anything you'd like everyone to read first goes here."
                  className="mt-1 w-full px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[16px] sm:text-sm leading-relaxed text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-yellow-500/40" />
                <span className="block text-[11px] text-zinc-500 mt-0.5">Under it, the template adds when picks are due (the first kickoff), a button to the pick&apos;em, and the rules.</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-zinc-300 select-none">
                <input type="checkbox" checked={greet} onChange={e => setGreet(e.target.checked)} className="accent-yellow-500 w-4 h-4" />
                Start with &ldquo;Hi&nbsp;Amy,&rdquo; — each person&apos;s own first name
              </label>
            </section>

            <section aria-label="Preview" className="space-y-2">
              <div className="flex items-baseline justify-between gap-2 px-1">
                <h2 className="text-sm font-semibold text-white">Preview</h2>
                <span className="text-[11px] text-zinc-500">Exactly what goes out{greet ? ` — shown with your name` : ''}</span>
              </div>
              <div className="rounded-2xl overflow-hidden border border-white/[0.08] bg-white">
                <div className="px-4 py-2.5 border-b border-zinc-200 bg-zinc-50 text-[12px] text-zinc-600 space-y-0.5">
                  <p className="truncate"><span className="text-zinc-400">From</span> <strong className="text-zinc-900">{view.from.name}</strong></p>
                  <p className="truncate"><span className="text-zinc-400">Subject</span> <strong className="text-zinc-900" data-preview-subject>{finalSubject}</strong></p>
                </div>
                <EmailPreview html={bowlEmailFrame(announcementBody(view.info, message, greet ? firstOfMine : null), announceFooter(view.from.name, mode === 'some' ? 'some' : 'everyone'))} />
              </div>
            </section>

            <section className="glass-card rounded-2xl p-4 space-y-3" aria-label="Send">
              {result ? (
                <div role="status" className={`rounded-xl px-3 py-2.5 text-sm border ${result.failed.length ? 'bg-amber-500/10 border-amber-500/20 text-amber-200' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-200'}`}>
                  <p className="font-semibold">{result.failed.length ? `Sent to ${result.sent} of ${result.sent + result.failed.length}.` : `Sent to ${result.to}.`}</p>
                  {result.failed.length > 0 && <p className="text-xs mt-1">Didn&apos;t go: {result.failed.map(f => `${f.name} (${f.email})`).join(', ')}.</p>}
                  <p className="text-xs mt-1 opacity-80">The email stays here — choose anyone you add later and send it to them.</p>
                  <button type="button" onClick={() => setResult(null)} className="mt-1.5 text-xs font-medium text-yellow-400 hover:text-yellow-300">Done</button>
                </div>
              ) : confirming ? (
                <div className="rounded-xl bg-yellow-500/10 border border-yellow-500/25 p-3">
                  <p className="text-sm text-white font-semibold">Send this to {whom} now?</p>
                  <p className="text-xs text-zinc-400 mt-0.5">It goes out right away, from {view.from.name}. There&apos;s no taking it back.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => post('send')} disabled={!!busy}
                      className="press h-10 px-5 rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 text-sm font-bold hover:brightness-110 disabled:opacity-50">
                      {busy === 'send' ? 'Sending…' : `Yes, send to ${mode === 'some' && count === 1 ? targets[0].name.split(' ')[0] : count}`}
                    </button>
                    <button type="button" onClick={() => setConfirming(false)} disabled={!!busy} className="h-10 px-4 rounded-xl text-sm text-zinc-300 hover:text-white">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => post('test')} disabled={!!busy}
                    className="h-10 px-4 rounded-xl bg-white/[0.06] text-sm font-semibold text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50">
                    {busy === 'test' ? 'Sending…' : 'Send me a test'}
                  </button>
                  <button type="button" onClick={() => setConfirming(true)} disabled={!!busy || !count}
                    className="press h-10 px-5 rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 text-sm font-bold hover:brightness-110 disabled:opacity-50">
                    {mode === 'some' && !count ? 'Choose who to send it to' : mode === 'some' && count === 1 ? `Send to ${targets[0].name}…` : `Send to ${count} ${count === 1 ? 'person' : 'people'}…`}
                  </button>
                </div>
              )}
              <p className="text-[11px] text-zinc-500">The test goes only to you, marked [Test]. Sending asks once more first.</p>
            </section>
          </>
        )}
      </main>
    </div>
  )
}

/** The email as it'll look, in its own little page (so its styles are its own), as tall as it is. */
function EmailPreview({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const fit = () => {
    const doc = frame.current?.contentDocument
    if (frame.current && doc?.body) frame.current.style.height = `${doc.body.scrollHeight + 4}px`
  }
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"></head><body style="margin:0;padding:20px 16px;background:#ffffff;">${html}</body></html>`
  return <iframe ref={frame} title="Email preview" srcDoc={page} onLoad={fit} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" className="block w-full border-0 bg-white" style={{ height: 640 }} />
}
