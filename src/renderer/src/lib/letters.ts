import type { Settings } from '@core/index'
import { current } from '../store'
import { inFront } from './a11y'
import { actionFor, keyAwaited, keysFor, recordUse } from './keymap'
import { lettersFor, markSaid, pairsFor } from './lettersFor'
import { pressesControl, reveal } from './listkeys'
import { pointed } from './pointed'
import { describeTip } from './tips'

// Any field by one key, and anything on the screen by three. A form (`data-letters`) has a letter on each of its fields,
// drawn beside the field's own word, and that letter goes there: a box gets the cursor, a tick turns, a button is
// pressed. The mark is the key, and the same attribute is both, so the two can never disagree. A field that is the same
// thing everywhere has the letter the Keymap gives it (`field('due')`); the others are dealt one out of their names
// (lib/lettersFor.ts). F puts letters on everything there is (hud/Letters.tsx), rows, tabs and small buttons too.
//
// Marks go onto what React drew as attributes it knows nothing of, and are put on again where it draws anew: a form
// needs `data-letters` and nothing else, and one that gets another box has a letter on it by itself.

/** A field the Keymap has a letter for, by its id without the scope. On the field, its label, or whatever is round both. */
export const field = (id: string): { 'data-field': string } => ({ 'data-field': id })
/** What says that everything in it wears letters; nothing where it is not to. `name`: one of several that look alike, each with letters of its own. `not`: what else is heard there, by its id in the keymap or as the key it is. */
export const lettered = (on: boolean, name = '', not: readonly string[] = []): { 'data-letters'?: string; 'data-letters-not'?: string } => (on ? { 'data-letters': name, ...(not.length ? { 'data-letters-not': not.join(' ') } : {}) } : {})
/** A row or card whose letter picks it (`pointed`) rather than clicking a button inside it. */
export const point = (on: boolean): { 'data-press'?: 'point' } => (on ? { 'data-press': 'point' } : {})

/** One types into it, so a letter is a letter there. */
const WRITES = 'textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="file"])'
export const writing = (t: EventTarget | null): boolean => t instanceof Element && !!t.closest(WRITES)

const BUTTON = 'button, summary, a[href], [role="button"]'
/** One of a few is one thing: the group, not each of its buttons. Tabs are where one key goes through them. */
const GROUP = '[role="radiogroup"], [role="tablist"][data-tip]'
const CONTROL = `input:not([type="hidden"], [type="file"]), textarea, select, ${BUTTON}, ${GROUP}, [data-press]`
/** What a form keeps to itself: small buttons stand on every line of it and would bury the fields. F has them all. */
const SMALL = '.icon-btn, .deck-close, .grip, .marks, .scope-mark, .when-quick, [data-no-letters]'
/** Up to so many of a group are gone through one by one; a bigger one shows a letter on each. */
const FEW = 5

const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
const off = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true' || !!el.closest('[inert]')
/** A tick and a dot are drawn beside a box nobody sees. */
const placeOf = (el: HTMLElement): HTMLElement => (el.matches('input[type="checkbox"], input[type="radio"]') ? el.closest('label') ?? el : el)
const inGroup = (el: HTMLElement) => !el.matches(GROUP) && !!el.closest(GROUP)

/** The one key of the page that does what this does, as the keymap has it; null for none, a shortcut, or a key with a name. */
function ownKey(el: HTMLElement, s: Settings): string | null {
  const at = el.closest<HTMLElement>('[data-tip]')
  const card = at && describeTip(at, s)
  return card && !card.hotkey && card.raw.length === 1 && card.raw[0].length === 1 ? card.raw[0] : null
}

/** The word beside a field, which wears its letter. */
function wordOf(el: HTMLElement): HTMLElement | null {
  const said = el.getAttribute('aria-labelledby')
  if (said) return document.getElementById(said)
  const box = el.closest<HTMLElement>('label') ?? el.closest<HTMLElement>('[data-field], .field, .sheet-field')
  if (!box || box === el) {
    const forEl = el.id ? document.querySelector<HTMLElement>(`label[for="${CSS.escape(el.id)}"]`) : null
    return forEl && !forEl.contains(el) && forEl.textContent?.trim() && seen(forEl) ? forEl : null
  }
  return [...box.querySelectorAll<HTMLElement>('.field-label, :scope > span')].find((x) => !x.contains(el) && !x.matches('.check-box, .when-read, [aria-hidden="true"]') && !x.querySelector(CONTROL) && !!x.textContent?.trim() && seen(x)) ?? null
}

