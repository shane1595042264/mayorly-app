import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { sfx } from '../renderer/src/lib/sfx'
import { onFeel, refusedSince, waitedSince, type Feel } from './feel'
import { anySheet } from './sheets'

// Every tap answers, Balatro's way. A press squashes what was pressed; the release springs it back
// past its size, wobbling, and throws a handful of chips from under the finger with a ring and a
// blip. Taps in a quick run are a combo: each blip a step higher, more chips, and from the third a
// count by the finger. The desk's own big moments (a start, a clear, a harvest) shake the screen by
// whole pixels and throw a bigger burst. A tap is answered once its click has run, so a tap the app
// refused (Add on a form missing its title) gets only the refusal's sound and buzz. What a tap throws
// goes with where it was: from a sheet, over that sheet and gone when it leaves; from a screen, under
// every sheet, gone when a sheet comes up over it or the screen changes, and the run of taps with it.
// Everything settles at scale 1, no turn and no offset;
// nothing that holds one of the founder's drawings turns at all, so no sprite is drawn tilted.
// Reduce Motion keeps the sound and the haptic and drops the movement.

// A row that opens something is a button; one that only says something (a log line, a setting beside
// its switch) stays still under the finger.
const PRESSABLE = 'button, [role=button], [role=switch], [role=tab], .task, .swatch'
const COMBO_MS = 650
const COLORS = ['#f0ae3c', '#ffffff', '#ff8a7a', '#ffd27a']

