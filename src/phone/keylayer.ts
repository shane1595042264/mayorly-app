import { choresOf, onDeskId } from '@core/index'
import { countAhead, countOn, countSoFar, digitOf, dropCount, hold, holding, rowAfter, stepsFrom, takeAhead, type Dir } from '../renderer/src/lib/count'
import { addDays } from './calendar'
import { finish, later, remove } from './choreacts'
import { put } from './focus'
import { box, draw, inFront, inView, isMany, mainOf, onSheet, press, reveal, rowOf, rowsIn, search, type Mark } from './keymarks'
import { marking } from './marks'
import { pageBack } from './pages'
import { topLayer } from './sheets'
import { current, currentEngine } from './store'
import { clearTask, deleteTask, putOff } from './taskacts'
import { keyboard, keysOn, onKeys, type WebKey } from './webkeys'
import './keylayer.css'

const places = ['desk', 'ledgers', 'calendar', 'couch'] as const
const directions: Record<string, Dir> = { j: 'down', ArrowDown: 'down', k: 'up', ArrowUp: 'up', h: 'left', ArrowLeft: 'left', l: 'right', ArrowRight: 'right' }
const shortcuts: Record<string, WebKey> = { KeyN: 'new', Slash: 'find', Comma: 'settings', Space: 'go' }
const taskActs: Record<string, (id: string) => void> = { c: clearTask, z: putOff, x: deleteTask }
const choreActs = { c: finish, z: later, x: remove }

/** What c, z and x do to the row one is on, as the circle and the swipes there do; null where they do nothing. */
function doing(row: HTMLElement, k: string): (() => void) | null {
  const { task, chore } = row.closest<HTMLElement>('[data-task], [data-chore]')?.dataset ?? {}
  const s = current()
  if (chore) {
    const c = choresOf(s).find((x) => x.id === chore)
    const does = choreActs[k as keyof typeof choreActs]
    return c && does ? () => does(c) : null
  }
  if (!task || !taskActs[k]) return null
  const couch = s.leisure.some((x) => x.id === task && x.archivedAt === null)
  // What is on the desk is not taken off the couch list under it, and a couch item has no tomorrow.
  if (couch ? k === 'z' || (k === 'x' && s.desk.status !== 'idle' && onDeskId(s) === task) : !s.entries.some((x) => x.id === task && x.doneAt === null)) return null
  return () => taskActs[k](task)
}
const at = (selector: string, root: ParentNode = document) => root.querySelector<HTMLElement>(selector)
const dialog = () => {
  const layer = topLayer()
  return at('.eyes') ?? (layer?.matches('[role=dialog]') ? layer : layer && at('[role=dialog]', layer))
}

/** Typed so far, or the whole of it. Enter is a mark of its own, and no E begins it. */
const begins = (code: string, typed: string) => code === typed || (code.length === 2 && code.startsWith(typed))
/** With no row picked a step begins at what is on the screen, not at the top of a list that is scrolled far down. */
const before = (rows: HTMLElement[]) => Math.max(rows.findIndex(inView), 0) - 1

/** The current screen and page are explicit. Motion keeps the one behind them around as it leaves. */
function rightPage() {
  const stage = at('.stage[data-place]')
  const screen = stage && at('.screen[data-place="' + stage.dataset.place + '"]', stage)
  const push = screen && at('.push', screen)
  const cal = screen && at('.cal', screen)
  if (push) return at('[data-page="' + CSS.escape(push.dataset.current!) + '"]', push)
  if (cal) return at('[data-day="' + cal.dataset.current + '"]', cal)
  return screen
}

