import { arc, CONTACT, continues, HOLD_MS, INVERT, milestone, poses, score, STOP_MS, sweepIn, timing, variation } from '../lib/combo'
import { echo, overlap, waitsForUp, type EchoKey } from '../lib/echo'
import { hand } from '../lib/hand'
import { board, fitBoard, neighbours, place, type KeyPlace } from '../lib/keyboard'
import { IS_LINUX, IS_MAC, MODIFIER_KEYS } from '../lib/keys'

const keyboard = board(IS_MAC)
const fadeIn = [{ opacity: 0 }, { opacity: 1 }]
const fadeOut = [{ opacity: 1 }, { opacity: 0 }]
const px = (n: number) => Math.round(n) + 'px'

function node(parent: HTMLElement, name: string, text?: string) {
  const el = document.createElement('div')
  el.className = 'keycast-' + name
  if (text) el.textContent = text
  parent.append(el)
  return el
}

function screen() {
  const width = window.innerWidth
  const height = window.innerHeight
  const foot = height - Math.round(Math.min(100, height * 0.074)) - 28
  return { width, foot, room: Math.max(1, Math.floor(width * 0.6) - 16), ...fitBoard(keyboard, width, height) }
}

type View = ReturnType<typeof screen>
type Style = ReturnType<typeof variation>

function box(view: View, p: KeyPlace) {
  const { left, top, unit } = view
  const gap = Math.round(unit * 0.09)
  const x = Math.round(left + (p.x + p.w / 2) * unit)
  const y = Math.round(top + (p.y + p.h / 2) * unit)
  const w = Math.round(p.w * unit) - gap
  const h = Math.round(p.h * unit) - gap
  return { x, y, w, h }
}

function position(el: HTMLElement, { x, y, w, h }: ReturnType<typeof box>) {
  Object.assign(el.style, { left: px(x - w / 2), top: px(y - h / 2), width: px(w), height: px(h) })
}

// The rays start just outside the rectangle, including on the long sides of Space.
function burst(parent: HTMLElement, style: Style, w: number, h: number, size: number) {
  const rays = node(parent, 'burst')
  for (const { angle, length, width } of style.lines) {
    const rad = angle * Math.PI / 180
    const edge = Math.min(w / Math.abs(Math.cos(rad)), h / Math.abs(Math.sin(rad))) / 2
    const ray = node(rays, 'ray')
    ray.style.cssText = `width:${px(size * length)};height:${width}px;transform:rotate(${angle}deg) translateX(${px(edge + 11)})`
  }
  return rays
}

// Keep only this layer's animations. Asking the document for them on every hit
// would flush styles and would also stop the deck behind the number.
function createPlayer(root: HTMLElement) {
  const live = new Set<Animation>()
  let thaw: number | undefined
  const after: (() => void)[] = []

  // A press during a milestone is already playing from frame zero when it thaws.
  function reveal(el: HTMLElement) {
    if (thaw === undefined) return
    el.hidden = true
    after.push(() => { el.hidden = false })
  }

  function whenMoving(fn: () => void) {
    if (thaw === undefined) fn()
    else after.push(fn)
  }

  function play(el: HTMLElement, frames: Keyframe[], duration: number, done?: () => void) {
    const a = el.animate(frames, duration)
    live.add(a)
    if (thaw !== undefined) a.pause()
    void a.finished.then(() => {
      if (!live.delete(a) || !done) return
      whenMoving(done)
    }, () => live.delete(a))
    return a
  }

  function stop(resume: () => void) {
    root.classList.add('is-stopped')
    for (const a of live) if (a.playState !== 'finished') a.pause()
    thaw = window.setTimeout(() => {
      thaw = undefined
      root.classList.remove('is-stopped')
      for (const a of live) a.play()
      resume()
      for (const done of after.splice(0)) done()
    }, STOP_MS)
  }

  function clear() {
    window.clearTimeout(thaw)
    thaw = undefined
    after.length = 0
    for (const a of live) a.cancel()
    live.clear()
    root.classList.remove('is-stopped')
    root.replaceChildren()
  }
  return { play, stop, reveal, whenMoving, clear }
}

type Player = ReturnType<typeof createPlayer>
interface Entry { id: number; label: string; width: number }
interface Card extends Entry { el: HTMLElement }

