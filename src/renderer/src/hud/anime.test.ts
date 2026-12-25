import { describe, expect, it } from 'vitest'
import { IMPACT_STYLES } from '../../../shared/impact'
import { ANIME, ANIME_HIT, ANIME_LENGTH, type AnimeStyle } from './anime'
import { HIT, rgbOf, type Geo } from './impactDraw'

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
    expect(frame(geo())).toBe(frame(geo()))
    expect(frame(geo())).not.toBe(frame(geo({ seed: 8.1 })))
    // The bolt runs on over the screen beyond: laid out on the tomato's, it reaches that one's far side too.
    const beyond = geo({ ox: 1512 + 1420, oy: 870, reachX: 2932, reach: 3100, home: { x: 1512, y: 0, width: 1512, height: 944 } })
    const xs = [...frame(beyond).matchAll(/lineTo (-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.min(...xs)).toBeLessThan(0)
  })

  it('keeps a switch short: the bolt across by 175 ms, the dark lifting from 400, gone in about a second', () => {
    expect(ANIME_HIT.lightning).toBe(175)
    expect(ANIME_LENGTH.lightning).toBeLessThanOrEqual(1100)
  })
})
