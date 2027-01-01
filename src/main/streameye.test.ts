import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The eye's mute and what undoes it: stream-eye.js whole, as it is in the extension, on a page with a player that does
// what Twitch's was seen to do on 2026-12-27, when a stream stayed muted as the founder came back to it.

const EYE = readFileSync(new URL('./stream-eye.js', import.meta.url), 'utf8')
type Reply = { armed?: boolean; every?: number; mute?: boolean }

class Video {
  paused = false
  ended = false
  isConnected = true
  readyState = 4
  videoWidth = 1920
  videoHeight = 1080
  currentTime = 0
  private on = new Map<string, Set<() => void>>()
  constructor(private m = false, private v = 1) {}
  get muted() { return this.m }
  set muted(m) { if (m !== this.m) (this.m = m), this.changed() }
  get volume() { return this.v }
  set volume(v) { if (v !== this.v) (this.v = v), this.changed() }
  addEventListener(k: string, f: () => void) { this.on.set(k, (this.on.get(k) ?? new Set()).add(f)) }
  removeEventListener(k: string, f: () => void) { this.on.get(k)?.delete(f) }
  getBoundingClientRect() { return { left: 0, top: 0, right: 1600, bottom: 900 } }
  play() { this.paused = false; return Promise.resolve() }
  private changed() { queueMicrotask(() => [...(this.on.get('volumechange') ?? [])].forEach((f) => f())) }
}

