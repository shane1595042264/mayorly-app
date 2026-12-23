import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Room, Step } from '../../src/shared/meaning'

vi.mock('./db.js', () => import('./test/db.js'))
const { understand } = vi.hoisted(() => ({ understand: vi.fn<(userId: string, room: Room) => Promise<Step[] | null>>() }))
vi.mock('./reader.js', () => ({ understand }))

const { app } = await import('./app.js')
const { pool } = await import('./db.js')
const { issueToken } = await import('./auth.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { accountCopy, balance, emptyState, onDeskId, reduce, unheld } = await import('./connector/core.js')
const { alarmsOf } = await import('../../src/phone/alarms')
const { glanceOf } = await import('../../src/phone/glance')
const { actOnPhone } = await import('../../src/shared/away')
const { siriFile } = await import('../../src/shared/siri')
const { siri } = await import('./siri.js')
type MayorlyState = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]
type Answered = NonNullable<Awaited<ReturnType<typeof siri>>['result']>

// Siri with the phone locked (MAYOR-83): the words, the phone as its page wrote it down, and the account's document
// in; the answer she says, the document as every device will have it, and what the phone sets by itself out.

const T0 = Date.UTC(2026, 11, 21, 15, 0)
const MIN = 60_000
const PHONE = 'phone-1'
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
/** As a device sends it. */
const sent = (s: MayorlyState) => copy(accountCopy(unheld(s)))
const as = (s: MayorlyState, a: Action, now: number, device: string) => reduce(s, a, { now, newId: randomUUID, random: () => 0.5, device }).state
const title = (s: MayorlyState, id = onDeskId(s)) => [...s.entries, ...s.leisure].find((x) => x.id === id)?.title ?? null

/** An account with work on a Mac's desk since T0, and a phone that has its own rest length and rings for eyes. */
function world() {
  let mac = emptyState()
  const run = (a: Action, now = T0) => { mac = as(mac, a, now, 'mac-1') }
  run({ type: 'desk/claim', name: 'MacBook' })
  for (const text of ['write the report', 'do the dishes', 'IEM 12/22']) run({ type: 'entry/capture', text })
  run({ type: 'leisure/add', title: "Baldur's Gate 3" })
  mac.tokens.push({ id: 'gift', at: T0 - 60 * MIN, amount: 5, reason: 'harvest', tomatoes: 5, sittingId: 'old' })
  run({ type: 'desk/select', entryId: mac.entries.find((e) => e.title === 'write the report')!.id })
  let phone = as(emptyState(), { type: 'sync/replace', state: sent(mac) }, T0, PHONE)
  phone = as(phone, { type: 'settings/scope', key: 'shortRestMin', scope: 'device' }, T0, PHONE)
  phone = as(phone, { type: 'settings/update', patch: { shortRestMin: 9, eyes: { ...phone.settings.eyes, on: true } } }, T0, PHONE)
  // As the phone's page writes it down, and its native part sends it.
  const { phone: from } = siriFile(phone, PHONE, 'iPhone', `${BASE}/siri`)
  return { mac, phone, sends: from, from: JSON.parse(from) as { id: string; name: string; settings: object; here?: unknown } }
}

/** Says each line in turn, a minute apart: the document after them, and the last answer. */
async function say(w: ReturnType<typeof world>, lines: string[], from = T0 + 10 * MIN, raw: unknown = sent(w.mac)) {
  let doc = raw as MayorlyState
  let answer: Answered | null = null
  const wrote: boolean[] = []
  for (const [i, line] of lines.entries()) {
    const r = await siri(doc, { command: { id: randomUUID(), kind: 'say', text: line }, phone: copy(w.from), talk: answer && JSON.parse(answer.talk) }, from + i * MIN)
    if (r.doc) doc = copy(r.doc) as unknown as MayorlyState
    wrote.push(!!r.doc)
    answer = r.result
  }
  return { doc, answer: answer!, wrote }
}

