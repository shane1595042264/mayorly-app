import { useEffect, useRef } from 'react'
import type { Id } from '@core/index'
import { current } from '../store'
import { countAhead, countOn, digitOf, dropCount, hold, holding, onCount, rowAfter, stepsFrom, takeAhead, type Dir, type Reach } from './count'

// Along a list by its keys: a step, or as many as a number says (lib/count.ts), and beside each row how many it is to it.
// The numbers stand on the page while the keys are in use and go as the pointer moves, unless Settings has them there
// always or never. They are written straight onto the rows, since a number changes on every row at each step and React
// would draw all of them again for it.

export interface Walk {
  /** The row the keys are on; -1 for none yet. */
  at: number
  go(row: number): void
  reach: Reach
  /** Whose rows these are, where two listen: the calendar's days beside its list. */
  of?: unknown
}

/** What a hold is worth without a word from its key: it repeats while it is down, unless somebody turned that off. */
const HOLD_MS = 4000
let heard = 0
const DIRS: Record<string, Dir> = {
  'list.down': 'down', 'list.up': 'up', 'list.left': 'left', 'list.right': 'right',
  'shelf.down': 'down', 'shelf.up': 'up', 'shelf.left': 'left', 'shelf.right': 'right',
}

/** Whether a digit pressed now is how far and not a tab of the deck. */
export const counting = (): boolean => !!holding() && performance.now() - heard < HOLD_MS

/**
 * A step, or a number with one. True where the key was that; `action` is what the keymap makes of it. A number by itself
 * counts only where Settings says so, and otherwise is the deck's.
 */
export function walkKey(e: KeyboardEvent, action: string | null, walk: Walk): boolean {
  const digit = digitOf(e)
  const held = holding()
  if (digit !== null && held) {
    if (held.of !== walk.of) return false
    if (!counting()) hold(null)
    else {
      heard = performance.now()
      walk.go(walk.reach(held.from, held.dir, countOn(digit)))
      steering(true)
      return true
    }
  }
  // Of two that listen, the list counts it, and either one's step takes it.
  if (digit !== null && walk.of === undefined && /^[0-9]$/.test(e.key) && !e.shiftKey && current()?.settings.tips.digits === 'rows') {
    countAhead(digit)
    steering(true)
    return true
  }
  const dir = action ? DIRS[action] : undefined
  if (!dir) return false
  steering(true)
  // With a number typed the row is found: the key's own repeats would only run past it.
  if (e.repeat && held?.typed) return true
  heard = performance.now()
  const by = takeAhead() || 1
  if (!e.repeat || held?.code !== e.code) hold({ code: e.code, of: walk.of, dir, from: walk.at, typed: '' })
  walk.go(walk.reach(walk.at, dir, by))
  return true
}

if (typeof window !== 'undefined') {
  window.addEventListener('keyup', (e) => { if (holding()?.code === e.code) hold(null) }, true)
  window.addEventListener('blur', () => { hold(null); dropCount() })
  // The pointer is in use again, not only shaken by the desk.
  let far = 0
  window.addEventListener('pointermove', (e) => {
    far = Math.min(20, far + Math.abs(e.movementX) + Math.abs(e.movementY))
    if (far >= 20 && steered) steering(false)
  }, { capture: true, passive: true })
  window.addEventListener('keydown', () => { far = 0 }, true)
}

// ---- the numbers beside the rows ----

export interface Steered {
  ids(): Id[]
  at(): number
  reach: Reach
  /** Laid out as a grid, where a step goes to the nearest one that way. */
  grid(): boolean
}

let steered: Steered | null = null
let on = false

/** Whether they are to be seen now. */
const wanted = (): boolean => ((how) => how === 'always' || (how !== 'off' && on))(current()?.settings.tips.rows)

/** The list the keys are in now; what it gives back takes it off again. */
export function steer(list: Steered): () => void {
  steered = list
  number()
  return () => {
    if (steered !== list) return
    steered = null
    hold(null)
    dropCount()
    number()
  }
}

/** The keys are in use, or the pointer is. */
export function steering(yes: boolean) {
  if (on === yes) return
  on = yes
  number()
}

/** The same for rows that go by keys of their own: Settings' areas. Each has its id as `data-row`. */
export function useSteered(ids: Id[], at: number) {
  const now = useRef({ ids, at })
  now.current = { ids, at }
  useEffect(() => steer({ ids: () => now.current.ids, at: () => now.current.at, reach: (from, dir, by) => rowAfter(from, dir, by, now.current.ids.length), grid: () => false }), [])
  useEffect(number, [ids.join(), at])
}

const MARK = 'row-away'
/** Where a row wears its number: in the place of the one it has, else on its edge. */
const placeIn = (row: HTMLElement): HTMLElement => row.querySelector<HTMLElement>(':scope > .row-n') ?? (row instanceof HTMLTableRowElement ? row.cells[0] : row)
/** Read for all of them before anything is written on one, or the page works out its styles anew for each row. */
function standing(rows: HTMLElement[]) {
  const still = rows.filter((row) => !row.querySelector(`:scope > .${MARK}, :scope > * > .${MARK}`)).map(placeIn).filter((host) => getComputedStyle(host).position === 'static')
  for (const host of still) host.style.position = 'relative'
}
function wear(row: HTMLElement, text: string) {
  let mark = row.querySelector<HTMLElement>(`:scope > .${MARK}, :scope > * > .${MARK}`)
  if (!mark) {
    if (!text) return
    mark = document.createElement('i')
    mark.className = `${MARK} mono num`
    mark.setAttribute('aria-hidden', 'true')
    placeIn(row).append(mark)
  }
  if (mark.textContent !== text) mark.textContent = text
}

/** Writes the numbers of the list the keys are in, counted from where a step would be. */
export function number() {
  if (typeof document === 'undefined') return
  const show = !!steered && wanted()
  if (!steered || !show) {
    document.documentElement.toggleAttribute('data-steps', false)
    return
  }
  const ids = steered.ids()
  const rows = new Map([...document.querySelectorAll<HTMLElement>('[data-row]')].map((el) => [el.dataset.row ?? '', el]))
  const held = holding()
  const steps = stepsFrom(held && held.of === undefined ? held.from : steered.at(), ids.length, (from, dir, by) => steered!.reach(from, dir, by), steered.grid())
  const worn = ids.flatMap((id, i) => { const el = rows.get(id); return el ? [{ el, text: steps.has(i) ? String(steps.get(i)) : '' }] : [] })
  standing(worn.filter((w) => w.text).map((w) => w.el))
  document.documentElement.toggleAttribute('data-steps', true)
  for (const { el, text } of worn) wear(el, text)
}
onCount(number)
