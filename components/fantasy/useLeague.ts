import { useCallback, useEffect, useRef, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { previewQuery, usePreview } from '@/components/fantasy/preview'
import { PHOTO_CHANGED } from '@/lib/bowls/photoClient'
import type { League } from '@/components/fantasy/types'

/**
 * The league, kept fresh: every few seconds while the draft is on (so the
 * board moves as people pick), every 10 seconds while a game is being
 * played (live points), and whenever the app comes back to the front.
 *
 * `state` is 'notfound' for anyone who isn't a member — the pages then show
 * the site's ordinary 404, so the league stays invisible.
 *
 * While the admin's preview is on, it's the preview league (the server only
 * gives it to the admin) — unless `real`, for Admin, which always runs the
 * real one. The preview doesn't change on its own, so it isn't re-read.
 *
 * Every page has its own copy of this hook, so the last league read is kept
 * here between pages: the next tab draws straight away with it (header and
 * all) and reads the league again behind the scenes — instead of a blank
 * screen until the read comes back, which looked like a full reload.
 */
const kept = new Map<string, League>()

export function useLeague({ real = false }: { real?: boolean } = {}) {
  const { loading: authLoading, account, token } = useBowlAuth()
  const preview = usePreview()
  const query = real ? '' : previewQuery(preview)
  // Whose league, and which: never one person's on another's screen.
  const key = account ? `${account.id}${query}` : ''
  const [league, setLeague] = useState<League | null>(() => (key && kept.get(key)) || null)
  const [state, setState] = useState<'loading' | 'ok' | 'notfound' | 'error'>(() => (key && kept.has(key) ? 'ok' : 'loading'))
  const [error, setError] = useState('')
  const busy = useRef(false)
  const latest = useRef(0)

  // A poll skips while a read is out; anything else starts a fresh one (the latest wins).
  const read = useCallback(async (poll: boolean) => {
    if (poll && busy.current) return
    const id = ++latest.current
    busy.current = true
    try {
      const res = await fetch(`/api/fantasy/league${query}`, { headers: { Authorization: `Bearer ${await token()}` } })
      if (id !== latest.current) return
      if (res.status === 404) { kept.clear(); setState('notfound'); return }
      const json = await res.json()
      if (id !== latest.current) return
      if (!res.ok) throw new Error(json.error ?? 'Could not load the league')
      if (key) kept.set(key, json)
      setLeague(json)
      setState('ok')
      setError('')
    } catch (err) {
      if (id !== latest.current) return
      setError(err instanceof Error ? err.message : 'Could not load the league')
      setState(s => (s === 'ok' ? 'ok' : 'error'))
    } finally {
      if (id === latest.current) busy.current = false
    }
  }, [token, query, key])
  const load = useCallback(() => read(false), [read])

  // Switching to (or out of) the preview: what's kept for it, if anything, right away.
  useEffect(() => {
    const had = key ? kept.get(key) : undefined
    if (had) { setLeague(had); setState('ok') }
  }, [key])

  useEffect(() => {
    if (authLoading) return
    if (!account) { kept.clear(); setState('notfound'); return }
    load()
  }, [authLoading, account, load])

  const live = !!league?.games.some(g => g.status === 'in_progress')
  const every = league?.preview ? 0 : league?.status === 'drafting' ? 4000 : live ? 10000 : 0
  useEffect(() => {
    if (!every) return
    const id = setInterval(() => { if (document.visibilityState === 'visible') read(true) }, every)
    return () => clearInterval(id)
  }, [every, read])
  // A photo changed (yours, from the header): everyone's photos, read again.
  useEffect(() => {
    const changed = () => load()
    window.addEventListener(PHOTO_CHANGED, changed)
    return () => window.removeEventListener(PHOTO_CHANGED, changed)
  }, [load])
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible' && state === 'ok') read(true) }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [read, state])

  return { league, state, error, reload: load }
}
