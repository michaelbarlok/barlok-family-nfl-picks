import type { NextApiRequest, NextApiResponse } from 'next'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { currentFantasySeason, isMissingFantasyTables } from '@/lib/fantasy/server'
import { syncStats } from '@/lib/fantasy/sync'
import { webFetch } from '@/lib/fantasy/http'

/**
 * Cron — every 10 minutes. Keeps Playoff Fantasy's points official once the
 * draft is done: the playoff games and every player's stats from Sleeper, with
 * finished games read again for three days (stat corrections) — and every
 * finished game once a day, at 15:00 UTC, until a week after the Super Bowl.
 * Then the season is marked complete and this stops.
 *
 * Fantasy tables only; the NFL and Bowl jobs are separate.
 */
const AFTER_SUPER_BOWL_MS = 7 * 24 * 60 * 60_000

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const auth = req.headers.authorization ?? ''
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return res.status(403).json({ error: 'Unauthorized' })
  const supabase = getAdminClient()
  try {
    const season = await currentFantasySeason(supabase)
    if (!season) return res.status(200).json({ message: 'No fantasy season.' })
    if (season.status !== 'drafted') return res.status(200).json({ message: `Fantasy is ${season.status}; no stats to keep.` })

    const now = new Date()
    const sweep = now.getUTCHours() === 15 && now.getUTCMinutes() < 10
    const result = await syncStats(supabase, season.season, webFetch, { sweep })

    // A week after the Super Bowl, the points are final.
    const { data: sb } = await supabase.from('fantasy_games').select('final_at').eq('season', season.season).eq('round', 'superbowl').maybeSingle()
    if (sb?.final_at && now.getTime() - Date.parse(sb.final_at) > AFTER_SUPER_BOWL_MS) {
      await supabase.from('fantasy_seasons').update({ status: 'complete' }).eq('season', season.season)
      return res.status(200).json({ ...result, sweep, complete: true })
    }
    return res.status(200).json({ ...result, sweep })
  } catch (err) {
    if (isMissingFantasyTables(err as Error)) return res.status(200).json({ message: 'Fantasy tables not set up.' })
    console.error('fantasy/cron error:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Something went wrong' })
  }
}
