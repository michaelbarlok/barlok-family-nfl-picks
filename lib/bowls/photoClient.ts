import { processAvatarFile } from '@/lib/avatarUtils'

/*
 * Changing a Bowl Pick'em photo from the browser (see /api/bowls/photo): the
 * photo is shrunk to a 512px JPEG here first — iPhone HEIC photos too — the
 * same way the NFL app does it.
 */

async function send(token: string, method: 'POST' | 'DELETE', body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch('/api/bowls/photo', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'Could not save the photo')
  return json.avatar_url ?? null
}

/** Set the photo (yours, or `playerId`'s); returns its new URL. */
export async function setBowlPhoto(token: string, file: File, playerId?: string): Promise<string> {
  let processed: { base64: string; contentType: string }
  try {
    processed = await processAvatarFile(file)
  } catch {
    throw new Error("That photo couldn't be read — try another one.")
  }
  return (await send(token, 'POST', { playerId, imageData: processed.base64, contentType: processed.contentType }))!
}

/** Take the photo off (yours, or `playerId`'s). */
export async function removeBowlPhoto(token: string, playerId?: string): Promise<void> {
  await send(token, 'DELETE', { playerId })
}

/** Said when a photo changes, so anything showing it can read it again. */
export const PHOTO_CHANGED = 'bowl-photo-changed'