describe('Siri behind a locked screen: the desk', () => {
  it('goes to the phone on the task she was told, and what the Mac did until then counts', async () => {
    const w = world()
    const { doc, answer } = await say(w, ['switch to the dishes'])
    expect(answer.says).toBe('On do the dishes')
    expect([title(doc), doc.desk.status, doc.desk.device?.id, doc.desk.device?.name]).toEqual(['do the dishes', 'running', PHONE, 'iPhone'])
    const report = w.mac.entries.find((e) => e.title === 'write the report')!.id
    expect(doc.segments.filter((x) => x.entryId === report).map((x) => (x.end! - x.start) / MIN)).toEqual([10])
    // The Mac holds it from there on, as it holds a desk any phone runs.
    const mac = as(w.mac, { type: 'sync/replace', state: doc }, T0 + 11 * MIN, 'mac-1')
    expect([title(mac), mac.desk.heldAt !== null]).toEqual(['do the dishes', true])
  })

  it('comes to what a tap in the app would, on every device', async () => {
    const w = world()
    const now = T0 + 10 * MIN
    const tapped = actOnPhone(as(emptyState(), { type: 'sync/replace', state: sent(w.mac) }, now, PHONE), { type: 'desk/pause' }, 'iPhone', { now, newId: randomUUID, random: () => 0.5, device: PHONE }).state
    const { doc } = await say(w, ['pause'])
    const plain = (s: MayorlyState) => ({ ...copy(s.desk), device: { ...s.desk.device, own: undefined, keeps: undefined } })
    expect(plain(doc)).toEqual(copy(plain(tapped)))
    expect(doc.words?.at(-1)).toEqual(tapped.words?.at(-1))
    // The run it stopped has ended there, or its time would go on.
    const lists = ({ segments, sittings, entries, tokens }: MayorlyState) => copy({ segments, sittings, entries, tokens })
    expect(lists(doc)).toEqual(lists(sent(tapped)))
    expect(doc.segments.filter((x) => x.end === null)).toEqual([])
  })

  it('takes it back, a command later', async () => {
    const w = world()
    const { doc, answer } = await say(w, ['switch to the dishes', 'undo'])
    expect([answer.says, title(doc)]).toEqual(['Back on write the report', 'write the report'])
  })

  it('clears what is on it, and pays for it', async () => {
    const w = world()
    // A blitz goes on past a tomato.
    w.mac = as(w.mac, { type: 'desk/deploy', mode: 'blitz', entryId: w.mac.entries.find((e) => e.title === 'write the report')!.id }, T0, 'mac-1')
    const { doc, answer } = await say(w, ['done'], T0 + 26 * MIN)
    expect(answer.says).toBe('Cleared write the report. Now on do the dishes')
    expect(doc.entries.find((e) => e.title === 'write the report')!.doneAt).not.toBeNull()
    expect(balance(doc)).toBe(6)
  })

  it('has turned over by itself since the phone was put away', async () => {
    const w = world()
    // Started on the phone 26 minutes ago, 25 of them to a block.
    const { doc } = await say(w, ['switch to the dishes'], T0)
    const later = await say(w, ["what's on"], T0 + 26 * MIN, doc)
    expect(later.answer.says).toBe('Rest, 8 minutes left')
    expect(later.wrote).toEqual([false])
  })
})

describe('Siri behind a locked screen: whose settings', () => {
  it('goes by the phone as it is, not by an order it carried out long ago', async () => {
    const w = world()
    const eyes = (on: boolean) => ({ eyes: { ...w.phone.settings.eyes, on } })
    /** Whether the phone would ring for the eyes after it. */
    const rings = async () => {
      w.from = JSON.parse(siriFile(w.phone, PHONE, 'iPhone', '').phone) as typeof w.from
      return (await say(w, ['switch to the dishes'])).answer.ring!.alarms.some((a) => a.title === 'Eye break')
    }
    // Turned off by an agent, which the phone heard of, and on again there since.
    w.mac = as(w.mac, { type: 'settings/order', device: PHONE, patch: eyes(false) }, T0 + MIN, 'mac-1')
    w.phone = as(w.phone, { type: 'sync/replace', state: sent(w.mac) }, T0 + 2 * MIN, PHONE)
    expect([w.phone.settings.eyes.on, await rings()]).toEqual([false, false])
    w.phone = as(w.phone, { type: 'settings/update', patch: eyes(true) }, T0 + 3 * MIN, PHONE)
    expect(await rings()).toBe(true)
    // One it has not heard of yet is its to carry out, and holds here already.
    w.mac = as(w.mac, { type: 'settings/order', device: PHONE, patch: eyes(false) }, T0 + 6 * MIN, 'mac-1')
    expect(await rings()).toBe(false)
  })

  it('writes none of them', async () => {
    const w = world()
    const { doc } = await say(w, ['pause'])
    const was = sent(w.mac)
    expect([doc.settings, doc.common, doc.here, doc.deviceOrders]).toEqual([was.settings, was.common, undefined, was.deviceOrders])
  })
})