const plain = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').replace(/\d+/g, '').trim()
/** The text a control is named after when dealing its letter. */
export function controlName(el: HTMLElement, word?: string | null): string {
  if (el.dataset.press && el.dataset.press !== 'point') return 'Rename'
  if (el.dataset.press === 'point') return plain(el.getAttribute('aria-label')) || plain(el.querySelector('.row-title, .market-title, .ellipsis, h3, strong')?.textContent) || plain(el.textContent) || el.tagName
  return (el.matches(BUTTON) ? plain(el.textContent) : plain(word)) || plain(el.getAttribute('aria-label')) || plain(el.title) || plain((el as HTMLInputElement).placeholder) || el.tagName
}
function nameOf(el: HTMLElement): string {
  if (el.dataset.press) return controlName(el)
  return controlName(el, el.matches(BUTTON) ? undefined : wordOf(el)?.textContent)
}

// ---- a form's fields ----

interface Mark {
  el: HTMLElement
  host: HTMLElement
  mark: string
  /** Not beside a word but on the corner of the field, in what is round it, which has room for two. */
  at: 'word' | 'corner' | 'second'
  /** Something else hears this one: the list, the deck. */
  own: boolean
  id: string | null
}

/** The deck's keys that go on working over any form, and the list's over the sheet of one of its rows. */
const KEPT = ['deck.letters', 'deck.prevTab', 'deck.nextTab', 'deck.help', 'list.down', 'list.up']
const KEPT_IN_ROW = ['list.clear', 'list.delete', 'list.later', 'list.restore', 'list.mark', 'list.copy']

/** What each field had, as long as the page is up: a box that comes and goes takes nobody's letter. */
const had = new Map<string, Map<string, string>>()
/** And what each thing itself had, for one whose words change under the hand: On and Off, Show all and Show fewer. */
const worn = new WeakMap<HTMLElement, string>()

function formNow(): HTMLElement | null {
  const front = inFront()
  const all = [...document.querySelectorAll<HTMLElement>('[data-letters]')].filter((f) => (!front || front.contains(f)) && f.checkVisibility({ visibilityProperty: true }))
  // The last one there is, and of one in another the one inside.
  return all[all.length - 1] ?? null
}

