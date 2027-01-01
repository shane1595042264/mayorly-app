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
  ended = false
  isConnected = true
  readyState = 4
  videoWidth = 1920
  videoHeight = 1080
  /** Where it stands in the window. */
  box = { left: 0, top: 0, right: 1600, bottom: 900 }
  /** The player it is in, for that one's own button. */
  player: { querySelector: (s: string) => unknown } | null = null
  private on = new Set<() => void>()
  /** Who hears that it stopped or plays on, which goes through the page and not through the video. */
  tells: (k: 'pause' | 'playing') => void = () => {}
  private stopped = false
  get paused() { return this.stopped }
  set paused(to) {
    if (to === this.stopped) return
    this.stopped = to
    queueMicrotask(() => this.isConnected && this.stopped === to && this.tells(to ? 'pause' : 'playing'))
  }
  /** Chrome's rule of who may be heard: one that may not is stopped as its sound comes on. */
  may: () => boolean = () => true
  constructor(private m = false, private v = 1) {}
  /** Since when nothing of it is heard. */
  quietSince = -Infinity
  /** It plays, so each look finds it further on. */
  get currentTime() { return Date.now() / 1000 }
  get muted() { return this.m }
  set muted(m) { if (m !== this.m) (this.m = m), this.changed() }
  get volume() { return this.v }
  set volume(v) { if (v !== this.v) (this.v = v), this.changed() }
  get silent() { return this.m || this.v === 0 }
  addEventListener(_: string, f: () => void) { this.on.add(f) }
  removeEventListener(_: string, f: () => void) { this.on.delete(f) }
  getBoundingClientRect() { return this.box }
  closest() { return this.player }
  play() { this.paused = false; return Promise.resolve() }
  pause() { this.paused = true }
  private changed() {
    if (this.silent && this.quietSince === Infinity) this.quietSince = Date.now()
    else if (!this.silent) this.quietSince = Infinity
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
  /** What Twitch keeps in this browser for all its pages: it writes each press of its mute button down there, and the next page begins by it. */
  kept = new Map<string, string>()
  /** And each other site for its own. */
  private others = new Map<string, Map<string, string>>()
  keptBy(host: string): Map<string, string> {
    if (host === SITES.twitch.host) return this.kept
    const own = this.others.get(host) ?? new Map<string, string>()
    this.others.set(host, own)
    return own
  }
  /** How many requests stand at the app's door just now, and the most there ever were: a browser has six lines to one address. */
  lines = 0
  most = 0
  constructor(public ext: Built, private app: App) {}

  /** Its tabs' numbers begin here: two browsers have tabs of their own. */
  from = 0
  private made = 0
  tab(o: Partial<PageAbout> = {}): Page {
    const p = new Page(this, this.from + ++this.made, { channel: 'someone', game: 'Just Chatting', site: 'twitch', slow: 0, rise: 0, steps: false, loads: 0, keeps: false, forgets: false, waits: false, live: false, another: false, strict: false, ...o })
    this.pages.push(p)
    p.load()
    return p
  }
  /** The tab is closed. */
  close(p: Page): void {
    p.gone()
    this.pages = this.pages.filter((x) => x !== p)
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

const SITES = {
  twitch: { host: 'www.twitch.tv', name: 'Twitch', button: 'player-mute-unmute-button' },
  youtube: { host: 'www.youtube.com', name: 'YouTube', button: 'ytp-mute-button' },
  // Television keeps its button out of sight, and Kick's is not known: their video is turned itself.
  tv: { host: 'tv.youtube.com', name: 'YouTube TV', button: null },
  kick: { host: 'kick.com', name: 'Kick', button: null },
} as const

interface PageAbout {
  channel: string
  site: keyof typeof SITES
  /** What the page says is played: one Mayorly reads (League, GTA), or any other, which it does not. */
  game: string
  /** How long its player takes from the press of its button to the sound, in ms. */
  slow: number
  /** How much later its volume comes back than its mute is off: on Twitch 20 to 460 ms, more now and then in an ad. */
  rise: number
  /** Its mute comes in two steps, as Twitch's and Kick's do: muted, and 4 ms later the volume at 0. */
  steps: boolean
  /** How long after it was loaded its video has a picture, in ms. Until then it is there, and nothing of it is to be seen or heard. */
  loads: number
  /** The site keeps it for the tab as well (YouTube): loaded anew, this page begins as silent as it was. */
  keeps: boolean
  /** Loaded anew it begins with its sound on, whatever it was turned to before. */
  forgets: boolean
  /** Opened with its video standing, as one leaves a page for later. */
  waits: boolean
  /** YouTube: a live stream, and no film. */
  live: boolean
  /** The first mute button in the page is another player's, left behind by the page one came from (YouTube, a channel's own film). */
  another: boolean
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
  /** A frame of its video, 320 by 180, where it shows something Mayorly reads. */
  shows: Uint8ClampedArray | null = null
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

  /** Loaded, or loaded anew: a player begins as its button was pressed last, in this page or in another one of the site's. */
  load(): void {
    const was = !this.about.forgets && (this.video && this.about.keeps ? this.video.muted : /(default|muted)\\?":true/.test(this.kept.get(this.keep) ?? ''))
    if (this.video) this.video.isConnected = false
    for (const t of this.timers.values()) clearTimeout(t.real)
    this.timers.clear()
    this.heard.clear()
    this.marks.clear()
    this.alive.is = false
    this.touched = false
    this.wants = null
    const v = (this.video = this.player(was))
    v.paused = this.about.waits
    this.videos = [v]
    if (this.about.loads) {
      v.readyState = v.videoWidth = v.videoHeight = 0
      setTimeout(() => {
        if (!v.isConnected) return
        ;[v.readyState, v.videoWidth, v.videoHeight] = [4, 1920, 1080]
        this.tell('playing')
      }, this.about.loads)
    }
    this.run()
  }
  /** Where its site writes down whether the next page begins silent. */
  private get keep(): string { return this.about.site === 'twitch' ? 'video-muted' : 'yt-player-volume' }
  private get kept(): Map<string, string> { return this.browser.keptBy(SITES[this.about.site].host) }
  /** Closed. */
  gone(): void {
    this.video.isConnected = false
    for (const t of this.timers.values()) clearTimeout(t.real)
    this.timers.clear()
    this.heard.clear()
    this.alive.is = false
  }
  private own = { querySelector: (s: string) => (SITES[this.about.site].button && s.includes(SITES[this.about.site].button!) ? { click: () => this.turn(), getClientRects: () => [1] } : null) }
  private player(muted: boolean, volume = 1): Video {
    const v = new Video(muted, volume)
    v.player = this.own
    v.tells = (k) => this.tell(k)
    if (!v.silent) v.quietSince = Infinity
    v.may = () => this.touched || !this.about.strict
    // Refused its sound as it begins, a player goes without: silent, and the site told nothing of it.
    if (!v.silent && !v.may()) v.muted = true
    return v
  }

  /** Another video in the same player, as after an ad or a hiccup: as silent as the one before it, where the player does not forget that. */
  renew({ muted = this.wants ?? this.video.muted } = {}): void {
    const was = this.video
    was.isConnected = false
    this.wants = null
    // Its volume goes with it, what was still on its way there included.
    this.video = this.player(muted, muted ? was.volume : 1)
    this.videos = [this.video]
    this.tell('playing')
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
      if (button) this.did = this.turn() ? 'silent' : 'heard'
    }, CLICK_MS)
  }
  /** Option goes down with the page in front, the first half of Option+Q: the letter is Mayorly's alone, this the page hears. */
  option(): void {
    this.tell('keydown', { type: 'keydown', isTrusted: true, key: 'Alt', altKey: true, target: { tagName: 'BODY' } })
  }
  /** The wheel over the page, which needs no window in front. */
  scroll(): void {
    this.tell('wheel', { type: 'wheel', isTrusted: true, buttons: 0 })
  }
  /** What the person's last press of the button made of it, which is not always what they saw: a player on its way takes it the other way. */
  did: 'silent' | 'heard' | null = null
  /** What is heard once the player has done what it was told last. */
  get silent(): boolean { return this.video.silent }
  /** And what its button shows meanwhile, which is what the person goes by. */
  get shown(): boolean { return this.wants ?? this.video.silent }
  /** The button: the player knows at once what it is to be, and its video follows when it gets to it. */
  private turn(): boolean {
    const v = this.video
    const to = !(this.wants ?? v.silent)
    this.wants = to
    setTimeout(() => this.kept.set(this.keep, JSON.stringify(this.about.site === 'twitch' ? { default: to } : { data: JSON.stringify({ volume: 100, muted: to }) })), 5)
    this.presses++
    const up = () => {
      if (this.wants === to) this.wants = null
      if (!v.muted && v.volume === 0) v.volume = 1
    }
    const does = () => {
      v.muted = to
      // Twitch's way: no volume either while it is muted, and that comes back a while after the mute is off.
      if (to && this.about.steps) setTimeout(() => v.muted && (v.volume = 0), 4)
      else if (to && this.about.rise) v.volume = 0
      if (!to && v.volume === 0 && this.about.rise) setTimeout(up, this.about.rise)
      else up()
    }
    if (this.about.slow) setTimeout(does, this.about.slow)
    else does()
    return to
  }
  private wants: boolean | null = null
  /** How often its button was pressed, by anybody. */
  presses = 0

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
    // Another player's button turns that one, and nothing of this.
    const button = { click: () => (this.about.another ? undefined : void this.turn()), ...box }
    const marks = this.marks
    const page = this
    const site = SITES[this.about.site]
    const document = {
      get visibilityState() { return page.hidden ? 'hidden' : 'visible' },
      get title() { return `${page.about.channel} - ${site.name}` },
      pictureInPictureElement: null, hasFocus: () => page.focused, addEventListener: on, removeEventListener: () => {},
      documentElement: { setAttribute: (k: string, v: string) => marks.set(k, v), getAttribute: (k: string) => marks.get(k) ?? null },
      querySelector: (s: string) =>
        site.button && s.includes(site.button) ? button
          : s.includes('ytp-live-badge') ? (page.about.live ? box : null)
          : s.includes('stream-game-link') ? { textContent: page.about.game }
            : s.includes('video-ad-label') ? (page.ad ? box : null)
              : null,
      querySelectorAll: () => page.videos,
    }
    const window = { addEventListener: on, removeEventListener: () => {}, top: null as unknown }
    window.top = window
    const sessionStorage = { getItem: (k: string) => page.store.get(k) ?? null, setItem: (k: string, v: string) => page.store.set(k, v), removeItem: (k: string) => page.store.delete(k) }
    const kept = this.kept
    const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) }
    const grey = new Uint8ClampedArray(320 * 180 * 4).fill(120)
    class Canvas { getContext() { return { drawImage: () => {}, getImageData: () => ({ data: page.shows ?? grey }) } } }
    const wait = (f: () => void, ms = 0) => this.again(++this.n, f, Date.now() + ms)
    const stop = (k: number) => { clearTimeout(this.timers.get(k)?.real); this.timers.delete(k) }
    const navigator = { userActivation: { get hasBeenActive() { return page.touched } } }
    new Function('chrome', 'document', 'window', 'navigator', 'location', 'sessionStorage', 'localStorage', 'innerWidth', 'innerHeight', 'OffscreenCanvas', 'setTimeout', 'clearTimeout', this.browser.ext.eye)(
      chrome, document, window, navigator, { hostname: site.host }, sessionStorage, localStorage, 1600, 900, Canvas, wait, stop)
  }
  /** The extension it came from is gone: it goes on, and every word it says fails. */
  orphan(): void {
    this.alive.is = false
  }

  private tell(k: string, e: unknown = { type: k, isTrusted: true }): void {
    for (const f of [...(this.heard.get(k) ?? [])]) f(e)
  }
  /** Chrome's own clock for a page: each second for one nobody sees, and each minute once it has been so for five, the last half minute of it in silence. */
  private again(k: number, f: () => void, due: number): number {
    clearTimeout(this.timers.get(k)?.real)
    const now = Date.now()
    const step = !this.hidden ? 0 : this.video?.silent && now - this.video.quietSince > 30_000 && now - this.hiddenSince > 5 * 60_000 ? 60_000 : 1000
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
  /** When a window of its own last gave the keyboard back. */
  gaveBack = -Infinity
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
      auto: this.auto, traceFile: null, leagueHeld: () => false, gaveBack: () => this.gaveBack,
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
