/**
 * Every saved pick for a season, from all players.
 *
 * Supabase hands back at most 1,000 rows per request, and a season's picks
 * pass that once enough people play (49 games × 21 players is already over).
 * A single read came back cut short with no error, so the people past the
 * cut-off looked unfinished — in the progress list, the reminders, and the
 * standings. So read it in pages, in a fixed order, until a page comes back
 * empty.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function seasonPicks<T = { player_id: string; game_id: string; team_id: string }>(supabase: any, season: number, columns = 'player_id, game_id, team_id'): Promise<{ data: T[]; error: { message: string } | null }> {
  const PAGE = 1000
  const out: T[] = []
  for (let page = 0; page < 200; page++) {
    const { data, error } = await supabase.from('bowl_picks').select(columns).eq('season', season)
      .order('player_id').order('game_id').range(out.length, out.length + PAGE - 1)
    if (error) return { data: out, error }
    if (!data?.length) break
    out.push(...(data as T[]))
  }
  return { data: out, error: null }
}
