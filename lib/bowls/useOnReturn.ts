import { useEffect, useRef } from 'react'

/**
 * Run `fn` when someone comes back to the app (the tab or phone app becomes
 * visible again), so a page left open in the background doesn't keep showing
 * old counts. At most once every 5 seconds.
 */
export function useOnReturn(fn: () => void, enabled = true) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!enabled) return
    let last = 0
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5000) return
      last = Date.now()
      ref.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
    }
  }, [enabled])
}
