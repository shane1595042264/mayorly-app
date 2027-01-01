import { onDeskId, reduce, sampleState, type Action, type Id, type MayorlyState } from '@core/index'
import type { StreamReply } from '../shared/streamdeath'
import type { Engine } from './engine'
import type { StreamRule, streamRule } from './streamwatch'

// A computer with a stream on it, for streamroom.test.ts: the eye as it runs in the page, the extension's own worker, and the
// app's rule on the real reducer, all of them the real code. Made up are only the browser around the two and the clock, and
// both are as unkind as the real ones: a page nobody sees gets its timers late, a worker is put to sleep with a question
// open, the extension is replaced under a page that is open, and Mayorly is updated while a stream is muted.

/** A video as a player has one. Whoever listens hears of a change of its sound a moment later. */
export class Video {
  paused = false
  ended = false
  isConnected = true
  readyState = 4
  videoWidth = 1920
  videoHeight = 1080
  private on = new Set<() => void>()
  /** Chrome's rule of who may be heard: one that may not is stopped as its sound comes on. */
  may: () => boolean = () => true
  constructor(private m = false, private v = 1) {}
  /** It plays, so each look finds it further on. */
  get currentTime() { return Date.now() / 1000 }
  get muted() { return this.m }
  set muted(m) { if (m !== this.m) (this.m = m), this.changed() }
  get volume() { return this.v }
  set volume(v) { if (v !== this.v) (this.v = v), this.changed() }
  get silent() { return this.m || this.v === 0 }
  addEventListener(_: string, f: () => void) { this.on.add(f) }
  removeEventListener(_: string, f: () => void) { this.on.delete(f) }
  getBoundingClientRect() { return { left: 0, top: 0, right: 1600, bottom: 900 } }
  play() { this.paused = false; return Promise.resolve() }
  pause() { this.paused = true }
  private changed() {
    if (!this.silent && !this.paused && !this.may()) this.paused = true
    queueMicrotask(() => [...this.on].forEach((f) => f()))
  }
}

export interface Built { version: string; eye: string; background: string }
type Message = Record<string, unknown>
type Answer = (r: unknown) => void

/** The browser: its tabs and the worker of the extension, which it starts for a message and ends as it likes. */
export class Browser {
  pages: Page[] = []
  private hear: ((m: Message, sender: unknown, reply: Answer) => boolean | void) | null = null
  private installed: ((d: { reason: string }) => void) | null = null
  private open = new Set<() => void>()
  private asking = new Set<() => void>()
  lastError: { message: string } | null = null
  /** How many requests stand at the app's door just now, and the most there ever were: a browser has six lines to one address. */
  lines = 0
  most = 0
  constructor(public ext: Built, private app: App) {}

  tab(o: Partial<PageAbout> = {}): Page {
    const p = new Page(this, this.pages.length + 1, { channel: 'someone', game: 'Just Chatting', slow: 0, strict: false, ...o })
    this.pages.push(p)
    p.load()
    return p
  }

  /** Its worker asleep, or ended in the middle: whoever waits for an answer hears that there will be none. */
  sleep(): void {
    this.hear = null
    // What it was asking goes with it.
    for (const drop of [...this.asking]) drop()
    for (const gone of [...this.open]) gone()
    this.open.clear()
  }

  /** The store's update: the pages keep the old script, which can no longer speak, and get the new one beside it. */
  update(ext: Built): void {
    this.sleep()
    this.ext = ext
    for (const p of this.pages) p.orphan()
    this.start()
    this.installed?.({ reason: 'update' })
  }

  send(from: Page, m: Message, cb: Answer): void {
    setTimeout(() => {
      if (!this.hear) this.start()
      let done = false
      const gone = () => {
        if (done) return
        done = true
        this.lastError = { message: 'The message port closed before a response was received.' }
        cb(undefined)
        this.lastError = null
      }
      const reply: Answer = (r) => {
        if (done) return
        done = true
        this.open.delete(gone)
        // What goes over is a copy, as a message is.
        const copy: unknown = r === undefined ? undefined : JSON.parse(JSON.stringify(r))
        setTimeout(() => cb(copy), 1)
      }
      this.open.add(gone)
      const keeps = this.hear!(JSON.parse(JSON.stringify(m)) as Message, { tab: { id: from.id, active: !from.hidden }, frameId: 0 }, reply)
      if (keeps !== true) gone()
    }, 1)
  }

