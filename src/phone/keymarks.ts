import { markSaid } from '../renderer/src/lib/lettersFor'
import { fieldKeys, screenKeys } from './fieldkeys'
import { current } from './store'

export const box = 'input:not([type=checkbox], [type=radio], [type=button], [type=submit]), textarea, select, [contenteditable]:not([contenteditable=false])'
export const search = '.search-field input, input[type=search], .capture-field'
const control = 'button, a[href], summary, textarea, select, input:not([type=hidden], [type=file]), [contenteditable=true], [role=button], [tabindex="0"]'
const row = '.row, .ledger-icon, .mk-card, .cal-item, .cal-worked, .cal-chip.allday, .menu > button, .settings-search-results button'
const group = '[role=radiogroup], [data-field=level]'
/** What stands on every line of a list: F has letters for it, a sheet by itself has none. */
const small = '.row-more, .chore-tick, .chore-line .btn, .stepper button, .settings-search-results button, .scope-word'
/** A few ready answers beside a field. They get the letters the fields leave. */
const chip = '.cal-chip'
/** Up to so many of a group are gone through one by one; a bigger one shows a letter on each. */
const FEW = 5
export const isMany = (el: HTMLElement) => el.matches(group) && el.querySelectorAll('button').length > FEW
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]

function seen(el: HTMLElement) {
  if (!el.isConnected || el.closest('[hidden], [inert], [aria-hidden=true], [aria-disabled=true]') || el.matches(':disabled')) return false
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height) return false
  if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const css = getComputedStyle(el)
  return css.visibility === 'visible' && css.opacity !== '0'
}

/** A clipped button or a button behind a sticky head gets no F label. Even a sliver of an event can open. */
function inSight(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  const left = Math.max(0, r.left), right = Math.min(innerWidth, r.right)
  const top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom)
  if (right <= left || bottom <= top) return false
  return [(top + bottom) / 2, top + 2, bottom - 2].some((y) =>
    [(left + right) / 2, left + 4, right - 4].some((x) => el.contains(document.elementFromPoint(x, y))))
}

export function rowsIn(root: HTMLElement) {
  const results = root.querySelector('.settings-search-results')
  const rows = all(results ?? root, row).filter((el) => seen(el) && (el.textContent?.trim() || el.matches(control) || el.querySelector(control)))
  const positions = rows.map((el) => ({ el, r: el.getBoundingClientRect() }))
  return positions.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map((x) => x.el)
}

export function mainOf(el: HTMLElement) {
  if (el.matches(control)) return el
  const controls = all(el, control).filter(seen)
  return controls.find((x) => x.matches('.chore-open, .mk-main, .row-main, .line-box')) ?? controls[0]
}

/** What it scrolls in, and from where to where that shows: a head that sticks and a toast lie over it. */
function viewOf(el: HTMLElement) {
  const sc = el.closest<HTMLElement>('.settings-search-results, .sheet-body, .cal-scroll, .screen, .welc-body, .news-body')
  if (!sc) return null
  const view = sc.getBoundingClientRect()
  const head = sc.querySelector<HTMLElement>('.picker-head, .settings-search, .cal-dayhead, .top')
  const top = view.top + (head && !head.contains(el) && getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0) + 14
  return { sc, top, bottom: view.bottom - (sc.closest('.stage:not(.stage-desk)') && document.querySelector('.toast') ? 88 : 10) }
}

/** Seen where the page is scrolled to, by its middle. */
export function inView(el: HTMLElement) {
  const view = viewOf(el)
  const r = el.getBoundingClientRect()
  return !view || (r.top + r.height / 2 >= view.top && r.top + r.height / 2 <= view.bottom)
}

export function reveal(el: HTMLElement) {
  const view = viewOf(el)
  if (!view) return
  const r = el.getBoundingClientRect()
  if (r.top < view.top || r.height >= view.bottom - view.top) view.sc.scrollTop += r.top - view.top
  else if (r.bottom > view.bottom) view.sc.scrollTop += r.bottom - view.bottom
}

