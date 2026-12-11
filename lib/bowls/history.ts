/*
 * The Bowl Pick'em's champions, before the app: from the trophy's plates
 * (Barlok Family/Friends College Bowl Pick'em), plus last season's. Names
 * as engraved, except that someone engraved two ways is one name here, so
 * their titles count together: Grandpa ("GPA" in 2022), Ankit ("AP" in 2021).
 *
 * `season` is the year a bowl season starts, the way the app counts them:
 * 2024 is the 2024–25 bowls. The trophy's plates are engraved with the year
 * the season ended — its "2025 NIKKI 48.5 POINTS" is the 2024–25 bowls —
 * so each plate's year is one more than its season here. Dad's 2025–26 win
 * isn't on the trophy yet.
 *
 * Through 2017–18 the pick'em was scored by wins and losses (`record`);
 * since 2018–19, by points. Seasons played in the app aren't listed here:
 * their champions come from the standings once the national title game is
 * final (/api/bowls/history).
 */

export interface Champion {
  season: number
  /** As engraved (first names, nicknames, initials). */
  name: string
  /** Wins–losses, the old scoring. */
  record?: string
  /** Points, the scoring since 2018–19. */
  points?: number
}

export const PAST_CHAMPIONS: Champion[] = [
  { season: 2010, name: 'Debbie', record: '23–12' },
  { season: 2011, name: 'Teresa', record: '24–11' },
  { season: 2012, name: 'Nancy', record: '22–13' },
  { season: 2013, name: 'Grandpa', record: '22–13' },
  { season: 2014, name: 'Ankit', record: '24–13' },
  { season: 2015, name: 'Ankit', record: '29–13' },
  { season: 2016, name: 'Robbie', record: '27–14' },
  { season: 2017, name: 'Kevin', record: '27–13' },
  { season: 2018, name: 'Riin', points: 38.5 },
  { season: 2019, name: 'Nikki', points: 42 },
  { season: 2020, name: 'Ankit', points: 30.5 }, // engraved "AP"
  { season: 2021, name: 'Grandpa', points: 37 }, // engraved "GPA"
  { season: 2022, name: 'Nikki', points: 44.5 },
  { season: 2023, name: 'Tommy', points: 42.5 },
  { season: 2024, name: 'Nikki', points: 48.5 },
  { season: 2025, name: 'Dad', points: 49.5 },
]

/** "49.5 points", "42 points", "23–12". */
export function resultText(c: Champion): string {
  if (c.points !== undefined) return `${c.points} ${c.points === 1 ? 'point' : 'points'}`
  return c.record ?? ''
}

const wins = (c: Champion) => (c.record ? Number(c.record.split('–')[0]) : -1)

export interface HistoryFacts {
  /** Everyone with more than one title, most first. */
  repeat: { name: string; titles: number; seasons: number[] }[]
  /** Whoever has the most titles — more than one name if they're tied. */
  mostTitles: { names: string[]; titles: number } | null
  mostPoints: Champion | null
  bestRecord: Champion | null
  /** Each champion's title number that season (1st, 2nd, 3rd…), by season. */
  titleNo: Map<number, number>
}

/** The trophy's talking points, worked out from the list (newest-first or not). */
export function historyFacts(list: Champion[]): HistoryFacts {
  const bySeason = [...list].sort((a, b) => a.season - b.season)
  const counts = new Map<string, number[]>()
  const titleNo = new Map<number, number>()
  for (const c of bySeason) {
    const key = c.name.trim().toLowerCase()
    const seasons = [...(counts.get(key) ?? []), c.season]
    counts.set(key, seasons)
    titleNo.set(c.season, seasons.length)
  }
  const repeat = Array.from(counts.entries())
    .filter(([, s]) => s.length > 1)
    .map(([key, s]) => ({ name: bySeason.find(c => c.name.trim().toLowerCase() === key)!.name, titles: s.length, seasons: s }))
    .sort((a, b) => b.titles - a.titles || b.seasons[b.seasons.length - 1] - a.seasons[a.seasons.length - 1])
  const top = repeat[0]?.titles ?? 0
  const mostTitles = top ? { names: repeat.filter(r => r.titles === top).map(r => r.name), titles: top } : null
  const scored = bySeason.filter(c => c.points !== undefined)
  const mostPoints = scored.length ? scored.reduce((m, c) => (c.points! >= m.points! ? c : m)) : null
  const old = bySeason.filter(c => c.record)
  const bestRecord = old.length ? old.reduce((m, c) => (wins(c) > wins(m) ? c : m)) : null
  return { repeat, mostTitles, mostPoints, bestRecord, titleNo }
}
