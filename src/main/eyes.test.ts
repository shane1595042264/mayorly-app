import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import type { Engine } from './engine'

// The eye break's shell (eyes.ts) against the real reducer: when it starts the reader, when the screens
// go black, and what happens where nobody can say whether you are in a call.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))

const { eyeRule } = await import('./eyes')
const MIN = 60_000
const dir = mkdtempSync(join(tmpdir(), 'eyes-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let files = 0

function setup(eyes: object = { on: true }, focusMin = 50, file = join(dir, `eyes${++files}.json`), linux = false) {
  let n = 0
  const newId = () => `id${++n}`
  let state: MayorlyState = sampleState(Date.now(), newId)
  const act = (a: Action) => (state = reduce(state, a, { now: Date.now(), newId, random: () => 0.5, device: 'here' }).state)
  act({ type: 'settings/update', patch: { focusMin, eyes: { when: 'focus', everyScreen: true, on: false, skipped: 'full', force: false, video: true, tell: false, ...eyes } } })
  act({ type: 'desk/claim', name: 'Here' })
  act({ type: 'entry/capture', text: 'LGL a long read', start: true })
  const at0 = Date.now()
  const at = () => Math.round((Date.now() - at0) / 1000)
  const shell = { open: false, hold: null as string | null, why: null as string | null, blind: false, idle: 3000, wanted: false, deaf: false, heard: [] as string[] }
  const screens: [number, string][] = []
  const notices: string[] = []
  const unseen: string[] = []
  const rings: [number, number, string][] = []
  const sound: [number, string][] = []
  /** What the pages of a browser hear: when a video waits, and what the sound was then. */
  const waits: [number, boolean, string][] = []
  /** And what the system tells a video of any other app. */
  const films: string[] = []
  let silent = false
  const rule = eyeRule({
    engine: { get state() { return state } } as unknown as Engine,
    device: 'here',
    // Immersive hides the pet, so there it has to be said as well.
    say: (x) => notices.push(x.immersive && x.must ? `${x.text}, whatever is open` : x.text),
    unseen: (text) => unseen.push(text),
    hold: () => shell.hold,
    open: () => shell.open,
    idle: () => shell.idle,
    busy: linux ? null : { want: (on) => (shell.wanted = !!on), why: () => shell.why, calls: () => [], ask: async () => [], hears: async () => [], blind: () => shell.blind, stop: () => (shell.wanted = false) },
    ring: (r) => rings.push([at(), r ? Math.round(r.full * 100) : -1, !r ? 'off' : r.rate > 0 ? 'fills' : r.rate < 0 ? 'drains' : 'stands']),
    covers: {
      warm: () => screens.push([at(), 'warm']),
      show: (e, every) => screens.push([at(), `black ${Math.round((e.until - Date.now()) / 1000)}s${every ? ' everywhere' : ''}${e.sound ? ' with sound' : ''}${e.skip ? '' : ', no way out'}`]),
      hide: (done) => screens.push([at(), done ? 'over' : 'gone']),
      escape: () => {},
      close: () => screens.push([at(), 'closed']),
    },
    // The helper is there from the first word to it, and takes a moment to say that the sound is back.
    mute: {
      warm: () => void (sound.at(-1)?.[1] !== 'ready' && !silent && sound.push([at(), 'ready'])),
      on: () => void ((silent = true), sound.push([at(), 'off'])),
      off(then) {
        if (!silent) return then?.()
        silent = false
        setTimeout(() => (sound.push([at(), screens.at(-1)![1].startsWith('black') ? 'back, still black' : 'back']), then?.()), 10)
      },
      cannot: () => shell.deaf,
    },
    heard: () => shell.heard.push(`${at()} ${sound.at(-1)?.[1] ?? 'as ever'}`),
    media: {
      warm: () => void (/^(ready|waits)/.test(films.at(-1) ?? '') || films.push('ready')),
      on: () => void films.push(`waits ${screens.at(-1)?.[1].slice(0, 5) ?? 'light'}`),
      off: () => void films.push(`goes on ${sound.at(-1)?.[1] ?? 'as ever'}`),
      cool: () => void (films.at(-1) === 'ready' && films.push('gone')),
    },
    rest: (on) => void (on !== waits.at(-1)?.[1] && (on || waits.length > 0) && waits.push([at(), on, sound.at(-1)?.[1] ?? 'as ever'])),
    file,
  })
  rule.start()
  return { rule, act, shell, screens, notices, unseen, rings, sound, waits, films, at }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.UTC(2026, 11, 22, 15))
  said.log.length = 0
})
afterEach(() => vi.useRealTimers())

