import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onDeskId, reduce, type Action, type Id } from '@core/index'
import { WORD_FRAMES } from '../shared/streamword.fixtures'
import { BACKGROUND, MANIFEST } from './extension'
import { IN_THE_STORE } from './olderextension.fixture'
import { App, Browser, type Built, type Page } from './streamroom.fixture'

// The sound of a stream goes with the desk, and nothing else is touched by it: a film started at work, television, another
// streamer's tab. And it does so whatever became of the desk, the computer and Mayorly meanwhile. (MAYOR-208, what somebody
// found who set out to break it on 31 December 2026.) The real page script, worker and rule, as in streamroom.test.ts.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))
vi.mock('./leaguewatch', () => ({ ownLeagueMatch: async () => false, ownLeagueMatchNow: () => false }))
const { streamRule } = await import('./streamwatch')

const NOW: Built = { version: MANIFEST.version, eye: readFileSync(new URL('./stream-eye.js', import.meta.url), 'utf8'), background: BACKGROUND }
const ALL: [string, Built][] = [['the extension as it is here', NOW], ...IN_THE_STORE.map((x): [string, Built] => [`the store's ${x.version}`, x])]

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
beforeEach(() => void (vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 19, 0, 0) }), (said.log.length = 0)))
afterEach(() => void (vi.clearAllTimers(), vi.useRealTimers()))

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const how = (p: Page) => (p.silent ? 'silent' : 'heard')
const update = async (app: App, ms = 6_000) => (app.stop(), await pass(ms), app.start())
/** The computer asleep: no timer runs, and the clock is later as it wakes. */
const asleep = (ms: number) => void vi.setSystemTime(Date.now() + ms)
const couch = (app: App, title: string): Id => {
  app.act({ type: 'leisure/add', title })
  return app.state.leisure.find((l) => l.title === title)!.id
}
const streamer = (app: App, title: string): Id => {
  const id = couch(app, title)
  app.act({ type: 'entry/cue-add', id, text: 'the streamer dies' })
  return id
}
/** Somebody comes to a page and presses play on its video. */
async function plays(p: Page) {
  p.front()
  await pass(1_200)
  p.press({ button: false })
  await pass(100)
  p.video.paused = false
}
/** The desk on the stream's task, its page on the second screen. */
async function room(ext: Built, about: Parameters<Browser['tab']>[0] = {}) {
  const app = new App(streamRule)
  app.start()
  const browser = new Browser(ext, app)
  const page = browser.tab(about)
  app.go(app.stream)
  await pass(20_000)
  expect(['set up', app.on(), how(page)]).toEqual(['set up', 'Stream watch', 'heard'])
  return { app, browser, page }
}
const FILM = { site: 'youtube', channel: 'How to fix a tap', game: '' } as const

