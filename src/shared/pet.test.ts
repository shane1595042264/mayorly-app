import { describe, expect, it } from 'vitest'
import { anchorInBox, BARS, CAPTION, captionBox, CHORE, choreBox, clampAnchor, cornerAnchor, drawerBox, homeAnchor, INSET, lineBox, linesUnder, LOG, nearPet, overlaps, panelBox, petBox, petFoot, petHeight, sideOf, STAT, TOMATO, type Point, type Rect } from './pet'

// The Mac pet window's geometry as overlay.ts computed it before it moved here, kept verbatim
// so the shared functions are held to it: the Mac must not move by a pixel.
const legacy = {
  PET: { width: 140 + 10 + 48, height: 48 + 24 },
  TASK_LINES: 2 * 12 * 1.15,
  INSET: { x: 12, y: 12 },
  DRAWER: { width: 340, height: 440 },
  CAPTION: { width: 360, height: 40 },
  TOMATO: 48,
  half: (scale: number) => (48 / 2) * scale,
  side(wa: Rect, a: Point) {
    return a.x < wa.x + wa.width / 2 ? 'left' : 'right'
  },
  defaultAnchor(wa: Rect, scale: number): Point {
    return { x: wa.x + wa.width - 64 - this.half(scale), y: wa.y + wa.height - 28 }
  },
  clampAnchor(a: Point, wa: Rect, scale: number): Point {
    const mx = this.INSET.x + this.half(scale)
    return {
      x: Math.min(Math.max(a.x, wa.x + mx), wa.x + wa.width - mx),
      y: Math.min(Math.max(a.y, wa.y + this.INSET.y + this.TOMATO * scale), wa.y + wa.height - this.INSET.y),
    }
  },
  fieldBounds(wa: Rect, a: Point, scale: number, text: number): Rect {
    const petHeight = this.PET.height + Math.ceil(this.TASK_LINES * (text - 1))
    const size = { width: Math.ceil(this.PET.width * scale) + this.INSET.x * 2, height: Math.ceil(petHeight * scale) + this.INSET.y * 2 }
    const x = this.side(wa, a) === 'right' ? a.x + this.half(scale) + this.INSET.x - size.width : a.x - this.half(scale) - this.INSET.x
    const y = a.y + this.INSET.y - size.height
    return {
      x: Math.round(Math.min(Math.max(x, wa.x), wa.x + wa.width - size.width)),
      y: Math.round(Math.min(Math.max(y, wa.y), wa.y + wa.height - size.height)),
      width: size.width,
      height: size.height,
    }
  },
  caption(wa: Rect, a: Point, scale: number): Rect {
    const side = this.side(wa, a)
    const box = 30
    const gap = 10
    const top = a.y - this.TOMATO * scale
    const x = side === 'left' ? a.x - this.half(scale) - 4 : a.x + this.half(scale) + 4 - this.CAPTION.width
    let y = top - gap - box - (this.CAPTION.height - box) / 2
    if (y < wa.y) y = a.y + gap - (this.CAPTION.height - box) / 2
    return {
      x: Math.round(Math.min(Math.max(x, wa.x), wa.x + wa.width - this.CAPTION.width)),
      y: Math.round(Math.min(Math.max(y, wa.y), wa.y + wa.height - this.CAPTION.height)),
      ...this.CAPTION,
    }
  },
  drawer(wa: Rect, a: Point, scale: number, text: number): Rect {
    const pet = this.fieldBounds(wa, a, scale, text)
    const gap = 4
    const below = pet.y + pet.height + gap + this.DRAWER.height <= wa.y + wa.height
    const x = this.side(wa, a) === 'right' ? pet.x + pet.width - this.DRAWER.width : pet.x
    const y = below ? pet.y + pet.height + gap : pet.y - gap - this.DRAWER.height
    return {
      x: Math.round(Math.min(Math.max(x, wa.x), wa.x + wa.width - this.DRAWER.width)),
      y: Math.round(Math.min(Math.max(y, wa.y), wa.y + wa.height - this.DRAWER.height)),
      width: this.DRAWER.width,
      height: this.DRAWER.height,
    }
  },
  moved(b: Rect, wa: Rect, a: Point, scale: number): Point {
    const side = this.side(wa, a)
    return {
      x: side === 'right' ? b.x + b.width - this.INSET.x - this.half(scale) : b.x + this.INSET.x + this.half(scale),
      y: b.y + b.height - this.INSET.y,
    }
  },
}

const areas: Rect[] = [
  { x: 0, y: 25, width: 1440, height: 875 },
  { x: -1920, y: 0, width: 1920, height: 1040 },
  { x: 0, y: 0, width: 3840, height: 2110 },
]
const scales = [0.7, 1, 1.35, 1.6]
const texts = [0.8, 1, 1.25, 1.6]

