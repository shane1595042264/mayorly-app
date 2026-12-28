import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action } from '@core/index'
import type { Engine } from '../engine'
import type { Seal } from '../seal'
import { calendarsOf, refusal } from '../../shared/gcal'
import type { CalApi, Grant } from './google'

vi.mock('electron', () => ({ powerMonitor: { on: () => {} }, shell: { openExternal: async () => {} } }))
const { Feeds } = await import('./feeds')
const { Refused } = await import('./google')

const RAW = [
  { id: 'dana@example.com', summary: 'dana@example.com', primary: true, accessRole: 'owner' },
  { id: 'fam', summary: 'Family', selected: true, accessRole: 'owner' },
  { id: 'club', summary: 'Climbing club', selected: true, accessRole: 'reader' },
]
const OFF = refusal(403, { error: { errors: [{ reason: 'accessNotConfigured' }], details: [{ metadata: { activationUrl: 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com' } }] } })

function world(dir = mkdtempSync(join(tmpdir(), 'feeds-'))) {
  let s = sampleState(Date.now(), () => Math.random().toString(36).slice(2))
  const w = {
    dir,
    refuse: null as Error | null,
    refuseEvents: null as Error | null,
    asked: [] as string[],
    revoked: [] as string[],
    signIns: 0,
    get s() { return s },
    edit: (_: Action) => {},
  }
  const engine = { get state() { return s }, deviceId: 'here', dispatch: (a: Action) => void (s = reduce(s, a, { now: Date.now(), newId: () => Math.random().toString(36).slice(2), random: () => 0.5, device: 'here' }).state) } as unknown as Engine
  w.edit = (a) => engine.dispatch(a)
  // Sealed as anything that is not the words themselves.
  const seal = { available: () => true, seal: (t: string) => Buffer.from(t).reverse(), open: (b: Buffer) => ({ text: Buffer.from(b).reverse().toString(), reseal: false }) } as unknown as Seal
  const api: CalApi = {
    connect: async () => ({ refresh: `r${++w.signIns}`, access: 'a' }),
    calendars: async () => {
      if (w.refuse) throw w.refuse
      return calendarsOf(RAW)
    },
    events: async (g: Grant, cal: string) => {
      w.asked.push(`${g.refresh} ${cal}`)
      if (w.refuseEvents) throw w.refuseEvents
      const t = Date.now() + 3_600_000
      return [{ id: 'x', summary: `On ${cal}`, start: { dateTime: new Date(t).toISOString() }, end: { dateTime: new Date(t + 3_600_000).toISOString() } }]
    },
    revoke: async (g: Grant) => void w.revoked.push(g.refresh),
  }
  const open = () => new Feeds(engine, seal, dir, () => {}, api)
  return { w, feeds: open(), open }
}
beforeEach(() => void vi.restoreAllMocks())

describe('Google calendars', () => {
  it('one sign-in reads the calendars that are theirs, and the rest wait for a tick', async () => {
    const { w, feeds, open } = world()
    expect(await feeds.connect()).toEqual({ ok: true, message: 'Reading 2 calendars, 2 events.' })
    expect(w.s.calendar.feeds.map((f) => f.label)).toEqual(['dana@example.com', 'Family'])
    expect(w.s.calendar.external.map((e) => e.title)).toEqual(['On dana@example.com', 'On fam'])
    const [a] = feeds.accounts()
    expect([a.email, a.cals.map((c) => !!c.feedId)]).toEqual(['dana@example.com', [true, true, false]])
    await feeds.pick(a.id, 'club', true)
    expect(w.s.calendar.external.map((e) => e.title)).toContain('On club')
    await feeds.pick(a.id, 'fam', false)
    expect(w.s.calendar.feeds.map((f) => f.label)).toEqual(['dana@example.com', 'Climbing club'])
    // What Google gave is on the disk only sealed, and there after a restart; nothing of it is in the account.
    expect(readFileSync(join(w.dir, 'cal.bin')).toString()).not.toContain('refresh')
    expect(JSON.stringify(w.s)).not.toContain('"r1"')
    w.asked.length = 0
    const later = open()
    await later.refresh()
    expect(w.asked).toEqual(['r1 dana@example.com', 'r1 club'])
    expect(later.accounts()[0].cals).toHaveLength(3)
  })

  it('a sign-in that ran out says so, keeps what was read, and goes on after another one', async () => {
    const { w, feeds } = world()
    await feeds.connect()
    await feeds.pick(feeds.accounts()[0].id, 'fam', false)
    w.refuseEvents = new Refused(refusal(400, { error: 'invalid_grant' }))
    await feeds.refresh()
    expect(w.s.calendar.external).toHaveLength(1)
    expect(w.s.calendar.feeds[0].error).toBe('Google wants you to sign in again.')
    expect(feeds.accounts()[0].error?.again).toBe(true)
    w.refuseEvents = null
    // The same account, its calendars as they were chosen.
    await feeds.connect()
    expect([feeds.accounts().length, w.s.calendar.feeds.map((f) => [f.label, f.error])]).toEqual([1, [['dana@example.com', null]]])
    expect(w.asked.at(-1)).toBe('r2 dana@example.com')
  })

  it("Google's side not turned on yet: the sign-in is kept, and a later look reads them", async () => {
    const { w, feeds } = world()
    w.refuse = new Refused(OFF)
    expect((await feeds.connect()).ok).toBe(false)
    expect(feeds.accounts()[0].error?.fix).toMatch(/^https:\/\/console\.cloud\.google\.com/)
    expect(w.s.calendar.feeds).toEqual([])
    w.refuse = null
    await feeds.refresh()
    expect([feeds.accounts()[0].email, feeds.accounts()[0].error, w.s.calendar.external.length]).toEqual(['dana@example.com', null, 2])
    expect(w.signIns).toBe(1)
  })

  it('one that a Mac or an iPhone reads itself as well goes on there once it is let go of here', async () => {
    const { w, feeds } = world()
    await feeds.connect()
    const [a] = feeds.accounts()
    const [mail, fam] = w.s.calendar.feeds.map((f) => f.id)
    expect(feeds.known()).toEqual({ [mail]: 'dana@example.com', [fam]: 'fam' })
    const by = (id: string) => w.s.calendar.feeds.find((f) => f.id === id)
    const reads = (id: string, devices: string[]) => w.edit({ type: 'calendar/feed-update', id, patch: { by: Object.fromEntries(devices.map((d) => [d, { at: Date.now(), from: d, cals: ['c'] }])) } })
    // Unticked, this computer's own reading of it stops as well; the phone's does not.
    reads(fam, ['here', 'phone'])
    await feeds.pick(a.id, 'fam', false)
    expect([by(fam)?.own, by(fam)?.by?.here.cals, by(fam)?.by?.phone.cals]).toEqual([true, [], ['c']])
    // Read by this computer alone, there is nobody left.
    await feeds.pick(a.id, 'club', true)
    const club = feeds.accounts()[0].cals.find((c) => c.id === 'club')!.feedId!
    reads(club, ['here'])
    await feeds.pick(a.id, 'club', false)
    expect(by(club)).toBeUndefined()
    // Signed out of the account, what this Mac has itself it still reads.
    reads(mail, ['here'])
    await feeds.drop(a.id)
    expect(w.s.calendar.feeds.map((f) => [f.id, f.own])).toEqual([[mail, true], [fam, true]])
  })

  it('takes over a calendar read by its secret address, and gives everything back as the account goes', async () => {
    const { w, feeds } = world()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('BEGIN:VCALENDAR\nEND:VCALENDAR'))
    expect((await feeds.add('https://calendar.google.com/calendar/ical/dana%40example.com/private-1/basic.ics', 'Mine', true)).ok).toBe(true)
    const id = w.s.calendar.feeds[0].id
    await feeds.connect()
    expect(w.s.calendar.feeds.map((f) => [f.id === id, f.label])).toEqual([[true, 'Mine'], [false, 'Family']])
    await feeds.drop(feeds.accounts()[0].id)
    expect([w.s.calendar.feeds, w.s.calendar.external, feeds.accounts(), w.revoked]).toEqual([[], [], [], ['r1']])
  })
})
