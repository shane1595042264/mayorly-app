import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND, MANIFEST } from './extension'
import { IN_THE_STORE } from './olderextension.fixture'
import { App, Browser, Video, type Built, type Page } from './streamroom.fixture'

// The stream's sound goes with the desk: quiet as you leave the task that watches it, heard again as you come back, with
// nobody at the page (31 December 2026, the founder: "I'm expecting it to unmute ... to mute the stream, but it was not doing
// that"). Three things had gone wrong, and none of them had a check: an update of Mayorly forgot whom it had muted, a page
// whose game is not read was asked every five seconds only, and a mute that came late hit the stream as one came back to it.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))
vi.mock('./leaguewatch', () => ({ ownLeagueMatch: async () => false, ownLeagueMatchNow: () => false }))
const { streamRule } = await import('./streamwatch')

const NOW: Built = { version: MANIFEST.version, eye: readFileSync(new URL('./stream-eye.js', import.meta.url), 'utf8'), background: BACKGROUND }
const [OLDER, BEFORE] = IN_THE_STORE
/** How long a sound may take to follow the desk: with the extension as it is here, and with those people may still have from the store. */
const SOON = { now: { quiet: 150, heard: 150 }, before: { quiet: 1_300, heard: 150 }, older: { quiet: 1_300, heard: 3_300 } }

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
  [`the store's ${BEFORE.version}`, BEFORE, SOON.before],
  [`the store's ${OLDER.version}`, OLDER, SOON.older],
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
      // Brought to the front, it puts the desk on its task by itself, once it has stayed there for a moment.
      await pass(Math.max(soon.heard, 600))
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

  it('reconnects a hidden muted page promptly after a short app outage', async () => {
    const { app, page } = await room(NOW)
    page.hide()
    app.go(app.alpha)
    await quick(() => page.video.silent)
    await pass(6 * 60_000)
    await update(app, 9000)
    app.go(app.stream)
    expect(await until(() => !page.video.silent, 1500)).not.toBeNull()
  })

  it('asks again immediately when the desk returns during an older mute reply', async () => {
    const { app, page } = await room(NOW)
    const request = app.request.bind(app)
    let held = false
    let release: () => void = () => { throw new Error('No reply is waiting') }
    let delay = true
    app.request = async (path, body) => {
      const response = await request(path, body)
      if (path !== '/stream' || !delay) return response
      delay = false
      return new Promise((ok) => { held = true; release = () => ok(response) })
    }
    app.go(app.alpha)
    await pass(20)
    expect(held).toBe(true)
    app.go(app.stream)
    await pass(20)
    release()
    await pass(10)
    expect(await until(() => !page.video.silent, 150)).not.toBeNull()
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
    const { app, page } = await room(NOW)
    app.go(app.alpha)
    await quick(() => page.video.silent)
    // Loaded anew while muted, as with a browser started again: nobody has touched this one.
    page.about.strict = true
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

  it('leaves nothing of its mute with the site: a page opened meanwhile begins heard, as it would have without Mayorly', async () => {
    const { app, browser, page } = await room(NOW)
    for (const wait of [2_000, 50, 400]) {
      app.go(app.alpha)
      await pass(wait)
      // Somebody opens another channel, in a tab of its own, and another one after a while.
      const next = browser.tab({ channel: 'another' })
      await pass(6_000)
      const later = browser.tab({ channel: 'a third' })
      expect([page.video.silent, next.video.silent, later.video.silent]).toEqual([true, false, false])
      app.go(app.stream)
      await pass(1_000)
      expect([page.video.silent, next.video.silent, later.video.silent]).toEqual([false, false, false])
    }
  })

  it('leaves with the site what the person did: muted by their own hand, the next page begins silent and stays so', async () => {
    const { app, browser, page } = await room(NOW)
    page.press()
    await pass(500)
    app.go(app.alpha)
    await pass(1_000)
    const next = browser.tab({ channel: 'another' })
    await pass(4_000)
    app.go(app.stream)
    await pass(4_000)
    expect([page.video.silent, next.video.silent]).toEqual([true, true])
  })

  it('goes quiet again with the older one too where an ad sets its sound anew', async () => {
    const { app, page } = await room(OLDER)
    app.go(app.alpha)
    await pass(1_500)
    expect(page.video.silent).toBe(true)
    // The player's own doing. The older one takes it for the person's, lets go, and says that it holds no mute.
    page.ad = true
    page.video.muted = false
    await pass(6_000)
    expect([app.on(), page.video.silent]).toEqual(['alpha', true])
    page.ad = false
    await pass(5_000)
    app.go(app.stream)
    await pass(4_000)
    expect([app.on(), page.video.silent]).toEqual(['Stream watch', false])
  })

  it('presses a player\'s button once and waits for a volume that takes its time', async () => {
    for (const rise of [40, 460, 900]) {
      const { app, page } = await room(NOW, { rise })
      app.go(app.alpha)
      await pass(2_000)
      expect([rise, page.video.silent, page.presses]).toEqual([rise, true, 1])
      app.go(app.stream)
      await pass(rise + 400)
      expect([rise, page.video.silent, page.presses]).toEqual([rise, false, 2])
      await pass(20_000)
      expect([rise, page.video.silent, page.presses]).toEqual([rise, false, 2])
    }
  })

  it('gives its sound back to a page that was loaded anew while it was muted, however long its video takes to begin', async () => {
    for (const keeps of [false, true]) for (const loads of [0, 200, 900, 2_500]) for (const after of [3_000, 300, 20]) {
      const { app, page } = await room(NOW, { keeps, loads })
      await pass(4_000)
      app.go(app.alpha)
      await pass(after)
      expect([keeps, loads, after, page.video.silent]).toEqual([keeps, loads, after, true])
      page.load()
      await pass(loads + 2_000)
      expect([keeps, loads, after, page.video.silent]).toEqual([keeps, loads, after, true])
      app.go(app.stream)
      await pass(1_500)
      expect([keeps, loads, after, app.on(), page.video.silent]).toEqual([keeps, loads, after, 'Stream watch', false])
    }
  })

  it('goes quiet though you gave it its sound a moment before you left, and its volume was still on its way', async () => {
    for (const rise of [200, 460, 900]) {
      const { app, page } = await room(NOW, { rise })
      page.press()
      await pass(3_000)
      expect(page.video.silent).toBe(true)
      page.press()
      await pass(120)
      app.go(app.alpha)
      await pass(2_500)
      expect([rise, app.on(), page.video.silent]).toEqual([rise, 'alpha', true])
      app.go(app.stream)
      await pass(2_500)
      expect([rise, app.on(), page.video.silent]).toEqual([rise, 'Stream watch', false])
    }
  })

  it('leaves alone what you gave its sound after the switch and before a late mute was there', async () => {
    const { app, browser, page } = await room(NOW)
    page.press()
    await pass(2_000)
    // The worker is put to sleep with its question open: the word takes a second or two.
    browser.sleep()
    app.go(app.alpha)
    await pass(300)
    page.press()
    await pass(200)
    expect(page.video.silent).toBe(false)
    await pass(10_000)
    expect([app.on(), page.video.silent]).toEqual(['alpha', false])
  })

  it('goes quiet though its page is loaded anew in the very moment it is told to', async () => {
    // A page in the middle of an ad takes its time, and a reload then drops whatever was on its way to it.
    for (const at of [0, 2, 4, 6, 8, 12, 20, 40, 120, 700]) {
      const { app, browser, page } = await room(NOW)
      app.go(app.alpha)
      await pass(at)
      page.load()
      await pass(6_000)
      expect(page.video.silent, `loaded anew ${at} ms after the switch`).toBe(true)
      app.go(app.stream)
      await pass(1_500)
      expect(page.video.silent, `and back again, ${at} ms`).toBe(false)
      // Given back by hand and loaded anew, it is theirs.
      app.go(app.alpha)
      await pass(1_000)
      page.press()
      await pass(1_000)
      page.load()
      await pass(6_000)
      expect(page.video.silent, `theirs, ${at} ms`).toBe(false)
      app.stop()
      for (const p of browser.pages) p.orphan()
    }
  })

  it('is quiet from its first moment where its page or its player begins anew while the desk is elsewhere', async () => {
    const { app, page } = await room(NOW)
    app.go(app.alpha)
    await pass(8_000)
    page.load()
    expect(page.video.silent).toBe(false)
    await pass(20)
    expect(page.video.silent).toBe(true)
    // A player that forgets what it was, as after an ad.
    await pass(8_000)
    page.renew({ muted: false })
    await pass(20)
    expect(page.video.silent).toBe(true)
    app.go(app.stream)
    await pass(1_000)
    expect(page.video.silent).toBe(false)
  })

  it('takes back what the older one had left with the site, as it takes its place', async () => {
    const { app, browser, page } = await room(OLDER)
    app.go(app.alpha)
    await pass(8_000)
    expect([page.video.silent, browser.tab({ channel: 'another' }).video.silent]).toEqual([true, true])
    browser.update(NOW)
    await pass(8_000)
    expect([page.video.silent, browser.tab({ channel: 'a third' }).video.silent]).toEqual([true, false])
    app.go(app.stream)
    await pass(1_000)
    expect(page.video.silent).toBe(false)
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

  it('and of the older one only what it can tell: a page silent already is no mute that failed', async () => {
    const { app, page } = await room(OLDER)
    page.press()
    await pass(8_000)
    said.log.length = 0
    app.go(app.alpha)
    await pass(20_000)
    expect(page.video.silent).toBe(true)
    expect(said.log.filter((l) => /NOT go quiet/.test(l))).toEqual([])
    expect(said.log.filter((l) => /silent already, or nothing plays/.test(l)).length).toBeGreaterThan(0)
  })
})

// What the real pages do and a made-up one did not, seen on Twitch, YouTube and Kick themselves on 31 December 2026: a mute in two
// steps, a stream that stands still as the desk goes, a small player beside a bigger silent film, another player's button before its
// own, and a page that is only passed over, or has the keyboard again because a window of Mayorly's closed.
describe('the sound of a stream, as the real pages are', () => {
  const settled = (ms = 8_000) => pass(ms)

  it.each([80, 200, 400, 900])('is heard as you come back, though you left it by Option+Q with its page in front (%i ms from the key to the switch)', async (ms) => {
    const { app, page } = await room(NOW, { steps: true })
    page.front()
    await pass(3_000)
    page.option()
    await pass(ms)
    app.go(app.alpha)
    await settled()
    expect(page.video.silent, 'quiet while away').toBe(true)
    app.go(app.stream)
    await settled()
    expect(page.video.silent, 'silent though the desk is back').toBe(false)
  })

  it('is heard again after an ad break that took the desk away while you scrolled its chat', async () => {
    const { app, page } = await room(NOW, { steps: true })
    page.front()
    await pass(3_000)
    // The wheel turns for three seconds, and the break begins in the middle of it.
    for (let t = 0; t < 3_000; t += 50) {
      if (t === 1_000) page.ad = true
      page.scroll()
      await pass(50)
    }
    await settled()
    expect([app.on(), page.video.silent]).toEqual(['alpha', true])
    page.ad = false
    await settled()
    app.go(app.stream)
    await settled()
    expect(page.video.silent, 'silent though the desk is back').toBe(false)
  })

  it.each([15_000, 90_000])('goes quiet as it plays on by itself, where it stood still as the desk left (%i ms after that)', async (ms) => {
    const { app, page } = await room(NOW)
    // A streamer whose line is gone, or the black of an eye break: longer than the question its page had open when it stopped.
    page.video.paused = true
    await pass(25_000)
    app.go(app.alpha)
    await pass(ms)
    page.video.paused = false
    await settled()
    expect(page.video.silent, 'heard though the desk is elsewhere').toBe(true)
    app.go(app.stream)
    await settled()
    expect(page.video.silent).toBe(false)
  })

  it('goes quiet in the small player, though a bigger film plays beside it without a sound', async () => {
    const { app, page } = await room(NOW)
    // Twitch's directory, as it stood there: the stream at 280 by 158, an ad at 432 by 243.
    page.video.box = { left: 250, top: 544, right: 530, bottom: 702 }
    const beside = new Video(true)
    beside.box = { left: 824, top: 644, right: 1256, bottom: 887 }
    page.videos = [page.video, beside]
    await pass(6_000)
    app.go(app.alpha)
    await settled()
    expect(page.video.silent, 'heard though the desk is elsewhere').toBe(true)
    app.go(app.stream)
    await settled()
    expect([page.video.silent, beside.silent]).toEqual([false, true])
  })

  it('goes by the button of its own player, at once, where the first one in the page is another\'s', async () => {
    const { app, page } = await room(NOW, { site: 'youtube', live: true, game: '', another: true })
    page.hide()
    app.go(app.alpha)
    expect(await until(() => page.video.silent, 500), 'quiet').not.toBeNull()
    expect(page.presses, 'by its button').toBe(1)
    await pass(7 * 60_000)
    app.go(app.stream)
    expect(await until(() => !page.video.silent, 500), 'heard').not.toBeNull()
    expect(page.presses, 'by its button').toBe(2)
  })

  it.each([300, 700, 1_200])('keeps the sound the person gave it, though the mute for leaving comes only after that (%i ms after the switch)', async (ms) => {
    const { app, browser, page } = await room(NOW)
    // Muted by their own hand while they watched.
    page.press()
    await settled()
    // Chrome ends the worker twice in a row: the page asks again only after two seconds.
    browser.sleep()
    await pass(200)
    browser.sleep()
    await pass(100)
    app.go(app.alpha)
    await pass(ms)
    // Work it is, with the stream to be heard beside it.
    page.press()
    await pass(100)
    expect(page.video.silent, 'their own press').toBe(false)
    await settled()
    expect(page.video.silent, 'muted over their own hand').toBe(false)
  })

  it.each([60, 150, 300])('stays quiet where you are, as you pass over its tab on the way to another (%i ms)', async (ms) => {
    const { app, page } = await room(NOW)
    page.hide()
    app.go(app.alpha)
    await pass(70_000)
    page.front()
    await pass(ms)
    page.hide()
    await settled()
    expect([app.on(), page.video.silent]).toEqual(['alpha', true])
    // And one that is brought to the front is, half a second later.
    page.front()
    await pass(600)
    expect([app.on(), page.video.silent]).toEqual(['Stream watch', false])
  })

  it.each([150, 400])('stays quiet where you went, though the keyboard comes back to its page as Mayorly\'s own list closes (%i ms)', async (ms) => {
    const { app, page } = await room(NOW)
    page.front()
    await pass(15_000)
    // Option+Q: the list has the keyboard while it is up. It closes, the desk moves, and the page under it has the keyboard again.
    page.blur()
    await pass(ms)
    app.gaveBack = Date.now()
    app.go(app.alpha)
    await pass(15)
    page.front()
    await settled()
    expect([app.on(), page.video.silent]).toEqual(['alpha', true])
    // Somebody who comes to it by themselves is on it.
    page.blur()
    await pass(3_000)
    page.front()
    await pass(600)
    expect([app.on(), page.video.silent]).toEqual(['Stream watch', false])
  })

  // Option+Q a few times in a moment, and a player that takes a while from each press of its button to the sound: the first to land
  // was taken for the last, the browser was blamed, and the stream stayed silent until somebody clicked its page.
  it.each([[20, 50], [40, 130], [60, 200], [100, 250]])('is heard after three switches %i ms apart, by a player that takes %i ms', async (gap, slow) => {
    const { app, page } = await room(NOW, { slow })
    app.go(app.alpha)
    await pass(20_000)
    expect(page.silent).toBe(true)
    for (const id of [app.stream, app.alpha, app.stream]) (app.go(id), await pass(gap))
    await pass(1_500)
    expect([app.on(), page.silent]).toEqual(['Stream watch', false])
    await pass(60_000)
    expect(page.silent).toBe(false)
  })

  it('leaves nothing behind of a player whose volume fades in steps as it goes quiet', async () => {
    const { app, page } = await room(NOW, { slow: 200 })
    app.go(app.alpha)
    for (const v of [0.9, 0.8, 0.7, 0.6, 0.5]) (await pass(20), (page.video.volume = v))
    await settled()
    expect(page.video.silent).toBe(true)
    app.go(app.stream)
    await settled()
    expect(page.video.silent).toBe(false)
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
    const site = older ? 'twitch' : pick(['twitch', 'twitch', 'youtube', 'kick'] as const)
    const page = browser.tab({ site, live: true, another: site === 'youtube' && pick([false, true]), steps: !older && pick([false, true]), game: pick(['Just Chatting', 'League of Legends', 'Celeste']), slow: older ? 0 : pick([0, 40, 130]), rise: older ? 0 : pick([0, 0, 200, 700]), loads: older ? 0 : pick([0, 0, 300, 1_200]), keeps: pick([false, true]) })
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
    const old = () => older && !replaced
    const stays = (when: string, where: string) => {
      if (app.on() !== where) throw new Error(`${when}: the desk went to ${app.on()} by itself, from ${where}\n${trail.slice(-9).join('\n')}\n${said.log.slice(-14).join('\n')}`)
    }
    const acts: [string, () => Promise<void> | void][] = [
      ['to the stream', () => go(app.stream)],
      ['to alpha', () => go(app.alpha)],
      ['to beta', () => go(app.beta)],
      ['to the other stream task', () => go(app.other)],
      ['to chess', () => go(app.game)],
      ['to the front', async () => {
        page.front()
        await pass(old() ? 1_200 : pick([450, 700]))
        if (watching()) ((left = false), (given = false))
      }],
      // Option+Q in the page itself: Mayorly's list has the keyboard while it is up, and then the page has it again.
      ['to alpha by the key, its page in front', async () => {
        page.front()
        await pass(old() ? 1_200 : 600)
        if (watching()) ((left = false), (given = false))
        await pass(pick([0, 900, 4_000]))
        page.option()
        await pass(pick([60, 200, 500]))
        page.blur()
        await pass(pick([40, 200, 600]))
        app.gaveBack = Date.now()
        go(app.alpha)
        await pass(pick([2, 15, 60]))
        page.front()
        await pass(old() ? 1_300 : 600)
        stays('Option+Q in its page', 'alpha')
      }],
      ['over its tab to another', async () => {
        const where = app.on()
        page.hide()
        await pass(300)
        page.front()
        await pass(pick([60, 150, 300]))
        page.hide()
        await pass(1_200)
        if (!old()) stays('its tab passed over', where)
        else if (watching()) ((left = false), (given = false))
      }],
      ['away while its line is gone', async () => {
        // Not in the very moment of its sound, where nobody can tell that from Chrome's own rule.
        await pass(300)
        page.video.paused = true
        await pass(pick([1_000, 9_000, 30_000]))
        go(pick([app.alpha, app.stream]))
        await pass(pick([300, 5_000, 30_000]))
        page.video.paused = false
      }],
      ['an ad break', async () => {
        const on = watching()
        page.ad = true
        await pass(page.hidden ? 66_000 : 6_000)
        if (on && !watching()) ((left = true), (given = false))
        page.ad = false
        await pass(page.hidden ? 66_000 : 4_000)
      }],
      ['a film played beside it', async () => {
        if (old()) return
        // No page is up within a second, in which one nobody sees has not taken the site's note of its mute back yet.
        await pass(2_000)
        const film = browser.tab({ site: 'youtube', channel: 'How to fix a tap', game: '', waits: pick([true, false]) })
        page.blur()
        film.front()
        await pass(pick([300, 1_200, 5_000]))
        film.press({ button: false })
        await pass(100)
        film.video.paused = false
        await pass(8_000)
        // YouTube's next film begins as silent as they turned the last one.
        if (film.video.silent && !(site === 'youtube' && mine === 'muted')) throw new Error(`a film somebody plays went quiet, on ${app.on()}\n${trail.slice(-9).join('\n')}\n${said.log.slice(-14).join('\n')}`)
        browser.close(film)
      }],
      ['away from the page', () => page.blur()],
      ['behind another tab', () => page.hide()],
      ['to be seen again', () => page.show()],
      ['their hand on its sound', async () => {
        // Nobody presses a button on a page they do not see, and a press brings its window to the front.
        page.front()
        // Nor before it plays: in the first second after a reload nobody can tell whose silence it is.
        while (!page.video.readyState) await pass(200)
        const soon = old() ? 3_300 : pick([150, 400, 430, 900])
        // They go by what the button shows, and their click comes a quarter of a second after they made up their mind: what
        // Mayorly does in between they have not seen.
        await pass(Math.max(0, soon - 250))
        const want = page.shown ? 'heard' : 'silent'
        await pass(Math.min(soon, 250))
        if (watching()) ((left = false), (given = false))
        page.press()
        await pass(250)
        // Not what they wanted? They look again, and press once more.
        for (let i = 0; i < 2 && page.did !== want; i++) {
          await pass(700)
          if ((page.shown ? 'silent' : 'heard') === want) break
          page.press()
          await pass(250)
        }
        if (want === 'heard') ((mine = null), (given = true))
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
      await pass(page.hidden && (!replaced || /Mayorly|asleep|line|ad/.test(what)) ? 66_000 : 9_000)
      check(`step ${i + 1}, ${what}`)
      await pass(Math.floor(rnd() * 20_000))
      check(`later, after step ${i + 1}, ${what}`)
    }
    expect(browser.most).toBeLessThan(6)
    app.stop()
  })
})
