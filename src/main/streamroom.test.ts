import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND, MANIFEST } from './extension'
import { OLDER } from './olderextension.fixture'
import { App, Browser, type Built, type Page } from './streamroom.fixture'

// The stream's sound goes with the desk: quiet as you leave the task that watches it, heard again as you come back, with
// nobody at the page (31 December 2026, the founder: "I'm expecting it to unmute ... to mute the stream, but it was not doing
// that"). Three things had gone wrong, and none of them had a check: an update of Mayorly forgot whom it had muted, a page
// whose game is not read was asked every five seconds only, and a mute that came late hit the stream as one came back to it.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))
vi.mock('./leaguewatch', () => ({ ownLeagueMatch: async () => false, ownLeagueMatchNow: () => false }))
const { streamRule } = await import('./streamwatch')

const NOW: Built = { version: MANIFEST.version, eye: readFileSync(new URL('./stream-eye.js', import.meta.url), 'utf8'), background: BACKGROUND }
/** How long a sound may take to follow the desk: with the extension as it is here, and with the one people still have from the store. */
const SOON = { now: { quiet: 150, heard: 150 }, older: { quiet: 1_300, heard: 3_300 } }

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** Waits until it is so, a hundredth of a second at a time; how long that took, or null where it did not come in time. */
async function until(ok: () => boolean, most: number): Promise<number | null> {
  for (let t = 0; t <= most; t += 10) {
    if (ok()) return t
    await pass(10)
  }
  return null
}

beforeEach(() => void (vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 19, 0, 0) }), (said.log.length = 0)))
afterEach(() => void (vi.clearAllTimers(), vi.useRealTimers()))

/** A desk on the stream's task, its page on the second screen with its sound on, all of it up for a while. */
async function room(ext: Built, about: Parameters<Browser['tab']>[0] = {}) {
  const app = new App(streamRule)
  app.start()
  const browser = new Browser(ext, app)
  const page = browser.tab(about)
  app.go(app.stream)
  await pass(20_000)
  expect([app.on(), page.video.silent]).toEqual(['Stream watch', false])
  return { app, browser, page }
}
const update = async (app: App, ms = 6_000) => (app.stop(), await pass(ms), app.start())

