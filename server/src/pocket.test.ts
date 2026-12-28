import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Apns, Push, Sent } from './apns.js'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { BASE, makeUser, req } = await import('./test/flow.js')
const { issueToken, revokeAll } = await import('./auth.js')
const { onTell } = await import('./live.js')
const { accountCopy, emptyState, reduce, unheld } = await import('./connector/core.js')
const { IDS } = await import('../../src/phone/alarms')
const { shownOf } = await import('../../src/phone/course')
const { widgetsOf } = await import('../../src/phone/outside').then((m) => ({ widgetsOf: m.widgetFile }))
const { siriFile } = await import('../../src/shared/siri')
const { livePush, lookNow, news, outside, phoneOf, sendWith, stateOf } = await import('./pocket.js')
type MayorlyState = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]

// An iPhone with Mayorly closed: what it is told to ring and show, and when it is told that there is something new.

const T0 = Date.UTC(2026, 11, 28, 15, 0)
const MIN = 60_000
const PHONE = 'phone-1'
const TOKEN = 'ab'.repeat(32)
const LIVE = 'cd'.repeat(64)
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const sent = (s: MayorlyState) => copy(accountCopy(unheld(s)))
const as = (s: MayorlyState, a: Action, now: number, device: string) => reduce(s, a, { now, newId: randomUUID, random: () => 0.5, device }).state
const idOf = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!.id
const file = (s: MayorlyState) => siriFile(s, PHONE, 'iPhone', `${BASE}/siri`).phone

/** An account with three tasks, and the phone at work on one of them since T0, alone or with the account knowing of it. */
function world() {
  let mac = emptyState()
  for (const text of ['do the dishes', 'water the ferns today', 'remind me to call the dentist at 6pm']) mac = as(mac, { type: 'entry/capture', text }, T0 - MIN, 'mac-1')
  let phone = as(emptyState(), { type: 'sync/replace', state: sent(mac) }, T0, PHONE)
  phone = as(phone, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartRest: true, autoStartFocus: true } }, T0, PHONE)
  const idle = phone
  phone = as(phone, { type: 'desk/claim', name: 'iPhone' }, T0, PHONE)
  phone = as(phone, { type: 'desk/deploy', mode: 'pomodoro', entryId: idOf(phone, 'do the dishes') }, T0, PHONE)
  return { mac, idle, phone }
}
/** Paused at the Mac, which has heard of the desk. */
const pausedAt = (s: MayorlyState, now: number) => {
  let mac = as(emptyState(), { type: 'sync/replace', state: sent(s) }, now, 'mac-1')
  mac = as(mac, { type: 'desk/claim', name: 'MacBook' }, now, 'mac-1')
  return as(mac, { type: 'desk/pause' }, now, 'mac-1')
}
const phoneIn = (s: MayorlyState) => phoneOf(file(s))!