function marksOf(form: HTMLElement, s: Settings): Mark[] {
  const all = [...form.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => {
    if (off(el) || !seen(placeOf(el))) return false
    if (el.dataset.press === 'point') return !el.closest(SMALL)
    const li = el.closest('li')
    const inRow = !!(li && li !== form && form.contains(li))
    if (el.hasAttribute('data-letter-show')) return !el.closest('[data-no-letters]') && !inRow
    // One of them that has a key of its own wears that; and where it is their only one, the group wears none.
    if (inGroup(el)) return !!el.dataset.tip && !el.closest('[data-no-letters]') && !!ownKey(el, s)
    if (el.matches(GROUP) && !el.dataset.tip && [...el.querySelectorAll<HTMLElement>('[role="radio"][data-tip]')].some((r) => !off(r) && seen(placeOf(r)) && ownKey(r, s))) return false
    if (el.closest('[data-field]') && el.closest('[data-field]') !== form) return true
    return !el.closest(SMALL) && !inRow
  })
  const not = form.dataset.lettersNot?.split(' ') ?? []
  // A key somebody has given to something of the list or the deck goes on doing that, and no letter of a form takes it.
  const given = new Set(Object.entries(s.keymap ?? {}).flatMap(([id, keys]) => (/^(?:deck|list|shelf|cal)\./.test(id) ? keys ?? [] : [])))
  const taken = new Set([...[...KEPT, ...(form.closest('[data-row]') ? KEPT_IN_ROW : []), ...not].flatMap((id) => (id.length === 1 ? [id] : keysFor(id, s))), ...given].filter((k) => k.length === 1))
  const letterOf = (id: string) => {
    const letter = keysFor(`field.${id}`, s)[0]
    return letter && (s.keymap?.[`field.${id}`]?.length || !given.has(letter)) ? letter : ''
  }
  const found: (Omit<Mark, 'host' | 'at'> & { name: string })[] = []
  const times = new Map<string, number>()
  for (const el of all) {
    const id = el.closest<HTMLElement>('[data-field]')?.dataset.field ?? null
    const own = ownKey(el, s)
    const mark = own ?? (id ? letterOf(id) : '')
    const name = nameOf(el)
    const nth = (times.get(name) ?? 0) + 1
    times.set(name, nth)
    // A wrapper with two boxes in it has one letter to give: the first box has it.
    found.push({ el, own: !!own, id, mark: !own && mark && found.some((f) => f.mark === mark) ? '' : mark, name: nth > 1 ? `${name} ${nth}` : name })
  }
  const key = form.dataset.letters || form.getAttribute('aria-label') || form.className
  const kept = had.get(key) ?? new Map<string, string>()
  had.set(key, kept)
  const bare = found.filter((f) => !f.mark)
  const mine = new Set([...taken, ...found.map((f) => f.mark).filter(Boolean)])
  for (const { el, name } of bare) {
    const was = kept.has(name) ? undefined : worn.get(el)
    const by = was && [...kept].find(([, m]) => m === was)?.[0]
    if (!was || !by || mine.has(was[0]) || bare.some((f) => f.name === by)) continue
    kept.delete(by)
    kept.set(name, was)
  }
  // Another page of the same card: what is not on it any more holds no letter back from what is.
  const news = bare.filter((f) => !kept.has(f.name)).length
  if (news > 1 && news * 3 >= bare.length) for (const name of kept.keys()) if (!bare.some((f) => f.name === name)) kept.delete(name)
  // One that meanwhile does something else is let go of.
  for (const [name, m] of kept) if (mine.has(m[0])) kept.delete(name)
  lettersFor(bare.map((f) => f.name), mine, kept).forEach((m, i) => { bare[i].mark = m; kept.set(bare[i].name, m); worn.set(bare[i].el, m) })

  const hosts = new Map<HTMLElement, number>()
  return found.flatMap(({ name: _, ...f }) => {
    const isPoint = f.el.dataset.press === 'point'
    const button = !isPoint && (f.el.matches(BUTTON) || f.el.hasAttribute('data-press'))
    const word = isPoint ? null : button ? f.el : wordOf(f.el)
    const host = isPoint ? f.el : word && !hosts.has(word) ? word : f.el.parentElement
    const n = host ? hosts.get(host) ?? 0 : 2
    if (!host || !f.mark || n > 1) return []
    hosts.set(host, host === word ? 2 : n + 1)
    return [{ ...f, host, at: host === word ? 'word' as const : n ? 'second' as const : 'corner' as const }]
  })
}

let marks: Mark[] = []
/** What was typed of one with two letters. */
let begun = ''

function wear() {
  const s = current()?.settings
  const form = s?.tips.letters ? formNow() : null
  if (!form && !marks.length) return
  const next = form && s ? marksOf(form, s) : []
  for (const { host, el, at } of marks) {
    if (!next.some((m) => m.host === host && m.at === at)) for (const a of at === 'second' ? ['data-letter-2'] : ['data-letter', 'data-letter-at', 'data-letter-off']) host.removeAttribute(a)
    if (!next.some((m) => m.el === el)) el.removeAttribute('aria-keyshortcuts')
  }
  marks = next
  for (const { host, mark, at, el } of marks) {
    const says = at === 'second' ? 'data-letter-2' : 'data-letter'
    if (host.getAttribute(says) !== markSaid(mark)) host.setAttribute(says, markSaid(mark))
    if (at === 'word') host.removeAttribute('data-letter-at')
    // Begun with another letter, it is out of the question until this one is through.
    if (at !== 'second') host.toggleAttribute('data-letter-off', !!begun && !mark.startsWith(begun))
    if (at === 'corner') host.setAttribute('data-letter-at', 'corner')
    if (at !== 'word' && el.offsetParent === host) {
      host.style.setProperty(at === 'second' ? '--letter-x2' : '--letter-x', `${el.offsetLeft}px`)
      host.style.setProperty(at === 'second' ? '--letter-y2' : '--letter-y', `${el.offsetTop}px`)
    } else if (at === 'corner' && el === host) {
      host.style.removeProperty('--letter-x')
      host.style.removeProperty('--letter-y')
    }
    el.setAttribute('aria-keyshortcuts', [...mark].join(' '))
  }
}

