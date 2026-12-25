import { describe, expect, it } from 'vitest'
import { IMPACT_STYLES, STRIKES } from '../../../shared/impact'
import { ANIME, ANIME_HIT, ANIME_LENGTH, type AnimeStyle } from './anime'
import { HIT, rgbOf, type Geo } from './impactDraw'
import { current, currentBox, lightning, LIGHTNING_MS, strikeOf } from './lightning'

// The big impacts (MAYOR-110) against a canvas that only writes down what it is told.

const STYLES = Object.keys(ANIME) as AnimeStyle[]

function canvas() {
  const calls: string[] = []
  const bad: string[] = []
  const gradient = { addColorStop: (at: number, c: string) => void (Number.isFinite(at) && !/NaN/.test(c) ? 0 : bad.push(`stop ${at} ${c}`)) }
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (o, k: string) => k in o ? o[k] : (...a: number[]) => {
      if (a.some((x) => typeof x === 'number' && !Number.isFinite(x))) bad.push(`${k}(${a})`)
      // A canvas throws at these, and the effect would stand still on the screen.
      if (k === 'arc' && a[2] < 0) bad.push(`arc of ${a[2]}`)
      calls.push(`${k} ${a.map((x) => (typeof x === 'number' ? x.toFixed(2) : x))}`)
      return k.startsWith('create') ? gradient : undefined
    },
    set: (o, k: string, v) => {
      if (typeof v === 'string' && /NaN/.test(v)) bad.push(`${k} ${v}`)
      o[k] = v
      calls.push(`${k}=${v}`)
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, bad }
}

const geo = (over: Partial<Geo> = {}): Geo => {
  const [W, H] = [over.W ?? 1512, over.H ?? 944]
  const [ox, oy] = [over.ox ?? W - 90, over.oy ?? H - 70]
  const dir = ox > W / 2 ? -1 : 1
  return { W, H, ox, oy, reach: Math.hypot(W, H), dir, reachX: dir < 0 ? ox : W - ox, rgb: rgbOf('#5aa9ff'), walls: [], home: { x: 0, y: 0, width: W, height: H }, seed: 3.7, ...over }
}

describe('the big impacts', () => {
  it('are all in the list Settings shows, the new ones first', () => {
    expect(IMPACT_STYLES.slice(0, STYLES.length).map((s) => s.id).sort()).toEqual([...STYLES].sort())
  })

  it.each(STYLES)('%s is over when it says, its hit within it, and gives the canvas only numbers', (style) => {
    expect(ANIME_HIT[style]).toBeGreaterThanOrEqual(HIT)
    expect(ANIME_HIT[style]).toBeLessThan(ANIME_LENGTH[style] / 2)
    // A Mac's, a portrait monitor, a big one, a window hardly there; the tomato in any corner and off this screen.
    for (const g of [geo(), geo({ W: 1080, H: 1880 }), geo({ W: 3840, H: 2100, ox: 40, oy: 60 }), geo({ W: 300, H: 200 }), geo({ ox: 5000, oy: 400, reach: 6000, reachX: 5000, home: { x: 1512, y: -300, width: 3840, height: 2100 } })]) {
      const c = canvas()
      for (let t = 0; t <= ANIME_LENGTH[style] + 60; t += 41) expect([t, ANIME[style](c.ctx, t, g)]).toEqual([t, t < ANIME_LENGTH[style] && (style !== 'domain' || t < 2000) ? true : expect.any(Boolean)])
      expect(ANIME[style](c.ctx, ANIME_LENGTH[style], g)).toBe(false)
      expect(c.bad).toEqual([])
    }
  })

  it('is one drawing for one moment, whichever page asks, and another the next time it plays', () => {
    const frame = (g: Geo, t = 300) => {
      const c = canvas()
      ANIME.lightning(c.ctx, t, g)
      return c.calls.join('\n')
    }
    const strike = { kind: 'bolt', seed: 11, from: 0.4 } as const
    expect(frame(geo({ strike }))).toBe(frame(geo({ strike })))
    expect(frame(geo({ strike }))).not.toBe(frame(geo({ strike: { ...strike, seed: 12 } })))
    // Another screen has a bolt of its own out of the same storm, and no letters to hit.
    const beyond = geo({ strike, ox: 1512 + 1420, oy: 870, home: { x: 1512, y: 0, width: 1512, height: 944 } })
    expect(frame(beyond)).not.toBe(frame(geo({ strike })))
    expect(strikeOf(beyond).zaps).toEqual([])
  })

  it('comes down every way there is without a number the canvas would choke on, over the words too', () => {
    const letters = Array.from({ length: 14 }, (_, i) => ({ x: 500 + i * 30, y: 430, width: 26, height: 80 }))
    for (const kind of STRIKES) for (let seed = 1; seed < 12; seed++) {
      const g = geo({ strike: { kind, seed: seed * 104729, from: seed / 12 }, letters, pointer: [300, 700], frames: [{ x: 200, y: 100, width: 900, height: 600 }] })
      const c = canvas()
      for (let t = 0; t < LIGHTNING_MS; t += 23) {
        expect(lightning(c.ctx, t, g)).toBe(true)
        expect(current(c.ctx, t, g)).toBe(true)
      }
      expect(current(c.ctx, LIGHTNING_MS, g)).toBe(false)
      expect([kind, seed, c.bad]).toEqual([kind, seed, []])
      expect(currentBox(g)!.width).toBeGreaterThan(14 * 30)
    }
  })

  it('flashes the whole screen once and never again, however often it strikes', () => {
    for (const kind of STRIKES) {
      const g = geo({ strike: { kind, seed: 99, from: 0.3 } })
      let flashes = 0
      let was = false
      for (let t = 0; t < LIGHTNING_MS; t += 8) {
        const c = canvas()
        lightning(c.ctx, t, g)
        const fills = c.calls.filter((x) => x.startsWith('fillRect')).length
        if (fills > 1 && !was) flashes++
        was = fills > 1
      }
      expect([kind, flashes]).toEqual([kind, 1])
    }
  })

  it('keeps a switch short: the bolt there by 175 ms, the dark lifting from 400, gone in about a second', () => {
    expect(ANIME_HIT.lightning).toBe(175)
    expect(ANIME_LENGTH.lightning).toBeLessThanOrEqual(1100)
  })
})
