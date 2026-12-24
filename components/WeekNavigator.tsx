import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useSeason } from '@/lib/season'


interface WeekNavigatorProps {
  selectedWeek: number | null
  onWeekChange: (week: number) => void
  /** Optional: externally provided weeks list (skips internal fetch) */
  availableWeeks?: number[]
}

export default function WeekNavigator({ selectedWeek, onWeekChange, availableWeeks: externalWeeks }: WeekNavigatorProps) {
  const { season } = useSeason()
  const [internalWeeks, setInternalWeeks] = useState<number[]>([])
  const weeks = externalWeeks ?? internalWeeks

  useEffect(() => {
    if (externalWeeks) return
    const fetchWeeks = async () => {
      const { data } = await supabase
        .from('games').select('week')
        .eq('season', season)
        .order('week')
      if (data) {
        setInternalWeeks([...new Set(data.map(g => g.week))].sort((a, b) => a - b))
      }
    }
    fetchWeeks()
  }, [externalWeeks, season])

  // Keep the chosen week in view: a full season doesn't fit on a phone, so
  // the strip follows the week you're on (and the arrows).
  const stripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = stripRef.current
    const on = strip?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!strip || !on) return
    const s = strip.getBoundingClientRect(), b = on.getBoundingClientRect()
    strip.scrollLeft += b.left - s.left - (s.width - b.width) / 2
  }, [selectedWeek, weeks.length])

  if (weeks.length === 0 || selectedWeek === null) return null

  const currentIdx = weeks.indexOf(selectedWeek)
  const hasPrev = currentIdx > 0
  const hasNext = currentIdx < weeks.length - 1

  return (
    <div className="flex items-center gap-2 mb-5">
      <button
        onClick={() => hasPrev && onWeekChange(weeks[currentIdx - 1])}
        disabled={!hasPrev}
        className="press w-9 h-9 flex items-center justify-center rounded-xl bg-white/[0.06] text-slate-400 hover:bg-white/[0.10] disabled:opacity-30 disabled:cursor-not-allowed transition"
        aria-label="Previous week"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
      </button>

      {/* Centred with auto margins, not justify-center: that pushes the early
          weeks past the left edge, where no amount of scrolling reaches them. */}
      <div ref={stripRef} className="flex-1 min-w-0 overflow-x-auto no-scrollbar">
        <div className="flex gap-1.5 w-max mx-auto">
          {weeks.map(week => (
            <button
              key={week}
              aria-current={selectedWeek === week ? 'true' : undefined}
              onClick={() => onWeekChange(week)}
              className={`press px-3.5 py-2 text-sm font-medium rounded-full transition-all whitespace-nowrap ${
                selectedWeek === week
                  ? 'bg-white/[0.10] text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
              }`}
            >
              Wk {week}
            </button>
          ))}
        </div>
      </div>

      <button
        onClick={() => hasNext && onWeekChange(weeks[currentIdx + 1])}
        disabled={!hasNext}
        className="press w-9 h-9 flex items-center justify-center rounded-xl bg-white/[0.06] text-slate-400 hover:bg-white/[0.10] disabled:opacity-30 disabled:cursor-not-allowed transition"
        aria-label="Next week"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
  )
}