describe('Siri behind a locked screen: what is written', () => {
  it('writes nothing for a question, and moves nothing for a line', async () => {
    const w = world()
    const asked = await say(w, ["what's on"])
    expect([asked.answer.says, asked.wrote, asked.answer.ring, asked.answer.glance]).toEqual(['write the report, 15 minutes left', [false], undefined, undefined])
    const added = await say(w, ['add buy milk'])
    expect(added.answer.says).toBe('Added to the tray: buy milk')
    expect(added.doc.entries.some((e) => e.title === 'buy milk')).toBe(true)
    expect([added.doc.desk, added.doc.words, added.answer.ring]).toEqual([sent(w.mac).desk, sent(w.mac).words, undefined])
    const undone = await say(w, ['add buy milk', 'undo'])
    expect(undone.answer.says).toBe('Took back: buy milk')
    expect(undone.doc.entries.some((e) => e.title === 'buy milk')).toBe(false)
    expect(undone.doc.desk).toEqual(sent(w.mac).desk)
  })

  it('keeps the phone\'s own settings on the phone, and what a newer app wrote where it is', async () => {
    const w = world()
    const raw = { ...sent(w.mac), later: { made: 'by a newer app' } }
    const { doc } = await say(w, ['switch to the dishes'], T0 + 10 * MIN, raw)
    expect(doc.settings).toEqual(raw.settings)
    expect(doc).not.toHaveProperty('here')
    expect((doc as unknown as typeof raw).later).toEqual(raw.later)
    // The desk goes by the timers of the device that runs it.
    expect(doc.desk.device?.own).toMatchObject({ shortRestMin: 9 })
  })

  it('does one that came twice once', async () => {
    const w = world()
    const command = { id: 'c1', kind: 'say' as const, text: 'switch' }
    const back = await say(w, ['switch to the dishes'])
    const one = await siri(back.doc, { command, phone: copy(w.from), talk: null }, T0 + 12 * MIN)
    const two = await siri(copy(one.doc), { command, phone: copy(w.from), talk: JSON.parse(back.answer.talk) }, T0 + 12 * MIN)
    expect([title(copy(one.doc) as unknown as MayorlyState), two.doc, two.result?.says]).toEqual(['write the report', null, 'Done'])
    // What rings and what the lock screen shows were lost as well, and come again.
    expect([two.result?.ring, two.result?.glance]).toEqual([one.result?.ring, one.result?.glance])
    // How to take it back was lost with its answer: "undo" now would be of the act before.
    const undo = await siri(copy(one.doc), { command: { id: 'c2', kind: 'say', text: 'undo' }, phone: copy(w.from), talk: JSON.parse(two.result!.talk) }, T0 + 12 * MIN)
    expect([undo.doc, undo.result?.says]).toEqual([null, 'Nothing to undo'])
  })

  it('does nothing while something done on the phone last has not reached the account: that is the app\'s to send', async () => {
    const w = world()
    const command = (text: string) => ({ id: randomUUID(), kind: 'say' as const, text })
    const from = (s: MayorlyState) => JSON.parse(siriFile(s, PHONE, 'iPhone', '').phone) as typeof w.from
    // The dishes tapped with no network, and the phone locked.
    const ctx = (now: number) => ({ now, newId: randomUUID, random: () => 0.5, device: PHONE })
    const tapped = actOnPhone(w.phone, { type: 'desk/select', entryId: w.phone.entries.find((e) => e.title === 'do the dishes')!.id }, 'iPhone', ctx(T0 + 10 * MIN)).state
    const now = T0 + 12 * MIN
    for (const text of ['done', "what's on", 'undo', 'add buy milk']) expect(await siri(sent(w.mac), { command: command(text), phone: from(tapped), talk: null }, now), text).toEqual({ doc: null, result: null })
    // An agent that worked the desk as this phone meanwhile says nothing of the tap.
    const asked = as(w.mac, { type: 'desk/claim', name: 'iPhone', asked: true }, T0 + 11 * MIN, PHONE)
    expect((await siri(sent(asked), { command: command('pause'), phone: from(tapped), talk: null }, now)).result).toBeNull()
    // Sent, she does it; and so for what she did herself since, which the phone has not heard of.
    const there = await say({ ...w, from: from(tapped) }, ['pause', 'resume'], now, sent(tapped))
    expect([there.answer.says, title(there.doc)]).toEqual(['Going again', 'do the dishes'])
    // So long ago that the account's words no longer reach back to it.
    const busy = sent(w.mac)
    busy.words = Array.from({ length: 200 }, (_, i) => ({ at: T0 + 11 * MIN + i, by: 'mac-1' }))
    busy.desk.device!.at = busy.words.at(-1)!.at
    expect((await siri(busy, { command: command('pause'), phone: from(tapped), talk: null }, now)).result?.says).toBe('Paused')
  })

  it('puts nothing on the couch twice, and says so', async () => {
    const w = world()
    const { doc, answer, wrote } = await say(w, ["add couch: Baldur's gate 3"])
    expect([answer.says, wrote, doc.leisure.length]).toEqual(["Already on the couch: Baldur's gate 3", [false], 1])
  })

  it('leaves a document it cannot read to the app', async () => {
    const w = world()
    const command = { id: 'c1', kind: 'say' as const, text: 'pause' }
    expect(await siri({ ...sent(w.mac), schema: 99 }, { command, phone: w.from, talk: null }, T0)).toEqual({ doc: null, result: null })
    expect(await siri(null, { command, phone: w.from, talk: null }, T0)).toEqual({ doc: null, result: null })
  })
})

