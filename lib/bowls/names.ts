/**
 * How a Bowl Pick'em player's name shows to everyone else: their first name
 * only ("Sara" for "Sara New"). If two people in the group share a first
 * name, each gets their last initial too ("Mike B.", "Mike S."), and if even
 * that clashes, their full name.
 *
 * Applied by the APIs other players read (board, status, Talk, history), so
 * every screen shows the same thing. Admin screens and emails to the person
 * themselves keep the full name.
 */
export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name.trim()

function initialed(name: string) {
  const parts = name.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0]
}

/** id → the name others see, worked out across the whole group given. */
export function shownNames(players: { id: string; name: string }[]): Map<string, string> {
  const count = (key: (n: string) => string) => {
    const c = new Map<string, number>()
    for (const p of players) { const k = key(p.name).toLowerCase(); c.set(k, (c.get(k) ?? 0) + 1) }
    return c
  }
  const firsts = count(firstNameOf)
  const inits = count(initialed)
  return new Map(players.map(p => {
    const first = firstNameOf(p.name)
    if (firsts.get(first.toLowerCase())! < 2) return [p.id, first]
    const init = initialed(p.name)
    return [p.id, inits.get(init.toLowerCase())! < 2 ? init : p.name.trim()]
  }))
}

/** The same rows with `name` swapped for the name others see. */
export function withShownNames<T extends { id: string; name: string }>(players: T[]): T[] {
  const shown = shownNames(players)
  return players.map(p => ({ ...p, name: shown.get(p.id) ?? p.name }))
}
