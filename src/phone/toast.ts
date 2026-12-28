import { useSyncExternalStore } from 'react'
import { anySheet, onNoSheets } from './sheets'

// One line at the foot of the screen for a few seconds, after something that takes work away
// (a clear, a delete), with the act that puts it back. A new toast replaces the last. A sheet that
// comes up over it holds it out of sight, its time stopped, and it comes back when the sheets have
// gone, so a sheet opened straight after (the next event added) never throws its Undo away.

export interface Toast {
  id: number
  text: string
  undo?: () => void
  /** The button's word; Undo when not given. */
  action?: string
  /** False once a later act has put back what the Undo would: the toast never comes back from a sheet then, and its Undo does nothing. */
  still?: () => boolean
  /** A name inside the text, cut short until the whole change fits the toast's two lines. */
  name?: string
}

export interface ToastOptions { undo?: () => void; ms?: number; action?: string; still?: () => boolean; name?: string }

let current: Toast | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let endsAt = 0
let held = false
/** What a held toast had left to run. */
let left = 0
const subs = new Set<() => void>()
const emit = () => {
  // The page keeps the room under a toast while one is up or held under a sheet, so the hours
  // behind a sheet never jump as it rises, and the toast comes back over the same place.
  if (typeof document !== 'undefined') document.body.classList.toggle('toasted', current !== null)
  subs.forEach((f) => f())
}

export function showToast(text: string, undo?: (() => void) | ToastOptions, ms = 4000, action?: string) {
  const o: ToastOptions = typeof undo === 'object' ? undo : { undo, ms, action }
  const time = o.ms ?? 4000
  current = { id: (current?.id ?? 0) + 1, text, undo: o.undo, action: o.action, still: o.still, name: o.name }
  if (timer) clearTimeout(timer)
  timer = null
  // Said while a sheet is up it would run out under that, Undo and all: it waits for the sheets to go, as one that was up before.
  held = anySheet()
  left = time
  endsAt = Date.now() + time
  if (!held) timer = setTimeout(dismissToast, time)
  emit()
}

/** Whether the toast's Undo still has something to put back. */
export const stillUndoable = (t: Toast): boolean => !t.still || t.still()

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

/** The screen it was about is left (a start takes you to the Desk): a toast waiting under a sheet does not follow. */
export function dropHeldToast() {
  if (held) dismissToast()
}

/** The sheets have gone: a toast that waited comes back for the time it had left. */
export function releaseToast() {
  if (!held) return
  held = false
  // What a later act has already put back (Put back in the plan sheet after Keep it off) does
  // not come back with an Undo that would do nothing.
  if (current && !stillUndoable(current)) return dismissToast()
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

/**
 * The toast's words with its name cut short, as little as it takes for the whole change to fit
 * `fits` (its two lines), so a long name never pushes out what happened to it. The name keeps at
 * least a few letters; past that the toast's own line clamp has the last word.
 */
export function fitName(text: string, name: string | undefined, fits: (t: string) => boolean): string {
  if (!name || fits(text) || !text.includes(name)) return text
  const chars = Array.from(name)
  if (chars.length <= 7) return text
  const at = text.indexOf(name)
  const make = (n: number) => `${text.slice(0, at)}${chars.slice(0, n).join('').trimEnd()}…${text.slice(at + name.length)}`
  let lo = 6
  let hi = chars.length - 1
  if (!fits(make(lo))) return make(lo)
  // The longest cut that still fits: fitting only gets easier as the name gets shorter.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(make(mid))) lo = mid
    else hi = mid - 1
  }
  return make(lo)
}

/** How many lines `text` takes at `width` when its words wrap where they must, measured by `measure`. */
export function linesOf(text: string, measure: (s: string) => number, width: number): number {
  const words = text.split(/[^\S\u00a0]+/).filter(Boolean)
  const space = measure(' ')
  let lines = 1
  let line = 0
  for (const w of words) {
    const ww = measure(w)
    if (line === 0) line = ww
    else if (line + space + ww <= width) line += space + ww
    else {
      lines++
      line = ww
    }
  }
  return lines
}
