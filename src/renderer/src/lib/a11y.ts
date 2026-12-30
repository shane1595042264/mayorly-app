import { useEffect, useRef, useState, type RefObject } from 'react'
import { afterRest, blockView, type MayorlyState } from '@core/index'

// For whoever goes by the keyboard or hears Mayorly instead of seeing it: a panel takes the focus as it opens and gives
// it back as it goes, Tab stays in the one in front, and what matters is said once, in words. The clock is no news:
// what the desk is at is said when that changes, never as the seconds run.

// ---- the focus ----

const CAN = 'a[href], button, input, select, textarea, summary, [tabindex]'

/** Everything in here that Tab stops at, in its order. */
function stopsIn(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(CAN)].filter((el) =>
    el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && !el.closest('[inert], [aria-hidden="true"]') && el.checkVisibility({ visibilityProperty: true })
    // Of a group of radio buttons Tab stops at the one that is on alone.
    && !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked && box.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`)))
}

/** The panels that are up, the last one in front. */
const up: HTMLElement[] = []

/** Whatever stands in front of the whole page now: a card put on the page later, though it is not told of here, else the last panel opened. */
export function inFront(): HTMLElement | null {
  const last = up[up.length - 1]
  if (!last) return null
  const later = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter((d) => d !== last && !!(last.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING) && !last.contains(d) && d.checkVisibility())
  return later[later.length - 1] ?? last
}

/** Tab at the last thing in the panel goes round to its first, and the other way with Shift; in between the browser knows the way itself. */
function keepTab(e: KeyboardEvent) {
  if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return
  const box = inFront()
  if (!box) return
  const all = stopsIn(box)
  const on = document.activeElement
  const ahead = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING
  if (on && box.contains(on) && all.some((el) => el !== on && !(el.compareDocumentPosition(on) & Node.DOCUMENT_POSITION_CONTAINED_BY) && !!(on.compareDocumentPosition(el) & ahead))) return
  e.preventDefault()
  all[e.shiftKey ? all.length - 1 : 0]?.focus()
}

/**
 * A panel takes the focus as it opens, unless something in it has it already, and gives it back to what had it as it
 * goes. `modal`: Tab goes round in it. `hold`: for as long as it wants the Tab key for itself.
 */
export function useDialog(ref: RefObject<HTMLElement | null>, { modal = true, hold = false }: { modal?: boolean; hold?: boolean } = {}) {
  const held = useRef(hold)
  held.current = hold
  // Looked at before the panel is on the page: a box in it that takes the cursor by itself has it by the time an effect runs.
  const [before] = useState(() => document.activeElement)
  useEffect(() => {
    const box = ref.current
    if (!box) return
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => { if (up[up.length - 1] === box && !held.current) keepTab(e) }
    if (modal) {
      up.push(box)
      window.addEventListener('keydown', onKey, true)
    }
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (up.includes(box)) up.splice(up.indexOf(box), 1)
      const now = document.activeElement
      if (before instanceof HTMLElement && before.isConnected && (!now || now === document.body || box.contains(now))) before.focus({ preventScroll: true })
    }
  }, [ref, modal, before])
}

/** Where an arrow, Home or End goes in a row of tabs or a list that is one stop for Tab; null for any other key. */
export function stepIn(key: string, at: number, of: number, along: 'row' | 'column' = 'row'): number | null {
  if (of < 1) return null
  const [back, on] = along === 'row' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  return key === back ? (at + of - 1) % of : key === on ? (at + 1) % of : key === 'Home' ? 0 : key === 'End' ? of - 1 : null
}

// ---- what is said ----

let saying: string[] = []

/** Said once to a screen reader, when it is done with what it is saying, and shown to nobody. What comes of one moment is said together. */
export function say(text: string) {
  // In the panel in front, since to a screen reader one that is modal is all there is of the page.
  const box = inFront() ?? document.body
  let line = box.querySelector<HTMLElement>(':scope > .said')
  if (!line) {
    line = document.createElement('p')
    line.className = 'said sr-only'
    line.setAttribute('role', 'status')
    box.append(line)
  }
  // Emptied first, or the same words twice are heard once; and filled a moment later, since nobody listens yet to a line that was only just made.
  const to = line
  to.textContent = ''
  if (saying.push(text) > 1) return
  setTimeout(() => {
    to.textContent = saying.join('. ')
    saying = []
  }, 80)
}

const minutes = (ms: number): string => ((n) => (n < 1 ? 'under a minute' : n === 1 ? '1 minute' : `${n} minutes`))(Math.round(ms / 60_000))

/** What the desk is at, as one would say it to somebody: which task, and in whole minutes. */
export function deskWords(s: MayorlyState, now: number): string {
  const v = blockView(s, now)
  if (!v) return 'The desk is idle'
  const { block, entry, ledger, status, remainingMs } = v
  const then = afterRest(s, now)?.title
  const what = block.kind === 'rest' ? 'Rest' : entry?.title ?? (block.kind === 'focus' && ledger ? `${ledger.name}, no task` : block.label)
  if (status === 'paused') return `On hold: ${what}`
  if (status === 'ready') return `Next: ${what}. It waits for you to start it`
  const left = remainingMs === null || v.overtimeMs > 0 ? '' : `, ${minutes(remainingMs)} left`
  return block.kind === 'rest' ? `Rest${left}${then ? `, then ${then}` : ''}` : `${block.kind === 'leisure' ? 'On the couch' : 'Focus'}: ${what}${left}`
}

/** What makes it news: another block, another task on it, a pause or a start. The clock and the count are in none of it. */
export function deskMoment(s: MayorlyState): string {
  const { status, block: b, plan } = s.desk
  return b ? [status, b.kind, b.entryId, b.leisureId, b.ledgerId, plan?.round, b.slotIndex].join() : 'idle'
}

/** Has the desk's news said as it happens; the launch and the running clock say nothing. */
export function useDeskSaid(s: MayorlyState) {
  const moment = deskMoment(s)
  const was = useRef(moment)
  useEffect(() => {
    if (was.current === moment) return
    was.current = moment
    say(deskWords(s, Date.now()))
  }, [moment])
}