describe.each(ALL)('what is no stream of the desk is left alone, with %s', (_, ext) => {
  it.each([3, 9, 30, 60, 110, 130])('a film in a tab that was open all along, played %i s after you left the stream', async (s) => {
    const { app, browser, page } = await room(ext)
    const film = browser.tab({ ...FILM, waits: true })
    film.hide()
    await pass(10 * MINUTE)
    app.go(app.alpha)
    await pass(s * 1000)
    film.show()
    await plays(film)
    await pass(8_000)
    expect([app.on(), how(page), film.video.paused, how(film)]).toEqual(['alpha', 'silent', false, 'heard'])
  })

  it.each([3, 9, 30, 60, 110])('music that was paused for the stream and goes on %i s after you left it', async (s) => {
    const { app, browser } = await room(ext)
    app.go(app.alpha)
    await pass(3 * MINUTE)
    const music = browser.tab({ ...FILM, channel: 'Rain on a roof' })
    await pass(MINUTE)
    app.go(app.stream)
    await pass(3_000)
    music.video.paused = true
    await pass(MINUTE)
    app.go(app.alpha)
    await pass(s * 1000)
    await plays(music)
    await pass(8_000)
    expect([app.on(), music.video.paused, how(music)]).toEqual(['alpha', false, 'heard'])
  })

  it.each([30_000, 110_000])('music that stood for twenty minutes of stream, %i ms after it was left', async (ms) => {
    const app = new App(streamRule)
    app.start()
    const browser = new Browser(ext, app)
    const music = browser.tab({ ...FILM, channel: 'Rain for an hour' })
    await pass(MINUTE)
    music.video.paused = true
    browser.tab()
    app.go(app.stream)
    await pass(20 * MINUTE)
    app.go(app.alpha)
    await pass(ms)
    await plays(music)
    await pass(12_000)
    expect([app.on(), how(music)]).toEqual(['alpha', 'heard'])
  })

  it.each([1, 3, 9, 14])('a film opened in a new tab %i s after you left the stream', async (s) => {
    const { app, browser } = await room(ext)
    // Within its first minute Mayorly cannot tell it from a page it has not met yet, where an older eye does not say how old it is.
    await pass(MINUTE)
    app.go(app.alpha)
    await pass(s * 1000)
    const film = browser.tab({ ...FILM, keeps: true })
    film.front()
    await pass(12_000)
    expect([app.on(), how(film)]).toEqual(['alpha', 'heard'])
  })

  it('one picked an hour later on a page of YouTube that had none, and was looked at as you left', async () => {
    const { app, browser } = await room(ext)
    const home = browser.tab({ ...FILM, channel: 'Home' })
    home.video.paused = true
    home.videos = []
    await pass(5_000)
    app.go(app.alpha)
    await pass(4_000)
    home.front()
    await pass(3_000)
    home.blur()
    await pass(HOUR)
    // As YouTube opens it, without the page being loaded anew.
    home.front()
    await pass(2_000)
    home.press({ button: false })
    home.videos = [home.video]
    home.video.paused = false
    await pass(8_000)
    expect([app.on(), how(home)]).toEqual(['alpha', 'heard'])
  })

  it('a film after an update of Mayorly that came as you had just left', async () => {
    const { app, browser, page } = await room(ext)
    const film = browser.tab({ ...FILM, waits: true })
    film.hide()
    await pass(MINUTE)
    app.go(app.alpha)
    await pass(8_000)
    await update(app)
    await pass(40_000)
    film.show()
    await plays(film)
    await pass(8_000)
    expect([app.on(), how(page), how(film)]).toEqual(['alpha', 'silent', 'heard'])
  })
})

describe.each(ALL)('television goes with the couch, with %s', (_, ext) => {
  const tv = async () => {
    const { app, browser, page } = await room(ext)
    const football = couch(app, 'Football')
    app.go(football)
    await pass(3 * MINUTE)
    const set = browser.tab({ site: 'tv', channel: 'Home', game: '' })
    await pass(20_000)
    expect(['set up', app.on(), how(set)]).toEqual(['set up', 'Football', 'heard'])
    return { app, page, set, football }
  }
  it('is heard as you come to its couch item from the stream, and after work as well', async () => {
    const { app, set, football } = await tv()
    for (const way of [[app.stream], [app.stream, app.alpha]]) {
      for (const id of way) (app.go(id), await pass(MINUTE))
      app.go(football)
      await pass(8_000)
      expect([app.on(), how(set)]).toEqual(['Football', 'heard'])
    }
  })
  it('is heard on another couch item than the one it was left on, and silent at work', async () => {
    const { app, set } = await tv()
    const other = couch(app, 'Basketball')
    app.go(app.alpha)
    await pass(10_000)
    expect([app.on(), how(set)]).toEqual(['alpha', 'silent'])
    app.go(other)
    await pass(8_000)
    expect([app.on(), how(set)]).toEqual(['Basketball', 'heard'])
  })
})

