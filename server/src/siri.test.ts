import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Room, Step } from '../../src/shared/meaning'

vi.mock('./db.js', () => import('./test/db.js'))
type Reads = (userId: string, q: { system: string; prompt: string }, read: (text: string) => unknown, prefer: unknown, withinMs: number) => Promise<unknown>
const { understand, askMore, tellMakers } = vi.hoisted(() => ({ understand: vi.fn<(userId: string, room: Room) => Promise<Step[] | null>>(), askMore: vi.fn<Reads>(), tellMakers: vi.fn<(userId: string, text: string) => Promise<string | null>>() }))
vi.mock('./reader.js', () => ({ understand, askMore }))
vi.mock('./feedback.js', async (real) => ({ ...(await real<typeof import('./feedback.js')>()), tellMakers }))

const { app } = await import('./app.js')
const { pool } = await import('./db.js')
const { STATE_LIMIT } = await import('./document.js')
const { issueToken } = await import('./auth.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { accountCopy, balance, emptyState, onDeskId, reduce, unheld } = await import('./connector/core.js')
const { alarmsOf } = await import('../../src/phone/alarms')
const { shownOf } = await import('../../src/phone/course')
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

/** What an AI answers to a longer request: a thing by its title in braces is the id it was told. */
const filled = (then: object, prompt: string) => JSON.stringify(then).replace(/\{([^{}"]+)\}/g, (_, t) => prompt.match(new RegExp(`^([a-z]\\d+) "${t}"`, 'm'))?.[1] ?? 'none')
/** Says each line, a minute apart: `then`, what the second reading comes to; without it the line is a command, or an answer. */
async function ask(w: ReturnType<typeof world>, lines: (string | [string, object, Step[]?])[], raw: unknown = sent(w.mac)) {
  let doc = raw as MayorlyState
  let answer: Answered | null = null
  const [prompts, letters, says] = [[] as string[], [] as string[], [] as string[]]
  const answers: (Answered | null)[] = []
  for (const [i, x] of lines.entries()) {
    const [line, then, first] = typeof x === 'string' ? [x] : x
    const r = await siri(doc, { command: { id: randomUUID(), kind: 'say', text: line }, phone: copy(w.from), talk: answer && JSON.parse((answer as Answered).talk) }, T0 + (10 + i) * MIN, {
      read: async () => first ?? (then ? [{ do: 'more', text: '' }] : []),
      more: async (q, read) => (prompts.push(q.prompt), then ? read(filled(then, q.prompt)) : null),
      tell: async (text) => (letters.push(text), null),
    })
    if (r.doc) doc = copy(r.doc) as unknown as MayorlyState
    answers.push(answer = r.result)
    says.push(answer?.says ?? '')
  }
  return { doc, answers, says, prompts, letters }
}
/** What a document says of the lists, the settings and whose the desk is; not of when. */
const plainly = (s: MayorlyState) => ({
  entries: s.entries.map(({ id, title, ledgerId, estimateMin, due, notes, doneAt, subtasks }) => ({ id, title, ledgerId, estimateMin, due, notes: notes ?? '', doneAt, subtasks: subtasks ?? [] })),
  leisure: s.leisure.map(({ id, title, notes, archivedAt }) => ({ id, title, notes: notes ?? '', archivedAt })),
  events: s.calendar.events.map(({ id, title, start, end }) => ({ id, title, start, end })),
  settings: s.settings, chores: s.chores.filter((c) => !c.removedAt).map((c) => c.title), desk: [title(s), s.desk.status, s.desk.device?.id],
})

describe('Siri behind a locked screen: a longer request', () => {
  const entry = (s: MayorlyState, t: string) => s.entries.find((e) => e.title === t)!

  it('changes a task that is not on the desk, which stays where it is', async () => {
    const w = world()
    const { doc, answers, prompts } = await ask(w, [['the dishes are more like forty five minutes, and mind the glasses', { do: [{ op: 'edit', id: '{do the dishes}', estimate_min: 45, notes: 'Mind the glasses' }] }]])
    expect(answers[0]!.says).toBe('do the dishes: 45 minutes, new notes "Mind the glasses"')
    expect(entry(doc, 'do the dishes')).toMatchObject({ estimateMin: 45, notes: 'Mind the glasses' })
    expect([title(doc), doc.desk.device?.id, doc.words]).toEqual(['write the report', 'mac-1', sent(w.mac).words])
    // Nothing the phone rings or shows has changed by it.
    expect([answers[0]!.ring, 'glance' in answers[0]!]).toEqual([undefined, false])
    expect(prompts[0]).toMatch(/^phone: sound true, eye_breaks true/m)
    // The Mac has it, and works on.
    const mac = as(w.mac, { type: 'sync/replace', state: doc }, T0 + 11 * MIN, 'mac-1')
    expect([title(mac), mac.desk.heldAt, entry(mac, 'do the dishes').estimateMin]).toEqual(['write the report', null, 45])
  })

  it('makes what is new with one id wherever it is, and one undo takes all of it back', async () => {
    const w = world()
    const was = sent(w.mac)
    const all: [string, object] = ['a ledger for the garden, sweep the porch as a chore, and lunch with Mike on Friday at noon', { do: [
      { op: 'add_ledger', name: 'Garden', criterion: 'Anything with plants' }, { op: 'add', title: 'Water the plants', ledger: 'Garden', estimate_min: 10 },
      { op: 'add_chores', titles: ['Sweep the porch'] }, { op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }, { op: 'edit', id: '{IEM 12/22}', add_checklist: ['Print it', 'Sign it'] },
    ] }]
    const { doc, says } = await ask(w, [all])
    const garden = doc.ledgers.find((l) => l.name === 'Garden')!
    expect(entry(doc, 'Water the plants')).toMatchObject({ ledgerId: garden.id, estimateMin: 10 })
    expect([doc.chores.map((c) => c.title), doc.calendar.events.map((e) => e.title), entry(doc, 'IEM 12/22').subtasks!.map((x) => x.text)]).toEqual([['Sweep the porch'], ['Lunch with Mike'], ['Print it', 'Sign it']])
    expect(says[0]).toMatch(/Garden/)
    const back = await ask(w, [all, 'undo'])
    expect(back.says[1]).toBe('Back as it was')
    expect(plainly(back.doc)).toEqual(plainly(was))
  })

  it("sets the account's settings there, the phone's own by an order it hears, and the computer's by one to that", async () => {
    const w = world()
    const all: [string, object] = ['45 minute blocks, no eye breaks on here, and no tips on my computer', { do: [{ op: 'settings', timer: { focus_min: 45 }, phone: { eye_breaks: false }, computer: { tips: { on: false } } }] }]
    // With the desk on the phone its eye breaks ring there.
    const { doc, answers } = await ask(w, ['switch to the dishes', all])
    expect(answers[1]!.says).toBe('Focus: 45 minutes. Tips on your computer: off. Eye breaks on this iPhone: off')
    expect([doc.settings.focusMin, doc.settings.eyes, doc.settings.tips]).toEqual([45, sent(w.mac).settings.eyes, sent(w.mac).settings.tips])
    expect(doc.deviceOrders.map((o) => o.device).sort()).toEqual(['mac-1', PHONE])
    const eyes = (a: Answered | null) => a!.ring!.alarms.filter((x) => /eyes/.test(x.sound)).length
    expect([eyes(answers[0]) > 0, eyes(answers[1])]).toEqual([true, 0])
    const phone = as(w.phone, { type: 'sync/replace', state: doc }, T0 + 11 * MIN, PHONE)
    const mac = as(w.mac, { type: 'sync/replace', state: doc }, T0 + 11 * MIN, 'mac-1')
    expect([phone.settings.focusMin, phone.settings.eyes.on, phone.settings.tips.on, phone.settings.shortRestMin]).toEqual([45, false, true, 9])
    expect([mac.settings.focusMin, mac.settings.eyes.on, mac.settings.tips.on]).toEqual([45, w.mac.settings.eyes.on, false])
    // And by the time the page is open, the undo of it has put all three back.
    const back = await ask(w, [all, 'undo'])
    const again = as(w.phone, { type: 'sync/replace', state: back.doc }, T0 + 12 * MIN, PHONE)
    expect([again.settings.focusMin, again.settings.eyes.on]).toEqual([25, true])
  })

  it('leaves to the page what this phone keeps to itself, and writes nothing', async () => {
    const w = world()
    const { doc, answers } = await ask(w, [['make my short rests twelve minutes', { do: [{ op: 'settings', timer: { short_rest_min: 12 } }] }]])
    expect([answers, doc]).toEqual([[null], sent(w.mac)])
  })

  it('takes the desk to the phone when it is what is on it that is done', async () => {
    const w = world()
    const { doc, answers } = await ask(w, [['the report is off my plate and the dishes are due tomorrow', { do: [{ op: 'done', id: '{write the report}' }, { op: 'edit', id: '{do the dishes}', due: '2026-12-22' }] }]])
    expect(answers[0]!.says).toMatch(/^Cleared write the report/)
    expect([entry(doc, 'write the report').doneAt !== null, entry(doc, 'do the dishes').due !== null, doc.desk.device?.id, doc.desk.status]).toEqual([true, true, PHONE, 'running'])
    expect(answers[0]!.glance).not.toBeUndefined()
    expect(doc.settings).toEqual(sent(w.mac).settings)
  })

  it('asks what is missing, and has the answer; asks before what is gone for good, and does it on a yes', async () => {
    const w = world()
    const { doc, answers, prompts } = await ask(w, [
      ['put lunch with Mike on Friday', { ask: 'What time on Friday?' }],
      ['oh, around noon', { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] }],
      ['toss the dishes', { do: [{ op: 'delete', id: '{do the dishes}' }] }],
      ['and get rid of what is in the trash', { do: [{ op: 'empty_trash' }] }],
      'yes',
    ])
    expect(answers.map((a) => [a!.says, a!.asks])).toEqual([
      ['What time on Friday?', true], ['On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM', undefined], [expect.stringMatching(/do the dishes/), undefined],
      ['Empty the trash for good, with 1 task in it?', true], ['The trash is empty: 1 task is gone for good', undefined],
    ])
    expect(prompts[1]).toContain('Mayorly asked them: "What time on Friday?"')
    expect([doc.trash, doc.calendar.events.map((e) => e.title)]).toEqual([[], ['Lunch with Mike']])
  })

  it('reads words for its makers back, and sends them on a yes', async () => {
    const w = world()
    const { answers, letters, doc } = await ask(w, [['tell your makers the eye is too small', { do: [{ op: 'feedback', text: 'The eye is too small.' }] }], 'yes'])
    expect([answers.map((a) => a!.says), letters]).toEqual([['Send this to Mayorly\'s makers: "The eye is too small."?', 'Sent. Thank you'], ['The eye is too small.']])
    expect(plainly(doc)).toEqual(plainly(sent(w.mac)))
  })
})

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
    // The flow, on its second block with a tomato behind it.
    w.mac = as(w.mac, { type: 'desk/deploy', mode: 'blitz', entryId: w.mac.entries.find((e) => e.title === 'write the report')!.id }, T0, 'mac-1')
    const on = await say(w, ['pause', 'resume'], T0)
    const { doc, answer } = await say(w, ['done'], T0 + 36 * MIN, on.doc)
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
    expect(answer.ring!.alarms).toEqual(alarms.map((n) => ({ id: n.id, title: n.title, body: n.body, at: n.schedule.at.getTime(), sound: n.sound, ...(n.threadIdentifier ? { thread: n.threadIdentifier } : {}), ...(n.actionTypeId ? { action: n.actionTypeId } : {}), ...(n.extra ? { extra: { kind: n.extra.kind, when: n.extra.when, ...(n.extra.of ? { of: n.extra.of } : {}) } } : {}) })))
    expect(answer.ring!.alarms[0]).toMatchObject({ id: 1001, title: 'Focus done', at: T0 + 25 * MIN, sound: 'focus-done.wav' })
    expect(answer.ring!.alarms.some((a) => a.thread === 'eyes')).toBe(true)
    expect(alarms.every((n) => answer.ring!.clear.includes(n.id))).toBe(true)
    expect(answer.glance).toEqual(shownOf(phone, now, PHONE)!.show)
    expect(answer.glance).toMatchObject({ title: 'do the dishes', kind: 'Focus, round 1', paused: false, end: T0 + 25 * MIN })
  })

  it('has an alarm answered with the desk left where it is, and rings it again when it was put off', async () => {
    const w = world()
    const now = T0 + 10 * MIN
    const id = w.mac.entries.find((e) => e.title === 'do the dishes')!.id
    const raw = sent(as(w.mac, { type: 'entry/update', id, patch: { remindAt: now - MIN, alarm: true } }, T0 + MIN, 'mac-1'))
    const phone = { ...copy(w.from), loud: true, places: true }
    const press = (text: string, doc: MayorlyState) => siri(doc, { command: { id: randomUUID(), kind: 'ring', taskId: id, text }, phone, talk: null }, now)
    const heard = await press('heard', raw)
    const doc = copy(heard.doc) as unknown as MayorlyState
    expect(doc.entries.find((e) => e.id === id)!.heard).toBe(now)
    expect([doc.desk.device, title(doc)]).toEqual([raw.desk.device, 'write the report'])
    const later = await press(String(now + 10 * MIN), raw)
    expect((later.doc as unknown as MayorlyState).entries.find((e) => e.id === id)).toMatchObject({ remindAt: now + 10 * MIN, alarm: true })
    expect(later.result!.ring).toMatchObject({ loud: [{ title: 'do the dishes', at: now + 10 * MIN, of: id, kind: 'remind' }], places: [] })
    expect(later.result!.ring!.alarms.some((a) => a.title === 'do the dishes')).toBe(false)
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
    const last = { at: T0 + 9 * MIN, says: 'x'.repeat(70_000), undo: [{ type: 'desk/pause' }] }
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

    describe('a longer request', () => {
      const later = (then: object): Reads => async (_id, q, read) => read(filled(then, q.prompt))
      beforeEach(() => {
        askMore.mockReset()
        tellMakers.mockReset()
        understand.mockResolvedValue([{ do: 'more', text: '' }])
      })

      it('is read once more, with the account let go both times, and done on the account as it is by then', async () => {
        askMore.mockImplementation(async (id, q, read, prefer, ms) => {
          expect([id, prefer, ms > 4_000 && ms <= 8_500]).toEqual([user, w.from && undefined, true])
          // Somebody clears the dishes at the Mac meanwhile, and makes a task that has their number now.
          const { state: s } = await row()
          const at = s.entries.findIndex((e) => e.title === 'do the dishes')
          s.entries[at].doneAt = T0 + 9 * MIN
          await pool.query('UPDATE states SET state = $2, revision = 8 WHERE user_id = $1', [user, JSON.stringify(s)])
          return read(filled({ do: [{ op: 'edit', id: '{IEM 12/22}', estimate_min: 90 }] }, q.prompt))
        })
        const r = await post(command('the exam is more of a ninety minute thing'))
        expect([r.status, r.body.says]).toEqual([200, 'IEM 12/22: 90 minutes'])
        const now = await row()
        expect([now.revision, now.state.entries.find((e) => e.title === 'IEM 12/22')!.estimateMin, now.state.entries.find((e) => e.title === 'do the dishes')!.doneAt]).toEqual([9, 90, T0 + 9 * MIN])
        expect(askMore).toHaveBeenCalledTimes(1)
      })

      it('has as long for it as the phone waits', async () => {
        const waited: number[] = []
        askMore.mockImplementation(async (_id, _q, _read, _prefer, ms) => (waited.push(ms), null))
        for (const waits of [13_000, 60_000, 8_000, undefined, 'soon', -5]) await post({ ...command('the exam is more of a ninety minute thing'), waits })
        // Of it a second is for what is still to be done with the answer.
        expect(waited).toEqual([11_500, 19_000, 6_500, 7_500, 7_500, 7_500])
      })

      it('does what an AI took all of its time to say', async () => {
        askMore.mockImplementation(async (_id, q, read, _prefer, ms) => (vi.setSystemTime(Date.now() + ms), read(filled({ do: [{ op: 'edit', id: '{IEM 12/22}', estimate_min: 90 }] }, q.prompt))))
        expect((await post({ ...command('the exam is more of a ninety minute thing'), waits: 13_000 })).body.says).toBe('IEM 12/22: 90 minutes')
      })

      it('sends words for its makers once, and says why when they do not go', async () => {
        askMore.mockImplementation(later({ do: [{ op: 'feedback', text: 'The eye is too small.' }] }))
        const asks = await post(command('tell your makers the eye is too small'))
        expect([asks.body.says, asks.body.asks, tellMakers.mock.calls.length]).toEqual(['Send this to Mayorly\'s makers: "The eye is too small."?', true, 0])
        const yes = { ...command('yes'), talk: asks.body.talk }
        tellMakers.mockResolvedValue(null)
        const [a, b] = await Promise.all([post(yes), post(yes)])
        expect([a.body.says, b.body, tellMakers.mock.calls]).toEqual(['Sent. Thank you', a.body, [[user, 'The eye is too small.']]])
        for (const why of [async () => 'that is a lot of feedback for one hour', async () => { throw new Error('down') }]) {
          tellMakers.mockImplementation(why)
          expect((await post({ ...command('yes'), talk: asks.body.talk })).body.says).toMatch(/^Not sent: (?:that is a lot of feedback for one hour|the board could not be reached)$/)
        }
        // That it went is written down, though nothing else has changed: Mayorly, opened after an answer that was lost, does not send it again.
        const now = await row()
        expect([now.revision, now.state.pushes?.siri, plainly(now.state)]).toEqual([8, yes.id, plainly(sent(w.mac))])
      })

      it('writes a message down as sent however late it went, and begins none that has no time left', async () => {
        askMore.mockImplementation(later({ do: [{ op: 'feedback', text: 'The eye is too small.' }] }))
        const asks = await post(command('tell your makers the eye is too small'))
        tellMakers.mockImplementation(async () => (vi.setSystemTime(Date.now() + 30_000), null))
        const yes = { ...command('yes'), talk: asks.body.talk, waits: 13_000 }
        expect((await post(yes)).body.says).toBe('Sent. Thank you')
        expect((await row()).state.pushes?.siri).toBe(yes.id)
        tellMakers.mockClear()
        expect((await post({ ...command('yes'), talk: asks.body.talk, waits: 3_000 })).body.says).toBe('Not sent: there was no time')
        expect(tellMakers).not.toHaveBeenCalled()
      })

      it('sends nothing where the page has to do it, which sends it then', async () => {
        askMore.mockImplementation(later({ do: [{ op: 'feedback', text: 'Longer rests, please.' }, { op: 'settings', timer: { short_rest_min: 12 } }] }))
        const asks = await post(command('make my rests twelve minutes and tell the makers that they should be longer'))
        expect(asks.body.says).toMatch(/^Send this to Mayorly's makers: "Longer rests, please\."/)
        tellMakers.mockResolvedValue(null)
        expect((await post({ ...command('yes'), talk: asks.body.talk })).status).toBe(409)
        expect([tellMakers.mock.calls.length, (await row()).revision]).toEqual([0, 7])
      })

      it('goes to a task named by itself, though which one to delete was asked', async () => {
        const { state: s } = await row()
        const id = s.entries.find((e) => e.title === 'do the dishes')!.id
        for (const picked of [true, false]) {
          await pool.query('UPDATE states SET revision = 7, state = $2 WHERE user_id = $1', [user, JSON.stringify(sent(w.mac))])
          askMore.mockImplementation(later({ do: [{ op: 'delete', id: ['{do the dishes}', '{IEM 12/22}'] }] }))
          const asks = await post(command('get that kitchen thing off my list'))
          expect(asks.body.options).toHaveLength(2)
          await post({ ...command('do the dishes'), kind: 'switch', taskId: id, picked, talk: asks.body.talk })
          const now = (await row()).state
          expect([now.entries.some((e) => e.id === id), title(now)], String(picked)).toEqual(picked ? [false, 'write the report'] : [true, 'do the dishes'])
        }
      })

      it('has the line in that it asks about, and takes it out once that is answered', async () => {
        askMore.mockImplementation(later({ ask: 'What time on Friday?' }))
        const asks = await post(command('add lunch with Mike on Friday'))
        const holds = async () => ((s) => [s.entries.filter((e) => e.title === 'lunch with Mike' && e.due).length, s.calendar.events.length])((await row()).state)
        expect([asks.body.says, asks.body.asks, await holds()]).toEqual(['What time on Friday?', true, [1, 0]])
        askMore.mockImplementation(later({ do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] }))
        const done = await post({ ...command('noon'), talk: asks.body.talk })
        expect([done.body.says, await holds(), (await row()).state.desk.device?.id]).toEqual(['On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM', [0, 1], 'mac-1'])
      })

      it('opens Mayorly for what only its page can do, and says so when nobody answers', async () => {
        askMore.mockImplementation(later({ do: [{ op: 'settings', timer: { short_rest_min: 12 } }] }))
        expect((await post(command('make my short rests twelve minutes'))).status).toBe(409)
        for (const no of [async () => null, async () => { throw new Error('down') }]) {
          askMore.mockImplementation(no)
          expect((await post(command('the exam is more of a ninety minute thing'))).body.says).toBe('No answer in time. Say it again')
        }
        expect((await row()).revision).toBe(7)
      })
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

  it('leaves one with no room for more to the app as well, which can say what to do about it', async () => {
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify({ ...sent(w.mac), ballast: 'x'.repeat(STATE_LIMIT - 200_000) })])
    const r = await post(command('add water the ferns'))
    expect([r.status, r.body.error]).toEqual([409, 'Open Mayorly'])
    expect((await row()).revision).toBe(7)
  })
})
