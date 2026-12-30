import type { Settings } from '@core/index'
import { lettersFor, lettersIn, pairsFor } from '../renderer/src/lib/lettersFor'

// The field scope alone. Bringing in the desktop keymap would bring in its commands too.
export const fields: Record<string, string> = {
  title: 't', note: 'n', step: 's', next: 'l', file: 'a', level: 'p', section: 'h',
  due: 'd', from: 'b', remind: 'r', often: 'o', tags: 'g', wait: 'w', takes: 'e',
  sitting: 'm', piece: 'i', cue: 'q', place: 'P', alarm: 'A', skip: 'S', off: 'O',
  recipe: 'R', usual: 'U', unfill: 'I', watch: 'V', talk: 'T',
}

// What a key does to a row does it on the row's own sheet too, as the desktop's lists have them (list.go and on). Its
// main button is Enter, and the one that closes it says Esc, which it does anyway.
export const acts: Record<string, string> = { go: 'Enter', clear: 'c', later: 'z', delete: 'x', copy: 'y', twin: 'C' }
export const CLOSES = 'close'

const reserved = 'jkf'
const free = [...'abcdefghijklmnopqrstuvwxyz'].filter((c) => !reserved.includes(c))
interface Thing { name: string; was?: string; field?: string }

/** A choice made in the keymap wins even when another field normally has that letter. The first of them have the first choice of letters. */
export function fieldKeys(things: Thing[], keymap: Settings['keymap'], tasks: boolean): string[] {
  const used = new Set([...reserved, ...(tasks ? 'czx' : '')])
  const marks: string[] = things.map(({ field }) => (field === CLOSES ? 'Escape' : ''))
  for (const keyOf of [(f: string) => keymap['field.' + f]?.[0], (f: string) => acts[f] ?? fields[f]]) {
    things.forEach(({ field }, i) => {
      if (!field || marks[i]) return
      const key = keyOf(field)
      if (!key || !(/^\p{L}$/u.test(key) || key === 'Enter') || used.has(key) || reserved.includes(key.toLowerCase())) return
      marks[i] = key
      used.add(key)
    })
  }
  // G is the first row except on a form where it goes to Tags.
  used.add('g')
  const bare = things.flatMap((x, i) => marks[i] ? [] : [{ ...x, i, name: x.name + ' ' + i }])
  const kept = new Map<string, string>()
  for (const { name, was } of bare) {
    if (was && !used.has(was[0]) && ![...kept.values()].some((m) => m.startsWith(was) || was.startsWith(m))) kept.set(name, was)
  }
  const names = bare.map((x) => x.name)
  // The desk reserves the first letter. Keep the step keys free after a prefix too.
  const give = (keep?: Map<string, string>) => {
    const codes = lettersFor(names, used, keep)
    const busy = new Set(codes)
    const leads = free.filter((c) => !used.has(c) && !busy.has(c))
    return codes.map((code) => {
      if (code && (code.length === 1 || !reserved.includes(code[1]))) return code
      for (const a of leads) {
        const b = free.find((c) => !busy.has(a + c))
        if (b) { busy.add(a + b); return a + b }
      }
      return ''
    })
  }
  let given = give(kept)
  if (given.includes('')) given = give()
  bare.forEach(({ i }, j) => { marks[i] = given[j] })
  return marks
}

/** F has the whole alphabet apart from its own key and the two steps. Keep what is still in sight. */
export function screenKeys(things: Thing[]): string[] {
  const pairs = things.length > free.length
  const used = new Set<string>()
  const marks = things.map(({ was }) => {
    if (!was || was.length !== (pairs ? 2 : 1) || used.has(was)) return ''
    used.add(was)
    return was
  })
  const next = pairsFor(things.map((x) => x.name), reserved)
  return things.map(({ name }, i) => {
    if (marks[i]) return marks[i]
    const own = lettersIn(name).filter((c) => free.includes(c))
    const choice = next[i]
    let key = choice.length === (pairs ? 2 : 1) && !used.has(choice) && (!pairs || !reserved.includes(choice[1])) ? choice : ''
    if (!key) {
      for (const a of [...own, ...free]) {
        if (!pairs && !used.has(a)) { key = a; break }
        if (pairs) {
          const b = free.find((b) => !used.has(a + b))
          if (b) { key = a + b; break }
        }
      }
    }
    used.add(key)
    return key
  })
}
