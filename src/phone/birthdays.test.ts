import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BirthdayAccess } from '../shared/bridge'

// The phone's shell pieces, which need a phone: none of them is called by the reader under test.
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(), getState: vi.fn() } }))
vi.mock('./account', () => ({ onSessionToken: vi.fn() }))
vi.mock('./platform', () => ({ deviceName: 'iPhone', readJson: vi.fn(), writeJson: vi.fn() }))

import { birthdayReader, FRESH_MS, readingOf, SETTLE_MS, type BirthdaysView } from './birthdays'

const T0 = new Date('2026-12-19T09:00:00').getTime()
const ANN = { name: 'Ann Lee', month: 3, day: 14 }

/** Every promise the reader started has settled. */
const settled = () => new Promise((r) => setImmediate(r))

interface Phone {
  /** What iOS says now. */
  access: BirthdayAccess
  /** What the person answers to iOS's question; notDetermined: put away unanswered. */
  answer?: BirthdayAccess
  on?: boolean
  signedIn?: boolean
  foreground?: boolean
  asked?: boolean
  listed?: boolean
  /** A reading that fails with this. */
  error?: string
}

/** The reader with a stand-in plugin: iOS's answer, the person, and the account's list. */
function phone(o: Phone) {
  let access = o.access
  let now = T0
  const w = { on: o.on ?? true, signedIn: o.signedIn ?? true, foreground: o.foreground ?? true, listed: o.listed ?? false, fail: false }
  const calls: string[] = []
  const kept: unknown[][] = []
  const saved: number[] = []
  let view: BirthdaysView | null = null
  const reading = () => {
    if (w.fail) throw new Error('the bridge is gone')
    if (access !== 'authorized' && access !== 'limited') return { status: access }
    return o.error ? { status: access, error: o.error } : { status: access, people: [ANN] }
  }
  const reader = birthdayReader({
    plugin: {
      status: async () => (calls.push('status'), { status: access }),
      read: async () => (calls.push('read'), reading()),
      ask: async () => {
        calls.push('ask')
        if (access === 'notDetermined') access = o.answer ?? 'authorized'
        return reading()
      },
      openSettings: async () => ({ opened: true }),
    },
    on: () => w.on,
    listed: () => w.listed,
    keep: (people) => {
      kept.push(people)
      w.listed = people.length > 0
    },
    signedIn: () => w.signedIn,
    foreground: async () => w.foreground,
    loadAsked: async () => o.asked ?? false,
    saveAsked: async (at) => void saved.push(at),
    show: (v) => (view = v),
    log: () => {},
    now: () => now,
  })
  return {
    reader,
    w,
    kept,
    saved,
    view: () => view!,
    count: (call: string) => calls.filter((c) => c === call).length,
    iosSays: (a: BirthdayAccess) => (access = a),
    later: (ms: number) => (now += ms),
  }
}

