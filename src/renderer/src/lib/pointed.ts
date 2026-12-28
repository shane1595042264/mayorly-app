import type { Id } from '@core/index'

// Which row somebody was brought to from another part of Mayorly (lib/found.ts), for a list that wants its keys to begin
// there. By itself, so a list need not know how a thing is found.

const subs = new Set<(id: Id) => void>()
/** Told which row was opened from outside, once it is on the page. */
export function onPointed(fn: (id: Id) => void): () => void {
  subs.add(fn)
  return () => void subs.delete(fn)
}
export const pointed = (id: Id) => { for (const f of subs) f(id) }
