import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { restLine, type RestLine, type RestSaid } from './restline'

// A YouTube video waits for the eye break (MAYOR-107): the app's side, which holds the question until the answer
// changes, and the page's, out of stream-eye.js as it is in the extension, one against the other.

const EYE = readFileSync(new URL('./stream-eye.js', import.meta.url), 'utf8')
type Answer = (Partial<RestSaid> & { none?: boolean }) | null
const mayorlyRest = new Function(`${EYE}; return mayorlyRest`)() as (o: { ask: (rest: boolean) => Promise<Answer>; playing: () => Video | null; later: (ms: number) => Promise<void>; alive: () => boolean }) => Promise<void>

class Video {
  paused = false
  ended = false
  isConnected = true
  at = 0
  private on = new Set<() => void>()
  addEventListener(_: 'play', f: () => void) { this.on.add(f) }
  removeEventListener(_: 'play', f: () => void) { this.on.delete(f) }
  pause() { this.paused = true }
  play() {
    this.paused = false
    for (const f of [...this.on]) f()
    return Promise.resolve()
  }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

function page(line: RestLine | null, video = new Video()) {
  const p = { video, shown: true, alive: true, up: line !== null, asks: 0, none: false }
  const ask = (rest: boolean) => new Promise<Answer>((done) => {
    p.asks++
    if (p.none) return done({ rest: false, none: true })
    if (!p.up || !line) return done(null)
    // Mayorly quitting ends the wait with nothing.
    let gone: ReturnType<typeof setInterval> | undefined
    let said = false
    const drop = line.ask(rest, (r) => ((said = true), clearInterval(gone), done(r)))
    if (!said) gone = setInterval(() => { if (!p.up) (clearInterval(gone), drop(), done(null)) }, 50)
  })
  const over = mayorlyRest({ ask, alive: () => p.alive, later: (ms) => new Promise((go) => setTimeout(go, ms)), playing: () => (p.shown && !p.video.paused && !p.video.ended ? p.video : null) })
  return { p, over }
}

describe('the question the app holds', () => {
  it('answers as the break begins and ends, at once when the page is behind, and after a while all the same', async () => {
    const line = restLine(20_000)
    const got: RestSaid[] = []
    line.ask(false, (r) => got.push(r))
    await pass(19_000)
    expect(got).toEqual([])
    await pass(1000)
    expect(got).toEqual([{ rest: false, since: 0 }])
    line.ask(false, (r) => got.push(r))
    line.set(true)
    expect(got.at(-1)).toEqual({ rest: true, since: 0 })
    await pass(300)
    line.ask(false, (r) => got.push(r))
    expect(got.at(-1)).toEqual({ rest: true, since: 300 })
    line.ask(true, (r) => got.push(r))
    line.set(true)
    expect(got).toHaveLength(3)
    line.set(false)
    expect(got.at(-1)).toEqual({ rest: false, since: 0 })
  })

  it('says nothing to a page that went away', async () => {
    const line = restLine(20_000)
    const got: RestSaid[] = []
    line.ask(false, (r) => got.push(r))()
    line.set(true)
    await pass(60_000)
    expect(got).toEqual([])
  })
})

describe('the video on the page', () => {
  it('stops as the screen goes black and goes on as it is over, for every break', async () => {
    const line = restLine()
    const { p } = page(line)
    for (let i = 0; i < 3; i++) {
      await pass(65_000)
      expect(p.video.paused).toBe(false)
      line.set(true)
      await pass(1)
      expect(p.video.paused).toBe(true)
      await pass(20_000)
      expect(p.video.paused).toBe(true)
      line.set(false)
      await pass(1)
      expect(p.video.paused).toBe(false)
    }
  })

  it('leaves one that was paused already, and one in a tab behind', async () => {
    const line = restLine()
    const a = page(line)
    const b = page(line)
    a.p.video.paused = true
    b.p.shown = false
    await pass(5000)
    line.set(true)
    await pass(20_000)
    expect([a.p.video.paused, b.p.video.paused]).toEqual([true, false])
    line.set(false)
    await pass(5000)
    expect([a.p.video.paused, b.p.video.paused]).toEqual([true, false])
    // Nothing to pause, nothing to ask.
    expect([a.p.asks, b.p.asks]).toEqual([1, 1])
  })

  it('is left as you set it, once you touch it in the middle', async () => {
    const line = restLine()
    const { p } = page(line)
    await pass(1000)
    line.set(true)
    await pass(3000)
    void p.video.play()
    await pass(3000)
    expect(p.video.paused).toBe(false)
    p.video.pause()
    line.set(false)
    await pass(3000)
    expect(p.video.paused).toBe(true)
  })

  it('is not stopped for one that begins in the middle of a break', async () => {
    const line = restLine()
    const { p } = page(line)
    p.video.paused = true
    await pass(3000)
    line.set(true)
    await pass(8000)
    void p.video.play()
    await pass(8000)
    expect(p.video.paused).toBe(false)
  })

  it('goes on when Mayorly quits meanwhile, when a new copy of the extension takes the page, and whatever happens after 45 seconds', async () => {
    const line = restLine()
    const [a, b, c] = [page(line), page(line), page(line)]
    await pass(1000)
    line.set(true)
    await pass(1000)
    expect([a, b, c].map((x) => x.p.video.paused)).toEqual([true, true, true])
    a.p.up = false
    b.p.alive = false
    await pass(21_000)
    expect([a, b, c].map((x) => x.p.video.paused)).toEqual([false, false, true])
    await pass(24_000)
    expect(c.p.video.paused).toBe(false)
  })

  it('asks an app from before this once a minute, and no more', async () => {
    const { p } = page(restLine())
    p.none = true
    await pass(5 * 60_000)
    expect(p.asks).toBeLessThanOrEqual(7)
    expect(p.video.paused).toBe(false)
  })
})