function* cases() {
  for (const wa of areas) {
    for (const scale of scales) {
      for (const text of texts) {
        // Corners, edges, the middle, and points off the area that the clamp must pull back.
        for (const fx of [-0.1, 0, 0.02, 0.3, 0.5, 0.51, 0.9, 0.99, 1, 1.1]) {
          for (const fy of [-0.1, 0, 0.03, 0.5, 0.97, 1, 1.1]) {
            yield { wa, scale, text, a: { x: wa.x + wa.width * fx, y: wa.y + wa.height * fy } }
          }
        }
      }
    }
  }
}

describe('pet geometry matches the Mac pet window', () => {
  it('home, clamp, side, box, caption, drawer and the settled anchor', () => {
    let n = 0
    for (const { wa, scale, text, a } of cases()) {
      expect(homeAnchor(wa, scale)).toEqual(legacy.defaultAnchor(wa, scale))
      expect(clampAnchor(a, wa, scale)).toEqual(legacy.clampAnchor(a, wa, scale))
      const c = clampAnchor(a, wa, scale)
      const side = sideOf(wa, c)
      expect(side).toBe(legacy.side(wa, c))
      const box = petBox(c, wa, scale, text)
      expect(box).toEqual(legacy.fieldBounds(wa, c, scale, text))
      const { below: _below, ...cap } = captionBox(c, wa, side, scale)
      expect(cap).toEqual(legacy.caption(wa, c, scale))
      expect(drawerBox(box, wa, side)).toEqual(legacy.drawer(wa, c, scale, text))
      expect(anchorInBox(box, side, scale)).toEqual(legacy.moved(box, wa, c, scale))
      n++
    }
    expect(n).toBeGreaterThan(3000)
  })

  it('puts a first-run pet on the left when asked', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    const a = homeAnchor(wa, 1, 'left')
    expect(sideOf(wa, a)).toBe('left')
    expect(a).toEqual({ x: 64 + 24, y: 1040 - 28 })
  })

  it('flips the caption below the tomato when the top of the area is in the way', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    expect(captionBox({ x: 1800, y: 1000 }, wa, 'right', 1).below).toBe(false)
    expect(captionBox({ x: 1800, y: 60 }, wa, 'right', 1).below).toBe(true)
  })

  it('has room for the stats over the tomato only while there are some, and the tomato stays where it is', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    for (let scale = 0.7; scale <= 1.6; scale += 0.05) {
      for (const text of [0.8, 1, 1.3, 1.6]) {
        for (const a of [{ x: 1700, y: 900 }, { x: 200, y: 1012 }]) {
          const side = sideOf(wa, a)
          const plain = petBox(a, wa, scale, text)
          const box = petBox(a, wa, scale, text, { over: true })
          expect([box.x, box.width, box.y + box.height], `${scale} ${text}`).toEqual([plain.x, plain.width, plain.y + plain.height])
          expect(anchorInBox(box, side, scale, { over: true })).toEqual(anchorInBox(plain, side, scale))
          // The row is in it whole, under the inset that is there on every side.
          const top = a.y - (TOMATO + STAT.over + STAT.size) * scale
          expect(box.y + INSET.y, `${scale} ${text}`).toBeLessThanOrEqual(top)
        }
      }
    }
    // Clear of the drawings, which reach 12 past the tomato, and of a hop of the plain one.
    expect(STAT.over).toBeGreaterThan(15)
    // Bigger task lines have their room as ever.
    expect(petHeight(1.6, true)).toBeGreaterThanOrEqual(petHeight(1.6))
  })

  it('has room for the AI plans under it only while there are some, and the tomato stays where it is, but at the very foot of the screen', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    const under = { under: 4 }
    for (let scale = 0.7; scale <= 1.6; scale += 0.05) {
      const foot = petFoot(scale, under)
      for (const over of [false, true]) {
        const a = { x: 1700, y: 900 }
        const plain = petBox(a, wa, scale, 1, { over })
        const box = petBox(a, wa, scale, 1, { over, under: 4 })
        expect(box, `${scale}`).toEqual({ ...plain, height: plain.height + foot })
        expect(anchorInBox(box, 'right', scale, { over, under: 4 })).toEqual(anchorInBox(plain, 'right', scale, { over }))
      }
      // In the corner it comes up by what the bars need, and they are whole.
      const low = petBox(clampAnchor({ x: 1900, y: 1040 }, wa, scale), wa, scale, 1, under)
      expect(low.y + low.height).toBe(wa.height)
      expect(anchorInBox(low, 'right', scale, under).y).toBe(wa.height - INSET.y - foot)
      // A line under the tomato goes under them, and one over it is where it was.
      const a = { x: 1500, y: 600 }
      const line = lineBox(a, wa, 'right', scale, 1, null, false, under)!
      expect([line.below, line.y + 5 > a.y + foot], `${scale}`).toEqual([true, true])
      expect(captionBox(a, wa, 'right', scale, 'above', 1, under)).toEqual(captionBox(a, wa, 'right', scale, 'above', 1))
    }
    // What the AI key has cost stands beside them and takes no line of its own, but where there is no bar.
    expect([linesUnder(0, false), linesUnder(4, false), linesUnder(4, true), linesUnder(1, true), linesUnder(0, true)]).toEqual([0, 4, 4, 1, 1])
    // Clear of what the founder drew it with.
    expect(BARS.gap).toBeGreaterThan(3)
  })

  it('keeps a hover caption over the stats and a notice off them and the tomato, at every scale', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    for (let scale = 0.7; scale <= 1.6; scale += 0.05) {
      const a = { x: 1700, y: 900 }
      const top = a.y - (TOMATO + STAT.over + STAT.size) * scale
      // The caption's line is 30 px in the middle of its box.
      const cap = captionBox(a, wa, 'right', scale, 'above', 1, { over: true })
      expect([cap.below, cap.y + 35 <= top], `${scale}`).toEqual([false, true])
      const mid = { x: 1500, y: 600 }
      const line = lineBox(mid, wa, 'right', scale, 1, null, false, { over: true })!
      expect([line.below, line.y + 5 > mid.y], `${scale}`).toEqual([true, true])
      // With no room under it, over the whole pet, the stats with it.
      const low = { x: 1500, y: 1028 }
      const over = lineBox(low, wa, 'right', scale, 1, null, false, { over: true })!
      expect([over.below, over.y + 35 <= low.y - (TOMATO + STAT.over + STAT.size) * scale], `${scale}`).toEqual([false, true])
      // Beside an open panel that leaves it no place it is left out, but for one that has to be read.
      const all = { x: 0, y: 0, width: wa.width, height: wa.height }
      expect(lineBox(mid, wa, 'right', scale, 1, all, false, { over: true }), `${scale}`).toBeNull()
      expect(lineBox(mid, wa, 'right', scale, 1, all, false, { over: true }, true), `${scale}`).toEqual(captionBox(mid, wa, 'right', scale, 'over', 1, { over: true }))
    }
  })

  it('knows when the pointer is on or close to the pet, and not across the screen', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    const a = { x: 1800, y: 1000 }
    const box = petBox(a, wa, 1, 1)
    expect(nearPet({ x: box.x + 5, y: box.y + 5 }, a, wa, 1, 1, 24)).toBe(true)
    expect(nearPet({ x: box.x - 20, y: box.y + 5 }, a, wa, 1, 1, 24)).toBe(true)
    expect(nearPet({ x: box.x - 30, y: box.y + 5 }, a, wa, 1, 1, 24)).toBe(false)
    // The stats over it are part of it, while there are some.
    const eye = { x: a.x, y: a.y - TOMATO - STAT.over - STAT.size + 2 }
    expect([nearPet(eye, a, wa, 1, 1, 0), nearPet(eye, a, wa, 1, 1, 0, { over: true })]).toEqual([false, true])
    expect(nearPet({ x: 200, y: 200 }, a, wa, 1, 1, 24)).toBe(false)
  })

  it('puts the schedule line under the tomato when the bottom of the area allows, over it otherwise', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    expect(captionBox({ x: 1800, y: 500 }, wa, 'right', 1, 'below').below).toBe(true)
    const over = captionBox({ x: 1800, y: 1030 }, wa, 'right', 1, 'below')
    expect(over.below).toBe(false)
    // Over the whole pet, task lines and all: its visible box ends above the pet's top.
    const pet = petBox({ x: 1800, y: 1030 }, wa, 1, 1)
    expect(over.y + (over.height + 30) / 2).toBeLessThanOrEqual(pet.y)
  })

  it('keeps the switch log whole on the screen the pet is on, and off the pet, wherever the pet is', () => {
    let n = 0
    const where = new Set<string>()
    for (const { wa, scale, text, a } of cases()) {
      const c = clampAnchor(a, wa, scale)
      const pet = petBox(c, wa, scale, text)
      const box = panelBox(pet, wa, sideOf(wa, c), LOG)
      where.add(box.where)
      expect(box.x).toBeGreaterThanOrEqual(wa.x)
      expect(box.y).toBeGreaterThanOrEqual(wa.y)
      expect(box.x + box.width).toBeLessThanOrEqual(wa.x + wa.width)
      expect(box.y + box.height).toBeLessThanOrEqual(wa.y + wa.height)
      expect(box.height).toBeGreaterThanOrEqual(Math.min(LOG.min, wa.height))
      if (wa.height >= 2 * LOG.min + pet.height) expect(overlaps(box, pet)).toBe(false)
      n++
    }
    expect(n).toBeGreaterThan(3000)
    expect([...where].sort()).toEqual(['above', 'below'])
  })

  it('puts the switch log under the pet, over it, then beside it on a short screen, then shorter', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    const low = petBox({ x: 1800, y: 1012 }, wa, 1, 1)
    expect(panelBox(low, wa, 'right', LOG)).toMatchObject({ where: 'above', height: LOG.height })
    const high = petBox({ x: 1800, y: 120 }, wa, 1, 1)
    expect(panelBox(high, wa, 'right', LOG)).toMatchObject({ where: 'below', height: LOG.height })
    const short = { x: 0, y: 0, width: 1920, height: 420 }
    const mid = petBox({ x: 1800, y: 260 }, short, 1, 1)
    const beside = panelBox(mid, short, 'right', LOG)
    expect(beside.where).toBe('beside')
    expect(beside.x + beside.width).toBeLessThanOrEqual(mid.x)
    const narrow = { x: 0, y: 0, width: 560, height: 420 }
    const squeezed = panelBox(petBox({ x: 500, y: 260 }, narrow, 1, 1), narrow, 'right', LOG)
    expect(squeezed.height).toBeLessThan(LOG.height)
    expect(squeezed.height).toBeGreaterThanOrEqual(LOG.min)
    expect(squeezed.y + squeezed.height).toBeLessThanOrEqual(420)
  })

  it('keeps the chore card and any line about the desk whole on the screen, off the pet and off each other, wherever the pet is', () => {
    const inside = (r: Rect, a: Rect) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height
    let lines = 0
    let places = 0
    for (const area of [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 0, y: 25, width: 1440, height: 875 }, { x: -1080, y: -400, width: 1080, height: 1880 }])
      for (const text of [0.8, 1, 1.6])
        for (const scale of [1, 1.5])
          for (const corner of [1, 2, 3, 4] as const) {
            const a = clampAnchor(cornerAnchor(area, corner, scale), area, scale)
            const side = sideOf(area, a)
            const pet = petBox(a, area, scale, text)
            for (const choices of [0, 1, 3, 5, 40]) {
              const card = choreBox(pet, area, side, choices, text)
              const at = JSON.stringify({ area, text, scale, corner, choices })
              expect(inside(card, area), at).toBe(true)
              expect(overlaps(card, pet), at).toBe(false)
              places++
              const line = lineBox(a, area, side, scale, text, card, true)
              if (!line) continue
              lines++
              expect(overlaps(line, card), at).toBe(false)
              expect(inside(line, area), at).toBe(true)
            }
          }
    // A line has a place beside the card everywhere but in a tight corner.
    expect(lines / places).toBeGreaterThan(0.9)
  })

  it('makes the chore card as tall as the list to pick from, five at most, and as big as the pet\'s text', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 }
    const a = cornerAnchor(area, 4, 1)
    const box = (n: number, text = 1) => choreBox(petBox(a, area, 1, text), area, 'right', n, text)
    expect(box(0)).toMatchObject({ width: CHORE.width, height: CHORE.height, where: 'above' })
    expect(box(3).height).toBe(CHORE.head + 3 * CHORE.row + 12)
    expect(box(9).height).toBe(box(5).height)
    expect(box(0, 1.6)).toMatchObject({ width: Math.ceil(CHORE.width * 1.6), height: Math.ceil(CHORE.height * 1.6) })
  })

  it('puts a line on top of a card that stands on the pet, and nowhere beside any other panel that is in the way', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 }
    const a = cornerAnchor(area, 4, 1)
    const pet = petBox(a, area, 1, 1)
    const card = choreBox(pet, area, 'right', 0)
    const line = lineBox(a, area, 'right', 1, 1, card, true)!
    expect(line.below || line.y + CAPTION.height <= card.y).toBe(true)
    expect(overlaps(line, card)).toBe(false)
    const none = lineBox(a, area, 'right', 1, 1, null)
    expect(none).not.toBeNull()
  })

  it('puts a notice over the whole pet first when asked, under the tomato only when the top is in the way', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 }
    const over = captionBox({ x: 1800, y: 600 }, wa, 'right', 1, 'over')
    expect(over.below).toBe(false)
    expect(over.y + (over.height + 30) / 2).toBeLessThanOrEqual(petBox({ x: 1800, y: 600 }, wa, 1, 1).y)
    expect(captionBox({ x: 1800, y: 70 }, wa, 'right', 1, 'over').below).toBe(true)
  })
})