  private start(): void {
    const chrome = {
      runtime: {
        onInstalled: { addListener: (f: (d: { reason: string }) => void) => (this.installed = f) },
        onMessage: { addListener: (f: NonNullable<Browser['hear']>) => (this.hear = f) },
        getManifest: () => ({ version: this.ext.version }),
        getPlatformInfo: (f: () => void) => setTimeout(f, 0),
      },
      tabs: {
        query: (q: { url?: string[] }, f: (t: { id: number }[]) => void) => setTimeout(() => f(q.url?.some((u) => u.includes('twitch')) ? this.pages.map((p) => ({ id: p.id })) : []), 1),
        onActivated: { addListener: () => {} },
      },
      scripting: { executeScript: async (x: { target: { tabId: number }; files: string[] }) => void (x.files[0] === 'stream-eye.js' && this.pages.find((p) => p.id === x.target.tabId)?.run()) },
      action: { setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
    }
    const self: Record<string, unknown> = {}
    const fetch = (url: string, o: { body?: string } = {}) => {
      this.lines++
      this.most = Math.max(this.most, this.lines)
      let open = true
      const over = () => {
        if (open) this.lines--
        open = false
        this.asking.delete(over)
      }
      this.asking.add(over)
      return this.app.request(new URL(url).pathname, o.body ?? '').finally(over)
    }
    const config = () => void (self.MAYORLY = { port: 47731, token: '' })
    new Function('chrome', 'self', 'fetch', 'importScripts', 'crypto', this.ext.background)(chrome, self, fetch, config, { randomUUID: () => 'x' })
  }
}

/** How long a click takes from the button going down to it coming up. */
export const CLICK_MS = 80

interface PageAbout {
  channel: string
  /** What the page says is played: one Mayorly reads (League, GTA), or any other, which it does not. */
  game: string
  /** How long its player takes from the press of its button to the sound, in ms. */
  slow: number
  /** Chrome does not know the site as one that is listened to: a page nobody has touched since it was loaded makes no sound. */
  strict: boolean
}

/** One stream's page, with the person who may be at it. */
export class Page {
  video!: Video
  videos: Video[] = []
  hidden = false
  focused = false
  ad = false
  /** Somebody has clicked or typed in it since it was loaded. */
  touched = false
  private marks = new Map<string, string>()
  private store = new Map<string, string>()
  private heard = new Map<string, Set<(e: unknown) => void>>()
  private timers = new Map<number, { f: () => void; due: number; real: ReturnType<typeof setTimeout> }>()
  private n = 0
  private hiddenSince = 0
  private alive = { is: true }
  constructor(private browser: Browser, readonly id: number, public about: PageAbout) {}

  /** Loaded, or loaded anew: a player begins as its page left it, muted or not. */
  load(): void {
    const was = this.video?.muted ?? false
    if (this.video) this.video.isConnected = false
    for (const t of this.timers.values()) clearTimeout(t.real)
    this.timers.clear()
    this.heard.clear()
    this.marks.clear()
    this.alive.is = false
    this.touched = false
    this.wants = null
    this.video = this.player(was)
    this.videos = [this.video]
    this.run()
  }
  private player(muted: boolean, volume = 1): Video {
    const v = new Video(muted, volume)
    v.may = () => this.touched || !this.about.strict
    return v
  }

  /** Another video in the same player, as after an ad or a hiccup: as silent as the one before it. */
  renew(): void {
    const was = this.video
    was.isConnected = false
    const muted = this.wants ?? was.muted
    this.wants = null
    this.video = this.player(muted, was.volume)
    this.videos = [this.video]
  }

  front(): void {
    this.show()
    this.focused = true
    this.tell('focus')
  }
  /** Another window or app in front, the page still to be seen, as on a second screen. */
  blur(): void {
    this.focused = false
    this.tell('blur')
  }
  /** Behind another tab, or wholly covered: nobody sees it, and its timers come late. */
  hide(): void {
    if (this.hidden) return
    this.focused = false
    this.hidden = true
    this.hiddenSince = Date.now()
    this.tell('visibilitychange')
  }
  show(): void {
    if (!this.hidden) return
    this.hidden = false
    // Whatever was held back is due now.
    for (const [k, t] of [...this.timers]) this.again(k, t.f, t.due)
    this.tell('visibilitychange')
  }
  /** The person's own hand: a click on the player's button, or with `button: false` somewhere else in the page. It takes as long as one does. */
  press({ button = true } = {}): void {
    this.tell('pointerdown', { type: 'pointerdown', isTrusted: true, buttons: 1 })
    this.touched = true
    setTimeout(() => {
      this.tell('pointerup', { type: 'pointerup', isTrusted: true, buttons: 0 })
      if (button) this.turn()
    }, CLICK_MS)
  }
  /** What is heard once the player has done what it was told last. */
  get silent(): boolean { return this.video.silent }
  /** The button: the player knows at once what it is to be, and its video follows when it gets to it. */
  private turn(): void {
    const v = this.video
    const to = !(this.wants ?? v.silent)
    this.wants = to
    const does = () => {
      if (this.wants === to) this.wants = null
      v.muted = to
      if (!to && v.volume === 0) v.volume = 1
    }
    if (this.about.slow) setTimeout(does, this.about.slow)
    else does()
  }
  private wants: boolean | null = null