export function press(el: HTMLElement) {
  reveal(el)
  if (el.matches(group)) {
    const choices = all(el, 'button').filter(seen)
    const at = choices.findIndex((x) => x.matches('[aria-checked=true], [aria-pressed=true]'))
    choices[(at + 1) % choices.length]?.click()
  } else if (el.matches(box)) {
    el.focus({ preventScroll: true })
    if (el instanceof HTMLSelectElement) {
      try { el.showPicker() } catch { /* Arrow keys still work. */ }
    } else if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length)
    else if (el instanceof HTMLInputElement && el.type !== 'range') el.select()
  } else {
    // In a sheet the focus stays where it was, or Enter would press this again instead of the sheet's own button.
    if (!el.closest('[role=dialog]')) el.focus({ preventScroll: true })
    el.click()
  }
}

export interface Mark { el: HTMLElement; code: string }
const worn = new WeakMap<HTMLElement, string>()
const flashed = new WeakMap<HTMLElement, string>()
function nameOf(el: HTMLElement) {
  return el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.title || el.textContent?.trim() || el.tagName
}

const fieldOf = (el: HTMLElement) => el.closest<HTMLElement>('[data-field]')?.dataset.field ?? (el.matches('.menu > .danger') ? 'delete' : undefined)

/**
 * The letters of a sheet: its fields and buttons first, then the ready answers beside them. `every`, for F: what a sheet
 * leaves out by itself gets some too, and all that wears one already keeps it.
 */
export function onSheet(sheet: HTMLElement, every = false): Mark[] {
  const order: HTMLElement[][] = [[], [], []]
  for (const el of all(sheet, control + ', ' + group)) {
    if (!seen(el)) continue
    const one = el.closest(group)
    // One of several is one thing: its letter goes round them, or puts one on each.
    if (one === el) { if (all(el, 'button').some(seen)) order[0].push(el) }
    else if (!one && !el.matches(small)) order[el.matches(chip) ? 1 : 0].push(el)
    else if (every) order[2].push(el)
  }
  const list = order.flat()
  const keys = fieldKeys(list.map((el) => ({ name: nameOf(el), field: fieldOf(el), was: worn.get(el) })), current().settings.keymap, !!sheet.querySelector('[data-task]'))
  const marks = list.map((el, i) => {
    worn.set(el, keys[i])
    return { el, code: keys[i] }
  })
  return every ? marks.filter(({ el }) => !el.matches(group) && inSight(el)) : marks
}

export function inFront(front: HTMLElement): Mark[] {
  if (front.matches('[role=dialog]')) return onSheet(front, true)
  // A row has the choice of its own first letter before the tick on it.
  const list = all(front, control).filter((el) => seen(el) && inSight(el)).sort((a, b) => Number(a.matches(small)) - Number(b.matches(small)))
  const keys = screenKeys(list.map((el) => ({ name: nameOf(el), was: flashed.get(el) })))
  return list.map((el, i) => {
    flashed.set(el, keys[i])
    return { el, code: keys[i] }
  })
}

export const rowOf = (el: HTMLElement) => el.closest<HTMLElement>(row)

// An absolute layer in each scrolling body moves with it and with the sheet, even during a pull.
// A sticky head has its own layer so its marks stick too.
const layers = new Set<HTMLElement>()
let previous: Mark[] = []
function layer(host: HTMLElement) {
  let at = host.querySelector<HTMLElement>(':scope > .key-marks')
  if (!at) {
    at = document.createElement('div')
    at.className = 'key-marks'
    at.setAttribute('aria-hidden', 'true')
    host.append(at)
  }
  layers.add(at)
  return at
}

