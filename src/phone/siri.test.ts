import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, onDeskId, reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import type { Room, Step } from '../shared/meaning'
import { siriFile, type SiriAnswer, type SiriFile } from '../shared/siri'
import type { Handed } from './siri'

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, isPluginAvailable: () => false }, registerPlugin: () => ({}) }))
vi.mock('./platform', () => ({ web: false, native: false, API_URL: '', deviceName: 'iPhone', writeJson: async () => {} }))
vi.mock('./account', () => ({ freshAccount: async () => {}, signSiri: () => {} }))
vi.mock('./live', () => ({ showDesk: async () => {} }))
vi.mock('./ai', () => ({ addLine: async () => [], pickTask: async () => null, preferred: () => null }))
vi.mock('./feedback', () => ({ submitFeedback: async () => ({}) }))
vi.mock('./store', () => ({ actAll: () => {}, current: () => emptyState() }))
vi.mock('./feel', () => ({}))
vi.mock('./updater', () => ({ updateWaitsFor: () => {} }))
const { siriNames, siriTaker } = await import('./siri')

const T0 = Date.UTC(2026, 11, 21, 15, 0)

/** The page with the native part played: commands wait there until they are done. */
function page(o: { fresh?: (w: { s: MayorlyState; now: number; waiting: Handed[] }, ms: number) => void; saves?: () => void; reads?: (room: Room, w: { now: number; talk?: string }) => Step[]; then?: (prompt: string, w: { now: number }) => object | null } = {}) {
  let n = 0
  const w = {
    s: sampleState(T0, () => `id${++n}`) as MayorlyState,
    now: T0,
    waiting: [] as Handed[],
    talk: undefined as string | undefined,
    said: [] as string[],
    options: [] as SiriAnswer['options'][],
    order: [] as string[],
    /** What an AI was given to read, and how long it had for a longer request. */
    read: [] as string[],
    had: [] as number[],
    filed: [] as number[],
    asked: [] as (boolean | undefined)[],
    letters: [] as string[],
    signed: [] as string[],
    /** The native part does not answer. */
    fails: false,
    run: (a: Action) => { w.s = reduce(w.s, a, { now: w.now, newId: () => `id${++n}`, random: () => 0.5, device: 'phone-1' }).state },
    id: (title: string) => w.s.entries.find((e) => e.title === title)!.id,
    on: () => w.s.entries.find((e) => e.id === onDeskId(w.s))?.title,
  }
  for (const text of ['write the report', 'do the dishes']) w.run({ type: 'entry/capture', text })
  w.run({ type: 'desk/claim', name: 'iPhone' })
  w.run({ type: 'desk/select', entryId: w.id('write the report') })
  const take = siriTaker({
    plugin: {
      take: async () => {
        if (w.fails) throw new Error('the bridge is gone')
        return { commands: [...w.waiting], talk: w.talk }
      },
      done: async ({ id, says, talk, options, asks }) => {
        w.asked.push(asks)
        w.order.push('done')
        w.waiting = w.waiting.filter((c) => c.id !== id)
        w.talk = talk
        w.said.push(says)
        w.options.push(options)
      },
      refresh: async () => {},
      openShortcuts: async () => {},
      addListener: async () => ({}),
    },
    state: () => w.s,
    now: () => w.now,
    act: (actions) => {
      w.order.push('act')
      actions.forEach(w.run)
    },
    add: async (line, ms) => {
      w.filed.push(ms)
      const had = new Set(w.s.entries.map((e) => e.id))
      w.run({ type: 'entry/capture', text: line })
      // By what is new: a day said in the line is no part of the title.
      return { undo: [{ type: 'entry/delete', id: w.s.entries.find((e) => !had.has(e.id))!.id }], where: 'the tray' }
    },
    fresh: async (ms) => {
      w.order.push('fresh')
      o.fresh?.(w, ms)
    },
    saved: async () => {
      w.order.push('saved')
      o.saves?.()
    },
    signed: (id) => void w.signed.push(id),
    // As in the app: asked for each time, since a key may come over from a computer and the setting may be turned off.
    get understand() {
      return o.reads && (async (room: Room) => (w.read.push(room.words), o.reads!(room, w)))
    },
    more: o.then && (async (q, read, ms) => {
      w.had.push(ms)
      const answer = o.then!(q.prompt, w)
      return answer && read(JSON.stringify(answer).replace(/\{([^{}"]+)\}/g, (_, t) => q.prompt.match(new RegExp(`^([a-z]\\d+) "${t}"`, 'm'))?.[1] ?? 'none'))
    }),
    tellMakers: async (text) => (w.letters.push(text), null),
  })
  return { ...w, w, take }
}
const say = (text: string, id = text): Handed => ({ id, kind: 'say', text })

describe('Siri with Mayorly in front', () => {
  it('has each command done on the account as it is by now, kept on the phone, then answered', async () => {
    const { w, take } = page()
    w.waiting = [say('switch to the dishes')]
    await take()
    expect([w.said, w.on(), w.waiting]).toEqual([['On do the dishes'], 'do the dishes', []])
    expect(w.order).toEqual(['fresh', 'act', 'saved', 'done'])
  })

  it('goes on with the conversation the native part kept', async () => {
    const { w, take } = page()
    w.waiting = [say('switch to the dishes'), say('undo')]
    await take()
    expect([w.said, w.on()]).toEqual([['On do the dishes', 'Back on write the report'], 'write the report'])
    w.waiting = [say('add buy milk')]
    await take()
    w.waiting = [say('undo', 'again')]
    await take()
    expect(w.said.slice(2)).toEqual(['Added to the tray: buy milk', 'Took back: buy milk'])
    w.talk = 'not json'
    w.waiting = [say('undo', 'last')]
    await take()
    expect(w.said.at(-1)).toBe('Nothing to undo')
  })

  it('does a command once, however often it is told that one waits', async () => {
    const { w, take } = page()
    w.waiting = [say('switch')]
    w.run({ type: 'desk/select', entryId: w.id('do the dishes') })
    await Promise.all([take(), take(), take()])
    expect([w.said, w.on()]).toEqual([['On write the report'], 'write the report'])
  })

  it('does not do again what the server did, when its answer was lost', async () => {
    // Nor when the server itself did not know it was done: the word of its database was lost.
    for (const sent of [true, false]) {
      const { w, take } = page({ fresh: (at) => { at.s = { ...at.s, pushes: { siri: 'c1' } } } })
      w.waiting = [{ ...say('pause', 'c1'), sent }]
      await take()
      expect([w.said, w.s.desk.status, w.waiting]).toEqual([['Done'], 'running', []])
    }
  })

  it('waits longer for the account when the server may have done it', async () => {
    const waits: number[] = []
    const { w, take } = page({ fresh: (_, ms) => void waits.push(ms) })
    w.waiting = [say('pause'), { ...say('resume'), sent: true }]
    await take()
    expect(waits).toEqual([1_500, 5_000])
  })

  it('takes back nothing after an answer that was lost: not the act before it', async () => {
    const { w, take } = page({ fresh: (at) => { if (at.waiting[0]?.sent) at.s = { ...at.s, pushes: { siri: at.waiting[0].id } } } })
    w.waiting = [say('switch to the dishes')]
    await take()
    w.waiting = [{ ...say('pause', 'c1'), sent: true }]
    await take()
    w.waiting = [say('undo')]
    await take()
    expect([w.said, w.on()]).toEqual([['On do the dishes', 'Done', 'Nothing to undo'], 'do the dishes'])
  })

  it('does nothing that was asked long ago: the phone was locked in the middle of it', async () => {
    const { w, take } = page({ fresh: (at) => { at.now += 3 * 3_600_000 } })
    w.waiting = [{ ...say('switch to the dishes'), at: T0 }]
    await take()
    expect([w.said, w.on(), w.waiting]).toEqual([['That was a while ago. Ask again'], 'write the report', []])
    const soon = page({ fresh: (at) => { at.now += 20_000 } })
    soon.w.waiting = [{ ...say('switch to the dishes'), at: T0 }]
    await soon.take()
    expect(soon.w.said).toEqual(['On do the dishes'])
  })

  it('adds a line that was asked long ago all the same, and only a line', async () => {
    const asked = async (c: Partial<Handed>) => {
      const { w, take } = page({ fresh: (at) => { at.now += 5 * 60_000 } })
      w.waiting = [{ ...say('add buy oat milk'), at: T0, ...c }]
      await take()
      return { w, take, made: w.s.entries.map((e) => e.title).filter((t) => /milk/.test(t)) }
    }
    expect((await asked({})).w.said).toEqual(['Added to the tray: buy oat milk'])
    expect((await asked({})).made).toEqual(['buy oat milk'])
    expect((await asked({ kind: 'add', text: 'oat milk' })).made).toEqual(['oat milk'])
    for (const text of ['switch to the dishes', 'done', 'pause', 'switch to the milk', 'what\'s on']) {
      const { w } = await asked({ text })
      expect([w.said, w.on(), w.s.desk.status, w.s.entries.filter((e) => !e.doneAt).length], text).toEqual([['That was a while ago. Ask again'], 'write the report', 'running', page().w.s.entries.filter((e) => !e.doneAt).length])
    }
    // "Undo" said next is of nothing: not of what was done before it.
    const { w, take } = page({ fresh: (at) => { if (at.waiting[0]?.text === 'pause') at.now += 5 * 60_000 } })
    w.waiting = [say('switch to the dishes')]
    await take()
    w.waiting = [{ ...say('pause', 'c2'), at: T0 }]
    await take()
    w.waiting = [say('undo', 'c3')]
    await take()
    expect([w.said, w.on()]).toEqual([['On do the dishes', 'That was a while ago. Ask again', 'Nothing to undo'], 'do the dishes'])
  })

  it('hears that an alarm was answered whenever that comes, claims nothing for it, and keeps the conversation', async () => {
    const w = page()
    const dishes = w.w.id('do the dishes')
    w.w.waiting = [say('add buy milk')]
    await w.take()
    const talk = w.w.talk
    w.w.now += 3 * 60 * 60_000
    w.w.waiting = [{ id: 'a1', kind: 'ring', taskId: dishes, text: 'heard', at: T0 }]
    await w.take()
    expect(w.w.s.entries.find((e) => e.id === dishes)!.heard).toBe(w.w.now)
    expect([w.w.said.at(-1), w.w.talk]).toEqual(['Heard', talk])
    const again = w.w.now + 9 * 60_000
    w.w.waiting = [{ id: 'a2', kind: 'ring', taskId: dishes, text: String(again) }, { id: 'a3', kind: 'ring', taskId: 'gone', text: 'heard' }]
    await w.take()
    expect(w.w.s.entries.find((e) => e.id === dishes)!.remindAt).toBe(again)
    expect(w.w.said.slice(-2)).toEqual(['It rings again', 'That one is over'])
    expect(w.w.on()).toBe('write the report')
  })
  it('has other words read by an AI, and never what came too late to be done', async () => {
    const reads = (r: Room): Step[] => [{ do: 'go', n: [r.tasks.findIndex((t) => t.title === 'do the dishes') + 1] }]
    const { w, take } = page({ reads })
    w.waiting = [say('okay, let me get those plates out of the way')]
    await take()
    expect([w.said, w.on(), w.read]).toEqual([['On do the dishes'], 'do the dishes', ['okay, let me get those plates out of the way']])
    const late = page({ reads, fresh: (at) => { at.now += 5 * 60_000 } })
    late.w.waiting = [{ ...say('okay, let me get those plates out of the way'), at: T0 }, { ...say('my back hurts, a break', 'c2'), at: T0 }]
    await late.take()
    expect([late.w.said, late.w.on(), late.w.read]).toEqual([['That was a while ago. Ask again', 'That was a while ago. Ask again'], 'write the report', []])
  })

  it('moves nothing when the phone was locked while the AI read', async () => {
    const { w, take } = page({ reads: (r, at) => ((at.now += 2 * 3_600_000), [{ do: 'go', n: [r.tasks.findIndex((t) => t.title === 'do the dishes') + 1] }]) })
    w.waiting = [{ ...say('kitchen duty it is'), at: T0 }]
    await take()
    expect([w.said, w.on(), w.waiting]).toEqual([['That was a while ago. Ask again'], 'write the report', []])
  })

  it('leaves the conversation of a command the server did meanwhile', async () => {
    const theirs = JSON.stringify({ last: { at: T0, undo: [{ type: 'entry/delete', id: 'x' }], says: 'theirs' } })
    const { w, take } = page({ reads: (r, at) => ((at.talk = theirs), [{ do: 'go', n: [r.tasks.findIndex((t) => t.title === 'do the dishes') + 1] }]) })
    w.waiting = [say('kitchen duty it is')]
    await take()
    expect([w.said, w.on(), w.talk]).toEqual([['On do the dishes'], 'do the dishes', theirs])
  })

  it('does what was sent and never arrived, and has the push say so', async () => {
    const { w, take } = page({ fresh: (at) => { at.s = { ...at.s, pushes: { siri: 'c0' } } } })
    w.waiting = [{ ...say('pause', 'c1'), sent: true }, say('resume', 'c2')]
    await take()
    expect([w.said, w.signed]).toEqual([['Paused', 'Going again'], ['c1']])
  })

  it('does a longer request in what is left of her time, asks back, and takes the answer', async () => {
    const { w, take } = page({
      fresh: (at) => { at.now += 1_000 },
      reads: (_, at) => ((at.now += 2_000), [{ do: 'more', text: '' }]),
      then: (prompt) => (/noon/.test(prompt) ? { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] } : { ask: 'What time on Friday?' }),
    })
    w.waiting = [{ ...say('put lunch with Mike on Friday'), at: T0 }]
    await take()
    w.waiting = [{ ...say('oh, around noon', 'c2'), at: w.now }]
    await take()
    expect([w.said, w.asked]).toEqual([['What time on Friday?', 'On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM'], [true, undefined]])
    // Thirteen seconds in all, less what the account and the first reading took; an answer goes to the second one straight away.
    // And a second is left for what is still to be done with it.
    expect([w.had, w.read]).toEqual([[9_000, 11_000], ['put lunch with Mike on Friday']])
    expect(w.s.calendar.events.map((e) => e.title)).toEqual(['Lunch with Mike'])
    w.waiting = [say('undo', 'c3')]
    await take()
    expect(w.s.calendar.events).toEqual([])
  })

  it('files a line in what is left of her time, five seconds at most and one at least', async () => {
    for (const [takes, ms] of [[0, 5_000], [9_000, 4_000], [12_500, 1_000]] as const) {
      const { w, take } = page({ reads: () => [], then: (_, at) => ((at.now += takes), {}) })
      w.waiting = [{ ...say('add buy stamps tomorrow'), at: T0 }]
      await take()
      expect([w.filed, w.said], String(takes)).toEqual([[ms], ['Added to the tray: buy stamps tomorrow']])
    }
  })

  it('changes nothing by a longer request that came too late, before or while an AI read it', async () => {
    const then = () => ({ do: [{ op: 'edit', id: '{do the dishes}', estimate_min: 45 }] })
    const reads = (): Step[] => [{ do: 'more', text: '' }]
    const before = page({ reads, then, fresh: (at) => { at.now += 5 * 60_000 } })
    before.w.waiting = [{ ...say('the dishes are more like 45 minutes'), at: T0 }]
    await before.take()
    const during = page({ reads, then: (_, at) => ((at.now += 2 * 3_600_000), then()) })
    during.w.waiting = [{ ...say('the dishes are more like 45 minutes'), at: T0 }]
    await during.take()
    for (const { w } of [before, during]) expect([w.said, w.s.entries.find((e) => e.title === 'do the dishes')!.estimateMin]).toEqual([['That was a while ago. Ask again'], null])
    expect([before.w.had, during.w.had.length]).toEqual([[], 1])
  })

  it('sends a word for its makers once it was read back and a yes was said', async () => {
    const { w, take } = page({ reads: () => [{ do: 'more', text: '' }], then: () => ({ do: [{ op: 'feedback', text: 'The eye is too small.' }] }) })
    w.waiting = [say('tell your makers the eye is too small')]
    await take()
    expect([w.said, w.asked, w.letters]).toEqual([['Send this to Mayorly\'s makers: "The eye is too small."?'], [true], []])
    w.waiting = [say('yes')]
    await take()
    expect([w.said.at(-1), w.letters]).toEqual(['Sent. Thank you', ['The eye is too small.']])
  })

  it('passes on what Siri has to ask', async () => {
    const { w, take } = page()
    w.run({ type: 'entry/capture', text: 'dry the dishes' })
    w.waiting = [say('the dishes')]
    await take()
    expect(w.said).toEqual(['Which one?'])
    expect(w.options[0]!.map((c) => c.title).sort()).toEqual(['do the dishes', 'dry the dishes'])
  })

  it('answers though the phone could not write it down, and goes on after a call that failed', async () => {
    const { w, take } = page({ saves: () => { throw new Error('disk full') } })
    w.waiting = [say('pause')]
    await take()
    expect([w.said, w.s.desk.status]).toEqual([['Paused'], 'paused'])
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    w.fails = true
    await take()
    expect(quiet).toHaveBeenCalledTimes(1)
    quiet.mockRestore()
    w.fails = false
    w.waiting = [say('resume')]
    await take()
    expect(w.said).toEqual(['Paused', 'Going again'])
  })
})

describe('what Siri reads while no page runs', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is where to ask, this phone as the server needs it, and the names', () => {
    const { w } = page()
    const here = { kept: ['shortRestMin' as const], account: { shortRestMin: 5 }, own: {} }
    const f = siriFile({ ...w.s, here }, 'phone-1', 'iPhone', 'https://x.test/siri')
    expect(f).toMatchObject({ v: 1, url: 'https://x.test/siri', tasks: [{ title: 'write the report' }, { title: 'do the dishes' }] })
    // With when somebody last did anything on it: the server does nothing on a document that has not heard of that.
    expect(JSON.parse(f.phone)).toEqual({ id: 'phone-1', name: 'iPhone', settings: JSON.parse(JSON.stringify(w.s.settings)), here, orders: [], told: T0, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
    // Nothing of what is on the lists but the names.
    expect(JSON.stringify(f).length).toBeLessThan(20_000)
  })

  it('is written once changes rest, and Siri told of names alone', async () => {
    const { w } = page()
    const written: SiriFile[] = []
    let told = 0
    const names = siriNames(() => siriFile(w.s, 'phone-1', 'iPhone', ''), async (f) => void written.push(f), async () => void told++)
    await names.now()
    expect([written.length, told]).toEqual([1, 1])
    for (let i = 0; i < 5; i++) names.soon()
    await vi.advanceTimersByTimeAsync(5_000)
    expect([written.length, told]).toEqual([1, 1])
    w.run({ type: 'settings/update', patch: { shortRestMin: 7 } })
    names.soon()
    await vi.advanceTimersByTimeAsync(5_000)
    expect([written.length, told]).toEqual([2, 1])
    w.run({ type: 'entry/capture', text: 'buy milk' })
    names.soon()
    await names.now()
    await vi.advanceTimersByTimeAsync(5_000)
    expect([written.length, told, written[2].tasks.length]).toEqual([3, 2, 3])
  })

  it('is written again after a try that failed', async () => {
    const { w } = page()
    let fails = true
    let wrote = 0
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const names = siriNames(() => siriFile(w.s, 'phone-1', 'iPhone', ''), async () => { if (fails) throw new Error('locked'); wrote++ }, async () => {})
    await names.now()
    fails = false
    await names.now()
    expect(wrote).toBe(1)
    quiet.mockRestore()
  })
})