  /** The script goes into the page, as it does when the page loads and when the extension is replaced. */
  run(): void {
    const alive = (this.alive = { is: true })
    const chrome = {
      runtime: {
        id: 'x',
        sendMessage: (m: Message, cb: Answer) => {
          if (!alive.is) throw new Error('Extension context invalidated.')
          this.browser.send(this, m, (r) => alive.is && cb(r))
        },
      },
    }
    const browser = this.browser
    Object.defineProperty(chrome.runtime, 'lastError', { get: () => browser.lastError })
    const on = (k: string, f: (e: unknown) => void) => this.heard.set(k, (this.heard.get(k) ?? new Set()).add(f))
    const box = { getClientRects: () => [1] }
    const button = { click: () => this.turn(), ...box }
    const marks = this.marks
    const page = this
    const document = {
      get visibilityState() { return page.hidden ? 'hidden' : 'visible' },
      get title() { return `${page.about.channel} - Twitch` },
      pictureInPictureElement: null, hasFocus: () => page.focused, addEventListener: on, removeEventListener: () => {},
      documentElement: { setAttribute: (k: string, v: string) => marks.set(k, v), getAttribute: (k: string) => marks.get(k) ?? null },
      querySelector: (s: string) =>
        s.includes('player-mute-unmute-button') ? button
          : s.includes('stream-game-link') ? { textContent: page.about.game }
            : s.includes('video-ad-label') ? (page.ad ? box : null)
              : null,
      querySelectorAll: () => page.videos,
    }
    const window = { addEventListener: on, removeEventListener: () => {}, top: null as unknown }
    window.top = window
    const sessionStorage = { getItem: (k: string) => page.store.get(k) ?? null, setItem: (k: string, v: string) => page.store.set(k, v), removeItem: (k: string) => page.store.delete(k) }
    const px = new Uint8ClampedArray(320 * 180 * 4).fill(120)
    class Canvas { getContext() { return { drawImage: () => {}, getImageData: () => ({ data: px }) } } }
    const wait = (f: () => void, ms = 0) => this.again(++this.n, f, Date.now() + ms)
    const stop = (k: number) => { clearTimeout(this.timers.get(k)?.real); this.timers.delete(k) }
    const navigator = { userActivation: { get hasBeenActive() { return page.touched } } }
    new Function('chrome', 'document', 'window', 'navigator', 'location', 'sessionStorage', 'innerWidth', 'innerHeight', 'OffscreenCanvas', 'setTimeout', 'clearTimeout', this.browser.ext.eye)(
      chrome, document, window, navigator, { hostname: 'www.twitch.tv' }, sessionStorage, 1600, 900, Canvas, wait, stop)
  }
  /** The extension it came from is gone: it goes on, and every word it says fails. */
  orphan(): void {
    this.alive.is = false
  }