describe.each(ALL)('two tasks that watch streams, with %s', (_, ext) => {
  const two = async (game = 'Celeste') => {
    const app = new App(streamRule)
    const [one, other] = [streamer(app, 'Watch Baldo'), streamer(app, 'Watch Cormo')]
    app.start()
    const browser = new Browser(ext, app)
    const [baldo, cormo] = [browser.tab({ channel: 'Baldo', game }), browser.tab({ channel: 'Cormo', game })]
    const sound = () => `${app.on()}: Baldo ${how(baldo)}, Cormo ${how(cormo)}`
    const at = async (id: Id, ms = 10_000) => (app.go(id), await pass(ms), sound())
    return { app, baldo, cormo, one, other, at, sound }
  }
  it('with a stream each: only the one on the desk is heard, also straight from one to the other', async () => {
    const { app, one, other, at } = await two()
    const seen = [await at(other), await at(app.alpha), await at(one), await at(app.alpha), await at(other), await at(one)]
    expect(seen).toEqual([
      // Both play as somebody sits down, and nobody has left one yet.
      'Watch Cormo: Baldo heard, Cormo heard',
      'alpha: Baldo silent, Cormo silent',
      'Watch Baldo: Baldo heard, Cormo silent',
      'alpha: Baldo silent, Cormo silent',
      'Watch Cormo: Baldo silent, Cormo heard',
      'Watch Baldo: Baldo heard, Cormo silent',
    ])
  })
  it.each(['seen', 'behind other tabs'])('with a stream each, both %s for a while: only the one of the task is heard as you come from work', async (where) => {
    const { app, baldo, cormo, one, other, at } = await two()
    await at(one, 20_000)
    if (where !== 'seen') for (const p of [baldo, cormo]) p.hide()
    await at(app.alpha, 10 * MINUTE)
    expect(await at(other, 70_000)).toBe('Watch Cormo: Baldo silent, Cormo heard')
  })
  it('the streamer dies and the desk goes to the other one: the first goes quiet', async () => {
    const { baldo, one, other, at, sound } = await two('Grand Theft Auto VI')
    await at(other)
    await at(one, 20_000)
    baldo.shows = WASTED
    await pass(2_500)
    baldo.shows = null
    await pass(15_000)
    expect(sound()).toBe('Watch Cormo: Baldo silent, Cormo heard')
  })
  it('with one stream: it is heard on either, a bigger film in the window in front or not', async () => {
    const { app, browser, page } = await room(ext)
    for (const film of [false, true]) {
      app.go(app.alpha)
      await pass(5 * MINUTE)
      if (film) {
        page.video.box = { left: 0, top: 0, right: 960, bottom: 540 }
        browser.tab(FILM).front()
      }
      await pass(20_000)
      expect(how(page)).toBe('silent')
      for (const id of [app.other, app.stream]) {
        app.go(id)
        await pass(10_000)
        expect([app.on(), how(page)]).toEqual([id === app.other ? 'Evening stream' : 'Stream watch', 'heard'])
      }
    }
  })
})

describe.each(ALL)('whatever becomes of the page and the computer, with %s', (_, ext) => {
  // With an older eye, which asks each second, a lid closed in that very second finds it not asked yet.
  it.each(ext === NOW ? [200, 400, 800, 2_000, 4_000] : [2_000, 4_000])('the lid closed %i ms after the stream was left: quiet as it is opened again', async (ms) => {
    const { app, page } = await room(ext)
    app.go(app.alpha)
    await pass(ms)
    app.dispatch({ type: 'desk/leave', at: Date.now() })
    asleep(8 * HOUR)
    await pass(3 * MINUTE)
    expect([app.on(), how(page)]).toEqual(['alpha', 'silent'])
  })
  it('closed on the stream: heard as it is opened; closed at work: heard as the stream is picked in the morning', async () => {
    const { app, page } = await room(ext)
    app.dispatch({ type: 'desk/leave', at: Date.now() })
    asleep(8 * HOUR)
    await pass(MINUTE)
    expect([app.on(), how(page)]).toEqual(['Stream watch', 'heard'])
    app.go(app.alpha)
    await pass(10 * MINUTE)
    app.dispatch({ type: 'desk/leave', at: Date.now() })
    asleep(8 * HOUR)
    await pass(5_000)
    app.go(app.stream)
    await pass(8_000)
    expect([app.on(), how(page)]).toEqual(['Stream watch', 'heard'])
  })
  it.each([45_000, 10 * MINUTE, 3 * HOUR])('Mayorly gone for %i ms, at work and on the stream', async (ms) => {
    const { app, page } = await room(ext)
    app.go(app.alpha)
    await pass(10_000)
    await update(app, ms)
    await pass(70_000)
    expect(how(page)).toBe('silent')
    app.go(app.stream)
    await pass(8_000)
    expect([app.on(), how(page)]).toEqual(['Stream watch', 'heard'])
    await update(app, ms)
    await pass(70_000)
    expect(how(page)).toBe('heard')
    app.go(app.alpha)
    await pass(8_000)
    expect([app.on(), how(page)]).toEqual(['alpha', 'silent'])
  })
  it('a player that forgets its mute, loaded anew at work', async () => {
    const { app, page } = await room(ext, { site: 'kick', forgets: true })
    app.go(app.alpha)
    await pass(8_000)
    page.load()
    await pass(8_000)
    expect(how(page)).toBe('silent')
    // And after an update of Mayorly, which no longer knows that it told it to: the page itself had said so.
    await update(app)
    await pass(20_000)
    page.load()
    await pass(12_000)
    expect([app.on(), how(page)]).toEqual(['alpha', 'silent'])
  })
  it('a long ad in a tab behind others sends you off once, and not again after you came back yourself', async () => {
    const { app, page } = await room(ext)
    page.hide()
    await pass(7 * MINUTE)
    page.ad = true
    await pass(61_000)
    expect(app.on()).not.toBe('Stream watch')
    app.go(app.stream)
    await pass(100_000)
    expect([app.on(), how(page)]).toEqual(['Stream watch', 'heard'])
  })
  it('the rules turned while it is muted: muting off is heard, the others change nothing', async () => {
    const { app, page } = await room(ext)
    const auto = (patch: object) => app.dispatch({ type: 'settings/update', patch: { autoSwitch: { ...app.state.settings.autoSwitch, ...patch } } })
    app.go(app.alpha)
    await pass(8_000)
    auto({ streamDeath: false, streamAd: false })
    await pass(8_000)
    expect(how(page)).toBe('silent')
    auto({ streamMute: false })
    await pass(8_000)
    expect(how(page)).toBe('heard')
    auto({ streamMute: true, streamDeath: true, streamAd: true })
    await pass(8_000)
    app.go(app.stream)
    await pass(8_000)
    expect(how(page)).toBe('heard')
    app.go(app.alpha)
    await pass(8_000)
    expect(how(page)).toBe('silent')
  })
})