describe.each([
  ['the extension as it is here', NOW, SOON.now],
  ['the one in the store on 31 December 2026', OLDER, SOON.older],
])('the sound of a stream, with %s', (_, ext, soon) => {
  const quiet = (p: Page) => until(() => p.video.silent, soon.quiet)
  const heard = (p: Page) => until(() => !p.video.silent, soon.heard)

  it.each(['Just Chatting', 'League of Legends', 'Grand Theft Auto VI', 'Celeste'])('goes quiet as you leave it and is heard as you come back, with nobody at the page (%s)', async (game) => {
    const { app, page } = await room(ext, { game })
    for (let i = 0; i < 4; i++) {
      app.go(app.alpha)
      expect(await quiet(page), 'quiet').not.toBeNull()
      await pass(7_000 + i * 1_300)
      expect(page.video.silent).toBe(true)
      app.go(app.stream)
      expect(await heard(page), 'heard').not.toBeNull()
      await pass(11_000 + i * 1_700)
      expect(page.video.silent).toBe(false)
    }
  })

  it('is heard as you come back after an update of Mayorly that came while it was muted (19:43)', async () => {
    const { app, page } = await room(ext)
    app.go(app.alpha)
    await pass(8_000)
    await update(app)
    await pass(60_000)
    expect(page.video.silent).toBe(true)
    app.go(app.stream)
    expect(await until(() => !page.video.silent, 3_300)).not.toBeNull()
    await pass(30_000)
    expect(page.video.silent).toBe(false)
  })

  it('and where you were on it again before that Mayorly had heard of any page', async () => {
    const { app, page } = await room(ext)
    app.go(app.alpha)
    await pass(8_000)
    await update(app)
    app.go(app.stream)
    expect(await until(() => !page.video.silent, 6_000)).not.toBeNull()
  })

  it('goes quiet though you leave it before a Mayorly just started has heard of any page', async () => {
    const { app, page } = await room(ext)
    await update(app)
    app.go(app.stream)
    await pass(300)
    app.go(app.alpha)
    expect(await until(() => page.video.silent, 6_000)).not.toBeNull()
  })

  it('never goes quiet as you come to it: a mute that was still on its way counts for nothing (19:49)', async () => {
    const { app, page } = await room(ext)
    for (const away of [20, 200, 900, 1_800, 2_600, 4_100]) {
      app.go(app.alpha)
      await pass(away)
      page.front()
      // Brought to the front, it puts the desk on its task by itself.
      await pass(soon.heard)
      expect(app.on(), `${away}`).toBe('Stream watch')
      let silent = 0
      for (let t = 0; t < 12_000; t += 100) (await pass(100), (silent += page.video.silent ? 1 : 0))
      expect(silent, `away for ${away} ms`).toBe(0)
      page.blur()
      // An eye without the bell looks once a second whether its window is in front.
      await pass(1_500)
    }
  })

  it('leaves what you set yourself: one you muted stays so, one you gave its sound back while away is heard', async () => {
    const { app, page } = await room(ext)
    page.press()
    await pass(3_000)
    for (const id of [app.alpha, app.stream, app.beta, app.stream]) {
      app.go(id)
      await pass(8_000)
      expect(page.video.silent).toBe(true)
    }
    page.press()
    await pass(3_000)
    app.go(app.alpha)
    await pass(8_000)
    expect(page.video.silent).toBe(true)
    page.press()
    await pass(20_000)
    expect(page.video.silent).toBe(false)
    app.go(app.beta)
    await pass(8_000)
    expect(page.video.silent).toBe(false)
    app.go(app.stream)
    await pass(8_000)
    expect(page.video.silent).toBe(false)
  })

  it('goes with every stream there is, and is heard on another task that watches streams too', async () => {
    const { app, browser, page } = await room(ext)
    const second = browser.tab({ channel: 'another', game: 'Chess' })
    await pass(8_000)
    app.go(app.alpha)
    await pass(6_000)
    expect([page.video.silent, second.video.silent]).toEqual([true, true])
    app.go(app.stream)
    await pass(6_000)
    expect([page.video.silent, second.video.silent]).toEqual([false, false])
    second.video.paused = true
    second.videos = []
    await pass(15_000)
    app.go(app.alpha)
    await pass(6_000)
    app.go(app.other)
    await pass(6_000)
    expect(page.video.silent).toBe(false)
  })

  it('stays quiet through an ad, a new video in the player and a reload, and is heard after each', async () => {
    const { app, page } = await room(ext)
    for (const what of [() => page.renew(), () => page.load(), () => ((page.video.volume = 0), (page.video.volume = 0.6))]) {
      app.go(app.alpha)
      await pass(8_000)
      what()
      await pass(8_000)
      expect(page.video.silent).toBe(true)
      app.go(app.stream)
      await pass(8_000)
      expect(page.video.silent).toBe(false)
    }
  })
})