describe('an eye break that only tells', () => {
  const tells = { on: true, when: 'always', tell: true, force: true }

  it('blacks nothing out, turns nothing off and is held by nothing: a game goes on until its player pauses it', () => {
    const w = setup(tells)
    w.act({ type: 'desk/pause' })
    Object.assign(w.shell, { open: true, hold: 'gaming mode', why: 'something full screen', idle: 0 })
    vi.advanceTimersByTime(20 * MIN + 30_000)
    expect(w.rule.ring()?.tells).toEqual({ until: null })
    expect(w.rule.says()).toBe('It is time: the 20 seconds begin once your hands rest.')
    w.shell.idle = 2000
    vi.advanceTimersByTime(1000)
    expect(w.rule.ring()?.tells?.until).toBe(Date.now() + 20_000)
    expect([w.rule.up(), w.rule.forced()]).toEqual([false, false])
    vi.advanceTimersByTime(20_000)
    expect(w.rule.ring()?.tells).toBeUndefined()
    expect([w.screens, w.sound, w.notices, w.unseen]).toEqual([[], [], ['Your eyes had their 20 seconds.'], ['Eye break: look far away for 20 seconds']])
    // The video waits for as long as you look away, and no longer.
    expect(w.waits.map(([t, on]) => [t, on])).toEqual([[1231, true], [1251, false]])
    expect(w.films).toEqual(['ready', 'waits light', 'goes on as ever'])
  })

  it('goes on counting while Mayorly is started again', () => {
    const file = join(dir, 'told.json')
    const w = setup(tells, 50, file)
    vi.advanceTimersByTime(15 * MIN)
    w.rule.stop()
    const again = setup(tells, 50, file)
    vi.advanceTimersByTime(5 * MIN + 1000)
    expect(again.rule.ring()?.tells).toEqual({ until: null })
  })

  it('Try has it told also while the break is off', () => {
    const w = setup({ ...tells, on: false })
    w.rule.now()
    expect(w.rule.ring()?.tells).toEqual({ until: null })
    vi.advanceTimersByTime(26_000)
    expect([w.screens, w.notices, w.rule.ring()]).toEqual([[], ['Your eyes had their 20 seconds.'], null])
  })
})

