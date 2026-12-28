import { stretchOf, type Found, type Id } from '@core/index'
import { bridge } from '../bridge'
import { current, dispatch } from '../store'
import { keysFor } from './keymap'
import { reveal } from './listkeys'
import { pointed } from './pointed'
import { requestWholeFlow } from './deckTab'
import { keyEvent } from './run'

// A thing that was found (Find, core/search.ts), opened where it lives: the deck turns to its page, and once the page
// has drawn it, its row comes into view with a ring round it. The page itself knows nothing of it, but for the history,
// which has to open on the right entry (`askedHistory`), and any list that wants its keys to begin there (lib/pointed.ts).

/** So long for a page to come up and draw its rows. */
const WAIT_MS = 3000

export interface HistoryAsk { view: 'cleared' | 'trash'; /** The one to open, or what to look for. */ id?: Id; query?: string }
let asked: { ask: HistoryAsk; at: number } | null = null
const readers = new Set<(ask: HistoryAsk) => void>()
/** What of the history was asked for just now: the Record tab opens on it. */
export const askedHistory = (): HistoryAsk | null => (asked && Date.now() - asked.at < WAIT_MS ? asked.ask : null)
/** It has been opened, and any more that is asked for while the tab is up comes here. */
export function readHistory(fn: (ask: HistoryAsk) => void): () => void {
  asked = null
  readers.add(fn)
  return () => void readers.delete(fn)
}

/** A ring that closes in on the row, twice; standing still where less motion is asked for. */
const on = { outline: '2px solid var(--accent)', outlineOffset: '2px' }
const off = { outline: '2px solid transparent', outlineOffset: '2px' }
const RING: Keyframe[] = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  ? [on, { ...on, offset: 0.8 }, off]
  : [{ ...off, outlineOffset: '10px' }, { ...on, offset: 0.12 }, { ...off, offset: 0.38 }, { ...on, offset: 0.55 }, off]

/** `look` finds it on the page of the deck with this name, as soon as that is there. */
function point(tab: string, look: (page: HTMLElement) => HTMLElement | null, id?: Id, then?: () => void) {
  const until = Date.now() + WAIT_MS
  const see = () => {
    const page = document.querySelector<HTMLElement>('.deck-body')
    const el = page?.dataset.tab === tab ? look(page) : null
    if (!el) return void (Date.now() < until && setTimeout(see, 40))
    // The page is still sliding in, and its keys listen a moment after it is drawn.
    setTimeout(() => {
      if (id) pointed(id)
      reveal(el)
      // An animation of its own: a class would be gone as the page draws the row again.
      el.animate(RING, { duration: 1900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
      // The row is the one the keys are on by the next frame.
      if (then) setTimeout(then, 60)
    }, 140)
  }
  see()
}
const row = (tab: string, id: Id) => point(tab, (page) => page.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`), id)

/** A task or a couch item with everything about it open under its row: a mayorly:// link, from another app or out of a note. */
export function openTask(kind: 'e' | 'c', id: Id) {
  const tab = kind === 'e' ? 'Flow' : 'Leisure'
  if (kind === 'e') requestWholeFlow()
  const its = () => document.querySelector<HTMLElement>(`.deck-body [data-row="${CSS.escape(id)}"]`)
  const open = () => {
    const s = current()
    const up = its()
    // The couch has what is under a row beside it.
    if (s && up && !up.querySelector('.row-sheet') && !up.nextElementSibling?.matches('.cues-band')) window.dispatchEvent(keyEvent(keysFor('list.cues', s.settings)[0]))
  }
  point(tab, (page) => page.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`), id, open)
}

const WEEK = 7 * 86_400_000
/** The calendar turned to the week of a moment, by its own keys. */
function week(at: number) {
  const until = Date.now() + WAIT_MS
  const turn = () => {
    if (document.querySelector<HTMLElement>('.deck-body')?.dataset.tab !== 'Calendar') return void (Date.now() < until && setTimeout(turn, 40))
    setTimeout(() => {
      const s = current()
      if (!s) return
      const tz = s.settings.calendar.tz
      const n = Math.round((stretchOf('week', at, tz).from - stretchOf('week', Date.now(), tz).from) / WEEK)
      const key = keysFor(n < 0 ? 'cal.prevWeek' : 'cal.nextWeek', s.settings)[0]
      for (let i = 0; i < Math.abs(n); i++) window.dispatchEvent(keyEvent(key))
    }, 60)
  }
  turn()
}

/** The history, on one entry or on what matches. */
export function openHistory(ask: HistoryAsk) {
  asked = { ask, at: Date.now() }
  for (const f of readers) f(ask)
  bridge.run('go:Record')
}

/** Off its list, a couch item or something from the market is on no page: it is put back, and shown there. */
export function openFound(f: Found) {
  switch (f.kind) {
    case 'cleared':
    case 'trash':
      return openHistory({ view: f.kind, id: f.id })
    case 'entry':
      return
    case 'couch':
      if (f.off) void dispatch({ type: 'leisure/restore', id: f.id })
      bridge.run('go:Leisure')
      return row('Leisure', f.id)
    case 'market':
      if (f.off) void dispatch({ type: 'market/restore', id: f.id })
      bridge.run('go:market')
      return row('Leisure', f.id)
    case 'chore':
      bridge.run('go:Chores')
      return row('Chores', f.id)
    case 'event':
      bridge.run('go:Calendar')
      if (f.at !== null) week(f.at)
      return row('Calendar', f.id)
    case 'ledger':
      return bridge.run(`open:l:${f.id}`)
    // A heading inside a ledger: its ledger's page, unfolded there.
    case 'section':
      bridge.run(`open:h:${f.id}`)
      return row('Shelf', f.id)
    case 'superset': {
      bridge.run('go:supersets')
      // Theirs is a list of buttons, and the one picked is the one shown.
      const at = current()?.supersets.findIndex((x) => x.id === f.id) ?? -1
      return point('Flow', (page) => {
        const el = page.querySelectorAll<HTMLElement>('.ss-list .ss-item')[at] ?? null
        el?.click()
        return el
      })
    }
    case 'recipe':
      bridge.run('spot:recipes')
      return point('Settings', (page) => [...page.querySelectorAll<HTMLElement>('.source-label')].find((x) => x.textContent === f.title)?.parentElement ?? null)
    case 'rule':
      bridge.run('spot:rules')
      return point('Settings', (page) => [...page.querySelectorAll<HTMLInputElement>('.rule-row input')].find((x) => x.value === f.title)?.parentElement ?? null)
  }
}

/** What Enter does with it, as the box says it. */
export const opens = (f: Found): string =>
  f.off ? (f.kind === 'couch' ? 'Put it back on the couch list' : 'Put it back on sale')
    : { entry: 'Start', couch: 'Start', cleared: 'Open it in the history', trash: 'Open it in the trash', chore: 'Open the chores', event: 'Show it on the calendar', ledger: 'Open the ledger', section: 'Open it in its ledger', superset: 'Open the superset', market: 'Open the market', recipe: 'Open the recipes', rule: 'Open the house rules' }[f.kind]