let due = 0
/** A page slides in and is not to be seen yet as it comes: looked at again until it is, for two seconds at most. */
let waits = 0
const wearSoon = () => {
  waits = 0
  due ||= requestAnimationFrame(again)
}
function again() {
  due = 0
  wear()
  const form = current()?.settings.tips.letters && formNow()
  if (form && !seen(form) && ++waits < 25) setTimeout(() => { due ||= requestAnimationFrame(again) }, 80)
}

// ---- a press ----

/** What a click there would do, or the cursor in it. */
export function press(el: HTMLElement) {
  reveal(el)
  if (el.dataset.press === 'point') return void (el.dataset.row !== undefined && pointed(el.dataset.row))
  if (el.dataset.press) return void el.dispatchEvent(new MouseEvent(el.dataset.press, { bubbles: true, cancelable: true }))
  if (el.matches('[role="radiogroup"]')) {
    const of = [...el.querySelectorAll<HTMLElement>('[role="radio"]')].filter((x) => !off(x))
    const s = current()?.settings
    if (of.length > FEW && s) return openAll(el, s)
    return of[(of.findIndex((x) => x.getAttribute('aria-checked') === 'true') + 1) % of.length]?.click()
  }
  if (!writing(el) && !el.matches('input[type="range"]')) return el.click()
  el.focus({ preventScroll: true })
  if (el instanceof HTMLSelectElement) {
    try { el.showPicker() } catch { /* The arrows change it all the same. */ }
  } else if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length)
  else if (el instanceof HTMLInputElement && el.type !== 'range') el.select()
}

// ---- everything there is ----

export interface Tag { mark: string; x: number; y: number; own: boolean; act: () => void }
export interface All { tags: Tag[]; typed: string }
let all: All | null = null
const subs = new Set<() => void>()
export const onAll = (fn: () => void): (() => void) => { subs.add(fn); return () => void subs.delete(fn) }
export const allNow = (): All | null => all
function show(next: All | null) {
  if (all === next) return
  all = next
  document.documentElement.toggleAttribute('data-letters-all', !!next)
  for (const f of subs) f()
}
export const closeAll = () => show(null)

const THINGS = `input:not([type="hidden"], [type="file"]), textarea, select, ${BUTTON}, [role="tab"], [role="option"], [role="radio"], [role="checkbox"], [role="switch"], [data-press], [data-row]`

/** From so many pixels on a row is a card, with things of its own to press. */
const CARD = 90

/** On the screen and nothing over it, seen where its mark would stand. */
function shows(place: HTMLElement, r: DOMRect): boolean {
  if (r.width < 4 || r.height < 4 || !seen(place)) return false
  const y = r.top + r.height / 2
  // Near where it begins, or in its middle where a glass or a plus lies over its beginning.
  return [r.left + Math.min(r.width / 2, 14), r.left + r.width / 2].some((x) => place.contains(document.elementFromPoint(x, y)))
}

function openAll(front: HTMLElement, s: Settings) {
  const here: { el: HTMLElement; r: DOMRect; name: string; own: string | null; shared?: boolean }[] = []
  for (const el of front.querySelectorAll<HTMLElement>(THINGS)) {
    const row = el.closest<HTMLElement>('[data-row]')
    // A row is one thing, its own buttons once it is the one the keys are on; one as big as a card is not.
    if (row && row !== el && row.offsetHeight < CARD && !row.matches('.is-selected, .sel, .on, [aria-current="true"]')) continue
    if (off(el)) continue
    const place = placeOf(el)
    const r = place.getBoundingClientRect()
    if (!shows(place, r)) continue
    const isRow = row === el && !el.matches(BUTTON)
    here.push({ el, r, name: isRow ? plain(el.querySelector('.row-title, .market-title, .ellipsis, h3, strong')?.textContent) || plain(el.textContent) : nameOf(el), own: isRow ? null : ownKey(el, s) })
  }
  // A key that several things name goes through them, and is none of theirs.
  for (const x of here) if (x.own && here.some((y) => y !== x && y.own === x.own)) x.shared = true
  for (const x of here) if (x.shared) x.own = null
  const taken = new Set([...here.flatMap((x) => x.own ?? []), ...['list.down', 'list.up', 'deck.letters'].flatMap((id) => keysFor(id, s))].filter((k) => k.length === 1))
  const bare = here.filter((x) => !x.own)
  const codes = pairsFor(bare.map((x) => x.name), taken)
  const tags = here.map(({ el, r, own }): Tag => ({
    mark: own ?? codes[bare.findIndex((x) => x.el === el)], own: !!own, x: r.left, y: r.top,
    act: () => (el.dataset.row !== undefined && !el.matches(BUTTON) ? pointed(el.dataset.row) : press(el)),
  }))
  show({ tags, typed: '' })
}

