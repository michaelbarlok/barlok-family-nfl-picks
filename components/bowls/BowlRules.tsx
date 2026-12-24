import { useState } from 'react'
import { PHASE_TONE } from '@/components/bowls/ui'
import { RULE_LINES, RULE_PHASES, ruleParts } from '@/lib/bowls/rules'

/**
 * How the Bowl Pick'em works — the family's rules, so a new player knows
 * what they've joined before picks open. (The same rules go in the admin's
 * email to everyone: lib/bowls/rules.) `fold`: once picks lock it's one line
 * to tap open.
 */
export default function BowlRules({ fold = false }: { fold?: boolean }) {
  const [open, setOpen] = useState(false)
  if (fold && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} aria-expanded={false}
        className="press glass-card rounded-2xl w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.04] transition">
        <span className="text-sm font-semibold text-white">Rules and scoring</span>
        <span className="text-xs font-semibold text-yellow-500">Show</span>
      </button>
    )
  }
  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="flex items-baseline justify-between mb-3">
        <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">How it works</p>
        {fold && <button type="button" onClick={() => setOpen(false)} aria-expanded className="text-xs font-semibold text-yellow-500">Hide</button>}
      </div>
      <div className="space-y-1.5 mb-4">
        {RULE_PHASES.map(p => (
          <div key={p.key} className="flex items-center gap-2.5 text-sm">
            <span className={`w-2 h-2 rounded-full shrink-0 ${PHASE_TONE[p.key].dot}`} />
            <span className="flex-1 text-zinc-200">{p.name}</span>
            <span className="text-zinc-400 tabular-nums text-xs">{p.points}</span>
          </div>
        ))}
      </div>
      <ul className="space-y-1.5 text-[13px] text-zinc-400 leading-snug list-disc pl-4 marker:text-zinc-600">
        {RULE_LINES.map(line => (
          <li key={line}>{ruleParts(line).map((part, i) => (i % 2 ? <strong key={i} className="text-zinc-200">{part}</strong> : part))}</li>
        ))}
      </ul>
    </div>
  )
}
