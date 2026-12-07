import type { Pos } from '@/lib/fantasy/rules'
import type { Fetcher } from '@/lib/fantasy/http'

/*
 * Playoff Fantasy's ESPN reads: the playoff teams' rosters (the player pool,
 * keyed by ESPN athlete id) and ESPN's playoff seeds (to fill in the field).
 * The games and every stat that scores come from Sleeper (see sleeper.ts).
 */

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'

export type { Fetcher }

/* eslint-disable @typescript-eslint/no-explicit-any */
async function getJson(fetcher: Fetcher, url: string): Promise<any> {
  const res = await fetcher(url)
  if (!res.ok) throw new Error(`ESPN didn't answer (HTTP ${res.status}). Try again in a minute.`)
  return res.json()
}

/** "Caleb Williams" → "caleb williams"; "Marvin Harrison Jr." → "marvin harrison". */
export function normName(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.'’`-]/g, '').replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/\s+/g, ' ').trim()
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