// ---- the keys ----

/** Hears the letters for as long as a panel is up. `front`: what F is about where no dialog says that it is in front. */
export function listen(front: () => HTMLElement | null): () => void {
  const onKey = (e: KeyboardEvent) => {
    const s = current()?.settings
    if (!s || e.isComposing || keyAwaited()) return
    const bare = !e.altKey && !e.ctrlKey && !e.metaKey && e.key.length === 1
    const take = () => { e.preventDefault(); e.stopImmediatePropagation() }
    if (all) {
      if (e.key === 'Shift') return
      const typed = all.typed + (bare ? e.key : '')
      const left = bare ? all.tags.filter((t) => !t.own && t.mark.startsWith(typed)) : []
      if (e.key === 'Escape' || left.length) take()
      if (left.length === 1 && left[0].mark === typed) {
        closeAll()
        left[0].act()
      } else if (left.length) show({ ...all, typed })
      // Any other key means what it always does.
      else closeAll()
      return
    }
    if (writing(e.target)) return
    if (e.key === 'Escape' && begun) { begun = ''; take(); return wear() }
    const at = marks.length && !pressesControl(e) ? formNow() : null
    const form = at instanceof HTMLFormElement ? at : null
    // Out of its boxes a form is saved by Enter all the same.
    if (form && e.key === 'Enter') { take(); return e.repeat ? undefined : form.requestSubmit() }
    // And what is no letter of it is none of the list's under it either: an x there would delete a row nobody is looking at.
    const none = () => { if (form && !actionFor(e, 'deck', s) && !/^[1-7]$/.test(e.key)) take() }
    if (!bare || e.repeat || e.key === ' ') return e.key === ' ' || e.key === 'Backspace' || e.key === 'Delete' ? none() : undefined
    const typed = begun + e.key
    const left = marks.filter((m) => !m.own && m.mark.startsWith(typed) && m.el.isConnected)
    if (left.length) {
      take()
      begun = left.length === 1 && left[0].mark === typed ? '' : typed
      wear()
      if (!begun) {
        recordUse(left[0].id ? `field.${left[0].id}` : 'field.other')
        press(left[0].el)
      }
      return
    }
    if (begun) { begun = ''; wear() }
    if (!keysFor('deck.letters', s).includes(e.key)) return none()
    const root = inFront() ?? front()
    if (!root) return
    take()
    recordUse('deck.letters')
    openAll(root, s)
  }
  const seenGo = () => { if (all) closeAll() }
  // While a box is typed in, letters are letters, and the marks step back.
  const typing = () => document.documentElement.toggleAttribute('data-letters-typing', writing(document.activeElement))
  const watch = new MutationObserver(wearSoon)
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-letters', 'data-field', 'disabled', 'hidden', 'data-tip', 'data-press', 'data-letter-show', 'data-no-letters'] })
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('pointerdown', seenGo, true)
  window.addEventListener('scroll', seenGo, true)
  window.addEventListener('resize', seenGo)
  window.addEventListener('resize', wearSoon)
  window.addEventListener('blur', seenGo)
  document.addEventListener('focusin', typing)
  document.addEventListener('focusout', typing)
  typing()
  wearSoon()
  return () => {
    watch.disconnect()
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('pointerdown', seenGo, true)
    window.removeEventListener('scroll', seenGo, true)
    window.removeEventListener('resize', seenGo)
    window.removeEventListener('resize', wearSoon)
    window.removeEventListener('blur', seenGo)
    document.removeEventListener('focusin', typing)
    document.removeEventListener('focusout', typing)
    closeAll()
    begun = ''
    wear()
  }
}
/** The marks are put on again: Settings turned them on or off, or changed one. */
export const lettersChanged = wearSoon
