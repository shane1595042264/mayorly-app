import { useSyncExternalStore } from 'react'
import type { Id } from '@core/index'

// Which headings of the ledgers are folded, so that only their name shows. It is how this screen looks and no part of the
// account: kept on this computer alone, by the id of the section.

const KEY = 'mayorly.folded'
/** Of sections that are long gone the oldest are let go of. */
const MOST = 300

const subs = new Set<() => void>()
let folded: ReadonlySet<Id> | null = null
function read(): ReadonlySet<Id> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(raw) ? raw.filter((x): x is Id => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}
export const foldedNow = (): ReadonlySet<Id> => (folded ??= read())

export function fold(id: Id, on: boolean): void {
  const was = foldedNow()
  if (was.has(id) === on) return
  folded = new Set(on ? [...was, id].slice(-MOST) : [...was].filter((x) => x !== id))
  try { localStorage.setItem(KEY, JSON.stringify([...folded])) } catch { /* It holds until the page goes. */ }
  for (const f of subs) f()
}

const sub = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}
export const useFolded = (): ReadonlySet<Id> => useSyncExternalStore(sub, foldedNow, foldedNow)
