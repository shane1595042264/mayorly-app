import { useSyncExternalStore } from 'react'
import { onNoSheets } from './sheets'

// One line at the foot of the screen for a few seconds, after something that takes work away
// (a clear, a delete), with the act that puts it back. A new toast replaces the last. A sheet that
// comes up over it holds it out of sight, its time stopped, and it comes back when the sheets have
// gone, so a sheet opened straight after (the next event added) never throws its Undo away.

export interface Toast { id: number; text: string; undo?: () => void; /** The button's word; Undo when not given. */ action?: string }

let current: Toast | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let endsAt = 0
let held = false
/** What a held toast had left to run. */
let left = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function showToast(text: string, undo?: () => void, ms = 4000, action?: string) {
  current = { id: (current?.id ?? 0) + 1, text, undo, action }
  held = false
  if (timer) clearTimeout(timer)
  endsAt = Date.now() + ms
  timer = setTimeout(dismissToast, ms)
  emit()
}

export function dismissToast() {
  if (timer) clearTimeout(timer)
  timer = null
  current = null
  held = false
  emit()
}

/** A sheet came up: the toast waits out of sight with the time it had left, two seconds at least. */
export function holdToast() {
  if (!current || held) return
  held = true
  if (timer) clearTimeout(timer)
  timer = null
  left = Math.max(2000, endsAt - Date.now())
  emit()
}

/** The sheets have gone: a toast that waited comes back for the time it had left. */
export function releaseToast() {
  if (!held) return
  held = false
  if (current) {
    endsAt = Date.now() + left
    timer = setTimeout(dismissToast, left)
  }
  emit()
}

onNoSheets(releaseToast)

export function useToast(): Toast | null {
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => (held ? null : current))
}