export function listen(command: (k: WebKey) => void) {
  let left = false
  let side = rightPage()
  let root: HTMLElement | null = null
  let selected: HTMLElement | null = null
  let index = -1
  let last: HTMLElement[] = []
  let steering = false
  let moved = 0
  let heard = 0
  let turned = -Infinity
  let frame = 0
  let prefix = ''
  let flash: Mark[] | null = null
  let fields: Mark[] = []
  const enabled = () => keyboard() && keysOn()
  const forget = () => { hold(null); dropCount(); prefix = ''; flash = null }
  function select(el: HTMLElement | null) {
    if (selected === el) return
    selected?.removeAttribute('data-key-row')
    selected = el
    if (el) el.dataset.keyRow = ''
    else index = -1
  }
  function front() {
    const right = rightPage()
    if (right !== side) { side = right; left = false }
    const next = dialog() ?? (left && at('.stage-desk .screen') || right)
    if (root !== next) {
      // A turn replaces the day's rows but keeps the calendar that is counting days.
      const calendar = next?.closest('.cal')
      if (!calendar || holding()?.of !== calendar) forget()
      root = next
      select(null)
      last = []
      fields = []
    }
    return root
  }
  function go(el: HTMLElement) {
    steering = true
    select(el)
    const main = mainOf(el)
    const target = main && !main.matches(box) ? main : el
    put(target)
    reveal(el)
    soon()
  }
  // A growing box, a wrapped label or a newly loaded picture can move the fields below it.
  const sizes = new ResizeObserver(() => soon())
  let measured = new Set<Element>()
  function measure(page: HTMLElement | null) {
    const next = new Set(page?.querySelectorAll('.sheet-body > :not(.key-marks), .sheet-head') ?? [])
    for (const el of measured) if (!next.has(el)) sizes.unobserve(el)
    for (const el of next) if (!measured.has(el)) sizes.observe(el)
    measured = next
  }
  function paint() {
    frame = 0
    const page = front()
    const s = current().settings
    const numbers = new Map<HTMLElement, number>()
    if (!enabled() || !page) {
      forget()
      select(null)
      fields = []
    } else {
      const focus = document.activeElement
      const typing = !!focus?.matches(box)
      document.documentElement.toggleAttribute('data-key-writing', typing)
      const show = s.tips.rows === 'always' || (s.tips.rows === 'keys' && steering)
      if (!flash && (show || selected)) {
        const rows = rowsIn(page)
        const here = focus instanceof HTMLElement && page.contains(focus) ? rowOf(focus) : null
        if (here && !typing && rows.includes(here)) select(here)
        if (selected && !rows.includes(selected)) {
          // The one after it takes over from a row that went. Another list altogether, as the chores for the ledgers, is begun anew.
          if (index >= 0 && !typing && rows.some((r) => last.includes(r))) go(rows[Math.min(index, rows.length - 1)])
          else select(null)
        }
        last = rows
        index = selected ? rows.indexOf(selected) : -1
        if (show) {
          const held = holding()
          const from = held && held.of === page ? held.from : selected ? index : before(rows)
          // What is only to be read goes by with the others, but there is nothing to go to it for.
          for (const [i, n] of stepsFrom(from, rows.length, (x, d, by) => rowAfter(x, d, by, rows.length), false)) if (mainOf(rows[i])) numbers.set(rows[i], n)
        }
      }
      if (!flash) fields = s.tips.letters && page.matches('[role=dialog]') ? onSheet(page) : []
    }
    measure(fields.length || numbers.size ? page : null)
    draw(flash ?? fields, prefix, !!flash, numbers, countSoFar())
  }
  function soon() { frame ||= requestAnimationFrame(paint) }
  function cancel() {
    if (!flash && !prefix) return
    flash = null
    prefix = ''
    soon()
  }
  function pointer() {
    cancel()
    if (!steering) return
    steering = false
    forget()
    select(null)
    soon()
  }
  function focus(e: FocusEvent) {
    if (e.target instanceof HTMLElement) {
      if (e.target.matches(box)) { forget(); select(null) }
      else {
        if (!dialog() && e.target.closest('.screen')) left = !!e.target.closest('.stage-desk')
        const here = rowOf(e.target)
        if (!here || !front()?.contains(here)) select(null)
        else if (steering) select(here)
      }
    }
    soon()
  }
  function switchTo(desk: boolean) {
    left = desk
    const page = front()
    if (!page) return
    const first = rowsIn(page)[0]
    if (first) go(first)
    else put(at('h1, button', page) ?? page)
    soon()
  }
  function step(page: HTMLElement, from: number, dir: Dir, by: number, list?: HTMLElement[]) {
    if (dir === 'left' || dir === 'right') {
      const cal = page.closest('.cal')
      if (cal) cal.dispatchEvent(new CustomEvent('turn-day', { detail: addDays(from, dir === 'left' ? -by : by, current().settings.calendar.tz) }))
      else switchTo(dir === 'left')
    } else {
      const rows = list ?? rowsIn(page)
      const to = rowAfter(from, dir, by, rows.length)
      if (rows[to]) go(rows[to])
      else select(null)
    }
  }

  function key(e: KeyboardEvent) {
    if (e.type === 'keyup') {
      if (holding()?.code === e.code) { hold(null); soon() }
      return
    }
    const page = front()
    if (!page || !enabled()) return
    const sheet = page.matches('[role=dialog]')
    const target = e.target instanceof HTMLElement ? e.target : null
    const k = e.key
    const take = () => { e.preventDefault(); e.stopPropagation(); soon() }
    moved = 0
    if (target?.matches(box)) {
      if (k === 'Escape' && !page.matches('.picker-sheet, .capture-sheet') && !(target.hasAttribute('data-esc-clears') && (target as HTMLInputElement).value)) {
        take()
        put(at('h2, h1', page) ?? page)
      } else if (k === 'ArrowDown' && target.matches(search)) {
        const first = rowsIn(page)[0]
        if (first) { take(); go(first) }
      }
      return
    }
    if (k === 'Shift') return
    if (k === 'Escape') {
      if (flash || prefix || dropCount()) { take(); forget() }
      else if (!sheet && !marking() && page.matches('.push-page') && pageBack()) take()
      return
    }
    if (e.repeat && !directions[k]) return
    // A sheet's main button is Enter for as long as no row and no button has it.
    const main = k === 'Enter' && sheet && !selected && !target?.closest('button, a, summary, [role=button]')
    if (flash || prefix || main || (sheet && current().settings.tips.letters && k.length === 1)) {
      // A sheet may just have opened, before its first paint.
      const marks = flash ?? (fields.length ? fields : onSheet(page))
      const typed = prefix + k
      const matches = marks.filter((m) => begins(m.code, typed) && m.el.isConnected)
      if (matches.length) {
        take()
        const match = matches.find((m) => m.code === typed)
        if (!match) { prefix = typed; return }
        forget()
        const row = rowOf(match.el)
        if (row && !match.el.matches(box) && mainOf(row) === match.el) go(row)
        if (isMany(match.el)) {
          // Brought into view for its letters, so this scroll is none that takes them away.
          reveal(match.el)
          turned = performance.now()
          flash = inFront(match.el)
        } else press(match.el)
        return
      }
      if (flash || prefix) { take(); cancel(); return }
    }
    if (k === 'f') {
      take()
      forget()
      flash = inFront(sheet ? page : at('.app')!)
      return
    }
    if (k === '?') { take(); command('keys'); return }
    if (k === '/' && sheet) {
      const input = at(search, page)
      if (input) { take(); press(input) }
      return
    }

    const digit = digitOf(e)
    const held = holding()
    if (digit !== null && held) {
      if (performance.now() - heard >= 4000) hold(null)
      else {
        take()
        heard = performance.now()
        step(page, held.from, held.dir, countOn(digit))
        return
      }
    }
    if (digit !== null && !e.shiftKey && /^\d$/.test(k) && current().settings.tips.digits === 'rows') {
      take()
      hold(null)
      steering = true
      countAhead(digit)
      return
    }
    const dir = directions[k]
    if (dir === 'up' || dir === 'down' || (dir && !sheet && (page.dataset.day || at('.stage-desk')))) {
      take()
      if (e.repeat && held?.typed) return
      heard = performance.now()
      const across = dir === 'left' || dir === 'right'
      const rows = across ? [] : rowsIn(page)
      const here = selected ?? (target && rowOf(target))
      const from = across ? Number(page.dataset.day ?? 0) : here && rows.includes(here) ? rows.indexOf(here) : before(rows) + (dir === 'up' ? 1 : 0)
      const input = k === 'ArrowUp' && from === 0 && at(search, page)
      if (input) { input.focus(); return }
      const by = takeAhead() || 1
      if (!e.repeat || held?.code !== e.code) hold({ code: e.code, from, dir, typed: '', of: across ? page.closest('.cal') : page })
      step(page, from, dir, by, rows)
      return
    }
    if (k === 'g' || k === 'G') {
      take()
      const rows = rowsIn(page)
      if (rows.length) go(rows[k === 'g' ? 0 : rows.length - 1])
      return
    }
    // A row with a box in it has the focus itself: Enter goes into the box, Space ticks what there is to tick.
    if ((k === 'Enter' || k === ' ') && selected && target === selected && !selected.matches('button, a')) {
      const to = k === ' ' ? at('.chore-tick, [role=switch], [role=checkbox]', selected) : mainOf(selected)
      if (to) { take(); press(to) }
      return
    }
    if (selected && 'czx'.includes(k)) {
      take()
      const rows = rowsIn(page)
      const i = rows.indexOf(selected)
      const does = i < 0 ? null : doing(selected, k)
      if (!does) return
      const stays = k === 'z' && !!selected.closest('[data-task]')
      does()
      const next = rows[i + 1] ?? rows[i - 1]
      if (!stays && next) go(next)
      return
    }
    if (sheet) return
    if (k === 'u') { take(); at('.toast button')?.click(); return }
    if (k === 'q' || k === 'e' || (!e.shiftKey && digit && /^[1-4]$/.test(digit))) {
      take()
      const here = places.findIndex((p) => p === (left ? 'desk' : at('.stage[data-place]')?.dataset.place))
      const place = places[digit ? Number(digit) - 1 : (here + (k === 'q' ? 3 : 1)) % 4]
      if (at('.stage-desk') && (place === 'desk' || (left && place === at('.stage[data-place]')?.dataset.place))) switchTo(place === 'desk')
      else { left = false; command(place) }
      return
    }
    if (e.shiftKey) return
    if (k === ' ' && target?.closest('button, a, summary, [role=button]')?.matches(':focus-visible')) return
    const action = shortcuts[e.code]
    if (action) { take(); command(action) }
  }

  const changed = new MutationObserver((mutations) => {
    if (mutations.some((m) => m.target instanceof Element && !m.target.closest('.key-marks') &&
      (m.type !== 'childList' || [...m.addedNodes, ...m.removedNodes].some((n) => n instanceof Element && !n.matches('.key-marks'))))) soon()
  })
  changed.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled', 'hidden', 'inert', 'data-field', 'data-task', 'data-current', 'aria-disabled'] })
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  window.addEventListener('pointermove', (e) => {
    moved += Math.abs(e.movementX) + Math.abs(e.movementY)
    if (moved >= 20 && steering) pointer()
  }, options)
  window.addEventListener('pointerdown', pointer, options)
  window.addEventListener('wheel', pointer, { ...options, passive: true })
  window.addEventListener('click', cancel, options)
  window.addEventListener('scroll', () => { if (performance.now() - turned > 200) cancel() }, options)
  window.addEventListener('resize', () => { cancel(); soon() }, options)
  window.addEventListener('blur', () => { forget(); soon() }, { signal: controller.signal })
  document.addEventListener('focusin', focus, options)
  document.addEventListener('focusout', soon, options)
  document.addEventListener('animationend', soon, options)
  const off = onKeys(soon)
  let settings = current().settings
  const unwatch = currentEngine().on(() => {
    const next = current().settings
    if (next.tips !== settings.tips || next.keymap !== settings.keymap) soon()
    settings = next
  })
  soon()
  return { key, stop() {
    controller.abort()
    changed.disconnect()
    sizes.disconnect()
    off()
    unwatch()
    cancelAnimationFrame(frame)
    select(null)
    forget()
    draw([], '', false, new Map(), '')
    document.documentElement.removeAttribute('data-key-writing')
  } }
}
