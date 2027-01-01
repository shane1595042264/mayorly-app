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
  private on = new Set<() => void>()
  constructor(private m = false, private v = 1) {}
  get muted() { return this.m }
  set muted(m) { if (m !== this.m) (this.m = m), this.changed() }
  get volume() { return this.v }
  set volume(v) { if (v !== this.v) (this.v = v), this.changed() }
  addEventListener(_: string, f: () => void) { this.on.add(f) }
  removeEventListener(_: string, f: () => void) { this.on.delete(f) }
  getBoundingClientRect() { return { left: 0, top: 0, right: 1600, bottom: 900 } }
  private changed() { queueMicrotask(() => [...this.on].forEach((f) => f())) }
}

/** A Twitch page: its videos, its one mute button, and what Mayorly answers to the next post. */
function twitch(video = new Video(), marked = false) {
  const p = { videos: [video], next: {} as Reply, held: false, store: new Map<string, string>(marked ? [['mayorly-muted', '1']] : []), clicks: 0 }
  const button = { click: () => { p.clicks++; const v = p.videos.at(-1); if (v) v.muted = !v.muted }, getClientRects: () => [1] }
  const marks = new Map<string, string>()
  const document = {
    visibilityState: 'visible', pictureInPictureElement: null, title: 'someone - Twitch', hasFocus: () => false, addEventListener: () => {},
    documentElement: { setAttribute: (k: string, v: string) => marks.set(k, v), getAttribute: (k: string) => marks.get(k) },
    querySelector: (s: string) => (s.includes('player-mute-unmute-button') ? button : null), querySelectorAll: () => p.videos,
  }
  const chrome = { runtime: { id: 'x', lastError: null, sendMessage: (m: { mayorly: string; held: boolean }, cb: (r: Reply) => void) => { if (m.mayorly !== 'stream') return; p.held = m.held; const r = p.next; p.next = {}; setTimeout(() => cb({ armed: false, every: 500, ...r }), 1) } } }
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
