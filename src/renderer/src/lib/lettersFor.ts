// Which letters go to what: a mark for each field of a form, and for everything on the screen at once (lib/letters.ts).
// Out of its own name wherever that is free, since T is easy to remember for a title; the same names in the same order
// always get the same; and no mark is the beginning of another, so none ever waits to see whether more is coming. Pure.

const ALL = [...'abcdefghijklmnopqrstuvwxyz']

/** The letters of a name as they come to mind: the first of each word, then the ones after those. None for a Chinese one. */
export function lettersIn(name: string): string[] {
  const words = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]+/g) ?? []
  return [...new Set([...words.map((w) => w[0]), ...words.flatMap((w) => [...w.slice(1)])])]
}

/** What a letter in front may still be followed by, for so many names more than there are letters for. */
const PER_LEAD = 20

/**
 * A mark for each name: one letter for as many as there is one for, two for the rest. `taken` go to nothing here, since
 * they do something else; `kept` is what some of them had already, which they keep though others come and go.
 */
export function lettersFor(names: readonly string[], taken: Iterable<string> = [], kept: ReadonlyMap<string, string> = new Map()): string[] {
  const marks = names.map((n) => kept.get(n) ?? '')
  const used = new Set(kept.values())
  const ones = new Set([...taken, ...[...used].filter((m) => m.length === 1)])
  const leads = new Set([...used].filter((m) => m.length > 1).map((m) => m[0]))
  const rest = marks.flatMap((m, i) => (m ? [] : [i]))
  let free = ALL.filter((c) => !ones.has(c) && !leads.has(c))
  // Letters to begin two with: the ones that begin the fewest names, and always one in hand for what is not here yet.
  const begins = (c: string) => rest.filter((i) => lettersIn(names[i])[0] === c).length
  const spare = [...free].sort((a, b) => begins(a) - begins(b) || b.localeCompare(a))
  while (spare.length && free.length + leads.size * PER_LEAD < rest.length + 1 + (leads.size ? 0 : 1)) {
    const c = spare.shift()!
    leads.add(c)
    free = free.filter((x) => x !== c)
  }
  const give = (i: number, mark: string) => { marks[i] = mark; used.add(mark); free = free.filter((x) => x !== mark) }
  // The first letter of its name to the first that wants it, then what else is in a name, then whatever is left.
  for (const pick of [(n: string) => lettersIn(n).slice(0, 1), lettersIn, () => ALL]) {
    for (const i of rest) {
      const c = marks[i] ? undefined : pick(names[i]).find((x) => free.includes(x))
      if (c) give(i, c)
    }
  }
  for (const i of rest) if (!marks[i]) give(i, pair(names[i], [...leads], used))
  return marks
}

/** Two letters nobody has yet, beginning with one of these. */
function pair(name: string, leads: readonly string[], used: ReadonlySet<string>): string {
  const own = lettersIn(name)
  const first = [...own.filter((c) => leads.includes(c)), ...leads]
  for (const a of first) for (const b of [...own.filter((c) => c !== a), ...ALL]) if (!used.has(a + b)) return a + b
  return ''
}

/**
 * Two letters for each, for a whole screen of things: the first two words' first ones, or the first word's first two, so
 * a row is found by how it begins. Few enough of them get one letter each.
 */
export function pairsFor(names: readonly string[], taken: Iterable<string> = []): string[] {
  const no = new Set(taken)
  const leads = ALL.filter((c) => !no.has(c))
  if (names.length <= leads.length / 2) return lettersFor(names, no)
  const used = new Set<string>()
  return names.map((n) => {
    const mark = pair(n, leads, used)
    used.add(mark)
    return mark
  })
}

/** How a mark is written on the page: capitals as keys have them, and one typed with Shift told apart. */
export const markSaid = (mark: string): string => (mark.length === 1 && /[A-Z]/.test(mark) ? `⇧${mark}` : mark.toUpperCase())