  private tell(k: string, e: unknown = { type: k, isTrusted: true }): void {
    for (const f of [...(this.heard.get(k) ?? [])]) f(e)
  }
  /** Chrome's own clock for a page: each second for one nobody sees, and each minute once it has been so, in silence, for five. */
  private again(k: number, f: () => void, due: number): number {
    clearTimeout(this.timers.get(k)?.real)
    const now = Date.now()
    const step = !this.hidden ? 0 : this.video?.silent && now - this.hiddenSince > 5 * 60_000 ? 60_000 : 1000
    const at = step ? Math.ceil(Math.max(due, now + 1) / step) * step : Math.max(due, now)
    const real = setTimeout(() => {
      this.timers.delete(k)
      f()
    }, at - now)
    this.timers.set(k, { f, due, real })
    return k
  }
}

/** Mayorly: the real rule on a desk of the real reducer, behind the door an extension knocks at. */
export class App {
  state: MayorlyState
  alpha: Id
  beta: Id
  stream: Id
  /** A second couch item that watches streams, and one that does not. */
  other: Id
  game: Id
  rule: StreamRule | null = null
  notices: string[] = []
  private open = new Set<(why: Error) => void>()
  private onState = new Set<(s: MayorlyState) => void>()
  private onAct = new Set<(a: Action, changed: boolean) => void>()
  private n = 0
  readonly auto = { at: 0 }
  constructor(private make: typeof streamRule) {
    let s: MayorlyState = sampleState(Date.now(), this.id)
    s = { ...s, tokens: [...s.tokens, { id: 'seed', at: Date.now(), amount: 5000, reason: 'tomato', sittingId: null } as never] }
    const step = (a: Action) => (s = reduce(s, a, this.ctx()).state)
    step({ type: 'entry/capture', text: 'legal: beta', start: true })
    step({ type: 'entry/capture', text: 'legal: alpha', start: true })
    for (const title of ['Stream watch', 'Evening stream', 'Chess']) step({ type: 'leisure/add', title })
    const of = (title: string) => s.leisure.find((l) => l.title === title)!.id
    ;[this.stream, this.other, this.game] = [of('Stream watch'), of('Evening stream'), of('Chess')]
    for (const id of [this.stream, this.other]) step({ type: 'entry/cue-add', id, text: 'the streamer dies' })
    this.alpha = s.entries.find((e) => e.title === 'alpha')!.id
    this.beta = s.entries.find((e) => e.title === 'beta')!.id
    this.state = s
  }
  private id = () => `id${++this.n}`
  private ctx = () => ({ now: Date.now(), newId: this.id, random: () => 0.5, device: 'here' })

  private run(actions: Action[], action: Action): void {
    const before = this.state
    for (const a of actions) this.state = reduce(this.state, a, this.ctx()).state
    for (const f of [...this.onState]) f(this.state)
    for (const f of [...this.onAct]) f(action, this.state !== before)
  }
  /** By hand, as the keys and the menus do it. */
  act(a: Action): void {
    this.run([{ type: 'desk/claim', name: 'here' }, a], a)
  }
  dispatch(a: Action): void {
    this.run([a], a)
  }
  on(): string {
    return this.title(onDeskId(this.state))
  }
  title = (id: Id | null): string => this.state.entries.find((e) => e.id === id)?.title ?? this.state.leisure.find((l) => l.id === id)?.title ?? 'nothing'
  go(id: Id): void {
    this.act(this.state.leisure.some((l) => l.id === id) ? { type: 'desk/select', leisureId: id } : { type: 'desk/select', entryId: id })
  }

  start(): void {
    const app = this
    const engine = {
      get state() { return app.state },
      deviceId: 'here',
      on: (f: (s: MayorlyState) => void) => (app.onState.add(f), () => app.onState.delete(f)),
      onAction: (f: (a: Action, changed: boolean) => void) => (app.onAct.add(f), () => app.onAct.delete(f)),
      dispatch: (a: Action) => app.dispatch(a),
      act: (a: Action) => app.act(a),
    }
    this.auto.at = 0
    this.rule = this.make({
      engine: engine as unknown as Engine, say: (x) => this.notices.push(x.text), send: () => {}, statusChannel: 'status', title: this.title,
      auto: this.auto, traceFile: null, leagueHeld: () => false,
    })
    this.rule.start()
  }
  /** Gone, as for an update: every request at its door breaks off, and the desk stands. */
  stop(): void {
    this.dispatch({ type: 'desk/pause' })
    this.rule?.stop()
    this.rule = null
    this.onState.clear()
    this.onAct.clear()
    for (const no of [...this.open]) no(new TypeError('Failed to fetch'))
    this.open.clear()
  }

  request(path: string, body: string): Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }> {
    return new Promise((ok, no) => {
      if (!this.rule) return void setTimeout(() => no(new TypeError('Failed to fetch')), 1)
      this.open.add(no)
      const give = (status: number, json: unknown) => {
        this.open.delete(no)
        const text = JSON.stringify(json ?? null)
        setTimeout(() => ok({ ok: status < 400, status, json: async () => JSON.parse(text) as unknown }), 1)
      }
      setTimeout(() => {
        if (!this.rule) return
        const said = (body ? JSON.parse(body) : {}) as Record<string, unknown>
        if (path === '/pair') give(200, { token: 't' })
        else if (path === '/hello') give(200, { off: false })
        else if (path === '/stream') give(200, { ...(this.rule.onStream(said) satisfies StreamReply), off: false })
        else if (path === '/bell' && 'bell' in this.rule) this.rule.bell(said.n, (r) => give(200, r))
        // As to a stranger: what an app says that is older than the door.
        else give(403, null)
      }, 1)
    })
  }
}