describe('the eye break on a computer', () => {
  it('says so, goes black at the pause, and comes back 20 seconds later', () => {
    const w = setup()
    vi.advanceTimersByTime(19 * MIN)
    expect(w.shell.wanted).toBe(false)
    vi.advanceTimersByTime(30_000)
    expect(w.shell.wanted).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(w.notices).toEqual(['Eye break at your next pause'])
    expect(w.screens).toEqual([[1200, 'warm'], [1205, 'black 20s everywhere with sound'], [1225, 'over']])
    expect(w.rule.up()).toBe(false)
    expect(w.shell.wanted).toBe(false)
  })

  it('on Linux still waits for a pause when there is no call reader', () => {
    const w = setup(undefined, undefined, undefined, true)
    w.shell.idle = 0
    vi.advanceTimersByTime(21 * MIN)
    expect(w.screens.some(([, d]) => d.startsWith('black'))).toBe(false)
    w.shell.idle = 3000
    vi.advanceTimersByTime(MIN)
    expect(w.screens.map(([, d]) => d)).toContain('black 20s everywhere with sound')
    w.rule.stop()
  })

  it('has whatever video is on wait from the black to its end, unless that is off', () => {
    const w = setup()
    vi.advanceTimersByTime(22 * MIN)
    expect(w.films).toEqual(['ready', 'waits black', 'goes on as ever'])
    const loud = setup({ on: true, force: true })
    vi.advanceTimersByTime(22 * MIN)
    // Its sound first, or its first second would be lost.
    expect(loud.films).toEqual(['ready', 'waits black', expect.stringMatching(/^goes on back/)])
    const none = setup({ on: true, video: false })
    vi.advanceTimersByTime(22 * MIN)
    expect(none.films.filter((x) => !x.startsWith('goes on'))).toEqual([])
  })

  it('does nothing at all while it is off', () => {
    const w = setup({ on: false })
    vi.advanceTimersByTime(45 * MIN)
    expect([w.screens, w.notices, w.shell.wanted]).toEqual([[], [], false])
  })

  it('waits while you are in a call, and while the reader has not said yet', () => {
    const w = setup()
    w.shell.why = 'checking'
    vi.advanceTimersByTime(22 * MIN)
    w.shell.why = 'a call'
    vi.advanceTimersByTime(8 * MIN)
    expect(w.screens).toEqual([])
    w.shell.why = null
    vi.advanceTimersByTime(MIN)
    expect(w.screens.map(([, d]) => d)).toEqual(['warm', 'black 20s everywhere with sound', 'over'])
  })

  it.each(['checking', null])('never blacks out the screen where nothing can say whether you are in a call: the pet says it is time (%s)', (by) => {
    const w = setup()
    // Before a first reading, and as an older Mac has it while Mayorly itself listens: nothing speaks against it, and nobody can say.
    w.shell.why = by
    w.shell.blind = true
    vi.advanceTimersByTime(41 * MIN)
    expect(w.screens).toEqual([])
    expect(w.notices).toEqual(['Eye break: look far away for 20 seconds', 'Eye break: look far away for 20 seconds'])
  })

  it('there the ring fills while you look away, and with a hold on it stays empty and nothing is said', () => {
    const w = setup()
    w.shell.why = 'checking'
    w.shell.blind = true
    const full = () => Math.round(w.rule.ring()!.full * 100)
    vi.advanceTimersByTime(20 * MIN + 1000)
    const seen = [full()]
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(5000)
      seen.push(full())
    }
    expect([seen, w.notices.length]).toEqual([[0, 25, 50, 75, 100], 1])
    // The next is 20 minutes from there, but in gaming mode.
    w.shell.hold = 'gaming mode'
    vi.advanceTimersByTime(25 * MIN)
    expect([full(), w.notices.length]).toEqual([0, 1])
    w.shell.hold = null
    vi.advanceTimersByTime(11_000)
    expect([full(), w.notices.length, w.screens]).toEqual([50, 2, []])
  })

  it('Skip ends it, and the next is 20 minutes from there', () => {
    const w = setup()
    vi.advanceTimersByTime(1210_000)
    expect(w.rule.up()).toBe(true)
    w.rule.skip()
    expect(w.rule.up()).toBe(false)
    expect(w.screens.at(-1)).toEqual([1210, 'gone'])
    vi.advanceTimersByTime(19 * MIN)
    expect(w.screens).toHaveLength(3)
    vi.advanceTimersByTime(2 * MIN)
    expect(w.screens.slice(3).map(([, d]) => d)).toEqual(['warm', 'black 20s everywhere with sound', 'over'])
  })

  it('skipped may count in part: the next comes as much sooner as it was short', () => {
    const w = setup({ on: true, skipped: 'part' })
    vi.advanceTimersByTime(1210_000)
    w.rule.skip()
    expect(w.rings.at(-1)).toEqual([1210, 25, 'drains'])
    vi.advanceTimersByTime(5 * MIN + 6000)
    expect(w.screens.at(-1)).toEqual([1210 + 305, 'black 20s everywhere with sound'])
  })

  it('tells the stat over the tomato as its course changes, and takes it away with the setting', () => {
    const w = setup()
    vi.advanceTimersByTime(21 * MIN)
    w.act({ type: 'desk/pause' })
    vi.advanceTimersByTime(4 * MIN)
    w.act({ type: 'desk/resume' })
    vi.advanceTimersByTime(MIN)
    expect(w.rings).toEqual([[1, 100, 'drains'], [1200, 0, 'drains'], [1205, 0, 'fills'], [1225, 100, 'drains'], [1261, 97, 'stands'], [1440, 100, 'stands'], [1501, 100, 'drains']])
    w.act({ type: 'settings/update', patch: { eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: false } } })
    vi.advanceTimersByTime(1000)
    expect([w.rings.at(-1)?.[2], w.rule.ring()]).toEqual(['off', null])
  })

  it('Try shows one with the setting off and the deck open, and only one', () => {
    const w = setup({ on: false, everyScreen: false })
    w.shell.open = true
    w.rule.now()
    w.rule.now()
    expect(w.rule.up()).toBe(true)
    vi.advanceTimersByTime(25_000)
    expect(w.screens).toEqual([[0, 'black 20s with sound'], [20, 'over']])
  })

  it('a lock ends it and starts the 20 minutes over; quitting takes the black with it', () => {
    const w = setup()
    vi.advanceTimersByTime(1210_000)
    w.rule.locked(true)
    vi.advanceTimersByTime(1000)
    expect(w.screens.at(-1)).toEqual([1211, 'gone'])
    w.rule.locked(false)
    w.rule.now()
    w.rule.stop()
    expect(w.screens.at(-1)?.[1]).toBe('closed')
    vi.advanceTimersByTime(30 * MIN)
    expect(w.screens.at(-1)?.[1]).toBe('closed')
  })

  it('says how it stands, and what a due break waits for', () => {
    const w = setup()
    vi.advanceTimersByTime(7 * MIN + 5000)
    expect(w.rule.says()).toBe('7 of 20 minutes.')
    w.shell.open = true
    vi.advanceTimersByTime(14 * MIN)
    expect(w.rule.says()).toBe('Due, and waiting: Mayorly is open.')
    w.shell.why = 'a call (us.zoom.xos is listening)'
    vi.advanceTimersByTime(1000)
    expect(w.rule.says()).toBe('Due, and waiting: a call (us.zoom.xos is listening).')
    w.act({ type: 'desk/pause' })
    vi.advanceTimersByTime(1000)
    expect(w.rule.says()).toBe('20 of 20 minutes. Not counting now: no focus block is running here.')
    w.act({ type: 'settings/update', patch: { eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: false } } })
    expect(w.rule.says()).toBe('')
    expect(w.screens).toEqual([])
  })

  it('the sound follows Sound cues', () => {
    const w = setup()
    w.act({ type: 'settings/update', patch: { sound: false } })
    vi.advanceTimersByTime(1206_000)
    expect(w.screens.at(-1)?.[1]).toBe('black 20s everywhere')
  })
})

