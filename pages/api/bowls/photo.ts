import type { NextApiRequest, NextApiResponse } from 'next'
import { isValidOrigin } from '@/lib/validation'
import { getAdminClient } from '@/lib/supabaseAdmin'
import { getAuthUser } from '@/lib/apiAuth'
import { isBowlAdminEmail } from '@/lib/bowls/server'
import { isManagerOf } from '@/lib/bowls/managed'

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } }

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const BUCKET = 'avatars'

/**
 * Bowl Pick'em profile photos — the photo you have in the Bowl Pick'em and
 * in Playoff Fantasy (both read bowl_players.avatar_url).
 *
 *   GET                                  → the photos you can change: yours, and
 *                                          those of the managed players you pick for
 *   POST   { playerId?, imageData, contentType } → set one (base64; the page
 *                                          shrinks it to a 512px JPEG first)
 *   DELETE { playerId? }                 → take it off (their initial shows)
 *
 * Yours, always; a managed player's, if you make their picks; anyone's, for
 * the admin. Stored under avatars/bowls/<player>/ — a folder the NFL side
 * never touches — and nothing NFL is read or written here: an NFL photo
 * stays whatever it is, changed in the NFL app as always.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && !isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })
  const user = await getAuthUser(req)
  if (!user) return res.status(401).json({ error: 'Sign in first' })
  const supabase = getAdminClient()
  const isAdmin = isBowlAdminEmail(user.email)

  try {
    if (req.method === 'GET') {
      const { data: links } = await supabase.from('bowl_player_managers').select('player_id').eq('manager_id', user.id)
      const ids = [user.id, ...((links ?? []) as { player_id: string }[]).map(l => l.player_id)]
      const { data: rows, error } = await supabase.from('bowl_players').select('id, name, avatar_url').in('id', ids)
      if (error) throw new Error(error.message)
      const players = ((rows ?? []) as { id: string; name: string; avatar_url: string | null }[])
        .map(p => ({ ...p, self: p.id === user.id }))
        .sort((a, b) => Number(b.self) - Number(a.self) || a.name.localeCompare(b.name))
      return res.status(200).json({ players })
    }
    if (req.method !== 'POST' && req.method !== 'DELETE') return res.status(405).json({ error: 'Method not allowed' })

    const body = req.body ?? {}
    const playerId = String(body.playerId || user.id)
    const { data: player } = await supabase.from('bowl_players').select('id').eq('id', playerId).maybeSingle()
    if (!player) return res.status(playerId === user.id ? 403 : 404).json({ error: playerId === user.id ? "Join the Bowl Pick'em first." : 'No such player.' })
    if (playerId !== user.id && !isAdmin && !(await isManagerOf(supabase, user.id, playerId))) {
      return res.status(403).json({ error: 'You can change your own photo, or one for a player you pick for.' })
    }

    const folder = `bowls/${playerId}`
    // Everything in this player's own bowl folder except `keep`.
    const clear = async (keep?: string) => {
      const { data: files } = await supabase.storage.from(BUCKET).list(folder)
      const old = ((files ?? []) as { name: string }[]).map(f => `${folder}/${f.name}`).filter(p => p !== keep)
      if (old.length) await supabase.storage.from(BUCKET).remove(old)
    }

    if (req.method === 'DELETE') {
      const { error } = await supabase.from('bowl_players').update({ avatar_url: null }).eq('id', playerId)
      if (error) throw new Error(error.message)
      await clear()
      return res.status(200).json({ avatar_url: null })
    }

    const { imageData, contentType } = body
    if (!imageData || !ALLOWED.includes(contentType)) return res.status(400).json({ error: 'Only JPEG, PNG, WebP and GIF photos work.' })
    const buffer = Buffer.from(String(imageData), 'base64')
    if (!buffer.length) return res.status(400).json({ error: 'That photo is empty.' })
    if (buffer.length > 3 * 1024 * 1024) return res.status(400).json({ error: 'That photo is too large — try a smaller one.' })
    const ext = contentType === 'image/jpeg' ? 'jpg' : contentType.split('/')[1]
    // A new name each time, so phones don't keep showing the old one.
    const path = `${folder}/${Date.now()}.${ext}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, buffer, { contentType, upsert: false })
    if (upErr) throw new Error(upErr.message)
    const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl as string
    const { error } = await supabase.from('bowl_players').update({ avatar_url: url }).eq('id', playerId)
    if (error) throw new Error(error.message)
    // The old photos go once the new one is in place.
    await clear(path)
    return res.status(200).json({ avatar_url: url })
  } catch (err) {
    console.error('bowls/photo error:', err)
    return res.status(500).json({ error: 'Could not save the photo. Try again.' })
  }
}
