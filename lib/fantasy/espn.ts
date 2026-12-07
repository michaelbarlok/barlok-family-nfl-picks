import { EMPTY_LINE, ROUND_ORDER, ROUND_WEEK, type Pos, type Round, type StatLine } from '@/lib/fantasy/rules'

/*
 * Playoff Fantasy's ESPN reads — the same public ESPN feed the NFL gamecast
 * uses: the postseason scoreboard (games, scores, who won), each game's box
 * score and scoring plays (every stat a player scores on), and the playoff
 * teams' rosters (the player pool).
 */

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/** ESPN with a timeout, so a slow ESPN can't hang a request. */
export const espnFetch: Fetcher = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } })

/* eslint-disable @typescript-eslint/no-explicit-any */
async function getJson(fetcher: Fetcher, url: string): Promise<any> {
  const res = await fetcher(url)
  if (!res.ok) throw new Error(`ESPN didn't answer (HTTP ${res.status}). Try again in a minute.`)
  return res.json()
}

/* ── games ─────────────────────────────────────────────────────────── */

export type GameStatus = 'scheduled' | 'in_progress' | 'final' | 'postponed' | 'canceled'

export interface PlayoffGame {
  event_id: string
  round: Round
  away: string | null
  home: string | null
  kickoff: string | null
  status: GameStatus
  detail: string | null
  away_score: number | null
  home_score: number | null
  winner: string | null
}

function gameStatus(type: any): GameStatus {
  const name = String(type?.name ?? '')
  if (/CANCEL/.test(name)) return 'canceled'
  if (/POSTPONED/.test(name)) return 'postponed'
  if (type?.completed || type?.state === 'post') return 'final'
  if (type?.state === 'in') return 'in_progress'
  return 'scheduled'
}

export function parseGame(e: any, round: Round): PlayoffGame {
  const comp = e.competitions?.[0] ?? {}
  const comps = (comp.competitors ?? []) as any[]
  const side = (s: 'away' | 'home') => comps.find(c => c.homeAway === s)
  const abbr = (c: any) => {
    const a = c?.team?.abbreviation
    return a && a !== 'TBD' && !String(c?.team?.id ?? '').startsWith('-') ? String(a) : null
  }
  const st = gameStatus(e.status?.type ?? comp.status?.type)
  const played = st === 'in_progress' || st === 'final'
  const score = (c: any) => { const n = parseInt(c?.score, 10); return played && Number.isFinite(n) ? n : null }
  const a = side('away'), h = side('home')
  let winner: string | null = null
  if (st === 'final') {
    const w = comps.find(c => c.winner === true)
    winner = w ? abbr(w) : null
    if (!winner && score(a) !== null && score(h) !== null && score(a) !== score(h)) winner = score(a)! > score(h)! ? abbr(a) : abbr(h)
  }
  return {
    event_id: String(e.id),
    round,
    away: abbr(a),
    home: abbr(h),
    kickoff: e.date ? new Date(e.date).toISOString() : null,
    status: st,
    detail: e.status?.type?.shortDetail ?? null,
    away_score: score(a),
    home_score: score(h),
    winner,
  }
}

/** Every playoff game ESPN has for the season (2026 → the January 2027 playoffs). */
export async function fetchPlayoffGames(season: number, fetcher: Fetcher): Promise<PlayoffGame[]> {
  const weeks = await Promise.all(ROUND_ORDER.map(r =>
    getJson(fetcher, `${SITE}/scoreboard?seasontype=3&week=${ROUND_WEEK[r]}&dates=${season}`).then(d => ({ r, d }))))
  return weeks.flatMap(({ r, d }) => ((d?.events ?? []) as any[]).map(e => parseGame(e, r)))
}

/* ── box scores ────────────────────────────────────────────────────── */

export interface PlayerLine extends StatLine { espn_id: string; name: string; team: string }

const num = (v: unknown) => { const n = parseInt(String(v ?? '').replace(/,/g, ''), 10); return Number.isFinite(n) ? n : 0 }

