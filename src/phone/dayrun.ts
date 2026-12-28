import { useSyncExternalStore } from 'react'
import type { Run } from '../shared/dayrun'

// Planning a day or closing it, asked for from the Desk or from the flow's Today, and drawn once by App over either.

let open: { kind: Run; n: number } | null = null
let count = 0
const subs = new Set<() => void>()
const set = (to: typeof open) => {
  open = to
  subs.forEach((f) => f())
}
/** Each time is a new one, so a sheet still sliding away never comes back with what was answered in it. */
export const openDay = (kind: Run) => set({ kind, n: ++count })
export const closeDay = () => set(null)
export const useDay = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => open)