describe('the sound of a stream, and the line the extension holds', () => {
  const quick = async (ok: () => boolean) => expect(await until(ok, SOON.now.heard)).not.toBeNull()

  it('follows at once on a page nobody sees, however long it has been so', async () => {
    const { app, page } = await room(NOW)
    page.hide()
    for (const away of [20_000, 7 * 60_000, 50 * 60_000]) {
      app.go(app.alpha)
      await quick(() => page.video.silent)
      await pass(away)
      app.go(app.stream)
      await quick(() => !page.video.silent)
      await pass(away)
    }
  })

  it('goes on through an update of Mayorly, a worker put to sleep and a new extension, each while the page is hidden and muted', async () => {
    const { app, browser, page } = await room(NOW)
    page.hide()
    for (const what of [() => update(app), async () => browser.sleep(), async () => browser.update({ ...NOW, version: '9.9.9' }), () => update(app, 40_000)]) {
      app.go(app.alpha)
      await quick(() => page.video.silent)
      await pass(6 * 60_000)
      await what()
      await pass(65_000)
      app.go(app.stream)
      await quick(() => !page.video.silent)
      await pass(20_000)
    }
  })

  it('takes the place of the older one in a page that is open and muted', async () => {
    const { app, browser, page } = await room(OLDER)
    app.go(app.alpha)
    await pass(6_000)
    expect(page.video.silent).toBe(true)
    browser.update(NOW)
    await pass(6_000)
    app.go(app.stream)
    await quick(() => !page.video.silent)
    await pass(5_000)
    app.go(app.alpha)
    await quick(() => page.video.silent)
  })

  it('is one line for all pages, since a browser has six to one address and a prompt needs one too', async () => {
    const { app, browser } = await room(NOW)
    for (let i = 0; i < 9; i++) browser.tab({ channel: `c${i}` })
    await pass(10_000)
    // What the pages say themselves comes at once and goes at once; none of it is held.
    browser.most = 0
    await pass(4_000)
    expect(browser.lines).toBe(1)
    app.go(app.alpha)
    await pass(2_000)
    expect(browser.pages.map((p) => p.video.silent)).toEqual(Array(10).fill(true))
  })

  it('never undoes a click that is on its way: one comes to the page by the very button that gives the sound back', async () => {
    for (const slow of [0, 40, 130]) {
      const { app, page } = await room(NOW, { slow })
      app.go(app.alpha)
      await pass(8_000)
      expect(page.video.silent).toBe(true)
      // Down on the button, which brings the window to the front and with it the desk to the stream; up again after 80 ms.
      page.press()
      page.front()
      await pass(1_000)
      expect([app.on(), page.video.silent]).toEqual(['Stream watch', false])
      await pass(10_000)
      expect(page.video.silent).toBe(false)
      // And muted by hand, a moment before the desk goes: theirs, and it stays so as they come back.
      page.press()
      await pass(100)
      app.go(app.alpha)
      await pass(6_000)
      app.go(app.stream)
      await pass(6_000)
      expect(page.video.silent).toBe(true)
    }
  })

  it('is heard at the first click where Chrome gives a page no sound before one, and plays on until then', async () => {
    const { app, page } = await room(NOW, { strict: true })
    page.press({ button: false })
    await pass(2_000)
    app.go(app.alpha)
    await quick(() => page.video.silent)
    // Loaded anew while muted, as with a browser started again: nobody has touched this one.
    page.load()
    await pass(5_000)
    app.go(app.stream)
    await pass(1_500)
    expect([page.video.paused, page.video.silent]).toEqual([false, true])
    expect(app.notices.filter((n) => /click/.test(n))).toEqual(['Twitch is silent until you click its page once'])
    page.press({ button: false })
    await pass(600)
    expect([page.video.paused, page.video.silent]).toEqual([false, false])
  })

  it('leaves alone what is opened or played while the desk is elsewhere', async () => {
    const { app, browser, page } = await room(NOW)
    app.go(app.alpha)
    await pass(3_000)
    const film = browser.tab({ channel: 'a film', game: '' })
    await pass(20_000)
    expect([page.video.silent, film.video.silent]).toEqual([true, false])
    // Nor after an update of Mayorly in the middle of it.
    await update(app)
    await pass(20_000)
    expect([page.video.silent, film.video.silent]).toEqual([true, false])
  })

  it('goes quiet though Mayorly went down for an update in the very moment the desk left', async () => {
    const { app, page } = await room(NOW, { slow: 40 })
    app.go(app.alpha)
    await update(app, 9_000)
    await pass(3_000)
    expect(page.video.silent).toBe(true)
    app.go(app.stream)
    await quick(() => !page.video.silent)
  })

  it('costs next to nothing while nothing happens', async () => {
    const { app } = await room(NOW)
    app.go(app.alpha)
    await pass(5_000)
    let asked = 0
    const was = app.request.bind(app)
    app.request = (path, body) => (asked++, was(path, body))
    await pass(60_000)
    // The bell three times a minute, a hello every two seconds while it holds a mute.
    expect(asked).toBeLessThan(40)
  })

  it('says in the log how long each took', async () => {
    const { app } = await room(NOW)
    said.log.length = 0
    app.go(app.alpha)
    await pass(3_000)
    app.go(app.stream)
    await pass(3_000)
    const lines = said.log.filter((l) => /muting|quiet|heard/.test(l))
    expect(lines).toEqual([
      '[stream] left Stream watch: muting 1 stream',
      '[stream] muting twitch',
      expect.stringMatching(/^\[stream\] twitch is quiet, 0\.0\d s after the switch$/),
      '[stream] unmuting twitch',
      expect.stringMatching(/^\[stream\] twitch is heard again, 0\.0\d s after the switch$/),
    ])
  })

  it('and says it where a player would not, which used to look the same', async () => {
    const { app, page } = await room(NOW)
    said.log.length = 0
    // A button that does nothing, on a video that stays as it is.
    Object.defineProperty(page.video, 'muted', { get: () => false, set: () => {} })
    app.go(app.alpha)
    await pass(60_000)
    // Told twice more, and then let be.
    expect(said.log.filter((l) => /quiet/.test(l))).toEqual(Array(3).fill(expect.stringMatching(/twitch did NOT go quiet, by \d\.\d\d s after the switch$/)))
  })
})