/** A Twitch page: its videos, its one mute button, and what Mayorly answers to the next post. */
function twitch(video = new Video(), marked = false, lost = 0) {
  const p = { videos: [video], next: {} as Reply, held: false, posts: 0, store: new Map<string, string>(marked ? [['mayorly-muted', '1']] : []), clicks: 0 }
  const button = { click: () => { p.clicks++; const v = p.videos.at(-1); if (v) v.muted = !v.muted }, getClientRects: () => [1] }
  const marks = new Map<string, string>()
  const document = {
    visibilityState: 'visible', pictureInPictureElement: null, title: 'someone - Twitch', hasFocus: () => false, addEventListener: () => {},
    documentElement: { setAttribute: (k: string, v: string) => marks.set(k, v), getAttribute: (k: string) => marks.get(k) },
    querySelector: (s: string) => (s.includes('player-mute-unmute-button') ? button : null), querySelectorAll: () => p.videos,
  }
  const chrome = { runtime: { id: 'x', lastError: null, sendMessage: (m: { mayorly: string; held: boolean }, cb: (r: Reply) => void) => { if (m.mayorly !== 'stream') return; p.held = m.held; if (++p.posts === lost) return; const r = p.next; p.next = {}; setTimeout(() => cb({ armed: false, every: 500, ...r }), 1) } } }
  const hands = new Set<(e: unknown) => void>()
  const window = { addEventListener: (k: string, f: (e: unknown) => void) => void (k === 'pointerdown' && hands.add(f)), top: null as unknown }
  window.top = window
  const sessionStorage = { getItem: (k: string) => p.store.get(k) ?? null, setItem: (k: string, v: string) => p.store.set(k, v), removeItem: (k: string) => p.store.delete(k) }
  // The bell is never rung here: streamroom.test.ts has all of it together.
  new Function('chrome', 'document', 'window', 'location', 'sessionStorage', 'innerWidth', 'innerHeight', EYE)(chrome, document, window, { hostname: 'www.twitch.tv' }, sessionStorage, 1600, 900)
  return Object.assign(p, { hand: () => hands.forEach((f) => f({ type: 'pointerdown', isTrusted: true })) })
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** Mayorly answers so at the next post, and the page has had time for it. */
const says = async (p: ReturnType<typeof twitch>, r: Reply) => ((p.next = r), await pass(7_000))

describe('a stream muted as you left it', () => {
  it('is heard again as you come back, whatever Twitch does to the volume for its ads', async () => {
    const v = new Video()
    const p = twitch(v)
    await says(p, { mute: true })
    expect([v.muted, p.held]).toEqual([true, true])
    // Each ad has a volume of its own, set with nobody at the page.
    for (const volume of [0, 0.5, 0.8]) (v.volume = volume), await pass(20_000)
    expect(p.held).toBe(true)
    await says(p, { mute: false })
    expect([v.muted, p.held, p.store.size]).toEqual([false, false, 0])
  })

  it('stays yours once you gave it sound yourself, and one you muted is never touched', async () => {
    const v = new Video()
    const p = twitch(v)
    await says(p, { mute: true })
    p.hand()
    v.muted = false
    await pass(3_000)
    v.muted = true
    await says(p, { mute: false })
    expect(v.muted).toBe(true)
    const own = new Video(true)
    const q = twitch(own)
    await says(q, { mute: true })
    await says(q, { mute: false })
    expect([own.muted, q.clicks]).toEqual([true, 0])
  })

  it('is heard again when the player went on in another video meanwhile, or was gone as you came back', async () => {
    const p = twitch()
    await says(p, { mute: true })
    const loaded = new Video(true)
    ;(p.videos[0].isConnected = false), (p.videos = [loaded])
    await pass(7_000)
    expect(p.held).toBe(true)
    await says(p, { mute: false })
    expect(loaded.muted).toBe(false)

    const q = twitch()
    await says(q, { mute: true })
    const later = new Video(true)
    // Its player is just being loaded as the word comes.
    q.next = { mute: false }
    ;(q.videos[0].isConnected = false), (q.videos = [])
    await pass(3_000)
    q.videos = [later]
    await pass(7_000)
    expect(later.muted).toBe(false)
  })

  it('leaves a muted preview beside it alone', async () => {
    const v = new Video()
    const p = twitch(v)
    await says(p, { mute: true })
    const preview = new Video(true)
    v.paused = true
    p.videos = [preview, v]
    await says(p, { mute: false })
    expect([preview.muted, v.muted]).toEqual([true, false])
  })

  it('is heard again after the tab was loaded anew', async () => {
    const v = new Video(true)
    const p = twitch(v, true)
    await pass(7_000)
    expect(p.held).toBe(true)
    await says(p, { mute: false })
    expect(v.muted).toBe(false)
  })
})

interface Sound {
  look(v: Video | null): void
  quiet(v: Video | null): void
  back(): void
  hand(e: { type: string; isTrusted: boolean; buttons?: number; target?: { tagName?: string; type?: string; isContentEditable?: boolean } }): void
  held(): boolean
  open(): boolean
  blocked(): boolean
  changedAt(): number | null
}

/** The shipped sound controller, with only the player and clock supplied by the test. */
function sound(video = new Video(), initial = false) {
  const page = { marked: initial, pressed: 0, touched: true, alive: true, fresh: true, clicks: 0, button: null as (() => void) | null }
  page.button = () => { page.clicks++; video.muted = !video.muted }
  const options = {
    alive: () => page.alive, fresh: page.fresh, clock: Date.now,
    after: (ms: number, f: () => void) => setTimeout(f, ms),
    touched: () => page.touched, marked: () => page.marked, mark: (on: boolean) => (page.marked = on),
    press: () => (page.pressed = Date.now()), pressed: () => page.pressed, forget: () => {},
    button: () => page.button && { click: page.button },
  }
  const make = new Function(`${EYE}\nreturn mayorlySound`)() as (o: typeof options) => Sound
  const control = make(options)
  control.look(video)
  return { video, page, control, reload: () => { const next = make(options); next.look(video); return next } }
}

describe('a word that is never answered', () => {
  it('is given up after a while, and the page goes on being muted and heard', async () => {
    const v = new Video()
    const p = twitch(v, false, 2)
    await pass(20_000)
    expect(p.posts).toBe(2)
    await pass(45_000)
    expect(p.posts).toBeGreaterThan(3)
    await says(p, { mute: true })
    expect([v.muted, p.held]).toEqual([true, true])
    await says(p, { mute: false })
    expect(v.muted).toBe(false)
  })
})

describe('the sound controller at a player boundary', () => {
  it('leaves a manually zeroed volume unclaimed when the desk leaves', async () => {
    const d = sound(new Video(false, 0))
    d.control.quiet(d.video)
    expect(d.control.held()).toBe(false)
    d.video.volume = 0.8
    await pass(10)
    expect(d.video.muted).toBe(false)
    expect(d.page.clicks).toBe(0)
  })

  it('keeps the reload mark until a delayed unmute has actually been heard', async () => {
    const d = sound(new Video(true), true)
    d.page.button = () => {}
    d.control.back()
    await pass(100)
    expect(d.page.marked).toBe(true)
    const reloaded = d.reload()
    expect(reloaded.held()).toBe(true)
    d.page.button = null
    reloaded.back()
    await pass(500)
    expect(d.video.muted).toBe(false)
  })

  it('reports an unmute in flight without claiming another held mute', () => {
    const d = sound(new Video(true), true)
    d.page.button = () => {}
    d.control.back()
    expect(d.control.held()).toBe(false)
    expect(d.control.open()).toBe(true)
  })

  it('mutes and restores a player that has no mute button', async () => {
    const d = sound()
    d.page.button = null
    d.control.quiet(d.video)
    await pass(10)
    expect(d.video.muted).toBe(true)
    d.control.back()
    await pass(10)
    expect(d.video.muted).toBe(false)
  })

  it('falls back to the video within half a second when the button does nothing', async () => {
    const d = sound()
    d.page.button = () => {}
    d.control.quiet(d.video)
    await pass(500)
    expect(d.video.muted).toBe(true)
  })

  it('resumes silent playback when Chrome refuses a delayed unmute', async () => {
    const d = sound(new Video(true), true)
    d.page.touched = false
    const muted = Object.getOwnPropertyDescriptor(Video.prototype, 'muted')!
    Object.defineProperty(d.video, 'muted', {
      get: () => muted.get!.call(d.video) as boolean,
      set: (on: boolean) => { muted.set!.call(d.video, on); if (!on && !d.page.touched) d.video.paused = true },
    })
    let wanted = true
    d.page.button = () => {
      wanted = !wanted
      const next = wanted
      setTimeout(() => (d.video.muted = next), 100)
    }
    d.control.back()
    await pass(300)
    expect([d.video.paused, d.video.muted, d.control.blocked()]).toEqual([false, true, true])
  })

  it('remutes a player reset reported by volumechange', async () => {
    const d = sound()
    d.control.quiet(d.video)
    await pass(100)
    d.video.muted = false
    await pass(100)
    expect(d.video.muted).toBe(true)
    expect(d.control.held()).toBe(true)
  })

  it('mutes a replacement video that starts with sound while the desk is away', async () => {
    const d = sound()
    d.control.quiet(d.video)
    await pass(2000)
    d.video.isConnected = false
    d.page.button = null
    const replacement = new Video()
    d.control.look(replacement)
    await pass(100)
    expect(replacement.muted).toBe(true)
    expect(d.control.held()).toBe(true)
  })

  it('waits for a long pointer press to finish before restoring sound', async () => {
    const d = sound(new Video(true), true)
    d.control.hand({ type: 'pointerdown', isTrusted: true, buttons: 1 })
    d.control.back()
    await pass(1200)
    expect(d.video.muted).toBe(true)
    d.control.hand({ type: 'pointerup', isTrusted: true, buttons: 0 })
    await pass(300)
    expect(d.video.muted).toBe(false)
  })

  it('does not force the video while a later pointer press is still held', async () => {
    const d = sound()
    d.page.button = () => {}
    d.control.quiet(d.video)
    await pass(100)
    d.control.hand({ type: 'pointerdown', isTrusted: true, buttons: 1 })
    await pass(350)
    expect(d.video.muted).toBe(false)
  })

  it('treats a held pointer moving over the player as a hand on its sound', async () => {
    const d = sound()
    d.control.quiet(d.video)
    await pass(2000)
    // The press started outside the page, then moved onto its volume control.
    d.control.hand({ type: 'pointermove', isTrusted: true, buttons: 1 })
    d.video.muted = false
    await pass(100)
    expect(d.video.muted).toBe(false)
    expect(d.control.held()).toBe(false)
  })

  it('takes a volume slider as a hand but leaves chat typing out of sound ownership', async () => {
    for (const type of ['range', 'text']) {
      const d = sound()
      d.control.quiet(d.video)
      await pass(2000)
      d.control.hand({ type: 'input', isTrusted: true, target: { tagName: 'INPUT', type } })
      d.video.muted = false
      await pass(100)
      expect(d.video.muted, type).toBe(type === 'text')
    }
  })

  it('leaves silence to the person who sets volume to zero while the app holds a mute', async () => {
    const d = sound()
    d.control.quiet(d.video)
    await pass(100)
    d.control.hand({ type: 'input', isTrusted: true, target: { tagName: 'INPUT', type: 'range' } })
    d.video.volume = 0
    await pass(100)
    d.control.back()
    await pass(500)
    expect(d.video.muted).toBe(true)
    d.video.volume = 0.8
    await pass(100)
    expect(d.video.muted).toBe(true)
  })

  it('keeps listening while a mute waits for the first video', () => {
    const d = sound()
    d.video.isConnected = false
    d.control.quiet(null)
    expect(d.control.held()).toBe(false)
    expect(d.control.open()).toBe(true)
  })

  it('keeps listening while a held video is temporarily absent', async () => {
    const d = sound()
    d.control.quiet(d.video)
    await pass(100)
    d.video.isConnected = false
    d.control.look(null)
    expect(d.control.held()).toBe(true)
    expect(d.control.open()).toBe(true)
  })

  const ignored = () => {
    const d = sound(new Video(true), true)
    d.page.button = null
    const muted = Object.getOwnPropertyDescriptor(Video.prototype, 'muted')!
    let ignores = true
    Object.defineProperty(d.video, 'muted', {
      get: () => muted.get!.call(d.video) as boolean,
      set: (on: boolean) => { if (!ignores) muted.set!.call(d.video, on) },
    })
    return { ...d, accept: () => { ignores = false } }
  }

  it('retries an ignored unmute at the six hundred millisecond confirmation', async () => {
    const d = ignored()
    d.control.back()
    await pass(600)
    d.control.look(d.video)
    expect(d.control.held()).toBe(true)
    d.accept()
    d.control.back()
    await pass(100)
    expect(d.video.muted).toBe(false)
  })

  it('allows another unmute after the first attempt has expired', async () => {
    const d = ignored()
    d.control.back()
    await pass(1200)
    d.control.look(d.video)
    expect(d.control.held()).toBe(true)
    d.accept()
    d.control.back()
    await pass(100)
    expect(d.video.muted).toBe(false)
  })
})

interface BellOptions {
  alive(): boolean
  needs(): boolean
  ask(n: number | null): Promise<{ n?: number; none?: boolean } | null>
  ring(): void
  later(ms: number): Promise<void>
  clock(): number
}
const bell = new Function(`${EYE}\nreturn mayorlyBell`)() as (o: BellOptions) => Promise<void>

describe('the page bell after connection failures', () => {
  it('clears the failure count after an answer so one worker restart retries at once', async () => {
    const waits: number[] = []
    const replies = [null, null, { n: 1 }, null, { n: 2 }]
    let i = 0
    const rang = vi.fn()
    await bell({ alive: () => i < replies.length, needs: () => true, clock: Date.now, ask: async () => replies[i++], ring: rang, later: async (ms) => { waits.push(ms) } })
    expect(waits).toEqual([2000])
  })

  it('retries an unavailable worker after two seconds', async () => {
    let live = true
    const ask = vi.fn(async () => null)
    const pending = bell({ alive: () => live, needs: () => true, clock: Date.now, ask, ring: () => {}, later: (ms) => new Promise((ok) => setTimeout(ok, ms)) })
    await pass(0)
    expect(ask).toHaveBeenCalledTimes(2)
    await pass(2000)
    expect(ask).toHaveBeenCalledTimes(3)
    live = false
    await pass(20_000)
    await pending
  })
})
