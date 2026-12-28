// Comparing what two copies of the account say.

/** The same value with its keys in one order and nothing undefined, so two of them can be compared as text. */
export const canonical = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(canonical)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, canonical(x)]),
  )
}

export const sameValue = (a: unknown, b: unknown): boolean =>
  a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' && JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)))

type Fields = Record<string, unknown>
/** What a field becomes that both copies changed, from what it was, this machine's and the server's. */
export type Both = (key: string, was: unknown, mine: unknown, theirs: unknown) => unknown

/** One thing two copies changed since `was`: each field from the side that changed it, and the server's when both did, unless `both` knows better. */
export function threeWay<T extends object>(was: T, mine: T, theirs: T, both: Both = (_, _was, _mine, theirs) => theirs): T {
  const [b, l] = [was as Fields, mine as Fields]
  const out = { ...theirs } as Fields
  for (const k of new Set([...Object.keys(b), ...Object.keys(l)])) {
    if (!sameValue(l[k], b[k])) out[k] = sameValue(out[k], b[k]) ? l[k] : both(k, b[k], l[k], out[k])
  }
  return out as T
}

/** A list both copies changed, its things told apart by `id`: what one added stays, what one took out goes, and one that both have is merged field by field. */
export function threeWayList<T>(was: T[], mine: T[], theirs: T[], id: (x: T) => string): T[] {
  const [b, l, t] = [was, mine, theirs].map((xs) => new Map(xs.map((x) => [id(x), x])))
  const kept = theirs.flatMap((x) => {
    const [before, here] = [b.get(id(x)), l.get(id(x))]
    if (here === undefined) return before === undefined ? [x] : []
    return [isGroup(x) && isGroup(here) && isGroup(before) ? threeWay(before, here, x) : x]
  })
  return [...kept, ...mine.filter((x) => !t.has(id(x)) && !b.has(id(x)))]
}

const isGroup = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)
const list = <T>(v: unknown) => (Array.isArray(v) ? v : []) as T[]

/** The settings: a group's fields each on their own, and the ideas put away as the list they are. */
export const bothSettings: Both = (key, was, mine, theirs) =>
  key === 'marketHidden' ? threeWayList(list<string>(was), list<string>(mine), list<string>(theirs), (x) => x)
  : key === 'views' ? threeWayList(list<{ name: string }>(was), list<{ name: string }>(mine), list<{ name: string }>(theirs), (x) => x.name.toLowerCase())
  : isGroup(was) && isGroup(mine) && isGroup(theirs) ? threeWay(was, mine, theirs, bothSettings) : theirs

/** An entry, a couch item or a ledger: its checklist, its files, its sections and its switch rules are lists, and of one both made, what only one of them filled in counts. */
export const bothTask: Both = (key, was, mine, theirs) =>
  was === undefined && theirs === null ? mine
  : key === 'subtasks' || key === 'files' || key === 'talk' || key === 'sections' ? threeWayList(list<{ id: string }>(was), list<{ id: string }>(mine), list<{ id: string }>(theirs), (x) => x.id)
  : key === 'cues' ? threeWayList(list<string>(was), list<string>(mine), list<string>(theirs), (x) => x) : theirs