describe('Siri behind a locked screen: what the phone sets by itself', () => {
  it('rings and shows what it would have, had it been open', async () => {
    const w = world()
    const now = T0 + 10 * MIN
    const { doc, answer } = await say(w, ['switch to the dishes'], now)
    // The phone, on its next sync.
    const phone = as(w.phone, { type: 'sync/replace', state: doc }, now, PHONE)
    const alarms = alarmsOf(phone, now, PHONE).notifications
    expect(answer.ring!.alarms).toEqual(alarms.map((n) => ({ id: n.id, title: n.title, body: n.body, at: n.schedule.at.getTime(), sound: n.sound, ...(n.threadIdentifier ? { thread: n.threadIdentifier } : {}) })))
    expect(answer.ring!.alarms[0]).toMatchObject({ id: 1001, title: 'Focus done', at: T0 + 25 * MIN, sound: 'focus-done.wav' })
    expect(answer.ring!.alarms.some((a) => a.thread === 'eyes')).toBe(true)
    expect(alarms.every((n) => answer.ring!.clear.includes(n.id))).toBe(true)
    expect(answer.glance).toEqual(glanceOf(phone, now, PHONE)!.show)
    expect(answer.glance).toMatchObject({ title: 'do the dishes', kind: 'Focus, round 1', paused: false, end: T0 + 25 * MIN })
  })

  it('goes quiet when the desk stops', async () => {
    const { answer } = await say(world(), ['pause'])
    expect([answer.ring!.alarms, answer.glance]).toEqual([[], expect.objectContaining({ paused: true, kind: 'Focus, round 1, paused' })])
  })

  it('knows the names there are by now', async () => {
    const w = world()
    const names = async (lines: string[]) => (await say(w, lines)).answer.tasks.map((t) => t.title).sort()
    const were = ["Baldur's Gate 3", 'IEM 12/22', 'do the dishes', 'write the report'].sort()
    expect(await names(['add buy milk'])).toEqual([...were, 'buy milk'].sort())
    expect(await names(['add buy milk', 'undo'])).toEqual(were)
    const { answer } = await say(w, ['add buy milk', 'switch to the dishes'])
    expect(answer.tasks.map((t) => t.title)).toEqual(['do the dishes', 'write the report', expect.any(String), expect.any(String), expect.any(String)])
    expect(answer.tasks.find((t) => t.title === 'IEM 12/22')).toMatchObject({ also: ['IEM twelve twenty two'], place: 'Tray' })
  })
})