let combo = 0
let lastTap = 0
let pressed: HTMLElement | null = null
/** Where the press began: a finger that travelled was a swipe or a scroll, not a tap. */
let downX = 0
let downY = 0
const SWIPE_PX = 10
/** Counts the screens left: what a tap threw on one goes once another takes its place. */
let screenNo = 0

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function pressable(t: EventTarget | null): HTMLElement | null {
  const el = t instanceof Element ? (t.closest(PRESSABLE) as HTMLElement | null) : null
  if (!el || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return null
  return el
}

/**
 * Where a piece is drawn. From a sheet: inside that sheet's layer, over its panel, so a sheet opened
 * on top covers it. From a screen: under every sheet and the toast, so a sheet coming up covers it
 * as it rises. From the toast: over everything, as the toast is.
 */
type Host = HTMLElement | 'screen' | 'top'
const layers: Partial<Record<'screen' | 'top', HTMLDivElement>> = {}
function surface(at: Host): HTMLDivElement {
  if (at instanceof HTMLElement) {
    const had = at.querySelector<HTMLDivElement>(':scope > .juice-layer')
    if (had) return had
  } else {
    const had = layers[at]
    if (had?.isConnected) return had
  }
  const l = document.createElement('div')
  l.className = at instanceof HTMLElement ? 'juice-layer juice-in-sheet' : at === 'screen' ? 'juice-layer juice-screen' : 'juice-layer'
  l.setAttribute('aria-hidden', 'true')
  if (at instanceof HTMLElement) at.appendChild(l)
  else {
    document.body.appendChild(l)
    layers[at] = l
  }
  return l
}

/** Where a tap on this element throws: the sheet it is in, the toast, else the screen. */
function hostOf(el: HTMLElement): Host {
  return el.closest<HTMLElement>('.sheet-layer') ?? (el.closest('.toast') ? 'top' : 'screen')
}

/**
 * The screen changed (another tab, the timer after a start): the count goes at once, the chips
 * fade, and the next tap starts a new run.
 */
export function leftScreen() {
  screenNo++
  combo = 0
  lastTap = 0
}

/** The colour the pressed thing speaks in: its ledger's dot if it has one, else the accent. */
function tint(el: HTMLElement): string {
  const dot = el.querySelector<HTMLElement>('.ledger-dot, .dot, [data-color]')
  const c = dot ? getComputedStyle(dot).backgroundColor : ''
  return c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent' ? c : COLORS[0]
}

/** Chips flung from a point: small squares that fly out, arc down and fade. */
export function burst(x: number, y: number, n: number, color: string, power = 1, at: Host = 'screen'): HTMLElement[] {
  if (still()) return []
  const root = surface(at)
  const chips: HTMLElement[] = []
  for (let i = 0; i < n; i++) {
    const chip = document.createElement('i')
    chip.className = 'juice-chip'
    const size = Math.round(5 + Math.random() * 5 * power)
    chip.style.width = chip.style.height = `${size}px`
    chip.style.left = `${Math.round(x - size / 2)}px`
    chip.style.top = `${Math.round(y - size / 2)}px`
    chip.style.background = i % 3 === 0 ? color : COLORS[(i + 1) % COLORS.length]
    root.appendChild(chip)
    chips.push(chip)
    const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.6
    const dist = (36 + Math.random() * 46) * power
    const dx = Math.round(Math.cos(angle) * dist)
    const dy = Math.round(Math.sin(angle) * dist)
    const fall = Math.round(40 + Math.random() * 40 * power)
    const turn = Math.round((Math.random() - 0.5) * 540)
    chip
      .animate(
        [
          { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${turn / 2}deg) scale(1)`, opacity: 1, offset: 0.45 },
          { transform: `translate(${Math.round(dx * 1.25)}px, ${dy + fall}px) rotate(${turn}deg) scale(0.4)`, opacity: 0 },
        ],
        { duration: 520 + Math.random() * 260 * power, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
      )
      .finished.finally(() => chip.remove())
  }
  return chips
}

/** A ring that opens from the finger and fades: the tap landing. */
function ring(x: number, y: number, color: string, big = false, at: Host = 'screen'): HTMLElement | null {
  if (still()) return null
  const r = document.createElement('i')
  r.className = 'juice-ring'
  r.style.left = `${Math.round(x)}px`
  r.style.top = `${Math.round(y)}px`
  r.style.borderColor = color
  surface(at).appendChild(r)
  r.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.2)', opacity: 0.9 },
      { transform: `translate(-50%, -50%) scale(${big ? 3.2 : 1.4})`, opacity: 0 },
    ],
    { duration: big ? 620 : 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  ).finished.finally(() => r.remove())
  return r
}

/** The combo's count by the finger, as Balatro shows a mult: it pops, wobbles and floats off. */
function count(x: number, y: number, n: number): HTMLElement | null {
  if (still()) return null
  const c = document.createElement('b')
  c.className = 'juice-count'
  c.textContent = `x${n}`
  c.style.left = `${Math.round(x)}px`
  // It floats up from above the finger, and keeps clear of the toast and the tab bar: from a tap
  // on either it sits above the higher of the two, as it never stays over a sheet.
  const floor = ['.toast', '.tabbar'].reduce((low, sel) => Math.min(low, document.querySelector(sel)?.getBoundingClientRect().top ?? Infinity), Infinity)
  c.style.top = `${Math.round(Math.min(y - 28, floor - 34))}px`
  surface('screen').appendChild(c)
  c.animate(
    [
      { transform: 'translate(-50%, 0) scale(0.4) rotate(-12deg)', opacity: 0 },
      { transform: 'translate(-50%, -6px) scale(1.35) rotate(6deg)', opacity: 1, offset: 0.25 },
      { transform: 'translate(-50%, -14px) scale(1) rotate(-3deg)', opacity: 1, offset: 0.6 },
      { transform: 'translate(-50%, -30px) scale(0.9) rotate(0deg)', opacity: 0 },
    ],
    { duration: 720, easing: 'ease-out' },
  ).finished.finally(() => c.remove())
  return c
}

/**
 * What a tap threw goes with where the tap was: from a sheet, when that sheet starts to leave; from
 * a screen, when a sheet comes up over it, when what was tapped is gone (a row that opened a list),
 * or when another screen takes its place. It fades in a moment instead of floating on over what
 * took its place.
 */
function tie(pieces: (HTMLElement | null)[], from: HTMLElement | null, tapped: HTMLElement | null = null) {
  const mine = pieces.filter((x): x is HTMLElement => x !== null)
  if (!mine.length) return
  const screen = screenNo
  const gone = () => (from ? !from.isConnected || from.style.pointerEvents === 'none' : anySheet() || screen !== screenNo || (tapped !== null && !tapped.isConnected))
  // From a sheet, they ride with it as it moves (dragged, or sliding away), so nothing is left
  // hanging over the hours behind it.
  const sheet = from?.querySelector<HTMLElement>('.sheet') ?? null
  const top = sheet?.getBoundingClientRect().top ?? 0
  let moved = 0
  let fading = false
  const watch = () => {
    if (!mine.some((x) => x.isConnected)) return
    if (sheet?.isConnected) {
      const dy = Math.round(sheet.getBoundingClientRect().top - top)
      if (dy !== moved) {
        moved = dy
        for (const x of mine) x.style.translate = `0 ${dy}px`
      }
    }
    if (!fading && gone()) {
      fading = true
      for (const x of mine) {
        if (!x.isConnected) continue
        // The count is words, and would sit over the sheet's: it goes at once.
        if (x.classList.contains('juice-count')) {
          x.remove()
          continue
        }
        x.animate([{ opacity: getComputedStyle(x).opacity }, { opacity: 0 }], { duration: 140, fill: 'forwards' }).finished.then(() => x.remove(), () => {})
      }
    }
    requestAnimationFrame(watch)
  }
  requestAnimationFrame(watch)
}

/**
 * The whole screen jolts by whole pixels and settles: for the desk's big moments. What moves is
 * the screen and the tab bar inside the app's frame, which clips them, so the page itself never
 * grows past the window (a scrollbar showed for the length of the shake when the frame moved).
 */
export function shake(power = 1) {
  if (still()) return
  const parts = document.querySelectorAll<HTMLElement>('.app > .stage, .app > .tabbar')
  const p = (n: number) => `${Math.round(n * power)}px`
  const frames = [
    { translate: '0 0' },
    { translate: `${p(-5)} ${p(2)}` },
    { translate: `${p(4)} ${p(-3)}` },
    { translate: `${p(-3)} ${p(1)}` },
    { translate: `${p(2)} ${p(-1)}` },
    { translate: '0 0' },
  ]
  parts.forEach((el) => el.animate(frames, { duration: 340, easing: 'ease-out' }))
}

function down(e: PointerEvent) {
  const el = pressable(e.target)
  if (!el) return
  pressed = el
  downX = e.clientX
  downY = e.clientY
  el.classList.remove('juice-release')
  el.classList.toggle('juice-still', !!el.querySelector('.px, .pet-sprite, canvas'))
  if (!still()) el.classList.add('juice-press')
}

/**
 * A tap waiting for its click to run, so it is answered by what the click did. `armed`: the button
 * already asked for a second tap when this one pressed it (Tap again to delete).
 */
interface Pending { el: HTMLElement; x: number; y: number; at: number; armed: boolean; timer: ReturnType<typeof setTimeout> }
let pending: Pending | null = null
/** A press that makes no click (a row moved under the finger) is answered after this. */
const NO_CLICK_MS = 250

function up(e: PointerEvent) {
  const el = pressed
  pressed = null
  if (!el) return
  el.classList.remove('juice-press')
  if (!el.contains(e.target as Node) && pressable(e.target) !== el) return
  // A swipe that began on a button (a day of the calendar's strip, an item under the page) is the
  // swipe's to answer, not a tap's.
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > SWIPE_PX) return
  if (!still()) {
    // The press springs back at once, even on a second tap mid-animation.
    void el.offsetWidth
    el.classList.add('juice-release')
    el.addEventListener('animationend', () => el.classList.remove('juice-release'), { once: true })
  }
  if (pending) {
    clearTimeout(pending.timer)
    answer(pending)
  }
  const p: Pending = { el, x: e.clientX, y: e.clientY, at: performance.now(), armed: el.hasAttribute('data-armed'), timer: setTimeout(() => answer(p), NO_CLICK_MS) }
  pending = p
}

/** The tap's click: answered when every handler of it has run, so a refusal it made is known. */
function clicked(e: MouseEvent) {
  const p = pending
  if (!p || !(e.target instanceof Node) || !p.el.contains(e.target)) return
  clearTimeout(p.timer)
  p.timer = setTimeout(() => answer(p), 0)
}

function answer(p: Pending) {
  if (pending === p) pending = null
  // Refused: the refusal's sound and buzz were its answer, and a run of taps starts again.
  if (refusedSince(p.at)) {
    combo = 0
    return
  }
  // A first tap that only asks for a second (Delete became Tap again to delete), or one too soon
  // after it to be the second, has done nothing yet: a tick and a ring, no confetti, and the run of
  // taps neither grows nor starts again.
  if (waitedSince(p.at) || (!p.armed && p.el.isConnected && p.el.hasAttribute('data-armed'))) {
    sfx.chip(0)
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {})
    if (!still()) {
      const at = hostOf(p.el)
      tie([ring(p.x, p.y, tint(p.el), false, at)], at instanceof HTMLElement ? at : null, p.el)
    }
    return
  }
  combo = p.at - lastTap < COMBO_MS ? combo + 1 : 0
  lastTap = p.at
  sfx.chip(combo)
  void Haptics.impact({ style: combo >= 4 ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {})
  if (still()) return
  const color = tint(p.el)
  const at = hostOf(p.el)
  const from = at instanceof HTMLElement ? at : null
  tie([ring(p.x, p.y, color, false, at), ...burst(p.x, p.y, 6 + Math.min(combo, 8), color, 1 + Math.min(combo, 6) * 0.08, at)], from, p.el)
  // The count is for runs of taps on the screens; inside a sheet or on a toast it would sit over
  // the words being read, a tap that opens a sheet would leave it floating over the sheet, and one
  // that changes the screen would leave it over the next.
  if (combo >= 2 && at === 'screen') {
    const n = combo + 1
    const screen = screenNo
    setTimeout(() => { if (!anySheet() && screen === screenNo && p.el.isConnected) tie([count(p.x, p.y, n)], null, p.el) }, 90)
  }
}

function cancel() {
  pressed?.classList.remove('juice-press')
  pressed = null
}

/** Where the desk's big moments burst from: the clock, else the middle of the screen. */
function centre(): [number, number] {
  const clock = (document.querySelector('.clock .rolling') ?? document.querySelector('.clock'))?.getBoundingClientRect()
  if (clock && clock.width) return [clock.left + clock.width / 2, clock.top + clock.height / 2]
  return [innerWidth / 2, innerHeight / 3]
}

const BIG: Partial<Record<Feel, { shake: number; chips: number; power: number }>> = {
  start: { shake: 1, chips: 18, power: 1.5 },
  clear: { shake: 1.3, chips: 26, power: 1.9 },
  harvest: { shake: 1.6, chips: 34, power: 2.2 },
  tomato: { shake: 0.8, chips: 14, power: 1.3 },
  block: { shake: 0.6, chips: 10, power: 1.2 },
}

/** Start listening: every tap in the app, and the desk's own moments. */
export function startJuice() {
  document.addEventListener('pointerdown', down, { capture: true, passive: true })
  document.addEventListener('pointerup', up, { capture: true, passive: true })
  document.addEventListener('pointercancel', cancel, { capture: true, passive: true })
  document.addEventListener('click', clicked, { capture: true, passive: true })
  onFeel((f) => {
    const big = BIG[f]
    if (!big) return
    // After the screens have moved (a start takes you to the timer), so the burst comes from the clock.
    setTimeout(() => {
      shake(big.shake)
      const [x, y] = centre()
      ring(x, y, COLORS[0], true)
      burst(x, y, big.chips, COLORS[0], big.power)
    }, 60)
  })
}
