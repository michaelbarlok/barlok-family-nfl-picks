/**
 * The compact form of a player's name, for tight spots like the All Picks
 * header where full names don't fit.
 *
 * It's the first name, but a generational suffix stays attached — "Joe Sr" has
 * to read as "Joe Sr", never "Joe", or it's a different person in a family
 * league that has both. "Michael Barlok" still shortens to "Michael".
 */
// "Uncle Mike" is not "Uncle": a title keeps the name that follows it.
const TITLES = new Set(['uncle', 'aunt', 'auntie', 'cousin', 'papa', 'mr', 'mr.', 'mrs', 'mrs.', 'ms', 'ms.', 'dr', 'dr.'])
const SUFFIXES = new Set(['sr', 'sr.', 'jr', 'jr.', 'ii', 'iii', 'iv', 'v'])

export function shortName(fullName: string | null | undefined): string {
  if (!fullName) return ''
  const parts = fullName.trim().split(/\s+/)
  if (parts.length <= 1) return fullName
  if (TITLES.has(parts[0].toLowerCase())) return [parts[0], shortName(parts.slice(1).join(' '))].join(' ')
  const out = [parts[0]]
  // Keep a trailing suffix (and only that), so "Joe Sr" survives but a real
  // last name is dropped.
  for (let i = 1; i < parts.length; i++) {
    if (SUFFIXES.has(parts[i].toLowerCase())) out.push(parts[i])
    else break
  }
  return out.join(' ')
}

/**
 * The short name for everyone in a list, by id. When two people share one,
 * each gets a last initial ("Mike B.", "Mike S."), or the full name if even
 * that doesn't tell them apart.
 */
export function shortNames(people: { id: string; name: string }[]): Map<string, string> {
  const initialed = (name: string) => {
    const last = name.trim().split(/\s+/).pop() ?? ''
    const short = shortName(name)
    // Joe Barlok Sr and Joe Barlok Jr: the suffix is what tells them apart.
    if (SUFFIXES.has(last.toLowerCase()) && !short.endsWith(last)) return `${short} ${last}`
    return short === name.trim() || !last ? short : `${short} ${last[0].toUpperCase()}.`
  }
  const tally = (of: (n: string) => string) => {
    const n = new Map<string, number>()
    for (const p of people) { const k = of(p.name).toLowerCase(); n.set(k, (n.get(k) ?? 0) + 1) }
    return n
  }
  const shorts = tally(shortName), inits = tally(initialed)
  return new Map(people.map(p => {
    const short = shortName(p.name)
    if (shorts.get(short.toLowerCase()) === 1) return [p.id, short]
    const init = initialed(p.name)
    return [p.id, inits.get(init.toLowerCase()) === 1 ? init : p.name]
  }))
}