/** The corner a letter hangs on: of the thing as it is seen, or of its words, where it has no ground of its own and may reach far past them. */
function cornerOf(el: HTMLElement): { left: number; top: number } {
  const r = el.getBoundingClientRect()
  if (el.matches(box)) return el.closest('.settings-search, .search-field')?.getBoundingClientRect() ?? r
  const css = getComputedStyle(el)
  if (css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.backgroundImage !== 'none' || css.boxShadow !== 'none') return r
  const words = document.createRange()
  words.selectNodeContents(el)
  const at = words.getBoundingClientRect()
  return at.width ? { left: at.left - 4, top: at.top - 8 } : r
}

const NAMED: Record<string, string> = { Escape: 'Esc', Enter: 'Enter' }

export function draw(marks: Mark[], prefix: string, flash: boolean, numbers: Map<HTMLElement, number>, count: string) {
  for (const { el } of previous) el.removeAttribute('aria-keyshortcuts')
  previous = marks
  const nodes = new Map<HTMLElement, HTMLElement[]>()
  const origins = new Map<HTMLElement, DOMRect>()
  const placed = new Map<HTMLElement, { left: number; top: number; width: number }[]>()
  function put(el: HTMLElement, text: string, kind: string, dim = false) {
    const host = flash || kind === 'count' ? document.body : el.closest<HTMLElement>('.settings-search-results, .settings-search, .picker-head, .sheet-head, .sheet-body, .screen, .cal-dayhead, .cal-scroll, .welc-body, .news-body, [role=dialog]') ?? document.body
    const area = layer(host)
    if (!origins.has(area)) origins.set(area, area.getBoundingClientRect())
    const origin = origins.get(area)!
    const number = kind === 'number'
    const r = el.getBoundingClientRect()
    const at = number ? r : cornerOf(el)
    const tag = document.createElement('kbd')
    tag.textContent = text
    tag.className = 'key-' + kind
    tag.hidden = dim
    const day = el.matches('.cal-item, .cal-worked')
    // The hours stand left of the day, so what is long has its number in its own corner. What is short is full of words.
    const corner = number && day && r.height >= 44
    const x = corner ? r.right - 22 : at.left - (number ? 19 : flash ? 5 : 7)
    const y = number ? r.top + (corner ? 3 : Math.min(r.height / 2 - 9, 42)) : at.top - 6
    const width = Math.max(18, text.length * 8 + 8)
    const edge = host.clientWidth - width - 2
    const top = Math.max(host.matches('.sheet-body') ? 8 : 1, flash ? Math.min(innerHeight - 21, y) : y - origin.top)
    let left = Math.max(1, Math.min(edge, x - origin.left))
    // Adjacent calendar slivers can start a few pixels apart. Stagger their keys along the same edge.
    if (flash || day) {
      const near = placed.get(area) ?? []
      const start = left
      for (let i = 1; i <= near.length && near.some((p) => Math.abs(p.top - top) < 19 && left < p.left + p.width + 1 && p.left < left + width + 1); i++) {
        left = Math.max(1, start + (edge - start > start ? 1 : -1) * (width + 2) * i)
      }
      near.push({ left, top, width })
      placed.set(area, near)
    }
    tag.style.left = left + 'px'
    tag.style.top = top + 'px'
    if (!nodes.has(area)) nodes.set(area, [])
    nodes.get(area)!.push(tag)
  }
  if (!flash) {
    for (const [el, n] of numbers) put(el, String(n), 'number')
    if (count) put(document.body, count, 'count')
  }
  for (const { el, code } of marks) {
    const named = NAMED[code]
    el.setAttribute('aria-keyshortcuts', named ? code : [...code].map((c) => /[A-Z]/.test(c) ? 'Shift+' + c : c).join(' '))
    put(el, named ?? markSaid(code), flash ? 'flash' : 'field', !!prefix && (!!named || !code.startsWith(prefix)))
  }
  for (const area of layers) {
    area.replaceChildren(...(nodes.get(area) ?? []))
    if (!area.isConnected || !nodes.has(area)) layers.delete(area)
  }
}