/** A frame of GTA 6 with WASTED on it. */
const WASTED = (() => {
  const bits = gunzipSync(Buffer.from(WORD_FRAMES.find((f) => f.word === 'wasted')!.mask, 'base64'))
  const px = new Uint8ClampedArray(320 * 180 * 4).fill(60)
  for (let y = 54, k = 0; y < 126; y++) for (let x = 64; x < 256; x++, k++) if (bits[k >> 3] & (128 >> (k & 7))) px.fill(255, (y * 320 + x) * 4, (y * 320 + x) * 4 + 4)
  return px
})()

/** Everything there is that takes the desk off a stream, and brings it back. */
interface Scene { app: App; page: Page }
const phone = (app: App, ...acts: Action[]) => {
  let n = 0
  const ctx = { now: Date.now(), newId: () => `far${Date.now()}-${++n}`, random: () => 0.5, device: 'phone-1' }
  const doc = [{ type: 'desk/claim', name: 'phone' } as Action, { type: 'desk/tick' } as Action, ...acts].reduce((s, a) => reduce(s, a, ctx).state, app.state)
  app.dispatch({ type: 'sync/merge', state: JSON.parse(JSON.stringify(doc)), syncedAt: Date.now() - MINUTE, base: null, computer: true } as Action)
}
const AWAY: [string, (s: Scene) => Promise<void> | void, string | null][] = [
  ['a pick', ({ app }) => app.go(app.alpha), 'alpha'],
  ['Alt+Q', ({ app }) => app.act({ type: 'desk/switch' }), 'alpha'],
  ['a prompt', ({ app }) => ((app.auto.at = Date.now()), app.dispatch({ type: 'desk/switch', prompt: 'claude' })), 'alpha'],
  ['a stand down', ({ app }) => app.act({ type: 'desk/standDown' }), null],
  ['clearing it', ({ app }) => app.act({ type: 'leisure/clear', id: app.stream }), null],
  ['deleting it', ({ app }) => app.act({ type: 'leisure/delete', id: app.stream }), null],
  ['a phone', ({ app }) => phone(app, { type: 'desk/select', entryId: app.alpha }), 'alpha'],
  ['a phone that stands down', ({ app }) => phone(app, { type: 'desk/standDown' }), null],
  ['an ad', async ({ page }) => ((page.ad = true), await pass(2_500)), 'alpha'],
  ['a pause and a pick', async ({ app }) => (app.act({ type: 'desk/pause' }), await pass(70_000), app.go(app.alpha)), 'alpha'],
  ['another session', ({ app }) => app.act({ type: 'desk/deploy', mode: 'pomodoro', entryId: app.beta }), 'beta'],
  ['a superset', ({ app }) => {
    app.dispatch({ type: 'superset/save', superset: { id: 'ss', name: 'Two', slots: [{ id: 'a', target: { kind: 'entry', entryId: app.alpha }, minutes: 2 }, { id: 'b', target: { kind: 'entry', entryId: app.beta }, minutes: 2 }], rounds: 0, restMin: 0, roundRestMin: 0, order: 'fixed', onClear: 'next-in-ledger' } })
    app.act({ type: 'desk/select', supersetId: 'ss', mode: 'superset' } as Action)
  }, 'alpha'],
]
const BACK: [string, (s: Scene) => Promise<void> | void][] = [
  ['a pick', ({ app }) => app.go(app.stream)],
  ['a deploy', ({ app }) => app.act({ type: 'desk/deploy', mode: 'couch', leisureId: app.stream })],
  ['a phone', ({ app }) => phone(app, { type: 'desk/select', leisureId: app.stream })],
  ['its page', async ({ page }) => (page.front(), await pass(1_300))],
]
describe.each(ALL)('each way off a stream and each way back, with %s', (_, ext) => {
  const slow = ext === NOW ? 1_000 : 7_000
  it.each(AWAY.flatMap(([away, leave, to]) => BACK.map(([back, come]) => [away, back, leave, come, to] as const)))('left by %s, back by %s, with and without an update of Mayorly in between', async (away, back, leave, come, to) => {
    for (const restarts of [0, 1, 2]) {
      const app = new App(streamRule)
      app.start()
      const ticks = setInterval(() => app.rule && app.dispatch({ type: 'desk/tick' }), 1000)
      const page = new Browser(ext, app).tab()
      app.go(app.alpha)
      await pass(5_000)
      app.go(app.stream)
      await pass(20_000)
      await leave({ app, page })
      if (to) expect(['left', app.on()]).toEqual(['left', to])
      else expect(app.on()).not.toBe('Stream watch')
      await pass(slow)
      expect(['quiet', how(page)]).toEqual(['quiet', 'silent'])
      for (let i = 0; i < restarts; i++) {
        const ran = app.state.desk.status === 'running'
        await update(app)
        await pass(i + 1 < restarts ? 900 : 7_000)
        if (ran && i + 1 === restarts) app.act({ type: 'desk/resume' })
      }
      await pass(20_000)
      expect(['still quiet', how(page)]).toEqual(['still quiet', 'silent'])
      page.ad = false
      await pass(6_000)
      if (away === 'clearing it' || away === 'deleting it') app.act({ type: 'leisure/restore', id: app.stream })
      // Nobody brings the stream onto a desk that stands idle, or runs on the phone, by looking at its page.
      if (back !== 'its page' || (onDeskId(app.state) && !app.state.desk.device?.id.startsWith('phone'))) {
        await come({ app, page })
        expect(['back', app.on()]).toEqual(['back', 'Stream watch'])
        await pass(slow)
        expect(['heard', how(page)]).toEqual(['heard', 'heard'])
        await pass(30_000)
        expect(['still heard', how(page)]).toEqual(['still heard', 'heard'])
      }
      clearInterval(ticks)
      app.stop()
      vi.clearAllTimers()
    }
  })
})

it('each of two browsers goes with it, whatever extension is in it', async () => {
  const app = new App(streamRule)
  app.start()
  const pages = ALL.map(([, ext], i) => {
    const b = new Browser(ext, app)
    b.from = i * 100
    return b.tab({ channel: `someone ${i}` })
  })
  const all = () => `${app.on()}: ${pages.map(how).join(', ')}`
  app.go(app.stream)
  await pass(20_000)
  app.go(app.alpha)
  await pass(8_000)
  expect(all()).toBe('alpha: silent, silent, silent')
  await update(app)
  await pass(10_000)
  expect(all()).toBe('alpha: silent, silent, silent')
  app.go(app.stream)
  await pass(8_000)
  expect(all()).toBe('Stream watch: heard, heard, heard')
})
