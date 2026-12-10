import type { Phase } from '@/lib/bowls/sheet'

/*
 * The Bowl Pick'em's rules, in one place: the home page's "How it works"
 * and the admin's email to everyone both read them, so they never disagree.
 */

export const RULE_PHASES: { key: Phase; name: string; points: string }[] = [
  { key: 'little', name: 'Phase 1 · The Little Ones', points: '1 point per win' },
  { key: 'between', name: 'Phase 2 · In Betweeners', points: '1.5 points per win' },
  { key: 'big', name: 'Phase 3 · The Big Ones', points: '2 points per win' },
  { key: 'playoff', name: 'Phase 4 · The Playoff', points: '3 points per win' },
  { key: 'semi', name: 'Semifinals', points: '3 points each' },
  { key: 'title', name: 'National Champion', points: '3 points' },
]

/** The rules, in order. **…** marks the words to stress. */
export const RULE_LINES: string[] = [
  'Pick a winner for every game. **All picks are due at the first kickoff** — no changes after.',
  'The playoff is your own bracket: your quarterfinal picks come from who you picked in the first round, and so on up to your champion.',
  'No penalty for a wrong pick.',
  "Star your **Best 5** — any five games you've picked; empty spots count as losses, like Best 3 — and guess the total points in the title game.",
  'Ties are broken by Best 5 record, then semifinal picks, then the closest title-game total (on an equal miss, the guess under wins).',
  "Everyone's picks show up in All Picks once the first game kicks off.",
  'A canceled or postponed bowl is removed from the pick\'em.',
]

/** A rule line in pieces: even ones plain, odd ones stressed. */
export const ruleParts = (line: string): string[] => line.split(/\*\*(.+?)\*\*/)