function collection(root: HTMLElement, player: Player, view: View, still: boolean) {
  const base = node(root, 'hand')
  const row = node(base, 'row')
  const pile = node(row, 'pile')
  pile.hidden = true
  const counter = node(base, 'counter')
  const number = node(counter, 'combo')
  const cards: Card[] = []
  const incoming = new Set<Entry>()
  let count = 0
  let closed = false
  base.style.top = px(view.foot)

  function layout() {
    const { cards: places, pile: lip } = hand(cards.map((c) => c.width), view.room, count > cards.length)
    const first = places[0]
    if (!first) return
    pile.hidden = !lip
    pile.style.left = px(first.x - first.width / 2 - lip)
    for (const [i, { index, x, width }] of places.entries()) {
      const { el, label } = cards[index]
      const slope = x / Math.max(210, -first.x + first.width / 2)
      const next = places[i + 1]
      const cover = next ? Math.max(0, Math.round(x + width / 2 - next.x + next.width / 2)) : 0
      el.style.width = px(width)
      el.style.paddingRight = px(cover)
      el.style.fontSize = px(Math.max(12, Math.min(24, (width - cover - 10) / (label.length * 0.61))))
      el.style.transform = still ? `translateX(${x}px)` : `translate(${x}px, ${px(9 * slope ** 2)}) rotate(${slope * 5}deg)`
    }
    for (const card of cards.splice(0, first.index)) card.el.remove()
  }

  // The same dancing letters as Wobble. Keep their phases when a digit changes.
  function updateNumber(id: number) {
    const { show, size, heat } = score(count)
    if (!show) return
    number.style.setProperty('--heat', String(heat))
    number.style.fontSize = px(size)
    const text = '×' + count
    for (let i = 0; i < text.length; i++) {
      let ch = number.children[i] as HTMLElement | undefined
      if (!ch) {
        ch = node(number, 'digit wobble-ch')
        ch.style.setProperty('--i', String(i))
      }
      ch.textContent = text[i]
    }
    if (still) return
    player.play(number, [{ transform: 'scale(1.25) rotate(-4deg)' }, { transform: 'scale(0.95)' }, { transform: 'none' }], 154)
    if (milestone(count)) {
      const rays = burst(counter, variation(-id), size * text.length * 0.54, size, size * 1.5)
      player.stop(() => {
        player.play(rays, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.65)', opacity: 0 }], 185, () => rays.remove())
        player.play(counter, [
          { transform: 'scale(1.5) rotate(5deg)' }, { transform: 'scale(1.08, 0.76)' },
          { transform: 'scale(1.1)' }, { transform: 'none' },
        ], 215)
      })
    }
  }

  function land(entry: Entry) {
    incoming.delete(entry)
    if (closed) return
    const el = node(row, 'card mono', entry.label)
    const later = cards.findIndex((c) => c.id > entry.id)
    if (later !== -1) row.insertBefore(el, cards[later].el)
    cards.splice(later === -1 ? cards.length : later, 0, { ...entry, el })
    count++
    layout()
    if (still) player.play(el, fadeIn, 100)
    else {
      player.play(el, [
        { transform: 'scale(1.08, 0.76)' }, { transform: 'scale(0.96, 1.12)' }, { transform: 'none' },
      ].map((frame) => ({ ...frame, composite: 'add' as const })), 130)
      player.play(row, [4, -3, 2, 0].map((y) => ({ transform: `translateY(${y}px)`, easing: 'steps(1, end)' })), 95)
    }
    updateNumber(entry.id)
  }

  function target(entry: Entry) {
    incoming.add(entry)
    const all = [...cards, ...incoming].sort((a, b) => a.id - b.id)
    const { cards: places } = hand(all.map((e) => e.width), view.room, count > cards.length)
    return { x: view.width / 2 + (places.find((p) => all[p.index] === entry)?.x ?? places[0].x), y: view.foot }
  }

  function close() {
    if (closed) return
    closed = true
    const remove = () => base.remove()
    if (still) player.play(base, fadeOut, 150, remove)
    else if (count < 3) player.play(base, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(32px)', opacity: 0 }], 180, remove)
    else {
      pile.hidden = true
      for (const { el } of cards) {
        el.style.opacity = '0'
        player.play(el, [
          { transform: el.style.transform, opacity: 1 },
          { transform: 'translate(0, -76px) scale(0.12)', opacity: 0 },
        ], 150, () => el.remove())
      }
      player.play(counter, [
        { offset: 0, transform: 'none', opacity: 1 }, { offset: 0.4, transform: 'scale(0.88)', opacity: 1 },
        { offset: 0.6, transform: 'scale(1.46)', opacity: 1 }, { offset: 1, transform: 'scale(0.5)', opacity: 0 },
      ], 310, remove)
    }
  }

  function resize(next: View) {
    view = next
    base.style.top = px(view.foot)
    layout()
  }
  return { target, land, close, resize }
}

function ripple(root: HTMLElement, player: Player, view: View, code: string, time: ReturnType<typeof timing>) {
  const near = neighbours(keyboard, code)
  for (const [i, group] of [near.slice(0, 3), near.slice(3)].entries()) {
    if (!group.length) continue
    const wave = node(root, 'wave')
    for (const p of group) position(node(wave, 'outline'), box(view, p))
    const start = CONTACT + i * 32
    const duration = time.release + 92 + i * 42
    player.play(wave, [
      { opacity: 0 }, { opacity: 0, offset: start / duration },
      { opacity: i ? 0.23 : 0.36, offset: (start + 20) / duration }, { opacity: 0 },
    ], duration, () => wave.remove())
  }
}

function stamp(root: HTMLElement, player: Player, view: View, key: EchoKey, style: Style, time: ReturnType<typeof timing>, still: boolean, ready?: () => void) {
  const p = box(view, place(keyboard, key.code))
  const el = node(root, 'key mono')
  player.reveal(el)
  position(el, p)
  el.style.fontSize = px(Math.min(p.h * 0.68, (p.w - 9) / (0.61 * key.label.length)))
  node(el, 'cap', key.label)
  if (still) {
    const hit = player.play(el, fadeIn, 85, ready)
    return { ...key, el, p, style, hit }
  }

  const reverse = node(el, 'cap is-inverted', key.label)
  const rays = burst(el, style, p.w, p.h, view.unit)
  const { strike, release } = time
  const contact = CONTACT / strike
  const end = (CONTACT + INVERT) / strike
  player.play(reverse, [
    { opacity: 0 }, { opacity: 0, offset: contact }, { opacity: 1, offset: contact },
    { opacity: 1, offset: end }, { opacity: 0, offset: end }, { opacity: 0 },
  ], strike, () => reverse.remove())
  player.play(rays, [
    { opacity: 0 }, { opacity: 0, offset: contact }, { opacity: 1, offset: contact },
    { opacity: 1, offset: release / strike, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.2)' },
  ], strike, () => rays.remove())
  ripple(root, player, view, key.code, time)
  const space = Math.min(p.x, view.width - p.x, p.y)
  const scale = Math.min(1.7, 2 * space / (p.w + 0.2 * p.h))
  const hit = player.play(el, poses(time, style, scale), strike, ready)
  return { ...key, el, p, style, hit }
}

type Collection = ReturnType<typeof collection>
interface Hit {
  id: number
  at: number
  time: ReturnType<typeof timing>
  hand: Collection
  held: Set<string>
  caps: ReturnType<typeof stamp>[]
  ready: boolean
  timeout?: number
}

export function listen(root: HTMLElement) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const player = createPlayer(root)
  let view = screen()
  let current: Collection | undefined
  let last = -Infinity
  let seed = 0
  let end: number | undefined
  const right = new Set<string>()
  const pressed = new Set<Hit>()
  const flying = new Set<Hit>()

  function land(hit: Hit, entry: Entry) {
    if (!flying.delete(hit)) return
    for (const { el } of hit.caps) el.remove()
    hit.hand.land(entry)
    if (hit.hand !== current || [...pressed, ...flying].some((h) => h.hand === current)) return
    end = window.setTimeout(() => {
      current?.close()
      current = undefined
    }, sweepIn(performance.now() - last))
  }

  function fly(hit: Hit) {
    if (!pressed.delete(hit)) return
    window.clearTimeout(hit.timeout)
    flying.add(hit)
    const label = hit.caps.map((k) => k.label).join('+')
    const entry = { label, id: hit.id, width: Math.max(60, 26 + label.length * 14) }
    const target = hit.hand.target(entry)
    for (const [i, cap] of hit.caps.entries()) {
      const { el, p, style } = cap
      if (!hit.ready) {
        cap.hit.cancel()
        while (el.childElementCount > 1) el.lastElementChild?.remove()
      }
      const done = i === 0 ? () => land(hit, entry) : undefined
      if (motion.matches) player.play(el, fadeOut, 85, done)
      else {
        const margin = Math.max(0, Math.min(p.x - p.w / 2, view.width - p.x - p.w / 2, p.y - p.h / 2) - 8)
        const path = arc(target.x - p.x, target.y - p.y, style, margin)
        const frames = path.map(({ x, y, angle, scale }) => ({
          transform: `translate(${px(x)}, ${px(y)}) rotate(${angle}deg) scale(${scale})`,
        }))
        // Two arrivals can share the milestone frame. Keep the second at its
        // destination until it can be counted.
        el.style.transform = frames[frames.length - 1].transform
        player.play(el, frames, hit.time.flight, done)
      }
    }
  }

  function release(hit: Hit) {
    hit.held.clear()
    if (hit.ready) fly(hit)
  }

  function down(e: KeyboardEvent) {
    if (e.repeat) return
    if (MODIFIER_KEYS.has(e.key)) {
      if (e.code.endsWith('Right')) right.add(e.key)
      return
    }
    const typing = !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')
    const keys = echo(e, typing, right, IS_MAC, IS_LINUX)
    if (!keys.length) return
    const now = performance.now()
    const gap = now - last
    last = now
    window.clearTimeout(end)
    if (!continues(gap)) {
      current?.close()
      current = undefined
    }
    current ??= collection(root, player, view, motion.matches)

    // Distinct keys down together are one card. A second tap on the same
    // position takes it back immediately, even in the middle of its stop.
    let pair: Hit | undefined
    const time = timing(gap)
    for (const other of pressed) {
      const relation = overlap(now - other.at, other.held, other.caps, e.code)
      // A slow opening tap needn't take the long flight over a fast hand.
      if (!other.held.size) other.time.flight = Math.min(other.time.flight, time.flight)
      if (relation === 'together') pair = other
      else if (relation === 'again') player.whenMoving(() => fly(other))
    }
    const hit: Hit = pair ?? {
      id: seed + 1, at: now, time, hand: current, caps: [], held: new Set(), ready: false,
    }
    pressed.add(hit)
    if (waitsForUp(IS_MAC, e.metaKey)) hit.held.add(e.code)
    if (!pair && hit.held.size) hit.timeout = window.setTimeout(() => release(hit), HOLD_MS)
    const ready = () => {
      hit.ready = true
      if (!hit.held.size) fly(hit)
    }
    for (const key of keys) {
      if (hit.caps.some((c) => c.code === key.code)) continue
      hit.caps.push(stamp(root, player, view, key, variation(++seed), hit.time, motion.matches, hit.caps.length ? undefined : ready))
    }
  }

  function up(e: KeyboardEvent) {
    if (e.code.endsWith('Right')) right.delete(e.key)
    for (const hit of pressed) if (hit.held.delete(e.code) && !hit.held.size) release(hit)
  }

  function blur() {
    right.clear()
    for (const hit of pressed) release(hit)
  }

  function resize() {
    view = screen()
    current?.resize(view)
    for (const hit of pressed) for (const cap of hit.caps) {
      cap.p = box(view, place(keyboard, cap.code))
      position(cap.el, cap.p)
    }
  }

  function clear() {
    window.clearTimeout(end)
    for (const hit of pressed) window.clearTimeout(hit.timeout)
    right.clear()
    pressed.clear()
    flying.clear()
    current = undefined
    last = -Infinity
    player.clear()
  }

  window.addEventListener('keydown', down, true)
  window.addEventListener('keyup', up, true)
  window.addEventListener('blur', blur)
  window.addEventListener('resize', resize)
  motion.addEventListener('change', clear)
  return () => {
    window.removeEventListener('keydown', down, true)
    window.removeEventListener('keyup', up, true)
    window.removeEventListener('blur', blur)
    window.removeEventListener('resize', resize)
    motion.removeEventListener('change', clear)
    clear()
  }
}