async function account(s: MayorlyState, by = 'mac') {
  const id = await makeUser()
  await pool.query('INSERT INTO states (user_id, revision, state, device, updated_at) VALUES ($1, 1, $2, $3, $4)', [id, JSON.stringify(sent(s)), by, new Date()])
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${await issueToken(id, 0)}` }
  const ask = (phone: MayorlyState | string, now = Date.now()) => req('/pocket', { method: 'POST', headers, body: JSON.stringify({ phone: typeof phone === 'string' ? phone : file(phone), now }) })
  const register = (phone: MayorlyState, more: object = {}) => req('/pocket/phone', { method: 'PUT', headers, body: JSON.stringify({ token: TOKEN, built: true, writer: 'ios-one', phone: file(phone), ...more }) })
  const write = async (to: MayorlyState, device = 'mac') => {
    await pool.query('UPDATE states SET state = $2, revision = revision + 1, device = $3, updated_at = $4 WHERE user_id = $1', [id, JSON.stringify(sent(to)), device, new Date()])
    for (const tell of onTell) tell(id)
  }
  const rows = async () => (await pool.query<{ device: string; live: string | null; built: boolean }>('SELECT device, live, built FROM pockets WHERE user_id = $1', [id])).rows
  return { id, headers, ask, register, write, rows }
}

describe('what a closed phone asks for', () => {
  afterEach(() => vi.useRealTimers())

  it('is what its page would ring and show for the account as it is now, with nothing written to it', async () => {
    const w = world()
    vi.useFakeTimers({ now: T0 + 10 * MIN, toFake: ['Date'] })
    const a = await account(w.phone)
    const res = await a.ask(w.phone)
    expect(res.status).toBe(200)
    const out = (await res.json()) as { revision: number } & NonNullable<Exclude<ReturnType<typeof outside>, 'ahead'>>
    expect(out.revision).toBe(1)
    expect(out.glance).toEqual(copy(shownOf(w.phone, Date.now(), PHONE)!.show))
    expect(out.widgets).toEqual(copy(widgetsOf(w.phone, Date.now(), PHONE)))
    expect(out.ring.alarms[0]).toMatchObject({ id: 1001, at: T0 + 25 * MIN })
    expect(out.ring.clear).toEqual(expect.arrayContaining(IDS))
    // A reminder has its buttons, as the page sets it.
    expect(out.ring.alarms.find((x) => x.id >= 1201)).toMatchObject({ title: expect.stringMatching(/dentist/), action: 'task', extra: { kind: 'remind', of: idOf(w.phone, 'call the dentist') } })
    expect(out.found.map((f) => f.title).sort()).toEqual(['call the dentist', 'do the dishes', 'water the ferns'])
    expect(out.tasks.length).toBeGreaterThan(0)
    const { rows } = await pool.query<{ revision: number; state: unknown }>('SELECT revision, state FROM states WHERE user_id = $1', [a.id])
    expect(rows[0]).toEqual({ revision: 1, state: sent(w.phone) })
  })

  it('goes quiet as a computer pauses the desk, or takes it', async () => {
    const w = world()
    const out = outside(sent(pausedAt(w.phone, T0 + 10 * MIN)), phoneIn(w.phone), T0 + 11 * MIN)
    if (!out || out === 'ahead') throw new Error('no answer')
    expect(out.glance).toBeNull()
    expect(out.ring.alarms.filter((b) => b.id < 1200)).toEqual([])
    // The reminders have nothing to do with the desk.
    expect(out.ring.alarms.map((b) => b.title)).toContain('call the dentist')
  })

  it('is left as it is where the phone is ahead of the account', async () => {
    const w = world()
    vi.useFakeTimers({ now: T0 + 10 * MIN, toFake: ['Date'] })
    const a = await account(w.idle)
    // Started on the phone with no network: the account knows nothing of it.
    expect((await a.ask(w.phone)).status).toBe(409)
    expect((await a.ask(w.idle)).status).toBe(200)
  })

  it('needs a phone, a clock and a sign-in, and is not asked without end', async () => {
    const w = world()
    const a = await account(w.idle)
    for (const phone of ['', '{}', 'no', JSON.stringify({ id: 'mac-1', name: 'Mac', settings: {} }), JSON.stringify({ id: PHONE, name: 'x' })]) expect((await a.ask(phone)).status).toBe(400)
    expect((await a.ask(w.idle, Date.now() - 3 * 86_400_000)).status).toBe(400)
    expect((await req('/pocket', { method: 'POST', body: '{}' })).status).toBe(401)
    let last = 0
    for (let i = 0; i < 31; i++) last = (await a.ask(w.idle)).status
    expect(last).toBe(429)
  })
})

describe('whether a phone has to hear of it', () => {
  const of = (s: MayorlyState, now: number, p = s) => outside(sent(s), phoneIn(p), now) as Exclude<ReturnType<typeof outside>, 'ahead' | null>

  it('is not so while everything goes on as it was told, hours later too', () => {
    const { phone } = world()
    const was = of(phone, T0 + MIN)
    for (const min of [2, 24, 26, 31, 70, 140]) expect(news(was, of(phone, T0 + min * MIN), T0 + min * MIN)).toBeNull()
  })

  it('is so at once for the desk and what rings, and later for the lists', () => {
    const { phone, idle } = world()
    const now = T0 + 10 * MIN
    const was = of(phone, T0 + MIN)
    expect(news(was, of(pausedAt(phone, now), now, phone), now)).toBe('now')
    const rung = as(phone, { type: 'entry/capture', text: 'remind me to turn the soup in 20 minutes' }, now, 'mac-1')
    expect(news(was, of(rung, now, phone), now)).toBe('now')
    const more = as(phone, { type: 'entry/capture', text: 'sweep the porch today' }, now, 'mac-1')
    expect(news(was, of(more, now, phone), now)).toBe('later')
    // The task on the desk by another name.
    const called = as(phone, { type: 'entry/update', id: idOf(phone, 'do the dishes'), patch: { title: 'do all the dishes' } }, now, 'mac-1')
    expect(news(was, of(called, now, phone), now)).toBe('now')
    // An alarm has an id of its own, and a place no time at all.
    const pills = as(phone, { type: 'entry/capture', text: 'alarm in 40 minutes to take the pills' }, now, 'mac-1')
    const can = (s: MayorlyState, at: number) => outside(sent(s), { ...phoneIn(phone), loud: true, places: true }, at) as Exclude<ReturnType<typeof outside>, 'ahead' | null>
    expect(can(pills, now).ring.loud).toHaveLength(1)
    expect(news(can(phone, T0 + MIN), can(pills, now), now)).toBe('now')
    expect(news(can(pills, now), can(pills, now + 5 * MIN), now + 5 * MIN)).toBeNull()
    const shop = as(phone, { type: 'entry/update', id: idOf(phone, 'water the ferns'), patch: { place: { name: 'Garden centre', lat: 10, lng: -40, radius: 300, on: 'arrive' } } }, now, 'mac-1')
    expect(news(can(phone, T0 + MIN), can(shop, now), now)).toBe('now')
    const ledger = as(idle, { type: 'ledger/create', name: 'Garden', criterion: 'plants', glyph: 'plant' }, now, 'mac-1')
    expect(news(of(idle, now), of(ledger, now, idle), now)).toBe('later')
  })
})

describe('the lock screen as a push has it', () => {
  it('has its dates as Swift reads them, and an end once there is no desk', () => {
    const { phone } = world()
    const now = T0 + MIN
    const g = shownOf(phone, now, PHONE)!.show
    const state = stateOf(copy(g))
    expect(state).toMatchObject({ title: 'do the dishes', kind: 'Focus, round 1', paused: false, start: T0 / 1000 - 978_307_200, end: (T0 + 25 * MIN) / 1000 - 978_307_200, left: g.left / 1000 })
    expect(state.blocks).toEqual(g.blocks)
    expect(livePush(g, now)).toMatchObject({ aps: { event: 'update', timestamp: now / 1000, 'stale-date': (T0 + 25 * MIN) / 1000 + 1 } })
    expect(livePush(null, now)).toEqual({ aps: { event: 'end', timestamp: now / 1000, 'dismissal-date': now / 1000 } })
  })

  it('fits in what Apple takes, whatever the tasks are called', () => {
    const g = shownOf(world().phone, T0 + MIN, PHONE)!.show
    const long = '洗'.repeat(120)
    const body = livePush({ ...g, title: long, blocks: Array.from({ length: 6 }, () => ({ ...g.blocks![0], title: long, next: long })) } as typeof g, T0)
    expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThanOrEqual(4096)
  })
})

describe('telling a phone', () => {
  let pushes: Push[] = []
  let answer: Sent | Error = 'sent'
  const apple: Apns = {
    send: async (p) => {
      pushes.push(p)
      if (answer instanceof Error) throw answer
      return answer
    },
    close: () => {},
  }
  beforeEach(() => {
    [pushes, answer] = [[], 'sent']
    sendWith(apple)
    vi.useFakeTimers({ now: T0 + 10 * MIN, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    sendWith(null)
    vi.useRealTimers()
  })
  const kinds = () => pushes.map((p) => p.kind)
  /** Lets this much time pass, and then what that has begun come to its end. */
  const pass = async (ms: number, id: string) => {
    await vi.advanceTimersByTimeAsync(ms)
    await lookNow(id)
  }

  it('is a push with nothing in it, as something else than that phone has changed what it rings', async () => {
    const w = world()
    const a = await account(w.phone, 'ios-one')
    expect((await a.register(w.phone)).status).toBe(200)
    await pass(2000, a.id)
    expect(pushes).toEqual([])
    await a.write(pausedAt(w.phone, Date.now()))
    await pass(2000, a.id)
    expect(pushes).toEqual([{ token: TOKEN, built: true, kind: 'background', body: { aps: { 'content-available': 1 } }, until: expect.any(Number), topic: 'mayorly' }])
    // It asks, and is not told of the same again.
    expect((await a.ask(w.phone)).status).toBe(200)
    await pass(60_000, a.id)
    expect(pushes).toHaveLength(1)
  })

  it('says nothing of what the phone did itself, and is no more than one every few seconds', async () => {
    const w = world()
    const a = await account(w.idle, 'mac')
    await a.register(w.idle)
    await a.ask(w.idle)
    await a.write(w.phone, 'ios-one')
    await pass(2000, a.id)
    expect(pushes).toEqual([])
    const paused = pausedAt(w.phone, Date.now())
    await a.write(paused)
    await pass(2000, a.id)
    expect(pushes).toHaveLength(1)
    await a.write(as(paused, { type: 'entry/capture', text: 'remind me to turn the soup in 20 minutes' }, Date.now(), 'mac-1'))
    await pass(2000, a.id)
    expect(pushes).toHaveLength(1)
    await pass(8000, a.id)
    expect(pushes).toHaveLength(2)
  })

  it('waits with the lists, since iOS lets an app be woken a few times an hour', async () => {
    const w = world()
    let s = w.idle
    const a = await account(s)
    await a.register(s)
    await a.ask(s)
    for (const text of ['sweep the porch today', 'fold the laundry today']) {
      s = as(s, { type: 'entry/capture', text }, Date.now(), 'mac-1')
      await a.write(s)
      await pass(2000, a.id)
    }
    expect(kinds()).toEqual(['background'])
    await pass(31 * MIN, a.id)
    expect(kinds()).toEqual(['background', 'background'])
  })

  it("keeps a lock screen true past the end of the block, and takes the desk off it", async () => {
    const w = world()
    const a = await account(w.phone, 'ios-one')
    await a.register(w.phone, { live: LIVE })
    // The phone put up what it has written: nothing to tell it.
    await pass(20_000, a.id)
    expect(pushes).toEqual([])
    // The rest begins by itself, with nothing written since, and the next block after that.
    await pass(15 * MIN, a.id)
    expect(pushes).toEqual([expect.objectContaining({ token: LIVE, kind: 'liveactivity', body: { aps: expect.objectContaining({ event: 'update', 'content-state': expect.objectContaining({ rest: true }) }) } })])
    await pass(5 * MIN, a.id)
    expect(pushes).toHaveLength(2)
    expect(pushes[1]).toMatchObject({ kind: 'liveactivity', body: { aps: { event: 'update', 'content-state': { title: 'do the dishes' } } } })
    await a.write(pausedAt(w.phone, Date.now()))
    await pass(9000, a.id)
    expect(pushes[2]).toMatchObject({ kind: 'liveactivity', body: { aps: { event: 'end' } } })
    expect((await a.rows())[0].live).toBeNull()
    expect(kinds().slice(3)).toEqual(['background'])
  })

  it('leaves a lock screen put up a moment ago alone: the account may not have heard why yet', async () => {
    const w = world()
    const a = await account(pausedAt(w.phone, Date.now() - MIN), 'mac')
    // Resumed on the phone, whose word is on its way.
    await a.register(w.idle, { live: LIVE })
    await pass(3000, a.id)
    expect(kinds()).not.toContain('liveactivity')
    await a.write(w.phone, 'ios-one')
    await pass(20_000, a.id)
    expect(kinds()).not.toContain('liveactivity')
  })

  it('ends with a token Apple says is gone, with the sign-in and for whoever had the phone before', async () => {
    const w = world()
    const a = await account(w.phone, 'ios-one')
    await a.register(w.phone)
    await pass(2000, a.id)
    answer = 'gone'
    await a.write(pausedAt(w.phone, Date.now()))
    await pass(2000, a.id)
    expect(await a.rows()).toEqual([])

    answer = 'sent'
    await a.register(w.phone)
    const b = await account(w.idle)
    await b.register(w.idle)
    expect([await a.rows(), (await b.rows()).length]).toEqual([[], 1])
    expect((await req(`/pocket/phone/${PHONE}`, { method: 'DELETE', headers: b.headers })).status).toBe(200)
    expect(await b.rows()).toEqual([])

    // Signed out everywhere: the row may stand, but nobody is told.
    await a.register(w.phone)
    pushes = []
    await revokeAll(a.id)
    await a.write(w.idle)
    await pass(3000, a.id)
    expect(pushes).toEqual([])
  })

  it('is tried again while Apple is out of reach, and says nothing of whose phone it was', async () => {
    const w = world()
    const a = await account(w.phone, 'ios-one')
    await a.register(w.phone)
    await pass(2000, a.id)
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    answer = new Error('Apple answered 503 Shutdown')
    await a.write(pausedAt(w.phone, Date.now()))
    await pass(2000, a.id)
    expect(pushes.length).toBeGreaterThan(0)
    answer = 'sent'
    const before = pushes.length
    await pass(40_000, a.id)
    expect(pushes.length).toBe(before + 1)
    await pass(60_000, a.id)
    expect(pushes.length).toBe(before + 1)
    expect(JSON.stringify(said.mock.calls)).not.toMatch(new RegExp(`${TOKEN}|dishes|${a.id}`))
    said.mockRestore()
  })

  it('is nothing at all without a key', async () => {
    sendWith(null)
    const w = world()
    const a = await account(w.phone, 'ios-one')
    expect((await a.register(w.phone)).status).toBe(200)
    await a.write(pausedAt(w.phone, Date.now()))
    await pass(3000, a.id)
    expect(pushes).toEqual([])
    expect((await a.ask(w.phone)).status).toBe(200)
  })
})