describe("birthdays from the iPhone's Contacts", () => {
  // Only the reader's own timers are faked; setImmediate stays real for `settled`.
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }))
  afterEach(() => void vi.useRealTimers())

  it('asks iOS once by itself, signed in, on screen and on, and keeps what it then reads', async () => {
    const p = phone({ access: 'notDetermined' })
    await p.reader.refresh('at launch')
    expect(p.count('ask')).toBe(1)
    expect(p.saved).toEqual([T0])
    expect(p.kept).toEqual([[ANN]])
    expect(p.view()).toMatchObject({ access: 'authorized', asked: true, asking: false, found: 1, error: null })
    p.reader.stop()
  })

  it('never asks by itself signed out, off screen, with the setting off, or once it has asked', async () => {
    for (const o of [{ signedIn: false }, { foreground: false }, { on: false }, { asked: true }]) {
      const p = phone({ access: 'notDetermined', ...o })
      await p.reader.refresh('at launch')
      expect(p.count('ask')).toBe(0)
      // The setting off sends only the empty reading, which takes out what this iPhone had.
      expect(p.kept).toEqual(o.on === false ? [[]] : [])
      p.reader.stop()
    }
  })

  it('a question put away unanswered is not put again by the app itself; Allow puts it again', async () => {
    const p = phone({ access: 'notDetermined', answer: 'notDetermined' })
    await p.reader.refresh('at launch')
    await p.reader.refresh('back on screen')
    expect(p.count('ask')).toBe(1)
    p.w.signedIn = false
    await p.reader.ask('Allow in Settings')
    expect(p.count('ask')).toBe(2)
    p.reader.stop()
  })

  it('Allow and the setting turned on only read once iOS has answered', async () => {
    const p = phone({ access: 'authorized' })
    await p.reader.ask('turned on in Settings')
    expect(p.count('ask')).toBe(0)
    expect(p.kept).toEqual([[ANN]])
    p.reader.stop()
  })

  it("reads the contacts shared with iOS 18's limited access", async () => {
    const p = phone({ access: 'limited' })
    await p.reader.refresh('at launch')
    expect(p.kept).toEqual([[ANN]])
    expect(p.view().access).toBe('limited')
    p.reader.stop()
  })

  it('sends an empty reading when Contacts are refused or restricted, or the setting is off, which takes the list out', async () => {
    for (const access of ['denied', 'restricted'] as const) {
      const listed = phone({ access, listed: true })
      await listed.reader.refresh('at launch')
      expect(listed.kept).toEqual([[]])
      listed.reader.stop()
      // With no list of its own it still sends one: the reducer lets other devices' old lists go, or writes nothing.
      const empty = phone({ access })
      await empty.reader.refresh('at launch')
      expect(empty.kept).toEqual([[]])
      empty.reader.stop()
    }
    const off = phone({ access: 'authorized', listed: true, on: false })
    await off.reader.refresh('turned off in Settings')
    expect(off.kept).toEqual([[]])
    expect(off.count('read')).toBe(0)
    off.reader.stop()
    // Nothing while iOS has not answered.
    const waiting = phone({ access: 'notDetermined', listed: true, signedIn: false })
    await waiting.reader.refresh('at launch')
    expect(waiting.kept).toEqual([])
    waiting.reader.stop()
  })

  it('keeps the list as it was when a reading fails', async () => {
    const p = phone({ access: 'authorized', listed: true, error: 'The operation could not be completed' })
    await p.reader.refresh('at launch')
    expect(p.kept).toEqual([])
    expect(p.view().error).toBe('The operation could not be completed')
    p.w.fail = true
    await p.reader.refresh('every six hours')
    expect(p.kept).toEqual([])
    expect(p.view().error).toBe('iOS did not answer')
    p.reader.stop()
  })

  it("back on screen, a fresh reading stands unless iOS's answer changed", async () => {
    const p = phone({ access: 'authorized' })
    await p.reader.refresh('at launch')
    p.later(60_000)
    await p.reader.refresh('back on screen')
    expect(p.count('read')).toBe(1)
    p.iosSays('limited')
    await p.reader.refresh('back on screen')
    expect(p.count('read')).toBe(2)
    p.later(FRESH_MS)
    await p.reader.refresh('back on screen')
    expect(p.count('read')).toBe(3)
    p.reader.stop()
  })

  it('reads a few seconds after launch, once however often it is woken meanwhile', async () => {
    const p = phone({ access: 'authorized' })
    p.reader.soon('signed in')
    p.reader.soon('back on screen')
    vi.advanceTimersByTime(SETTLE_MS - 1)
    await settled()
    expect(p.count('read')).toBe(0)
    vi.advanceTimersByTime(1)
    await settled()
    expect(p.count('read')).toBe(1)
    expect(p.kept).toEqual([[ANN]])
    p.reader.stop()
  })

  it('says when its own question is over, which the calendars wait for, and brings it on where it was still to come', async () => {
    const p = phone({ access: 'notDetermined' })
    p.reader.soon('at launch')
    expect(await p.reader.over()).toBe(true)
    expect([p.count('ask'), p.view().access]).toEqual([1, 'authorized'])
    // The look that was to come has been.
    const looks = p.count('read')
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    expect(p.count('read')).toBe(looks)
    // Put away unanswered, it was asked all the same, and does not come back by itself.
    const q = phone({ access: 'notDetermined', answer: 'notDetermined' })
    q.reader.soon('at launch')
    expect(await q.reader.over()).toBe(true)
    // Nothing to wait for signed out or with the setting off; off screen its question is still to come.
    for (const [w, over] of [[{ signedIn: false }, true], [{ on: false }, true], [{ foreground: false }, false]] as const) {
      const r = phone({ access: 'notDetermined', ...w })
      r.reader.soon('at launch')
      expect([await r.reader.over(), r.count('ask')]).toEqual([over, 0])
    }
  })

  it("takes only the plugin's own answers", () => {
    expect(readingOf({ status: 'authorized', people: [ANN] })).toEqual({ access: 'authorized', people: [ANN] })
    expect(readingOf({ status: 'limited', error: 'x'.repeat(300) })?.error).toHaveLength(200)
    expect(readingOf({ status: 'denied', people: 'Ann' })).toEqual({ access: 'denied' })
    expect(readingOf({ status: 'granted' })).toBeNull()
    expect(readingOf(null)).toBeNull()
  })
})
