import { useEffect, useState } from 'react'
import { isPreviewStage, type PreviewStage } from '@/lib/fantasy/constants'

/*
 * The admin's preview (sample players from last season's playoffs): which
 * moment they're looking at, and the picks they've made in its mock draft.
 * Kept on this phone only — it's a view, nothing about it is saved — and
 * every page asks the server for the preview while it's on.
 */

export interface Preview { stage: PreviewStage | null; mine: string[] }

const KEY = 'fantasy-preview'
const OFF: Preview = { stage: null, mine: [] }
let current: Preview | null = null
const listeners = new Set<() => void>()

function read(): Preview {
  if (typeof window === 'undefined') return OFF
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (v && isPreviewStage(v.stage)) return { stage: v.stage, mine: Array.isArray(v.mine) ? v.mine.map(String).slice(0, 8) : [] }
  } catch { /* storage off: no preview to remember */ }
  return OFF
}

export function getPreview(): Preview {
  if (typeof window === 'undefined') return OFF
  if (!current) current = read()
  return current
}

export function setPreview(next: Preview) {
  current = next.stage ? next : OFF
  try {
    if (next.stage) localStorage.setItem(KEY, JSON.stringify(current))
    else localStorage.removeItem(KEY)
  } catch { /* still on for this visit */ }
  listeners.forEach(l => l())
}

export function usePreview(): Preview {
  const [, bump] = useState(0)
  useEffect(() => {
    const l = () => bump(n => n + 1)
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [])
  return getPreview()
}

/** What to add to /api/fantasy/league and /players while the preview is on. */
export const previewQuery = (p: Preview) =>
  p.stage ? `?preview=${p.stage}${p.mine.length ? `&mine=${p.mine.join(',')}` : ''}` : ''