describe('POST /siri', () => {
  let user = ''
  let token = ''
  const w = world()
  const post = async (body: unknown, auth = token) => {
    const r = await app.request(`${BASE}/siri`, { method: 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, body: await r.json() as Answered & { error?: string } }
  }
  const command = (text: string, id: string = randomUUID()) => ({ id, kind: 'say', text, now: T0 + 10 * MIN, phone: w.sends, talk: null })
  const row = async () => (await pool.query<{ revision: number; device: string; state: MayorlyState }>('SELECT revision, device, state FROM states WHERE user_id = $1', [user])).rows[0]
  beforeEach(async () => {
    user = await makeUser()
    token = await issueToken(user, 0)
    vi.useFakeTimers({ now: T0 + 10 * MIN, toFake: ['Date'] })
    token = await issueToken(user, 0)
    await pool.query('INSERT INTO states (user_id, revision, state, device) VALUES ($1, 7, $2, $3)', [user, JSON.stringify(sent(w.mac)), 'darwin-1'])
    return () => vi.useRealTimers()
  })

  it('answers, and writes the next revision', async () => {
    const r = await post(command('switch to the dishes'))
    expect([r.status, r.body.says]).toEqual([200, 'On do the dishes'])
    const now = await row()
    expect([now.revision, now.device, title(now.state)]).toEqual([8, 'ios-siri', 'do the dishes'])
  })

  it('answers the same command sent again with the same words, and does nothing', async () => {
    const twice = command('switch to the dishes')
    const [a, b] = await Promise.all([post(twice), post(twice)])
    expect(b.body).toEqual(a.body)
    expect((await post(twice)).body).toEqual(a.body)
    expect((await row()).revision).toBe(8)
  })

  it('keeps the last answer of an account for five minutes, and no other', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const [one, two] = [command('switch to the dishes'), command('pause')]
    await post(one)
    await post(two)
    const forget = timers.mock.calls.filter(([, ms]) => ms === 5 * MIN).map(([f]) => f as () => void)
    timers.mockRestore()
    expect(forget).toHaveLength(2)
    // The first one's time coming forgets nothing of the second.
    forget[0]()
    expect((await post(two)).body.says).toBe('Paused')
    forget[1]()
    // Only the document knows of it now.
    expect((await post(two)).body.says).toBe('Done')
    expect((await row()).revision).toBe(9)
  })

  it('has the app do it when the phone\'s clock is days off, and starts over a conversation too long to be one', async () => {
    for (const off of [-2, 2]) expect((await post({ ...command('switch to the dishes'), now: T0 + off * 24 * 60 * MIN })).status).toBe(409)
    expect((await post({ ...command('switch to the dishes'), now: undefined })).status).toBe(409)
    expect((await row()).revision).toBe(7)
    const last = { at: T0 + 9 * MIN, says: 'x'.repeat(20_000), undo: [{ type: 'desk/pause' }] }
    expect((await post({ ...command('undo'), talk: JSON.stringify({ last }) })).body.says).toBe('Nothing to undo')
  })

  describe('in words no command has', () => {
    const vocab = (room: Room): Step[] => [{ do: 'go', n: [room.tasks.findIndex((t) => t.title === 'do the dishes') + 1] }]
    beforeEach(() => void understand.mockReset())

    it('asks an AI of the person\'s own, with the account let go meanwhile, and does what it makes of it', async () => {
      understand.mockImplementation(async (id, room) => {
        expect(id).toBe(user)
        // Nothing is written yet, and a device of the account may write now.
        await pool.query('UPDATE states SET revision = 8 WHERE user_id = $1 AND revision = 7', [user])
        return vocab(room)
      })
      const r = await post(command('kitchen duty, I guess'))
      expect([r.status, r.body.says]).toEqual([200, 'On do the dishes'])
      const now = await row()
      expect([now.revision, title(now.state)]).toEqual([9, 'do the dishes'])
      expect(understand).toHaveBeenCalledTimes(1)
      // The day and the hour are the phone's, wherever the server is.
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
      expect(understand.mock.calls[0][1]).toMatchObject({ told: true, words: 'kitchen duty, I guess', now: new Date(T0 + 10 * MIN).toLocaleString('en-US', { weekday: 'long', month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone }) })
    })

    it('goes by the zone the phone is in', async () => {
      understand.mockResolvedValue([])
      await post({ ...command('kitchen duty, I guess'), phone: JSON.stringify({ ...w.from, tz: 'Asia/Shanghai' }) })
      expect(understand.mock.calls[0][1].now).toMatch(/^Monday, 12\/21\/2026, 11:10\s?PM$/)
    })

    it('asks again when the account moved on meanwhile, twice at most', async () => {
      let n = 0
      understand.mockImplementation(async (_, room) => {
        const s = (await row()).state
        const id = randomUUID()
        s.entries.push({ ...s.entries[0], id, title: `one more ${++n}` })
        await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(s)])
        return n === 1 ? [{ do: 'pause' }] : vocab(room)
      })
      const r = await post(command('kitchen duty, I guess'))
      expect(understand).toHaveBeenCalledTimes(2)
      expect(r.body.says).toMatch(/^Not sure what to do/)
      expect((await row()).revision).toBe(7)
    })

    it('is asked once for a command sent twice, and not at all where the phone says no', async () => {
      understand.mockImplementation(async (_, room) => vocab(room))
      const twice = command('kitchen duty, I guess')
      const [a, b] = await Promise.all([post(twice), post(twice)])
      expect([a.body.says, b.body]).toEqual(['On do the dishes', a.body])
      expect(understand).toHaveBeenCalledTimes(1)
      const settings = (w.from as unknown as { settings: MayorlyState['settings'] }).settings
      const off = JSON.stringify({ ...w.from, settings: { ...settings, voice: { ...settings.voice, any: false } } })
      expect((await post({ ...command('kitchen duty, I guess'), phone: off })).body.says).toMatch(/^Not sure what to do/)
      expect(understand).toHaveBeenCalledTimes(1)
    })

    /** What the account has: the open tasks, the couch, and the desk. */
    const holds = async () => {
      const { state: s } = await row()
      return { open: s.entries.filter((e) => !e.doneAt).map((e) => e.title).sort(), desk: title(s), status: s.desk.status, runs: s.desk.device?.id }
    }
    const all = ['IEM 12/22', 'do the dishes', 'write the report']

    it('does two things said in one breath in either order, and one undo takes both back', async () => {
      const at = (r: Room, t: string) => r.tasks.findIndex((x) => x.title === t) + 1
      const [report, dishes] = ['write the report', 'do the dishes']
      const cases: [string, (r: Room) => Step[], RegExp, { open: string[]; desk: string; status: string }][] = [
        ['kitchen duty now, and I still have to call the bank', (r) => [{ do: 'go', n: [at(r, dishes)] }, { do: 'add', text: 'call the bank' }], /^On do the dishes\. Added to the tray: call the bank$/, { open: ['call the bank', ...all].sort(), desk: dishes, status: 'running' }],
        ['I still have to call the bank, but kitchen duty first', (r) => [{ do: 'add', text: 'call the bank' }, { do: 'go', n: [at(r, dishes)] }], /^Added to the tray: call the bank\. On do the dishes$/, { open: ['call the bank', ...all].sort(), desk: dishes, status: 'running' }],
        ["we're out of milk, clock off for now", () => [{ do: 'add', text: 'buy milk' }, { do: 'pause' }], /^Added to the tray: buy milk\. Paused$/, { open: ['buy milk', ...all].sort(), desk: report, status: 'paused' }],
        ["we're out of milk and out of eggs", () => [{ do: 'add', text: 'buy milk' }, { do: 'add', text: 'buy eggs' }], /^Added to the tray: buy milk\. Added to the tray: buy eggs$/, { open: ['buy milk', 'buy eggs', ...all].sort(), desk: report, status: 'running' }],
        ["that one's finished, and somebody has to get a copy of it", () => [{ do: 'done', n: [] }, { do: 'add', text: 'send a copy' }], /^Cleared write the report\. Added to the tray: send a copy/, { open: ['IEM 12/22', 'do the dishes', 'send a copy'], desk: dishes, status: 'running' }],
      ]
      for (const [words, steps, says, after] of cases) {
        await pool.query('UPDATE states SET revision = 7, state = $2 WHERE user_id = $1', [user, JSON.stringify(sent(w.mac))])
        understand.mockImplementation(async (_, room) => steps(room))
        const r = await post(command(words))
        expect(r.body.says, words).toMatch(says)
        expect(await holds(), words).toMatchObject(after)
        // What Siri offers next time has the line in it.
        for (const t of after.open) expect(r.body.tasks.map((x) => x.title), words).toContain(t)
        const u = await post({ ...command('undo'), talk: r.body.talk })
        expect(await holds(), `${words}: ${u.body.says}`).toMatchObject({ open: all, desk: report, status: 'running' })
      }
    })

    it('leaves a line where the desk is: it is the Mac\'s still', async () => {
      understand.mockImplementation(async () => [{ do: 'add', text: 'buy milk' }, { do: 'add', text: 'buy eggs' }])
      await post(command("we're out of milk and out of eggs"))
      expect((await holds()).runs).toBe('mac-1')
    })

    it('writes nothing once the phone has given up on the answer', async () => {
      understand.mockImplementation(async (_, room) => (vi.setSystemTime(Date.now() + 9_000), vocab(room)))
      expect((await post(command('kitchen duty, I guess'))).status).toBe(409)
      expect((await row()).revision).toBe(7)
      // In time it is done, though the reading took its three seconds.
      understand.mockImplementation(async (_, room) => (vi.setSystemTime(Date.now() + 3_400), vocab(room)))
      expect((await post(command('kitchen duty, I guess'))).body.says).toBe('On do the dishes')
    })

    it('says what she can do when there is no key, no answer, or an error', async () => {
      for (const answer of [async () => null, async () => { throw new Error('down') }]) {
        understand.mockImplementation(answer)
        expect((await post(command('kitchen duty, I guess'))).body.says).toMatch(/^Not sure what to do/)
      }
      expect((await row()).revision).toBe(7)
    })
  })

  it('does thirty in a minute and no more, and answers one asked again', async () => {
    const last = command("what's on")
    for (let i = 0; i < 29; i++) expect((await post(command("what's on"))).status).toBe(200)
    expect((await post(last)).status).toBe(200)
    expect((await post(command("what's on"))).status).toBe(429)
    expect((await post(last)).status).toBe(200)
    vi.setSystemTime(Date.now() + MIN)
    expect((await post(command("what's on"))).status).toBe(200)
  })

  it('wakes the computers that wait', async () => {
    const waits = app.request(`${BASE}/sync/wait?have=7&device=darwin-1`, { headers: { authorization: `Bearer ${token}` } })
    await new Promise((r) => setTimeout(r, 20))
    await post(command('pause'))
    expect(await (await waits).json()).toEqual({ revision: 8 })
  })

  it('refuses what is no command, nobody\'s, or another device\'s than a phone', async () => {
    const good = command('pause')
    for (const bad of [null, 'x', {}, { ...good, kind: 'wipe' }, { ...good, id: '' }, { ...good, text: 'x'.repeat(501) }, { ...good, phone: '{' }, { ...good, phone: w.from }, { ...good, phone: JSON.stringify({ ...w.from, id: 'mac-1' }) }, { ...good, phone: JSON.stringify({ ...w.from, settings: null }) }]) {
      expect((await post(bad)).status).toBe(400)
    }
    expect((await post(good, 'nobody')).status).toBe(401)
    expect((await row()).revision).toBe(7)
    expect((await post({ ...good, talk: 'not json' })).body.says).toBe('Paused')
  })

  it('leaves an account it cannot read to the app', async () => {
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify({ ...sent(w.mac), schema: 99 })])
    expect((await post(command('pause'))).status).toBe(409)
    await pool.query('DELETE FROM states WHERE user_id = $1', [user])
    expect((await post(command('pause'))).status).toBe(409)
  })
})