describe('force mode', () => {
  const force = { on: true, force: true }

  it('goes black on its minute whatever is going on, with the sound off, and comes back before the chime', () => {
    const w = setup(force)
    // All there is that holds one in smart mode, at once: typing, a game, a call, the deck open, a desk with nothing on it.
    Object.assign(w.shell, { idle: 0, hold: 'a League match', why: 'a call', blind: true, open: true })
    w.act({ type: 'desk/standDown' })
    vi.advanceTimersByTime(20 * MIN + 30_000)
    expect(w.notices).toEqual(['Eye break in 5 seconds, whatever is open'])
    expect(w.screens).toEqual([[1200, 'warm'], [1205, 'black 20s everywhere with sound'], [1225, 'over']])
    expect(w.sound).toEqual([[1156, 'ready'], [1205, 'off'], [1225, 'back, still black']])
    // Nobody was asked whether there is a call. What happened meanwhile is heard once there is a sound again.
    expect([w.shell.wanted, w.shell.heard]).toEqual([false, ['1225 back, still black']])
  })

  it('has a clock of its own: blocks, rests and pauses are nothing to it, nor is an hour without a touch', () => {
    const w = setup({ ...force, when: 'focus' }, 25)
    vi.advanceTimersByTime(5 * MIN)
    w.act({ type: 'desk/pause' })
    vi.advanceTimersByTime(5 * MIN)
    w.act({ type: 'desk/resume' })
    w.act({ type: 'desk/skip' })
    w.shell.idle = 3_600_000
    vi.advanceTimersByTime(52 * MIN)
    expect(w.screens.filter(([, d]) => d.startsWith('black')).map(([t]) => t)).toEqual([1205, 2430, 3655])
  })

  it('a locked screen, or one asleep that nobody has touched since, fills the eye; a break under way ends with it', () => {
    const w = setup(force)
    vi.advanceTimersByTime(15 * MIN)
    w.rule.locked(true)
    vi.advanceTimersByTime(MIN)
    w.rule.locked(false)
    vi.advanceTimersByTime(15 * MIN)
    expect(w.screens).toEqual([])
    w.rule.dark(true)
    for (let i = 0; i < 60; i++) {
      w.shell.idle += 1000
      vi.advanceTimersByTime(1000)
    }
    expect(w.rule.ring()?.full).toBe(1)
    // Woken by a key, whether or not the system says so.
    w.shell.idle = 0
    vi.advanceTimersByTime(20 * MIN + 7000)
    expect([w.rule.up(), w.sound.at(-1)?.[1]]).toEqual([true, 'off'])
    w.rule.locked(true)
    vi.advanceTimersByTime(1010)
    expect([w.rule.up(), w.screens.at(-1)?.[1], w.sound.at(-1)?.[1]]).toEqual([false, 'gone', 'back'])
  })

  it('ends for the night: nobody there for longer than a film is nobody to look away', () => {
    const w = setup(force)
    let blacks = 0
    for (let h = 0; h < 8 * 60; h++) {
      w.shell.idle += MIN
      vi.advanceTimersByTime(MIN)
      if (h === 200) blacks = w.screens.length
    }
    expect([blacks > 20, w.screens.length]).toEqual([true, blacks])
    w.shell.idle = 0
    vi.advanceTimersByTime(20 * MIN + 7000)
    expect(w.rule.up()).toBe(true)
  })

  it('smart mode knows nothing of screens that sleep, as before', () => {
    const [w, as] = [setup(), setup()]
    for (const x of [w, as]) vi.advanceTimersByTime(15 * MIN), x.rule.says()
    w.rule.dark(true)
    vi.advanceTimersByTime(MIN)
    expect(w.rule.says()).toBe(as.rule.says())
    vi.advanceTimersByTime(20 * MIN)
    expect(w.screens.map(([, d]) => d)).toEqual(as.screens.map(([, d]) => d))
  })

  it('goes on where it was when Mayorly is started again, as by an update; smart mode starts over', () => {
    const file = join(dir, 'again.json')
    for (const [eyes, left] of [[force, '15 of 20 minutes.'], [{ on: true }, '0 of 20 minutes.']] as const) {
      const w = setup(eyes, 50, file)
      vi.advanceTimersByTime(14 * MIN)
      w.rule.stop()
      vi.advanceTimersByTime(MIN)
      const again = setup(eyes, 50, file)
      vi.advanceTimersByTime(1000)
      expect(again.rule.says()).toBe(left)
      again.rule.stop()
    }
    // Quit for longer, or by a break: from the start.
    const w = setup(force, 50, file)
    vi.advanceTimersByTime(14 * MIN)
    w.rule.stop()
    vi.advanceTimersByTime(4 * MIN)
    const late = setup(force, 50, file)
    vi.advanceTimersByTime(1000)
    expect(late.rule.says()).toBe('0 of 20 minutes.')
    late.rule.now()
    late.rule.stop()
    expect(existsSync(file)).toBe(false)
  })

  it('no room to write that down costs these minutes and nothing else: the rest of the way out is gone', () => {
    const w = setup({ on: true, force: true }, 50, join(dir, 'nowhere', 'eyes.json'))
    vi.advanceTimersByTime(12 * MIN)
    expect(() => w.rule.stop()).not.toThrow()
    expect([w.screens.at(-1)![1], said.log.at(-1)!.includes('could not be kept')]).toEqual(['closed', true])
  })

  it('Try in the moment the last one ends keeps the screen black', () => {
    const w = setup(force)
    vi.advanceTimersByTime(1225_000 + 5)
    expect(w.rule.up()).toBe(false)
    w.rule.now()
    vi.advanceTimersByTime(100)
    expect([w.rule.up(), w.rule.forced(), w.screens.at(-1)?.[1]]).toEqual([true, true, 'black 20s everywhere with sound'])
  })

  it('Skip ends it and gives the sound back at once', () => {
    const w = setup(force)
    vi.advanceTimersByTime(1207_000)
    w.rule.skip()
    expect(w.screens.at(-1)).toEqual([1207, 'gone'])
    vi.advanceTimersByTime(10)
    expect([w.sound.at(-1), w.shell.heard]).toEqual([[1207, 'back'], ['1207 back']])
  })

  it('with no skipping there is no way out but its end, or a screen that comes or goes', () => {
    const w = setup({ ...force, skipped: 'never' })
    vi.advanceTimersByTime(1207_000)
    expect(w.screens.at(-1)?.[1]).toBe('black 20s everywhere with sound, no way out')
    w.rule.skip()
    expect(w.rule.up()).toBe(true)
    w.rule.lost()
    vi.advanceTimersByTime(10)
    expect([w.rule.up(), w.screens.at(-1)?.[1], w.sound.at(-1)?.[1]]).toEqual([false, 'gone', 'back'])
  })

  it('quitting gives the sound back; Try has it too, and smart mode never touches it', () => {
    const w = setup(force)
    w.rule.now()
    expect(w.sound.at(-1)?.[1]).toBe('off')
    w.rule.stop()
    vi.advanceTimersByTime(10)
    expect([w.screens.at(-1)?.[1], w.sound.at(-1)?.[1]]).toEqual(['closed', 'back'])
    const smart = setup()
    smart.rule.now()
    vi.advanceTimersByTime(21 * MIN)
    expect([smart.screens.length > 3, smart.sound]).toEqual([true, []])
  })

  it('has a video wait from the black until the sound is back, however it ends, and not where that is turned off', () => {
    const a = setup({ on: true, force: true })
    vi.advanceTimersByTime(21 * MIN)
    expect(a.waits).toEqual([[1205, true, 'off'], [1225, false, 'back, still black']])
    a.rule.now()
    a.rule.skip()
    vi.advanceTimersByTime(1000)
    expect(a.waits.slice(2)).toEqual([[1260, true, 'off'], [1260, false, 'back']])
    a.rule.now()
    a.rule.stop()
    expect(a.waits.slice(4).map((w) => w[1])).toEqual([true, false])
    const b = setup({ on: true, force: true, video: false })
    vi.advanceTimersByTime(21 * MIN)
    expect(b.waits).toEqual([])
    const c = setup({ on: false })
    c.rule.now()
    vi.advanceTimersByTime(30_000)
    expect(c.waits.map((w) => [w[0], w[1]])).toEqual([[0, true], [20, false]])
  })

  it('turned on while a break waits in smart mode, it comes within seconds', () => {
    const w = setup()
    w.shell.open = true
    vi.advanceTimersByTime(25 * MIN)
    expect(w.screens).toEqual([])
    w.act({ type: 'settings/update', patch: { eyes: { on: true, when: 'focus', everyScreen: true, skipped: 'full', force: true, video: true, tell: false } } })
    vi.advanceTimersByTime(7000)
    expect(w.rule.up()).toBe(true)
  })

  it('says how it stands, and that the sound plays on where nothing can turn it off', () => {
    const w = setup(force)
    vi.advanceTimersByTime(7 * MIN + 5000)
    w.act({ type: 'desk/pause' })
    expect(w.rule.says()).toBe('7 of 20 minutes.')
    w.shell.deaf = true
    expect(w.rule.says()).toBe('7 of 20 minutes. The sound could not be turned off in the last break, so it played on.')
  })
})
