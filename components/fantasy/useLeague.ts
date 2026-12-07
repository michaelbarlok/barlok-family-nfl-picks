import { useCallback, useEffect, useRef, useState } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import type { League } from '@/components/fantasy/types'

/**
 * The league, kept fresh: every few seconds while the draft is on (so the
 * board moves as people pick), every 10 seconds while a game is being
 * played (live points), and whenever the app comes back to the front.
 *
 * `state` is 'notfound' for anyone who isn't a member — the pages then show
 * the site's ordinary 404, so the league stays invisible.
 */
export function useLeague() {
  const { loading: authLoading, account, token } = useBowlAuth()
  const [league, setLeague] = useState<League | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'notfound' | 'error'>('loading')
  const [error, setError] = useState('')
  const busy = useRef(false)

  const load = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const res = await fetch('/api/fantasy/league', { headers: { Authorization: `Bearer ${await token()}` } })
      if (res.status === 404) { setState('notfound'); return }
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not load the league')
      setLeague(json)
      setState('ok')
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the league')
      setState(s => (s === 'ok' ? 'ok' : 'error'))
    } finally {
      busy.current = false
    }
  }, [token])

  useEffect(() => {
    if (authLoading) return
    if (!account) { setState('notfound'); return }
    load()
  }, [authLoading, account, load])

  const live = !!league?.games.some(g => g.status === 'in_progress')
  const every = league?.status === 'drafting' ? 4000 : live ? 10000 : 0
  useEffect(() => {
    if (!every) return
    const id = setInterval(() => { if (document.visibilityState === 'visible') load() }, every)
    return () => clearInterval(id)
  }, [every, load])
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible' && state === 'ok') load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load, state])

  return { league, state, error, reload: load }
}
