import { useRef, useState, type ReactNode } from 'react'
import { useBowlAuth } from '@/lib/bowls/auth'
import { useToast } from '@/components/Toast'
import { AVATAR_ACCEPT } from '@/lib/avatarUtils'
import { PHOTO_CHANGED, removeBowlPhoto, setBowlPhoto } from '@/lib/bowls/photoClient'

/*
 * Changing a profile photo in the Bowl Pick'em and Playoff Fantasy (they
 * share it). `usePhotoEdit` is the picker and the calls; `PhotoEditor` is the
 * photo with its buttons.
 */

export function usePhotoEdit({ playerId, onDone }: { playerId?: string; onDone?: (url: string | null) => void } = {}) {
  const { token, refresh, account } = useBowlAuth()
  const toast = useToast()
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null)

  const done = async (url: string | null, msg: string) => {
    // Your own photo: the header's copy too.
    if (!playerId || playerId === account?.id) await refresh()
    window.dispatchEvent(new CustomEvent(PHOTO_CHANGED, { detail: { playerId: playerId ?? account?.id, url } }))
    onDone?.(url)
    toast.show(msg, 'success')
  }
  const upload = async (file: File) => {
    setBusy('upload')
    try {
      await done(await setBowlPhoto(await token(), file, playerId), 'Photo updated')
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not save the photo', 'error')
    } finally { setBusy(null) }
  }
  const remove = async () => {
    setBusy('remove')
    try {
      await removeBowlPhoto(await token(), playerId)
      await done(null, 'Photo removed')
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not remove the photo', 'error')
    } finally { setBusy(null) }
  }
  const input = (
    <input ref={ref} type="file" accept={AVATAR_ACCEPT} className="hidden" data-photo-input
      onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
  )
  return { busy, choose: () => ref.current?.click(), remove, input }
}

/** A photo, "Change photo" and (if there is one) "Remove". `tone` is the app's color. */
export function PhotoEditor({ avatar, hasPhoto, playerId, label, tone = 'bowls', onDone }: {
  avatar: ReactNode
  hasPhoto: boolean
  playerId?: string
  label?: ReactNode
  tone?: 'bowls' | 'fantasy'
  onDone?: (url: string | null) => void
}) {
  const { busy, choose, remove, input } = usePhotoEdit({ playerId, onDone })
  const main = tone === 'fantasy'
    ? 'bg-gradient-to-b from-fantasy-400 to-fantasy-600 text-zinc-950'
    : 'bg-gradient-to-b from-yellow-400 to-yellow-600 text-zinc-950'
  return (
    <div className="flex items-center gap-3.5" data-photo-editor={playerId ?? 'me'}>
      <span className={`relative shrink-0 ${busy ? 'opacity-50' : ''}`}>{avatar}</span>
      <div className="min-w-0 flex-1">
        {label}
        <div className="flex flex-wrap items-center gap-2 mt-1.5">
          <button type="button" onClick={choose} disabled={!!busy}
            className={`press h-8 px-3.5 rounded-lg text-xs font-bold hover:brightness-110 disabled:opacity-50 transition ${main}`}>
            {busy === 'upload' ? 'Saving…' : hasPhoto ? 'Change photo' : 'Add a photo'}
          </button>
          {hasPhoto && (
            <button type="button" onClick={remove} disabled={!!busy}
              className="h-8 px-2.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-red-300 disabled:opacity-50 transition">
              {busy === 'remove' ? 'Removing…' : 'Remove'}
            </button>
          )}
        </div>
      </div>
      {input}
    </div>
  )
}
