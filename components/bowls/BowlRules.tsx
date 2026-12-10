import { PHASE_TONE } from '@/components/bowls/ui'
import { RULE_LINES, RULE_PHASES, ruleParts } from '@/lib/bowls/rules'

/**
 * How the Bowl Pick'em works — the family's rules, so a new player knows
 * what they've joined before picks open. (The same rules go in the admin's
 * email to everyone: lib/bowls/rules.)
 */
export default function BowlRules() {
  return (
    <div className="glass-card rounded-2xl p-4">
      <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-3">How it works</p>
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
