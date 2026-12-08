import { useRouter } from 'next/router'
import { PREVIEW_STAGES, type PreviewStage } from '@/lib/fantasy/constants'
import { setPreview, usePreview } from '@/components/fantasy/preview'
import type { League } from '@/components/fantasy/types'

/**
 * Across the top of every page while the admin's preview is on: what this
 * is, which moment of the sample playoffs it shows (tap another), and the
 * way out. On Admin — which always shows the real league — picking a moment
 * goes to Home to see it. `compact`: one line, for Draft (which fits one screen).
 */
const SHORT: Record<PreviewStage, string> = { draft: 'Draft', playoffs: 'Playoffs', final: 'Final' }

export default function PreviewBar({ league, compact = false }: { league: League; compact?: boolean }) {
  const router = useRouter()
  const preview = usePreview()
  if (!league.isAdmin || !preview.stage) return null
  const from = league.preview?.from ?? league.season - 1
  const onAdmin = router.pathname.startsWith('/fantasy/admin')
  const show = (stage: PreviewStage) => {
    setPreview({ ...preview, stage })
    if (onAdmin) router.push('/fantasy')
  }
  const restart = preview.stage === 'draft' && !onAdmin && preview.mine.length > 0
  if (compact) {
    return (
      <div className="shrink-0 w-full max-w-6xl mx-auto px-1.5 sm:px-3 pt-1.5" data-preview-bar>
        <div className="flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] pl-2.5 pr-1 py-1">
          <p className="min-w-0 text-[11px] text-zinc-300 truncate">
            <strong className="text-white">Preview</strong><span className="hidden sm:inline"> · sample players from the {from}–{String(from + 1).slice(-2)} playoffs · only you see this</span>
          </p>
          <div role="tablist" aria-label="Preview moment" className="ml-auto flex gap-1 shrink-0">
            {PREVIEW_STAGES.map(s => {
              const on = preview.stage === s.id
              return (
                <button key={s.id} type="button" role="tab" aria-selected={on} aria-label={s.label} onClick={() => show(s.id)}
                  className={`h-6 px-2 rounded-md text-[10px] font-semibold transition ${on ? 'bg-fantasy-500/20 text-white ring-1 ring-fantasy-400/50' : 'bg-white/[0.04] text-zinc-400 hover:text-white'}`}>
                  {SHORT[s.id]}
                </button>
              )
            })}
          </div>
          {restart && (
            <button type="button" aria-label="Start the mock draft over" onClick={() => setPreview({ stage: 'draft', mine: [] })}
              className="shrink-0 h-6 px-2 rounded-md text-[10px] font-semibold text-fantasy-300 hover:text-fantasy-200 bg-white/[0.04]">
              Restart
            </button>
          )}
          <button type="button" onClick={() => setPreview({ stage: null, mine: [] })}
            className="shrink-0 h-6 px-2 rounded-md bg-white/[0.08] text-[10px] font-semibold text-zinc-200 hover:bg-white/[0.14]">
            Exit
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="max-w-5xl mx-auto px-4 pt-3" data-preview-bar>
      <div className="rounded-2xl border border-white/[0.12] bg-white/[0.05] px-3 py-2.5">
        <div className="flex items-start gap-2">
          <p className="flex-1 min-w-0 text-xs text-zinc-300 leading-snug">
            <strong className="text-white">Preview with sample players</strong> from the {from}–{String(from + 1).slice(-2)} playoffs, with their real stats.
            Only you see this, and nothing is saved.
          </p>
          <button type="button" onClick={() => setPreview({ stage: null, mine: [] })}
            className="shrink-0 h-7 px-2.5 rounded-lg bg-white/[0.08] text-[11px] font-semibold text-zinc-200 hover:bg-white/[0.14]">
            Exit
          </button>
        </div>
        <div role="tablist" aria-label="Preview moment" className="mt-2 grid grid-cols-3 gap-1">
          {PREVIEW_STAGES.map(s => {
            const on = preview.stage === s.id && !onAdmin
            return (
              <button key={s.id} type="button" role="tab" aria-selected={on} onClick={() => show(s.id)}
                className={`h-8 rounded-lg text-[11px] font-semibold leading-tight transition ${on ? 'bg-fantasy-500/20 text-white ring-1 ring-fantasy-400/50' : 'bg-white/[0.04] text-zinc-400 hover:text-white'}`}>
                {s.label}
              </button>
            )
          })}
        </div>
        {restart && (
          <button type="button" onClick={() => setPreview({ stage: 'draft', mine: [] })} className="mt-2 text-[11px] font-semibold text-fantasy-300 hover:text-fantasy-200">
            Start the mock draft over
          </button>
        )}
      </div>
    </div>
  )
}
