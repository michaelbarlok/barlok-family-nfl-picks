import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { useBowlAuth } from '@/lib/bowls/auth'
import { bowlSeasonLabel } from '@/lib/bowls/constants'
import { announceFooter, announcementBody, bowlEmailFrame, defaultSubject, withBowlPicks, type AnnounceInfo } from '@/lib/bowls/announceTemplate'
import { useToast } from '@/components/Toast'
import AdminTabs from '@/components/bowls/AdminTabs'
import BowlHeader from '@/components/bowls/BowlHeader'

/**
 * Bowl admin: email everyone with a Bowl Pick'em account. From you (your
 * name; replies come to you), "Bowl Picks" in the subject, your message on
 * top of the template — when picks are due and the rules. A live preview of
 * exactly what goes out, a test to yourself first, and a confirm before it
 * goes to everyone. Your draft is kept on this device until it's sent.
 */

interface View {
  info: AnnounceInfo
  from: { name: string }
  replyTo: string
  recipients: { name: string; email: string }[]
}

const DRAFT_KEY = 'bowl-email-draft'
const readDraft = (): { subject?: string; message?: string; greet?: boolean } => {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') ?? {} } catch { return {} }
}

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
  const [result, setResult] = useState<{ sent: number; failed: { name: string; email: string }[] } | null>(null)
  const restored = useRef(false)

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
      // First load: the draft you left, or the template's subject.
      if (!restored.current) {
        restored.current = true
        const d = readDraft()
        setSubject(d.subject || defaultSubject(json.info.season, json.info.lockAt))
        setMessage(d.message ?? '')
        setGreet(d.greet !== false)
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load')
    }
  }, [token])
  useEffect(() => { if (isAdmin) load() }, [isAdmin, load])

  // Keep the draft on this device as you type.
  useEffect(() => {
    if (!restored.current) return
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ subject, message, greet })) } catch { /* fine without */ }
  }, [subject, message, greet])

  const post = async (action: 'test' | 'send') => {
    if (!view) return
    setBusy(action)
    try {
      const res = await fetch('/api/bowls/admin/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ action, subject, message, greet, count: view.recipients.length }),
      })
      const json = await res.json()
      if (res.status === 409 && json.recipients) {
        setView({ ...view, recipients: json.recipients })
        setConfirming(false)
        throw new Error(json.error)
      }
      if (!res.ok) throw new Error(json.error ?? 'Could not send')
      if (action === 'test') {
        toast.show(`Test sent to ${json.to}`, 'success')
      } else {
        setResult(json)
        setConfirming(false)
        toast.show(json.failed.length ? `Sent to ${json.sent} — ${json.failed.length} didn't go` : `Sent to all ${json.sent}`, json.failed.length ? 'error' : 'success')
        // Sent: the draft's done with.
        try { localStorage.removeItem(DRAFT_KEY) } catch { /* fine */ }
      }
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not send', 'error')
    } finally {
      setBusy(null)
    }
  }

  if (loading || !isAdmin) return <div className="min-h-screen bg-zinc-950"><BowlHeader /></div>

  const count = view?.recipients.length ?? 0
  const firstOfMine = view?.from.name.split(' ')[0] ?? ''
  const finalSubject = withBowlPicks(subject)

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <BowlHeader subtitle="Admin · Email" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4 animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="sr-only">Email everyone</h1>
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
                <h2 className="text-sm font-semibold text-white">Email everyone</h2>
                <p className="text-xs text-zinc-500 mt-0.5">One email to each person with a Bowl Pick&apos;em account — nobody sees anyone else&apos;s address.</p>
              </div>

              <dl className="text-xs grid grid-cols-[3.5rem_1fr] gap-x-2 gap-y-1">
                <dt className="text-zinc-500">From</dt>
                <dd className="text-zinc-200 min-w-0 truncate">{view.from.name} <span className="text-zinc-500">· replies come to {view.replyTo}</span></dd>
                <dt className="text-zinc-500">To</dt>
                <dd className="text-zinc-200">
                  {count ? <>Everyone with an account — <strong className="text-white">{count} {count === 1 ? 'person' : 'people'}</strong></> : 'Nobody has an email address yet.'}
                  {count > 0 && (
                    <button type="button" onClick={() => setShowList(s => !s)} aria-expanded={showList} className="ml-2 font-medium text-yellow-400 hover:text-yellow-300">
                      {showList ? 'Hide' : 'See who'}
                    </button>
                  )}
                </dd>
              </dl>
              {showList && (
                <ul className="max-h-48 overflow-y-auto rounded-xl bg-white/[0.03] border border-white/[0.06] divide-y divide-white/[0.04]" aria-label="Who it goes to">
                  {view.recipients.map(r => (
                    <li key={r.email} className="flex items-baseline justify-between gap-3 px-3 py-1.5 text-xs">
                      <span className="text-zinc-200 truncate">{r.name}</span>
                      <span className="text-zinc-500 truncate">{r.email}</span>
                    </li>
                  ))}
                </ul>
              )}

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
                <EmailPreview html={bowlEmailFrame(announcementBody(view.info, message, greet ? firstOfMine : null), announceFooter(view.from.name))} />
              </div>
            </section>

            <section className="glass-card rounded-2xl p-4 space-y-3" aria-label="Send">
              {result ? (
                <div role="status" className={`rounded-xl px-3 py-2.5 text-sm border ${result.failed.length ? 'bg-amber-500/10 border-amber-500/20 text-amber-200' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-200'}`}>
                  <p className="font-semibold">{result.failed.length ? `Sent to ${result.sent} of ${result.sent + result.failed.length}.` : `Sent to all ${result.sent}.`}</p>
                  {result.failed.length > 0 && <p className="text-xs mt-1">Didn&apos;t go: {result.failed.map(f => `${f.name} (${f.email})`).join(', ')}.</p>}
                  <button type="button" onClick={() => setResult(null)} className="mt-1.5 text-xs font-medium text-yellow-400 hover:text-yellow-300">Write another</button>
                </div>
              ) : confirming ? (
                <div className="rounded-xl bg-yellow-500/10 border border-yellow-500/25 p-3">
                  <p className="text-sm text-white font-semibold">Send this to all {count} {count === 1 ? 'person' : 'people'} now?</p>
                  <p className="text-xs text-zinc-400 mt-0.5">It goes out right away, from {view.from.name}. There&apos;s no taking it back.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => post('send')} disabled={!!busy}
                      className="press h-10 px-5 rounded-xl bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950 text-sm font-bold hover:brightness-110 disabled:opacity-50">
                      {busy === 'send' ? 'Sending…' : `Yes, send to ${count}`}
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
                    Send to {count} {count === 1 ? 'person' : 'people'}…
                  </button>
                </div>
              )}
              <p className="text-[11px] text-zinc-500">The test goes only to you, marked [Test]. Sending to everyone asks once more first.</p>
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