/** "Caleb Williams" → "caleb williams"; "Marvin Harrison Jr." → "marvin harrison". */
export function normName(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[.'’`-]/g, '').replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/\s+/g, ' ').trim()
}

/**
 * The 2-point conversions in a game's scoring plays, as [team, full name]
 * per player credited: "A Pass to B for Two-Point Conversion" credits the
 * passer and the receiver, "A Run for Two-Point Conversion" the runner. A
 * failed try ("Two-Point Pass Conversion Failed") credits nobody.
 */
export function twoPointers(summary: any): [string, string][] {
  const out: [string, string][] = []
  for (const p of (summary?.scoringPlays ?? []) as any[]) {
    const team = p?.team?.abbreviation
    const text = String(p?.text ?? '')
    if (!team) continue
    for (const m of Array.from(text.matchAll(/\(([^()]*?)\s+for\s+Two-Point Conversion\)/gi))) {
      const body = m[1].trim()
      const pass = body.match(/^(.+?)\s+Pass to\s+(.+)$/i)
      const run = body.match(/^(.+?)\s+Run$/i)
      if (pass) { out.push([team, pass[1].trim()], [team, pass[2].trim()]) } else if (run) out.push([team, run[1].trim()])
    }
  }
  return out
}

/**
 * Every offensive player's line in one game, from ESPN's box score — plus
 * 2-point conversions from the scoring plays. `roster` names the players a
 * 2-point conversion can be credited to when they have no other stats in
 * the box score (team → normalized name → ESPN id).
 */
export function parseBoxScore(summary: any, roster?: Map<string, Map<string, string>>): PlayerLine[] {
  const lines = new Map<string, PlayerLine>()
  const line = (id: string, name: string, team: string) => {
    let l = lines.get(id)
    if (!l) { l = { ...EMPTY_LINE, espn_id: id, name, team }; lines.set(id, l) }
    return l
  }
  for (const t of (summary?.boxscore?.players ?? []) as any[]) {
    const team = String(t?.team?.abbreviation ?? '')
    for (const cat of (t?.statistics ?? []) as any[]) {
      const keys = (cat?.keys ?? []) as string[]
      const at = (k: string) => keys.indexOf(k)
      for (const a of (cat?.athletes ?? []) as any[]) {
        const id = a?.athlete?.id ? String(a.athlete.id) : null
        if (!id) continue
        const s = (a?.stats ?? []) as string[]
        const v = (k: string) => (at(k) >= 0 ? num(s[at(k)]) : 0)
        const name = String(a.athlete.displayName ?? '')
        if (cat.name === 'passing') Object.assign(line(id, name, team), { pass_yd: v('passingYards'), pass_td: v('passingTouchdowns'), pass_int: v('interceptions') })
        else if (cat.name === 'rushing') Object.assign(line(id, name, team), { rush_yd: v('rushingYards'), rush_td: v('rushingTouchdowns') })
        else if (cat.name === 'receiving') Object.assign(line(id, name, team), { rec: v('receptions'), rec_yd: v('receivingYards'), rec_td: v('receivingTouchdowns') })
        else if (cat.name === 'fumbles') { const lost = v('fumblesLost'); if (lost || lines.has(id)) line(id, name, team).fum_lost = lost }
      }
    }
  }
  // 2-point conversions: the box score's own names first, then the roster.
  const byName = new Map<string, string>()
  for (const l of Array.from(lines.values())) byName.set(`${l.team}|${normName(l.name)}`, l.espn_id)
  for (const [team, name] of twoPointers(summary)) {
    const key = normName(name)
    const id = byName.get(`${team}|${key}`) ?? roster?.get(team)?.get(key)
    if (id) line(id, lines.get(id)?.name ?? name, team).two_pt++
  }
  return Array.from(lines.values())
}

export async function fetchSummary(eventId: string, fetcher: Fetcher): Promise<any> {
  return getJson(fetcher, `${SITE}/summary?event=${encodeURIComponent(eventId)}`)
}

/* ── seeds ─────────────────────────────────────────────────────────── */

export interface Seed { conference: string; seed: number; team: string }

/**
 * The playoff field by ESPN's standings: each conference's seeds 1–7. Final
 * once the regular season ends; until then, where things stand now.
 */
export async function fetchPlayoffSeeds(season: number, fetcher: Fetcher): Promise<Seed[]> {
  const d = await getJson(fetcher, `https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=${season}&seasontype=2`)
  const out: Seed[] = []
  for (const conf of (d?.children ?? []) as any[]) {
    for (const e of (conf?.standings?.entries ?? []) as any[]) {
      const st = ((e?.stats ?? []) as any[]).find(s => s?.name === 'playoffSeed')
      const seed = Number(st?.value)
      if (Number.isFinite(seed) && seed >= 1 && seed <= 7 && e?.team?.abbreviation) out.push({ conference: String(conf.abbreviation ?? conf.name ?? ''), seed, team: String(e.team.abbreviation) })
    }
  }
  return out.sort((a, b) => a.conference.localeCompare(b.conference) || a.seed - b.seed)
}

/* ── rosters ───────────────────────────────────────────────────────── */

export interface RosterEntry { espn_id: string; name: string; position: Pos; team: string; jersey: string | null; headshot: string | null; injured: boolean }

/** ESPN's 32 teams: abbreviation → { id, name, logo }. */
export async function fetchTeams(fetcher: Fetcher): Promise<Map<string, { id: string; name: string; logo: string | null }>> {
  const d = await getJson(fetcher, `${SITE}/teams`)
  const out = new Map<string, { id: string; name: string; logo: string | null }>()
  for (const t of (d?.sports?.[0]?.leagues?.[0]?.teams ?? []) as any[]) {
    const tm = t.team
    if (tm?.abbreviation) out.set(String(tm.abbreviation), { id: String(tm.id), name: String(tm.displayName ?? tm.name), logo: tm.logos?.[0]?.href ?? null })
  }
  return out
}

const FANTASY_POS: Record<string, Pos> = { QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE' }

/** A team's QBs, RBs (fullbacks too), WRs and TEs — active, and those injured or out. */
export function parseRoster(d: any, team: string): RosterEntry[] {
  const out: RosterEntry[] = []
  for (const group of (d?.athletes ?? []) as any[]) {
    const g = String(group?.position ?? '')
    if (g !== 'offense' && g !== 'injuredReserveOrOut') continue
    for (const a of (group?.items ?? []) as any[]) {
      const pos = FANTASY_POS[String(a?.position?.abbreviation ?? '')]
      if (!pos || !a?.id) continue
      out.push({
        espn_id: String(a.id),
        name: String(a.displayName ?? a.fullName ?? ''),
        position: pos,
        team,
        jersey: a.jersey ? String(a.jersey) : null,
        headshot: a.headshot?.href ?? null,
        injured: g === 'injuredReserveOrOut',
      })
    }
  }
  return out
}

export async function fetchRoster(teamId: string, team: string, fetcher: Fetcher): Promise<RosterEntry[]> {
  return parseRoster(await getJson(fetcher, `${SITE}/teams/${encodeURIComponent(teamId)}/roster`), team)
}
/* eslint-enable @typescript-eslint/no-explicit-any */