// Whole days of it, each from its seed: whatever comes in whatever order, a moment later the sound is where the desk is.
// A few each time, and as many more as are asked for: FROM=1 DAYS=2000 npx vitest run src/main/streamroom.test.ts -t 'a day'
describe('a day of streams', () => {
  const from = Number(process.env.FROM ?? 1)
  const days = Number(process.env.DAYS ?? 12)
  const seeds = Array.from({ length: days }, (_, i) => from + i)
  it.each(seeds)('a day, seed %i', async (seed) => {
    let x = seed * 2654435761 % 4294967296
    const rnd = () => ((x = (x * 1664525 + 1013904223) % 4294967296), x / 4294967296)
    const pick = <T,>(of: readonly T[]): T => of[Math.floor(rnd() * of.length)]
    const older = seed % 3 === 0
    const app = new App(streamRule)
    app.start()
    const browser = new Browser(older ? OLDER : NOW, app)
    const page = browser.tab({ game: pick(['Just Chatting', 'League of Legends', 'Celeste']), slow: older ? 0 : pick([0, 40, 130]) })
    await pass(8_000)
    /** What the person did to its sound: muted it, or gave it back while Mayorly had it muted. */
    let mine: 'muted' | null = null
    let given = false
    let replaced = !older
    const trail: string[] = []
    const began = Date.now()
    const note = (what: string) => trail.push(`${((Date.now() - began) / 1000).toFixed(2)} s ${what}: on ${app.on()}, ${page.video.silent ? 'silent' : 'heard'}${page.hidden ? ', hidden' : ''}`)
    const watching = () => app.on() === 'Stream watch' || app.on() === 'Evening stream'
    let left = false
    const check = (when: string) => {
      const want = watching() ? mine === 'muted' : mine === 'muted' || (left && !given)
      if (page.video.silent !== want) throw new Error(`${when}: on ${app.on()}, silent ${page.video.silent}, should be ${want}\n${trail.slice(-9).join('\n')}\n${said.log.slice(-14).join('\n')}`)
    }
    const go = (id: string) => {
      const was = watching()
      app.go(id)
      if (was && !watching()) ((left = true), (given = false))
      if (watching()) ((left = false), (given = false))
    }
    const acts: [string, () => Promise<void> | void][] = [
      ['to the stream', () => go(app.stream)],
      ['to alpha', () => go(app.alpha)],
      ['to beta', () => go(app.beta)],
      ['to the other stream task', () => go(app.other)],
      ['to chess', () => go(app.game)],
      ['to the front', async () => {
        page.front()
        await pass(older && !replaced ? 1_200 : 200)
        if (watching()) ((left = false), (given = false))
      }],
      ['away from the page', () => page.blur()],
      ['behind another tab', () => page.hide()],
      ['to be seen again', () => page.show()],
      ['their hand on its sound', async () => {
        // Nobody presses a button on a page they do not see, and a press brings its window to the front.
        page.front()
        await pass(older && !replaced ? 3_300 : 400)
        if (watching()) ((left = false), (given = false))
        const silent = page.video.silent
        page.press()
        await pass(250)
        if (silent) ((mine = null), (given = true))
        else ((mine = 'muted'), (given = false))
      }],
      ['a new video', () => page.renew()],
      ['a reload', () => page.load()],
      ['an update of Mayorly', () => update(app, pick([3_000, 9_000, 40_000]))],
      ['the worker asleep', () => browser.sleep()],
      ['another extension', () => ((replaced = true), browser.update({ ...NOW, version: `9.0.${Date.now()}` }))],
    ]
    for (let i = 0; i < 60; i++) {
      const [what, act] = pick(acts)
      await act()
      note(what)
      // Mostly left alone until it has settled; now and then the next thing comes at once. An update that falls into the few
      // thousandths of a second a mute takes would lose it, and the older extension has trouble of its own with haste.
      if (rnd() < 0.2 && !(older && !replaced)) {
        await pass(30 + Math.floor(rnd() * 400))
        continue
      }
      // A page nobody sees gets its timers once a minute, which the older one has nothing but.
      await pass(page.hidden && (!replaced || /Mayorly|asleep/.test(what)) ? 66_000 : 9_000)
      check(`step ${i + 1}, ${what}`)
      await pass(Math.floor(rnd() * 20_000))
      check(`later, after step ${i + 1}, ${what}`)
    }
    expect(browser.most).toBeLessThan(6)
    app.stop()
  })
})
