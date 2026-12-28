import { describe, expect, it } from 'vitest'
import { balance, blockElapsed, choresOf, onDeskId, openFlow, reduce, sampleState, titleSaid, type Action, type Ctx, type Entry, type MayorlyState } from '../core/index'
import { stepsOf, type Room } from './meaning'
import { hear, makeVoice, OPEN_MS, WINDOW_MS, type VoiceOptions, type VoiceReply } from './voice'

// Longer requests as voice runs them (MAYOR-85): the first reading finds one, the second says what it comes to.

/** Wed, 23 Dec 2026, 2:10 PM in New York. */
const T0 = Date.UTC(2026, 11, 23, 19, 10)
const at = (iso: string) => Date.parse(`${iso}:00-05:00`)

/** A task as it was said, its day in its words. */
const said = (v: { now: { at: number } }, e: Entry) => titleSaid(e, v.now.at, 'America/New_York')

function world() {
  let n = 0
  const ctx = (now: number): Ctx => ({ now, newId: () => `n${++n}`, random: () => 0, device: 'mac' })
  let s = sampleState(T0, () => `l${++n}`)
  const w = {
    get s() { return s },
    run: (a: Action, now = T0) => void (s = reduce(s, a, ctx(now)).state),
    set: (x: MayorlyState) => void (s = x),
    entry: (title: string) => s.entries.find((e) => e.title === title)!,
  }
  const [a, b] = s.ledgers
  const list: Action[] = [
    { type: 'settings/update', patch: { calendar: { ...s.settings.calendar, tz: 'America/New_York' } } },
    { type: 'entry/add', title: 'Write the report', ledgerId: a.id, estimateMin: 45 }, { type: 'entry/add', title: 'Fix the sink', ledgerId: b.id, estimateMin: null },
    { type: 'entry/add', title: 'Call the bank', ledgerId: b.id, estimateMin: 10 }, { type: 'entry/add', title: 'Renew the passport', ledgerId: a.id, estimateMin: 30 },
    { type: 'leisure/add', title: 'Stardew Valley' }, { type: 'chore/add', title: 'Dishes' },
    { type: 'calendar/event-add', title: 'Dentist', start: at('2026-12-24T14:00'), end: at('2026-12-24T15:00'), entryId: null },
    { type: 'desk/claim', name: 'Mac' },
  ]
  for (const x of list) w.run(x)
  w.run({ type: 'desk/select', entryId: w.entry('Write the report').id })
  return w
}

function shell(w = world(), opts: VoiceOptions = { askBeforeClear: false, reads: () => 1 }) {
  const shown: VoiceReply[] = []
  const rooms: Room[] = []
  const asked: string[] = []
  const working: boolean[] = []
  const sent: string[] = []
  const acts: string[] = []
  const now = { at: T0 }
  const ai = { first: 'more it' as string | null | (() => Promise<string>), then: '{}' as string | null | undefined | (() => Promise<string | null>), refuses: null as string | null | (() => Promise<string | null>), lands: null as Promise<void> | null }
  const voice = makeVoice({
    state: () => w.s, now: () => now.at, options: () => opts, show: (r) => shown.push(r),
    act: (list) => list.forEach((a) => (acts.push(a.type), w.run(a, now.at))),
    capture: (line, landed) => {
      const land = () => {
        const had = new Set(w.s.entries.map((e) => e.id))
        w.run({ type: 'entry/capture', text: line }, now.at)
        landed([{ type: 'entry/delete', id: w.s.entries.find((e) => !had.has(e.id))!.id }])
      }
      if (ai.lands) void ai.lands.then(land)
      else land()
    },
    understand: async (room) => {
      rooms.push(room)
      const text = typeof ai.first === 'function' ? await ai.first() : ai.first
      return text === null ? null : stepsOf(text, room)
    },
    more: async (q, read) => {
      asked.push(q.prompt)
      const text = typeof ai.then === 'function' ? await ai.then() : ai.then
      // Undefined: nobody was asked, as in a call.
      return text === undefined ? undefined : text === null ? null : read(text)
    },
    working: (on) => working.push(on),
    tellMakers: async (text) => {
      const no = typeof ai.refuses === 'function' ? await ai.refuses() : ai.refuses
      if (no === null) sent.push(text)
      return no
    },
  })
  /** Says it, with this for the second answer. */
  const says = (line: string, then: object | string | null, first = `more ${line}`) => {
    ai.first = first
    ai.then = then === null || typeof then === 'string' ? then : JSON.stringify(then)
    return voice.hear(line)
  }
  return { w, voice, shown, rooms, asked, working, sent, acts, ai, now, says, said: () => (shown.at(-1) as { says?: string } | undefined)?.says }
}

/** Something an AI says when it is told to. */
function later() {
  let go!: (x: object | string) => void
  const said = new Promise<string>((r) => (go = (x) => r(typeof x === 'string' ? x : JSON.stringify(x))))
  return { said: () => said, go: async (x: object | string) => { go(x); await new Promise((r) => setTimeout(r)) } }
}
const lunch = (hour: string) => ({ do: [{ op: 'add_event', title: 'Lunch with Mike', start: `2026-12-25T${hour}:00`, minutes: 60 }] })

describe('a longer request, said out loud', () => {
  it('is done, said and shown, and goes back with one undo', async () => {
    const v = shell()
    const was = v.w.s
    const r = await v.says('move the dentist to Friday at three', { do: [{ op: 'edit', id: 'v1', start: '2026-12-25T15:00' }] })
    expect(r).toMatchObject({ kind: 'act', says: 'Dentist: Fri, 3 PM to 4 PM', wide: true, why: { cause: 'voice', via: 'Said "move the dentist to Friday at three"' } })
    expect(v.w.s.calendar.events[0].start).toBe(at('2026-12-25T15:00'))
    expect(v.working).toEqual([true, false])
    // The AI is told of the whole of Mayorly, and what was said.
    expect(v.asked[0]).toContain('v1 "Dentist" Thu 2026-12-24 14:00 to 15:00')
    expect(v.asked[0]).toContain('They said: "move the dentist to Friday at three"')
    await v.voice.hear('undo')
    expect(v.said()).toBe('Back as it was')
    expect(v.w.s.calendar.events[0]).toMatchObject({ start: was.calendar.events[0].start, end: was.calendar.events[0].end })
    await v.voice.hear('undo')
    expect(v.said()).toBe('Nothing to undo')
  })

  it('gives an answer, which undo has nothing to do with', async () => {
    const v = shell()
    await v.voice.hear('pause')
    expect(await v.says('how many coins do I have', { say: 'You have no coins yet.' })).toMatchObject({ kind: 'say', says: 'You have no coins yet.' })
    await v.voice.hear('undo')
    expect(v.w.s.desk.status).toBe('running')
  })

  it('asks back for what it needs, and takes the answer in any words', async () => {
    const v = shell()
    await v.says('put lunch with Mike on Friday', { ask: 'What time on Friday?' })
    expect(v.shown.at(-1)).toMatchObject({ kind: 'asks', says: 'What time on Friday?', ms: OPEN_MS })
    v.now.at += 9_000
    // No first reading: with its question up, all of it goes on with the request.
    const n = v.rooms.length
    await v.says('uh, around noon', { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] })
    expect(v.rooms.length).toBe(n)
    expect(v.asked.at(-1)).toMatch(/Before this they said: "put lunch with Mike on Friday"\nMayorly asked them: "What time on Friday\?"\nThey said now: "uh, around noon"/)
    expect(v.said()).toBe('On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM')
    expect(v.voice.state.window).toBeNull()
  })

  it('keeps its question up when somebody else is spoken to, and lets it go on never mind, a command or its time', async () => {
    const v = shell()
    const ask = () => v.says('put lunch with Mike on Friday', { ask: 'What time on Friday?' })
    await ask()
    await v.says('honey, where are the keys', {})
    expect(v.voice.state.window).toMatchObject({ kind: 'more' })
    await v.voice.hear('never mind')
    expect([v.voice.state.window, v.said()]).toEqual([null, 'Never mind'])
    await ask()
    await v.voice.hear('pause')
    expect([v.voice.state.window, v.w.s.desk.status]).toEqual([null, 'paused'])
    await ask()
    v.now.at += OPEN_MS + 1
    await v.says('around noon', null, 'none')
    expect(v.asked.length).toBe(4)
  })

  it('offers those that fit alike, and does it to the one that is picked', async () => {
    const v = shell()
    const both = { do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] }
    await v.says('make the thing for the house due Friday', both)
    expect(v.shown.at(-1)).toMatchObject({ kind: 'choose', says: 'Which one?', options: [{ title: 'Fix the sink' }, { title: 'Call the bank' }] })
    await v.voice.hear('the second one')
    expect(v.said()).toBe('Call the bank: due Fri')
    expect([v.w.entry('Fix the sink').due ?? null, v.w.entry('Call the bank').due]).toEqual([null, at('2026-12-25T23:59')])
    await v.voice.hear('undo')
    expect(v.w.entry('Call the bank').due ?? null).toBeNull()
    // Or to all of them, by the book and as an AI read it.
    await v.says('make the thing for the house due Friday', both)
    await v.voice.hear('both of them')
    expect(v.said()).toBe('Fix the sink and Call the bank: due Fri')
    await v.says('take that away again', { do: [{ op: 'edit', id: ['e2', 'e3'], due: null }] })
    v.ai.first = 'pick 1'
    await v.voice.hear('oh, the plumbing')
    expect(v.said()).toBe('Fix the sink: no due date')
  })

  it('does it to all that fit, though it shows five, and to one that it does not show', async () => {
    const errands = async (op: object) => {
      const v = shell()
      for (let i = 1; i <= 7; i++) v.w.run({ type: 'entry/capture', text: `Errand ${i}` })
      const ids = v.w.s.entries.map((e, i) => ({ e, id: `e${i + 1}` })).filter(({ e }) => e.title.startsWith('Errand')).map((x) => x.id)
      const r = await v.says('all my errands are due tomorrow', { do: [{ id: ids, ...op }] })
      return { v, r, is: (at: (i: number) => unknown) => [1, 2, 3, 4, 5, 6, 7].map(at) }
    }
    const due = { op: 'edit', due: '2026-12-24' }
    const a = await errands(due)
    // More than it can show is said.
    expect(a.r).toMatchObject({ kind: 'choose', says: expect.stringContaining('More than five') })
    await a.v.voice.hear('all of them')
    expect(a.is((i) => !!a.v.w.entry(`Errand ${i}`).due)).toEqual(Array(7).fill(true))
    const b = await errands(due)
    await b.v.voice.hear('errand seven')
    expect(b.is((i) => !!b.v.w.entry(`Errand ${i}`).due)).toEqual([...Array(6).fill(false), true])
    const c = await errands({ op: 'delete' })
    await c.v.voice.hear('all of them')
    expect(c.v.said()).toMatch(/^Delete Errand 1, .*Errand 7\?$/)
    await c.v.voice.hear('yes')
    expect(c.v.w.s.entries.some((e) => e.title.startsWith('Errand'))).toBe(false)
  })

  it('asks before what cannot be taken back, and does it on a yes in any words', async () => {
    const v = shell()
    const { id } = v.w.entry('Fix the sink')
    v.w.run({ type: 'entry/delete', id })
    await v.says('empty the trash', { do: [{ op: 'empty_trash' }] })
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Empty the trash for good, with 1 task in it?' })
    expect(v.w.s.trash.length).toBe(1)
    v.ai.first = 'yes'
    await v.voice.hear('uh-huh, all of it can go')
    expect([v.w.s.trash.length, v.said()]).toEqual([0, 'The trash is empty: 1 task is gone for good'])
    await v.voice.hear('undo')
    expect(v.said()).toBe('Nothing to undo. Fix the sink is gone for good')
    // And not on a no, nor when it was put otherwise: then it goes on from there.
    const code = v.w.s.ledgers[1].code
    await v.says('delete that list', { do: [{ op: 'delete', id: code }] })
    await v.voice.hear('no')
    expect([v.w.s.ledgers.length, v.said()]).toEqual([3, 'Never mind'])
    await v.says('delete that list', { do: [{ op: 'delete', id: code }] })
    await v.says('no, put its tasks into the first one', { do: [{ op: 'delete', id: code, into: v.w.s.ledgers[0].code }] })
    expect(v.asked.at(-1)).toMatch(/Before this they said: "delete that list"\nMayorly asked them: "Delete the ledger /)
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: `Move the ledger ${v.w.s.ledgers[1].name} into ${v.w.s.ledgers[0].name} for good, with 1 open task?` })
    await v.voice.hear('yes')
    expect(v.w.s.ledgers.length).toBe(2)
  })

  it('does it in parts of one breath: the timer at once, the rest when it is read', async () => {
    const v = shell()
    await v.says('pause it, and make the passport due tomorrow', { do: [{ op: 'edit', id: 'e4', due: '2026-12-24' }] }, 'pause\nmore make the passport due tomorrow')
    expect(v.shown.map((r) => (r as { says?: string }).says)).toEqual(['Paused', 'Renew the passport: due tomorrow'])
    expect(v.asked[0]).toContain('Do only this part: "make the passport due tomorrow"')
    await v.voice.hear('undo')
    expect(v.w.entry('Renew the passport').due ?? null).toBeNull()
    expect(v.w.s.desk.status).toBe('paused')
    await v.voice.hear('undo')
    expect(v.w.s.desk.status).toBe('running')
  })

  it('goes on while other things are said, and stops on never mind and undo', async () => {
    const v = shell()
    const slow = () => {
      let done!: (text: string) => void
      v.ai.first = 'more it'
      v.ai.then = () => new Promise<string>((r) => (done = r))
      return (answer: object) => done(JSON.stringify(answer))
    }
    const due = { do: [{ op: 'edit', id: 'e2', due: '2026-12-25' }] }
    let end = slow()
    let going = v.voice.hear('the sink is due Friday')
    await new Promise((r) => setTimeout(r, 0))
    await v.voice.hear('pause')
    end(due)
    await going
    expect([v.w.s.desk.status, v.w.entry('Fix the sink').due]).toEqual(['paused', at('2026-12-25T23:59')])
    for (const words of ['never mind', 'undo']) {
      end = slow()
      going = v.voice.hear('the bank is due Friday')
      await new Promise((r) => setTimeout(r, 0))
      await v.voice.hear(words)
      expect(v.said(), words).toBe('Never mind')
      end({ do: [{ op: 'edit', id: 'e3', due: '2026-12-25' }] })
      expect((await going).kind).toBe('none')
      expect(v.w.entry('Call the bank').due ?? null).toBeNull()
    }
    // What was done before that stands.
    expect(v.w.entry('Fix the sink').due).toBe(at('2026-12-25T23:59'))
  })

  it('knows what was said a moment ago, so that a correction is one', async () => {
    const v = shell()
    await v.says('the sink is due Friday', { do: [{ op: 'edit', id: 'e2', due: '2026-12-25' }] })
    v.now.at += 6_000
    await v.says('no, Saturday', { do: [{ op: 'edit', id: 'e2', due: '2026-12-26' }] })
    expect(v.asked[1]).toMatch(/Mayorly just did: Fix the sink: due Fri, 6 seconds ago\nBefore this they said: "the sink is due Friday"\nThey said now: "no, Saturday"/)
    expect(v.said()).toBe('Fix the sink: due Sat')
  })

  it('knows what it answered a moment ago, for what is said of that, until something is done or it is a while ago', async () => {
    const told = /Before this they said: "when is lunch with Mike"\nMayorly answered: "Lunch with Mike is Friday at noon\."\nThey said now: "move it to one"/
    const answer = { say: 'Lunch with Mike is Friday at noon.' }
    const v = shell()
    await v.says('make the report due tomorrow', { do: [{ op: 'edit', id: 'e1', due: '2026-12-24' }] })
    v.now.at += 20_000
    await v.says('when is lunch with Mike', answer)
    v.now.at += 5_000
    await v.says('move it to one', {})
    expect(v.asked.at(-1)).toMatch(told)
    // The first reading knows it as well: "alright, start with the second one".
    expect(v.rooms.at(-1)!.answered).toMatchObject({ so: 'when is lunch with Mike', says: 'Lunch with Mike is Friday at noon.' })
    // Undo is of what was done, and not of an answer.
    await v.voice.hear('undo')
    expect(v.w.entry('Write the report').due).toBeNull()
    for (const [between, after] of [['pause', 0], [null, 95_000]] as const) {
      const x = shell()
      await x.says('when is lunch with Mike', answer)
      x.now.at += 5_000 + after
      if (between) await x.voice.hear(between)
      x.now.at += 1_000
      await x.says('move it to one', {})
      expect([x.asked.at(-1)!.includes('Mayorly answered'), x.rooms.at(-1)!.answered ?? null], String(between)).toEqual([false, null])
    }
    // What could not be done counts as well: "okay, then just turn it off".
    const y = shell()
    await y.says('give that back', { do: [{ op: 'give_back', id: 'b9' }] })
    expect(y.shown.at(-1)!.kind).toBe('say')
    await y.says('okay then just leave it', {})
    expect(y.asked.at(-1)).toContain('Mayorly answered: ')
  })

  it('tells the AI only the last thing said before a request, and keeps nothing of it for its own', async () => {
    const v = shell()
    for (const [i, x] of ['call the plumber', 'water the plants', 'buy stamps', 'mop the floor'].entries()) {
      v.now.at += 6_000
      await v.says(`${i ? 'add' : 'remind me to'} ${x} by Friday`, { do: [{ op: 'add', title: x, due: '2026-12-25' }] })
    }
    expect(v.asked.at(-1)).toMatch(/Before this they said: "add buy stamps by Friday"\nThey said now: "add mop the floor by Friday"/)
    expect(v.shown.at(-1)).toMatchObject({ why: { via: 'Said "add mop the floor by Friday"' } })
    // It was the first that they wanted to be reminded of: that morning, though the AI said nothing of it.
    expect([v.shown[0], v.shown.at(-1)].map((r) => /, rings /.test((r as { says: string }).says))).toEqual([true, false])
    // An answer to a question has what was said for that, and before it.
    await v.says('put lunch with Mike on Friday', { ask: 'What time on Friday?' })
    await v.says('around noon', { ask: 'For how long?', answers: true })
    await v.says('an hour', { ...lunch('12'), answers: true })
    expect(v.asked.at(-1)).toMatch(/Before this they said: "add mop the floor by Friday\. put lunch with Mike on Friday\. around noon"\nMayorly asked them: "For how long\?"\nThey said now: "an hour"/)
    expect(v.shown.at(-1)).toMatchObject({ why: { via: 'Said "put lunch with Mike on Friday. around noon. an hour"' } })
    await v.says('and dinner on Saturday', {})
    expect(v.asked.at(-1)).toContain('Before this they said: "put lunch with Mike on Friday. around noon. an hour"')
  })

  it('takes any words for some seconds after an answer for what may be of that', async () => {
    // The filter lets nothing through but where somebody may be putting something right.
    const v = shell(world(), { askBeforeClear: false, reads: (words, _names, righting) => (/how much/.test(words) ? 1 : righting ? 0.2 : null) })
    expect(v.voice.would('and last week').kind).toBe('none')
    await v.says('how much did I get done this week', { say: 'Four hours and ten minutes.' })
    v.now.at += 5_000
    expect(v.voice.would('and last week').kind).toBe('ask')
    v.now.at += 15_000
    expect(v.voice.would('and last week').kind).toBe('none')
  })

  it('is not kept asking by a room that talks on while no AI answers, or none that can be read', async () => {
    for (const then of [null, 'what?']) {
      const v = shell(world(), { askBeforeClear: false, reads: (words, _names, righting) => (/lunch/.test(words) ? 1 : righting ? 0.2 : null) })
      await v.says('put lunch with Mike on Friday', { ask: 'What time on Friday?' })
      for (let i = 0; i < 40; i++) {
        v.now.at += 6_000
        v.voice.late()
        await v.says(`and then she said it was number ${i}`, then)
      }
      expect(v.asked.length, String(then)).toBeLessThanOrEqual(4)
      expect(v.rooms.length, String(then)).toBeLessThanOrEqual(4)
    }
  })

  it('knows what was asked for when that is taken back in the same breath', async () => {
    const v = shell()
    await v.says('cancel the dentist', { do: [{ op: 'delete', id: 'v1' }] })
    v.now.at += 4_000
    await v.says('no, put that back, I meant the bank', { do: [{ op: 'delete', id: 'e3' }] }, 'undo\nmore I meant the bank')
    expect(v.asked.at(-1)).toMatch(/Before this they said: "cancel the dentist"\nThey said now: "no, put that back, I meant the bank"\nSomething else in it is being done already\. Do only this part: "I meant the bank"/)
    expect([v.w.s.calendar.events.length, v.w.s.entries.some((e) => e.title === 'Call the bank')]).toEqual([1, false])
    // Also where the first reading had done it, which leaves only what it was.
    const w = shell()
    await w.voice.hear('done')
    w.now.at += 4_000
    await w.says('wait no, it still needs the summary', {}, 'undo\nmore it still needs the summary')
    expect(w.asked.at(-1)).toContain('Mayorly just did: Cleared Write the report')
  })

  it('takes "cancel it" for the answer where that is what it asks, and for never mind everywhere else', async () => {
    const off = { do: [{ op: 'delete', id: 'v1' }], answers: true }
    for (const [asks, words] of [['Should I cancel it or move it to another day?', ['cancel it', 'okay cancel it', 'cancel']], ['What should I do with the dentist?', ['cancel it', 'cancel this', 'scrap it']]] as const) for (const x of words) {
      const v = shell()
      await v.says('I cannot make it to the dentist', { ask: asks })
      await v.says(x, off)
      expect([v.said(), v.w.s.calendar.events.length], `${asks} ${x}`).toEqual(['Off the calendar: Dentist, tomorrow, 2 PM', 0])
    }
    for (const [asks, words] of [['Should I cancel it or move it to another day?', ['never mind', 'cancel that', 'forget it']], ['What should I do with the dentist?', ['cancel', 'cancel that', 'never mind']], ['What time on Friday?', ['cancel it', 'cancel']]] as const) for (const x of words) {
      const v = shell()
      await v.says('the dentist on Friday', { ask: asks })
      await v.says(x, off)
      expect([v.said(), v.w.s.calendar.events.length], `${asks} ${x}`).toEqual(['Never mind', 1])
    }
    // A line to add that waits for an answer is off with it.
    const v = shell()
    await v.says('add lunch with Mike on Friday', { ask: 'What should I do with the other lunch?' })
    await v.says('cancel it', { answers: true })
    v.now.at += 2 * OPEN_MS
    v.voice.late()
    expect([v.said(), v.w.s.entries.some((e) => /lunch/i.test(e.title))]).toEqual(['Never mind', false])
  })

  it('asks first about what may not have been meant for it, and keeps an answer nobody asked for to itself', async () => {
    const v = shell()
    await v.says('the sink is due on Friday, right', { do: [{ op: 'edit', id: 'e2', due: '2026-12-25' }] }, 'more the sink is due Friday ?')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Fix the sink: due Fri?' })
    expect(v.working).toEqual([])
    await v.voice.hear('yes')
    expect(v.said()).toBe('Fix the sink: due Fri')
    v.now.at += 16_000
    const n = v.shown.length
    for (const then of [{ say: 'You have 3 coins.' }, { ask: 'Which one?' }, { do: [{ op: 'give_back' }] }, null]) await v.says('how many coins', then, 'more how many coins ?')
    expect(v.shown.length).toBe(n)
  })

  it('says so when no AI answers in time, or a change cannot be made', async () => {
    const v = shell()
    await v.says('move the dentist', null)
    expect(v.said()).toBe('No answer in time. Say it again')
    await v.says('give me that back', { do: [{ op: 'give_back' }] })
    expect(v.said()).toBe('Nothing was bought')
    expect(await v.says('is it going to rain', {})).toEqual({ kind: 'none' })
  })

  it('sends words to its makers after a yes, and says whether they went', async () => {
    const v = shell()
    const op = { do: [{ op: 'feedback', text: 'The eye is lovely, but it is too small.' }] }
    await v.says('tell the makers the eye is lovely but too small', op)
    expect(v.said()).toBe('Send this to Mayorly\'s makers: "The eye is lovely, but it is too small."?')
    expect(v.sent).toEqual([])
    await v.voice.hear('yes')
    expect([v.sent, v.said()]).toEqual([['The eye is lovely, but it is too small.'], 'Sent. Thank you'])
    v.ai.refuses = 'you are signed out'
    await v.says('tell the makers the eye is lovely but too small', op)
    await v.voice.hear('yes')
    expect(v.said()).toBe('Not sent: you are signed out')
  })

  it('gives a line with a day or a note of its own to an AI at once, and keeps the line where none makes more of it', async () => {
    const x = shell()
    const lines = () => x.w.s.entries.filter((e) => e.ledgerId === null && !e.doneAt).map((e) => e.title)
    await x.says('add buy stamps tomorrow', { do: [{ op: 'add', title: 'Buy stamps', due: '2026-12-24' }] })
    expect([x.said(), x.rooms.length, x.asked.length]).toEqual(['New in the tray: Buy stamps, due tomorrow', 0, 1])
    expect(x.w.entry('Buy stamps').due).toBe(at('2026-12-24T23:59'))
    await x.voice.hear('undo')
    expect(lines()).toEqual([])
    // No answer, or that it is nothing for the app: by the book it is a line to add.
    await x.says('remind me on Sunday to call my mom', null)
    expect(x.shown.at(-1)).toMatchObject({ kind: 'capture', line: 'remind me to call my mom on Sunday' })
    await x.voice.hear('undo')
    expect(lines()).toEqual([])
    await x.says('add buy a card by Monday and write on it that Dana likes frogs', {})
    expect(x.said()).toBe('Added: buy a card by Monday and write on it that Dana likes frogs')
    // "Put" may be said of a task there is.
    await x.says('put call the bank last', { do: [{ op: 'edit', id: 'e3', position: 'last' }] })
    expect([x.said(), openFlow(x.w.s).at(-1)!.title]).toEqual(['Call the bank: last in line', 'Call the bank'])
    // One with nothing to it is added there and then, and so is what has a time of day, which the clerk puts on the calendar.
    for (const line of ['buy eggs', 'dentist appointment tomorrow at three']) await x.says(`add ${line}`, null)
    expect([x.shown.slice(-2).map((r) => r.kind), x.asked.length]).toEqual([['capture', 'capture'], 4])
    // And who counts on a ring is told, whichever way it went.
    await x.says('remind me to call the bank by five', { do: [{ op: 'add', title: 'Call the bank again', due: '2026-12-23T17:00' }] })
    expect([x.said(), x.asked.length]).toEqual(['New in the tray: Call the bank again, due 5 PM, rings 5 PM', 5])
    // In a call no AI is asked.
    expect(hear(x.voice.state, 'add buy stamps tomorrow', x.w.s, T0, { askBeforeClear: false }).reply).toMatchObject({ kind: 'capture', line: 'buy stamps tomorrow' })
  })

  it('takes such lines out of any words, several at once, and asks about one that may be talk', async () => {
    const x = shell()
    const both = 'wrap the presents, tomorrow, half an hour\nadd pick up the cake, tomorrow by eleven'
    await x.says('two more for tomorrow, wrap the presents, and the cake by eleven', { do: [{ op: 'add', title: 'Wrap the presents', due: '2026-12-24', estimate_min: 30 }, { op: 'add', title: 'Pick up the cake', due: '2026-12-24T11:00' }] }, `add ${both}`)
    expect([x.rooms.length, x.asked.length, x.w.entry('Pick up the cake').due]).toEqual([1, 1, at('2026-12-24T11:00')])
    await x.voice.hear('undo')
    await x.says('two more for tomorrow, wrap the presents, and the cake by eleven', null, `add ${both}`)
    expect(x.w.s.entries.filter((e) => /presents|cake/.test(e.title)).map((e) => e.title)).toEqual(['wrap the presents, tomorrow, half an hour', 'pick up the cake, tomorrow by eleven'])
    // With a change of something else in the same breath it is all or nothing, or what is said again would be there twice.
    await x.says('the sink is due Friday and I have to buy a plunger tomorrow', null, 'more the sink is due Friday\nadd buy a plunger tomorrow')
    expect([x.said(), x.w.s.entries.some((e) => /plunger/.test(e.title))]).toEqual(['No answer in time. Say it again', false])
    await x.says('we need new tires by Friday', { do: [{ op: 'add', title: 'New tires', due: '2026-12-25' }] }, 'add new tires by Friday?')
    expect(x.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Add New tires to the tray, due Fri?' })
  })

  it('takes an "add" by the book only for a line of its own', () => {
    const v = shell()
    const would = (words: string) => hear(v.voice.state, words, v.w.s, T0, { askBeforeClear: false, reads: () => 0 }).reply
    for (const line of ['add milk to the list', 'add call the dentist', 'add a task to buy a chair', 'add a note to buy milk', 'remind me to add a chore', 'add lunch with Ana Friday at noon to my calendar', 'put the plumber at 3 pm on the calendar']) expect(would(line).kind, line).toBe('capture')
    // Without an AI these are lines, for want of anything better; with one they are meant for Mayorly whatever the filter says.
    for (const line of ['add check the numbers to the checklist', 'add a note on the report to ask Ana', 'add an event tomorrow at two', 'add test the pipe to the sink checklist', 'put dinner with Jake on the calendar', 'add the plumber tomorrow to my calendar',
      'add feed the cat to the chores too', 'add mop the floor to the chores and fold the laundry', 'add watch Severance to the couch list and Slow Horses', 'add book the hotel to the checklist for the trip', 'add clean the fridge as a new chore', 'add get bubble tea to the market for six coins', 'add mop the floor to the core list']) {
      expect(hear(v.voice.state, line, v.w.s, T0, { askBeforeClear: false }).reply.kind, line).toBe('capture')
      expect(would(line), line).toMatchObject({ kind: 'ask', likely: 1 })
    }
    // These are said to people as well, so the filter has its word.
    for (const line of ['add a chore to vacuum', 'add another step', 'add Hades to the couch']) expect(would(line), line).toMatchObject({ kind: 'ask', likely: 0 })
  })

  it('puts the desk back with the rest of it', async () => {
    const v = shell()
    const report = v.w.entry('Write the report').id
    // Cleared while it was on the desk.
    await v.says('the report and the sink are both finished', { do: [{ op: 'done', id: 'e1' }, { op: 'done', id: 'e2' }] })
    expect(onDeskId(v.w.s)).not.toBe(report)
    await v.voice.hear('undo')
    expect([onDeskId(v.w.s), v.w.s.desk.status, openFlow(v.w.s).length]).toEqual([report, 'running', 4])
    // A new one that went on it.
    await v.says('start a new one for the taxes, and put it first', { do: [{ op: 'add', title: 'Do the taxes', position: 'first', start: true }] })
    expect(onDeskId(v.w.s)).toBe(v.w.entry('Do the taxes').id)
    await v.voice.hear('undo')
    expect(onDeskId(v.w.s)).toBe(report)
    expect(v.w.entry('Do the taxes')).toBeUndefined()
    // Paused, resumed, rested.
    for (const op of ['pause', 'skip']) {
      v.now.at += 60_000
      await v.says('that', { do: [{ op }] })
      await v.voice.hear('undo')
      expect([onDeskId(v.w.s), v.w.s.desk.status, v.w.s.desk.block?.kind], op).toEqual([report, 'running', 'focus'])
    }
  })

  it('gives back a setting, and leaves what was set beside it since', async () => {
    const v = shell()
    await v.says('tips off and louder text', { do: [{ op: 'settings', computer: { tips: { on: false }, text_size: { deck: 1.2 } } }] })
    v.w.run({ type: 'settings/update', patch: { tips: { ...v.w.s.settings.tips, echo: false }, text: { ...v.w.s.settings.text, pet: 1.4 } } })
    await v.voice.hear('undo')
    expect(v.w.s.settings.tips).toMatchObject({ on: true, echo: false })
    expect(v.w.s.settings.text).toMatchObject({ deck: 1, pet: 1.4 })
  })

  it('works a desk that runs on another device as a person here would', async () => {
    const v = shell()
    v.w.set({ ...v.w.s, desk: { ...v.w.s.desk, heldAt: T0, runStartedAt: null, status: 'paused', device: { ...v.w.s.desk.device!, id: 'pc', name: 'PC' } } })
    await v.says('stop the clock and make the sink due Friday', { do: [{ op: 'pause' }, { op: 'edit', id: 'e2', due: '2026-12-25' }] })
    expect(v.said()).toMatch(/Fix the sink: due Fri/)
  })

  it('leaves another question alone that came up meanwhile', async () => {
    const v = shell(world(), { askBeforeClear: true, reads: () => 1 })
    let done!: (text: string) => void
    v.ai.then = () => new Promise<string>((r) => (done = r))
    const going = v.voice.hear('the sink is due Friday')
    await new Promise((r) => setTimeout(r, 0))
    await v.voice.hear('done')
    expect(v.voice.state.window).toMatchObject({ kind: 'confirm' })
    done(JSON.stringify({ do: [{ op: 'edit', id: 'e2', due: '2026-12-25' }] }))
    await going
    expect(v.shown.at(-1)).toMatchObject({ kind: 'act', says: 'Fix the sink: due Fri', keeps: true })
    v.now.at += WINDOW_MS / 2
    await v.voice.hear('yes')
    expect(v.said()).toBe('Cleared Write the report')
  })

  it('says a thing or two of the rest', async () => {
    const v = shell()
    await v.says('vacuuming and the windows are chores now', { do: [{ op: 'add_chores', titles: ['Vacuum', 'Clean the windows'] }], say: 'There are three now' })
    expect(v.said()).toBe('New on the chores: Vacuum and Clean the windows. There are three now')
    expect(choresOf(v.w.s).length).toBe(3)
    expect(balance(v.w.s)).toBe(0)
  })
})

describe('what is said while it is at one', () => {
  const lunches = (v: ReturnType<typeof shell>) => v.w.s.calendar.events.filter((e) => e.title === 'Lunch with Mike').map((e) => new Date(e.start).toISOString().slice(11, 16))
  /** The question back: "What time on Friday?" */
  async function asks(v = shell(), line = 'put lunch with Mike on Friday') {
    await v.says(line, { ask: 'What time on Friday?' })
    expect(v.shown.at(-1)).toMatchObject({ kind: 'asks', says: 'What time on Friday?' })
    return v
  }

  it('answers a question once, however often it is said, and the later word counts', async () => {
    for (const [second, when] of [[lunch('13'), '18:00'], ['{}', '17:00'], [{ say: 'Friday is Christmas.' }, '17:00']] as const) {
      const v = await asks()
      const [a, b] = [later(), later()]
      v.ai.then = a.said
      const one = v.voice.hear('around noon')
      v.ai.then = b.said
      const two = v.voice.hear('no, one o clock')
      await a.go(lunch('12'))
      // The one said later may be another time.
      expect(lunches(v)).toEqual([])
      await b.go(second)
      await Promise.all([one, two])
      expect(lunches(v), JSON.stringify(second)).toEqual([when])
      await v.voice.hear('undo')
      expect([lunches(v), v.said()]).toEqual([[], 'Back as it was'])
    }
  })

  it('sends a letter once, and picks once', async () => {
    const v = shell()
    await v.says('tell the makers the eye is lovely', { do: [{ op: 'feedback', text: 'The eye is lovely' }] })
    const [slow, one, two] = [later(), later(), later()]
    v.ai.refuses = async () => (await slow.said(), null)
    v.ai.first = one.said
    const a = v.voice.hear('uh huh send that off')
    v.ai.first = two.said
    const b = v.voice.hear('go ahead and send it off')
    await one.go('yes')
    await two.go('yes')
    await slow.go('sent')
    await Promise.all([a, b])
    expect(v.sent).toEqual(['The eye is lovely'])

    const w = shell()
    await w.says('push it an hour later', { do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] })
    const [c, d] = [later(), later()]
    w.ai.first = c.said
    const e = w.voice.hear('the plumbing')
    w.ai.first = d.said
    const f = w.voice.hear('yes the plumbing one')
    await c.go('pick 1')
    await d.go('pick 2')
    await Promise.all([e, f])
    expect([!!w.w.entry('Fix the sink').due, !!w.w.entry('Call the bank').due]).toEqual([true, false])
  })

  it('stops on never mind in any of its wordings, also while it looks for a name', async () => {
    for (const no of ['never mind', 'actually never mind', 'no, never mind', 'never mind that', 'forget about it', 'cancel that', 'stop', 'undo']) {
      const v = shell()
      await v.voice.hear('pause')
      const [first, then] = [later(), later()]
      v.ai.first = first.said
      v.ai.then = then.said
      const it = v.voice.hear('switch to 45 minute blocks')
      await first.go('more switch to 45 minute blocks')
      await v.voice.hear(no)
      expect(v.said(), no).toBe('Never mind')
      await then.go({ do: [{ op: 'settings', timer: { focus_min: 45 } }] })
      await it
      expect([v.w.s.settings.focusMin, v.w.s.desk.status, v.said()], no).toEqual([25, 'paused', 'Never mind'])
    }
  })

  it('stops on it behind a wake phrase, and where that was said a breath before', async () => {
    for (const lines of [['hey tomato, move the dentist to Friday'], ['hey tomato', 'move the dentist to Friday']]) for (const no of ['hey tomato, never mind', 'never mind', 'hey tomato, undo']) {
      const v = shell(world(), { askBeforeClear: false, reads: () => 1, phrase: 'hey tomato' })
      await v.voice.hear('hey tomato, pause')
      const then = later()
      v.ai.first = 'more it'
      v.ai.then = then.said
      const all = lines.map((x) => v.voice.hear(x))
      await new Promise((r) => setTimeout(r))
      await v.voice.hear(no)
      await then.go({ do: [{ op: 'edit', id: 'v1', start: '2026-12-25T15:00' }] })
      await Promise.all(all)
      expect([v.w.s.calendar.events[0].start, v.w.s.desk.status, v.said()], `${lines.join(' / ')} / ${no}`).toEqual([at('2026-12-24T14:00'), 'paused', 'Never mind'])
    }
  })

  it('leaves its question up when only the wake phrase is said, and takes the answer after it', async () => {
    const v = shell(world(), { askBeforeClear: false, reads: () => 1, phrase: 'computer' })
    await v.says('computer, put lunch with Mike on Friday', { ask: 'What time on Friday?' }, 'more put lunch with Mike on Friday')
    await v.voice.hear('computer')
    expect(v.voice.state.window?.kind).toBe('more')
    await v.says('around noon', { ...lunch('12'), answers: true })
    expect(v.w.s.calendar.events.map((e) => e.title)).toContain('Lunch with Mike')
  })

  it('is not stopped by what is said to somebody else', async () => {
    for (const words of ['no', 'nothing', 'nope', 'not now', 'none of them']) {
      const v = shell()
      const then = later()
      v.ai.first = 'more it'
      v.ai.then = then.said
      const it = v.voice.hear('the report has to be done by Friday')
      await new Promise((r) => setTimeout(r))
      v.ai.first = null
      expect(v.voice.would(words).kind, words).not.toBe('say')
      await v.voice.hear(words)
      await then.go({ do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }] })
      await it
      expect(v.said(), words).toBe('Write the report: due Fri')
    }
    // What this computer is at is its own to stop; behind another assistant's name it is hers.
    const v = shell()
    const then = later()
    v.ai.then = then.said
    const it = v.voice.hear('the report has to be done by Friday')
    await new Promise((r) => setTimeout(r))
    expect(v.voice.would('never mind')).toEqual({ kind: 'say', says: 'Never mind', own: true })
    await v.voice.hear('hey siri')
    await v.voice.hear('stop')
    await then.go({ do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }] })
    await it
    expect(v.said()).toBe('Write the report: due Fri')
  })

  it('goes on with the answer when a command comes in between, and with a request said beside another question', async () => {
    const v = await asks()
    const then = later()
    v.ai.then = then.said
    const it = v.voice.hear('around noon')
    await v.voice.hear('pause')
    expect(v.said()).toBe('Paused')
    await then.go(lunch('12'))
    await it
    expect([lunches(v), v.w.s.desk.status]).toEqual([['17:00'], 'paused'])

    const w = shell(world(), { askBeforeClear: true, reads: () => 1 })
    await w.voice.hear('done')
    expect(w.said()).toBe('Clear Write the report?')
    const due = later()
    w.ai.first = 'more it'
    w.ai.then = due.said
    const other = w.voice.hear('the sink has to be done by Friday')
    await new Promise((r) => setTimeout(r))
    await w.voice.hear('yes')
    await due.go({ do: [{ op: 'edit', id: 'e2', due: '2026-12-25' }] })
    await other
    expect([w.w.entry('Write the report').doneAt !== null, w.w.entry('Fix the sink').due !== null]).toEqual([true, true])
  })

  it('knows an undo of what it has only begun to read from one of what was done before', async () => {
    for (const [likely, says, desk, due] of [[1, 'Never mind', 'paused', null], [0.2, 'Write the report: due Fri', 'running', 'Fri']] as const) {
      const v = shell(world(), { askBeforeClear: false, reads: () => likely })
      await v.voice.hear('pause')
      const first = later()
      v.ai.first = first.said
      v.ai.then = JSON.stringify({ do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }] })
      const it = v.voice.hear('the report has to be done by Friday')
      await v.voice.hear('undo')
      await first.go('more it')
      await it
      expect([v.said(), v.w.s.desk.status, v.w.entry('Write the report').due ? 'Fri' : null], String(likely)).toEqual([says, desk, due])
    }
  })

  it('takes "no" for an answer to what it asked back, and only clear words for never mind', async () => {
    for (const words of ['no', 'none', 'nope', 'nothing']) {
      const v = await asks()
      v.ai.then = JSON.stringify(lunch('12'))
      await v.voice.hear(words)
      expect([lunches(v), v.asked.at(-1)], words).toEqual([['17:00'], expect.stringContaining(`They said now: "${words}"`)])
    }
    for (const words of ['never mind', 'forget it', 'leave it', 'undo']) {
      const v = await asks()
      const n = v.asked.length
      await v.voice.hear(words)
      expect([v.said(), v.asked.length, v.voice.state.window], words).toEqual(['Never mind', n, null])
    }
  })

  it('gives a question the time back that an AI took to read what was said to it, and does not wait for good', async () => {
    const v = shell()
    await v.says('put lunch with Mike on Friday', { ask: 'What time?' })
    const until = () => (v.voice.state.window as { until: number }).until
    const from = until()
    for (const [i, line] of ['who left the door open', 'is that the phone', 'she never told me that'].entries()) {
      const it = later()
      v.ai.then = it.said
      const talk = v.voice.hear(line)
      await new Promise((r) => setTimeout(r))
      expect(v.voice.reads).toBe(true)
      v.now.at += 6_000
      await it.go('{}')
      await talk
      expect([v.voice.reads, until()]).toEqual([false, from + 6_000 * (i + 1)])
    }
    // Eighteen of the twenty seconds that it waits in all are gone.
    const it = later()
    v.ai.then = it.said
    const talk = v.voice.hear('and then we drove home')
    await new Promise((r) => setTimeout(r))
    expect(until() - v.now.at).toBeLessThanOrEqual(15_000)
    v.now.at += 30_000
    await it.go('{}')
    await talk
    expect(until() - v.now.at).toBeLessThanOrEqual(3_000)
  })

  it('asks again where no answer came to an answer, and once only', async () => {
    const v = await asks()
    v.ai.then = null
    await v.voice.hear('around noon')
    expect(v.shown.at(-1)).toEqual({ kind: 'asks', says: 'What time on Friday?', ms: OPEN_MS, shown: 'No answer in time' })
    v.ai.then = JSON.stringify(lunch('12'))
    await v.voice.hear('around noon')
    expect(lunches(v)).toEqual(['17:00'])
    const w = await asks()
    w.ai.then = 'I am not sure what you mean.'
    await w.voice.hear('around noon')
    expect(w.shown.at(-1)).toMatchObject({ kind: 'asks', shown: 'That was not clear' })
    await w.voice.hear('around noon')
    expect([w.shown.at(-1), w.voice.state.window]).toEqual([{ kind: 'say', says: 'That was not clear. Say it another way' }, null])
  })

  it('is not kept up by a room that talks on, whatever the AI does with that', async () => {
    for (const then of [null, 'Hm.', '{"ask": "What time on Friday?"}', '{"ask": "What time on Friday?", "say": "I did not get that."}', '{}', undefined, '{"ask": "When on Friday?"}']) {
      const v = await asks()
      v.ai.then = then
      const [from, sent, shown] = [v.now.at, v.asked.length, v.shown.length]
      for (let i = 0; i < 40 && v.voice.state.window; i++) {
        const talk = v.voice.hear('and then she said that it was fine')
        v.now.at += 5_000
        await talk
        if (v.now.at > (v.voice.state.window?.until ?? 0)) v.voice.sleep(false)
      }
      const [took, out, seen] = [(v.now.at - from) / 1_000, v.asked.length - sent, v.shown.slice(shown).filter((r) => r.kind === 'asks').length]
      // Asked once more at most, and in a minute it is over.
      expect({ then, took: took <= 60, out: out <= 10, seen: seen <= (then?.includes('When on') ? 2 : 1), up: v.voice.state.window }, `${then}: ${took} s, ${out} sent, asked again ${seen} times`).toEqual({ then, took: true, out: true, seen: true, up: null })
    }
  })

  it('runs out in its own time where nobody may be asked, as in a call', async () => {
    const v = await asks()
    const { until } = v.voice.state.window as { until: number }
    v.ai.then = undefined
    const n = v.shown.length
    v.now.at += 4_000
    await v.voice.hear('around noon')
    expect([(v.voice.state.window as { until: number }).until, v.shown.length]).toEqual([until, n])
  })
})

describe('a request of its own, said to a question', () => {
  const lunches = (v: ReturnType<typeof shell>) => v.w.s.calendar.events.filter((e) => e.title === 'Lunch with Mike').map((e) => new Date(e.start).toISOString().slice(11, 16))
  const dentist = (v: ReturnType<typeof shell>) => v.w.s.calendar.events[0].start
  const move = { do: [{ op: 'edit', id: 'v1', start: '2026-12-25T15:00' }], answers: false }
  async function asks(line = 'put lunch with Mike on Friday', back: object = { ask: 'What time on Friday?' }) {
    const v = shell()
    await v.says(line, back)
    return v
  }

  it('is done beside it, and the question waits for its answer', async () => {
    const v = await asks()
    const q = v.voice.state.window
    const r = await v.says('move the dentist to Friday at three', move)
    expect([r, dentist(v), v.voice.state.window === q]).toEqual([expect.objectContaining({ kind: 'act', says: 'Dentist: Fri, 3 PM to 4 PM', keeps: true }), at('2026-12-25T15:00'), true])
    // The AI is told what it is asked, and to say whether this answers it.
    expect(v.asked.at(-1)).toMatch(/Put "answers": true in the object as well when this answers/)
    // A question of theirs has its answer, and that is all.
    expect(await v.says('am I free on Friday', { say: 'You are, from noon on.', answers: false })).toMatchObject({ kind: 'say', keeps: true })
    expect(v.voice.state.window).toBe(q)
    await v.says('around noon', { ...lunch('12'), answers: true })
    expect([lunches(v), v.voice.state.window]).toEqual([['17:00'], null])
    // And where nothing was asked, nothing is said of answers.
    await v.says('the sink takes an hour', {})
    expect(v.asked.at(-1)).not.toContain('"answers"')
  })

  it('is done as well as the answer, whichever of them was said first, and whichever is read first', async () => {
    for (const [first, second] of [['answer', 'other'], ['other', 'answer']]) for (const read of ['first', 'second']) {
      const v = await asks()
      const say = { answer: ['around noon', { ...lunch('12'), answers: true }], other: ['move the dentist to Friday at three', move] } as Record<string, [string, object]>
      const [a, b] = [later(), later()]
      v.ai.then = a.said
      const one = v.voice.hear(say[first][0])
      await new Promise((r) => setTimeout(r))
      v.ai.then = b.said
      const two = v.voice.hear(say[second][0])
      await new Promise((r) => setTimeout(r))
      const go = [() => a.go(say[first][1]), () => b.go(say[second][1])]
      for (const x of read === 'first' ? go : go.reverse()) await x()
      await Promise.all([one, two])
      expect([lunches(v), dentist(v), v.voice.state.window], `${first} first, the ${read} read first`).toEqual([['17:00'], at('2026-12-25T15:00'), null])
    }
  })

  it('goes back by itself with an undo, and the question stays; a second undo is of the question', async () => {
    const v = await asks()
    const q = v.voice.state.window
    const was = dentist(v)
    v.now.at += 2_000
    await v.says('move the dentist to Friday at three', move)
    v.now.at += 1_000
    await v.voice.hear('undo')
    expect([v.shown.at(-1), dentist(v), v.voice.state.window]).toEqual([expect.objectContaining({ says: 'Back as it was', keeps: true }), was, q])
    await v.voice.hear('undo')
    expect([v.said(), v.voice.state.window]).toEqual(['Never mind', null])
  })

  it('is told by its words where the AI does not say which it is', async () => {
    const v = await asks()
    const q = v.voice.state.window
    await v.says('move the dentist to Friday at three', { do: move.do })
    expect(v.voice.state.window).toBe(q)
    // Which one? The bank. That is a name alone, and an answer.
    const w = await asks('that call is due Friday', { ask: 'Which call?' })
    await w.says('the bank', { do: [{ op: 'edit', id: 'e3', due: '2026-12-25' }] })
    expect([w.said(), w.voice.state.window]).toEqual(['Call the bank: due Fri', null])
    await w.says('that call is due Friday', { ask: 'Which call?' })
    await w.says('the bank I mean', { do: [{ op: 'edit', id: 'e3', due: '2026-12-25' }] })
    expect(w.voice.state.window).toBeNull()
    // When, though: that is no name.
    const y = await asks()
    await y.says('put the bank first', { do: [{ op: 'edit', id: 'e3', position: 'first' }] })
    expect([y.said(), y.voice.state.window?.kind]).toEqual(['Call the bank: first in line', 'more'])
    // Of a request before that one it is not, though it has a word of that.
    const x = shell()
    await x.says('the report takes two hours', { do: [{ op: 'edit', id: 'e1', estimate_min: 120 }] })
    await x.says('put lunch with Mike on Friday', { ask: 'What time on Friday?' })
    await x.says('make the report due Monday', { do: [{ op: 'edit', id: 'e1', due: '2026-12-28' }] })
    expect([x.said(), x.voice.state.window?.kind]).toEqual(['Write the report: due Mon', 'more'])
  })

  it('is no other request where it does what the question is for, whatever the AI says of it', async () => {
    const v = await asks('that one is due Friday', { do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] })
    expect(v.voice.state.window?.kind).toBe('choose')
    await v.says('the bank I mean', { do: [{ op: 'edit', id: 'e3', due: '2026-12-25' }], answers: false }, 'more the bank I mean')
    expect([v.said(), v.voice.state.window]).toEqual(['Call the bank: due Fri', null])
  })

  it('with a question of its own takes the place of this one, and a line that waited in it is added', async () => {
    const line = 'lunch with Mike on Friday'
    const other = { ask: 'What time on Saturday?', answers: false }
    const dinner = { do: [{ op: 'add_event', title: 'Dinner with Sam', start: '2026-12-26T19:00', minutes: 60 }], answers: true }
    const lines = (v: ReturnType<typeof shell>) => v.w.s.entries.filter((e) => said(v, e) === line).length
    const v = await asks(`add ${line}`)
    await v.says('put dinner with Sam on Saturday', other)
    expect([v.said(), lines(v)]).toEqual(['What time on Saturday?', 1])
    await v.says('at seven', dinner)
    expect([v.w.s.calendar.events.map((e) => e.title), lines(v)]).toEqual([['Dentist', 'Dinner with Sam'], 1])
    // Said while the answer to this one is being read, it comes after that.
    const w = await asks(`add ${line}`)
    const [a, b] = [later(), later()]
    w.ai.then = a.said
    const noon = w.voice.hear('around noon')
    await new Promise((r) => setTimeout(r))
    w.ai.then = b.said
    const next = w.voice.hear('put dinner with Sam on Saturday')
    await new Promise((r) => setTimeout(r))
    await a.go({ ...lunch('12'), answers: true })
    await b.go(other)
    await Promise.all([noon, next])
    expect([lunches(w), lines(w), w.voice.state.window]).toEqual([['17:00'], 0, expect.objectContaining({ kind: 'more', says: 'What time on Saturday?' })])
    expect(w.shown.at(-1)).toMatchObject({ says: 'On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM', keeps: true })
    // An AI that asks something at every word somebody says is heard three times at most, as with one question.
    const x = await asks()
    for (const n of [1, 2, 3, 4, 5]) await x.says(`and what about number ${n}`, { ask: `Which day for number ${n}?`, answers: false })
    expect(x.shown.filter((r) => r.kind === 'asks').length).toBeLessThanOrEqual(3)
  })

  it('is still done when the question was answered by the book before it was read', async () => {
    const v = await asks('that one is due Friday', { do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] })
    const it = later()
    v.ai.first = 'more move the dentist to Friday at three'
    v.ai.then = it.said
    const other = v.voice.hear('move the dentist to Friday at three')
    await new Promise((r) => setTimeout(r))
    await v.voice.hear('the second one')
    expect(v.said()).toBe('Call the bank: due Fri')
    await it.go(move)
    await other
    expect(dentist(v)).toBe(at('2026-12-25T15:00'))
  })
})

describe('never mind and undo while it is at one', () => {
  it('are of what it is at in any words, and take back nothing older', async () => {
    for (const [words, first] of [['scrap that', 'undo'], ['no wait', 'undo ?'], ['take that back', 'undo'], ["hold on, not that", 'no']]) {
      for (const before of [true, false]) {
        const v = shell()
        if (before) await v.voice.hear('pause')
        const it = later()
        v.ai.first = 'more the report is due Friday'
        v.ai.then = it.said
        const asked = v.voice.hear('the report is due Friday')
        await new Promise((r) => setTimeout(r))
        v.ai.first = first
        await v.voice.hear(words)
        await it.go({ do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }] })
        await asked
        const sure = !first.endsWith('?')
        expect([v.w.s.desk.status, !!v.w.entry('Write the report').due, sure && v.said()], `${words}, ${before}`).toEqual([before ? 'paused' : 'running', !sure, sure && 'Never mind'])
      }
    }
  })

  it('are of it also where it ends in its question before they are read', async () => {
    for (const [words, first] of [['hold on, not that', 'no'], ['take that back', 'undo']]) {
      const v = shell()
      await v.voice.hear('pause')
      const it = later()
      v.ai.then = it.said
      const asked = v.voice.hear('add lunch with Mike on Friday')
      await new Promise((r) => setTimeout(r))
      const read = later()
      v.ai.first = read.said
      const off = v.voice.hear(words)
      await new Promise((r) => setTimeout(r))
      v.now.at += 400
      await it.go({ ask: 'What time on Friday?' })
      await asked
      expect(v.voice.state.window?.kind).toBe('more')
      await read.go(first)
      await off
      v.now.at += OPEN_MS + 1
      v.voice.late()
      expect([v.said(), v.w.s.desk.status, v.voice.state.window, v.w.s.entries.some((e) => /lunch/i.test(e.title))], words).toEqual(['Never mind', 'paused', null, false])
    }
  })

  it('begun before a yes or no came up they are of that as well', async () => {
    for (const words of ['never mind', 'cancel that', 'forget it', 'scrap that', 'stop', 'undo']) {
      const v = shell()
      await v.voice.hear('pause')
      await v.says('tell the makers that the tomato is too small', { do: [{ op: 'feedback', text: 'The tomato is too small.' }] })
      expect(v.voice.state.window?.kind).toBe('maybe')
      v.now.at += 400
      const said = { text: words, plain: words, strain: 0, sure: 0.95, ago: 1_300, ms: 900 }
      expect(v.voice.would(said)).toMatchObject({ says: 'Never mind' })
      await v.voice.hear(said)
      expect([v.said(), v.w.s.desk.status, v.voice.state.window], words).toEqual(['Never mind', 'paused', null])
      await v.voice.hear('yes')
      expect(v.sent).toEqual([])
    }
  })

  it('at the question of one half done, undo takes that half back and nothing more comes of it', async () => {
    const v = shell()
    await v.voice.hear('pause')
    await v.says('the report is due Friday and put lunch with Mike on Friday', { do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }], ask: 'What time on Friday?' })
    const it = later()
    v.ai.then = it.said
    const answer = v.voice.hear('around noon')
    await new Promise((r) => setTimeout(r))
    await v.voice.hear('undo')
    await it.go(lunch('12'))
    await answer
    expect([v.w.entry('Write the report').due, v.w.s.calendar.events.length, v.w.s.desk.status, v.voice.state.window]).toEqual([null, 1, 'paused', null])
  })

  it('at "Which one?" and at a yes or no, undo is of that and of nothing older', async () => {
    for (const then of [{ do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] }, { do: [{ op: 'feedback', text: 'The tomato is lovely.' }] }]) {
      const v = shell()
      await v.voice.hear('pause')
      v.now.at += 5_000
      await v.says('the longer one', then)
      expect(v.voice.state.window).not.toBeNull()
      v.now.at += 2_000
      await v.voice.hear('undo')
      expect([v.said(), v.w.s.desk.status, v.voice.state.window, v.sent]).toEqual(['Never mind', 'paused', null, []])
      await v.voice.hear('undo')
      expect(v.w.s.desk.status).toBe('running')
    }
  })

  it('told to be quiet as the question comes, it is, and the question stays', async () => {
    const v = shell()
    await v.says('the bank is due Friday', { ask: 'Which bank?' })
    v.voice.speaks(true)
    v.now.at += 300
    await v.voice.hear({ text: 'stop it', plain: 'stop it', strain: 0, sure: 0.95, ago: 900, ms: 400 })
    expect([v.shown.at(-1)!.kind, v.voice.state.window?.kind]).toEqual(['hush', 'more'])
    v.voice.speaks(false, true)
    await v.says('the one downtown', { do: [{ op: 'edit', id: 'e3', due: '2026-12-25' }] })
    expect(!!v.w.entry('Call the bank').due).toBe(true)
  })

  it('a yes that was begun before the question was there is none to it', async () => {
    const v = shell()
    await v.says('empty the trash', { do: [{ op: 'empty_trash' }] })
    v.w.run({ type: 'entry/delete', id: v.w.entry('Fix the sink').id })
    v.now.at += 5_000
    await v.says('empty the trash', { do: [{ op: 'empty_trash' }] })
    expect(v.voice.state.window?.kind).toBe('maybe')
    v.now.at += 300
    v.ai.first = 'none'
    await v.voice.hear({ text: 'yes', plain: 'yes', strain: 0, sure: 0.95, ago: 900, ms: 300 })
    expect([v.w.s.trash.length, v.voice.state.window?.kind]).toEqual([1, 'maybe'])
    v.now.at += 1_500
    await v.voice.hear({ text: 'yes', plain: 'yes', strain: 0, sure: 0.95, ago: 700, ms: 300 })
    expect(v.w.s.trash.length).toBe(0)
  })
})

describe('a line to add that an AI has a question about', () => {
  const line = 'lunch with Mike on Friday'
  async function asks(opts?: VoiceOptions) {
    const v = shell(world(), opts)
    await v.says(`add ${line}`, { ask: 'What time on Friday?' })
    return v
  }
  const lines = (v: ReturnType<typeof shell>) => v.w.s.entries.filter((e) => said(v, e) === line).length

  it('is added as it was said when nobody answers: by its time, a command, sleep or being turned off', async () => {
    for (const [how, end] of [
      ['its time', (v: ReturnType<typeof shell>) => { v.now.at += OPEN_MS + 1; v.voice.late() }], ['a command', (v: ReturnType<typeof shell>) => v.voice.hear('pause')], ['another request', (v: ReturnType<typeof shell>) => v.voice.hear('switch to the sink')],
      ['sleep', (v: ReturnType<typeof shell>) => v.voice.hear('go to sleep')], ['sleep by hand', (v: ReturnType<typeof shell>) => v.voice.sleep(true)], ['another computer', (v: ReturnType<typeof shell>) => v.voice.close()], ['off', (v: ReturnType<typeof shell>) => v.voice.drop()],
    ] as const) {
      const v = await asks()
      expect(lines(v)).toBe(0)
      await end(v)
      expect(lines(v), how).toBe(1)
      await v.voice.hear('add buy milk')
      expect(lines(v), how).toBe(1)
    }
    const v = await asks()
    v.now.at += 3_000
    v.voice.late()
    expect(lines(v)).toBe(0)
    v.now.at += OPEN_MS
    v.voice.late()
    expect(v.shown.at(-1)).toMatchObject({ kind: 'capture', line })
    // It goes back with an undo, as any line does.
    await v.voice.hear('undo')
    expect(lines(v)).toBe(0)
  })

  it('is called off as it is said, also while an answer is still being read', async () => {
    for (const words of ['scrap that', 'actually, scrap that', 'no wait, scrap that', 'scratch that']) for (const reads of [false, true]) {
      const v = await asks()
      const then = later()
      v.ai.then = then.said
      const answer = reads ? v.voice.hear('around noon') : null
      await new Promise((r) => setTimeout(r))
      v.now.at += 1_500
      await v.voice.hear(words)
      await then.go(lunch('12'))
      await answer
      v.now.at += OPEN_MS + 1
      v.voice.late()
      expect([v.said(), lines(v), v.w.s.calendar.events.length], `${words} ${reads}`).toEqual(['Never mind', 0, 1])
    }
  })

  it('is added when voice is turned off while something said to its question is being read, and nothing comes of that', async () => {
    for (const words of ['around noon', 'who left the door open']) {
      const v = await asks()
      const then = later()
      v.ai.then = then.said
      const it = v.voice.hear(words)
      await new Promise((r) => setTimeout(r))
      v.voice.drop()
      await then.go(lunch('12'))
      await it
      expect([lines(v), v.w.s.calendar.events.length], words).toEqual([1, 1])
    }
  })

  it('is one in any words, whatever else is up, and whatever becomes of it', async () => {
    const free = 'oh I have to buy milk on Friday'
    const milk = (v: ReturnType<typeof shell>) => v.w.s.entries.filter((e) => said(v, e) === 'buy milk on Friday').length
    for (const then of [null, '{}', 'what?', JSON.stringify({ ask: 'What time on Friday?' })]) for (const up of ['nothing', 'a letter', 'which one']) {
      const v = shell()
      if (up === 'a letter') await v.says('tell the makers it is lovely', { do: [{ op: 'feedback', text: 'It is lovely.' }] })
      if (up === 'which one') await v.says('that one is due Friday', { do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] })
      await v.says(free, then, 'add buy milk on Friday')
      v.now.at += 2 * OPEN_MS
      v.voice.late()
      expect(milk(v), `${then}, ${up}`).toBe(1)
    }
    // And where voice falls asleep or is turned off before that is known.
    for (const end of ['go to sleep', null]) {
      const v = shell()
      const then = later()
      v.ai.first = 'add buy milk on Friday'
      v.ai.then = then.said
      const it = v.voice.hear(free)
      await new Promise((r) => setTimeout(r))
      if (end) await v.voice.hear(end)
      else v.voice.drop()
      await then.go({ ask: 'What time on Friday?' })
      await it
      expect(milk(v), String(end)).toBe(1)
    }
    // Not where it may have been talk.
    const w = shell()
    const then = later()
    w.ai.first = 'add ? buy milk on Friday'
    w.ai.then = then.said
    const it = w.voice.hear(free)
    await new Promise((r) => setTimeout(r))
    w.voice.drop()
    await then.go('{}')
    await it
    expect(milk(w)).toBe(0)
  })

  it('is not added after never mind, nor beside what the answer made of it', async () => {
    const v = await asks()
    await v.voice.hear('never mind')
    v.now.at += OPEN_MS + 1
    v.voice.late()
    expect(lines(v)).toBe(0)
    // The answer is still being read as its time ends.
    const w = await asks()
    const then = later()
    w.ai.then = then.said
    const it = w.voice.hear('around noon')
    w.now.at += OPEN_MS + 1
    w.voice.late()
    expect(lines(w)).toBe(0)
    await then.go(lunch('12'))
    await it
    expect([lines(w), w.w.s.calendar.events.length]).toEqual([0, 2])
    // And where nothing comes of that, it is, once the time the reading took was given back.
    const x = await asks()
    const other = later()
    x.ai.then = other.said
    const talk = x.voice.hear('who left the door open')
    await new Promise((r) => setTimeout(r))
    x.now.at += OPEN_MS + 1
    x.voice.late()
    await other.go('{}')
    await talk
    x.now.at += OPEN_MS - 1_000
    x.voice.late()
    expect(lines(x)).toBe(0)
    x.now.at += 1_000
    x.voice.late()
    expect(lines(x)).toBe(1)
  })

  it('is not lost beside something else in the breath, or in the answer, that is done', async () => {
    const focus = { op: 'settings', timer: { focus_min: 45 } }
    const sink = { op: 'edit', id: 'e2', estimate_min: 20 }
    const late = (v: ReturnType<typeof shell>) => {
      v.now.at += 2 * OPEN_MS
      v.voice.late()
      return [lines(v), v.w.s.calendar.events.length]
    }
    // Done in the first breath, with a question about the line.
    const v = shell()
    await v.says(`add ${line} and make my blocks 45 minutes`, { do: [focus], ask: 'What time on Friday?' }, `add ${line}\nmore make my blocks 45 minutes`)
    expect(v.voice.state.window?.kind).toBe('more')
    expect([v.w.s.settings.focusMin, v.w.s.entries.filter((e) => e.title.startsWith('lunch with Mike')).length]).toEqual([45, 0])
    v.now.at += 2 * OPEN_MS
    v.voice.late()
    expect(v.w.s.entries.filter((e) => e.title.startsWith('lunch with Mike')).length).toBe(1)
    // Done in the answer, which leads to another question.
    const w = await asks()
    await w.says('at twelve, and the sink is twenty minutes', { do: [sink], ask: 'Noon or midnight?', answers: true })
    expect([w.said(), w.w.entry('Fix the sink').estimateMin, late(w)]).toEqual(['Noon or midnight?', 20, [1, 1]])
    // Or whose part about the line cannot be done.
    const x = await asks()
    await x.says('at noon, and the sink is twenty minutes', { do: [sink, { op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', end: '2026-12-25T11:00' }], answers: true })
    expect([x.w.entry('Fix the sink').estimateMin, late(x)]).toEqual([20, [1, 1]])
    // Something was made of it: nothing waits any more.
    const y = await asks()
    await y.says('at noon, and the sink is twenty minutes', { do: [sink, ...lunch('12').do], answers: true })
    expect(late(y)).toEqual([0, 2])
  })

  it('is one line where it is said again, or whole this time', async () => {
    const all = (v: ReturnType<typeof shell>) => v.w.s.entries.filter((e) => /lunch|IEM/i.test(e.title)).map((e) => said(v, e))
    const late = (v: ReturnType<typeof shell>) => (v.now.at += 2 * OPEN_MS, v.voice.late(), all(v))
    const v = await asks()
    await v.says(`add ${line}`, { ask: 'What time on Friday?', answers: false })
    expect(late(v)).toEqual([line])
    const w = await asks()
    await w.voice.hear(`add ${line} at noon`)
    expect(late(w)).toEqual([`${line} at noon`])
    // Another number is another thing.
    const x = shell()
    await x.says('add IEM 12/7 on Friday', { ask: 'What time?' })
    await x.says('add IEM 12/8 on Friday', { ask: 'What time?', answers: false })
    expect(late(x)).toEqual(['IEM 12/7 on Friday', 'IEM 12/8 on Friday'])
  })

  it('waits for the second question as well', async () => {
    const v = await asks()
    v.ai.then = JSON.stringify({ ask: 'In the morning or in the afternoon?' })
    await v.voice.hear('at three')
    expect([v.said(), lines(v)]).toEqual(['In the morning or in the afternoon?', 0])
    v.now.at += OPEN_MS + 1
    v.voice.late()
    expect(lines(v)).toBe(1)
  })

  it('is asked about at Careful, and added as it was said when nobody says yes', async () => {
    const v = shell(world(), { askBeforeClear: false, sure: 'careful', reads: () => 1 })
    await v.says(`add ${line}`, lunch('12'))
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Put Lunch with Mike on the calendar, Fri, 12 PM to 1 PM?' })
    v.now.at += 60_000
    v.voice.late()
    expect(lines(v)).toBe(1)
  })

  it('is kept when voice falls asleep, or is turned off, before the AI is done', async () => {
    for (const [answer, end] of [[null, 'go to sleep'], ['{}', 'go to sleep'], [JSON.stringify({ ask: 'What time?' }), 'go to sleep'], [JSON.stringify(lunch('12')), null]] as const) {
      const v = shell()
      const then = later()
      v.ai.then = async () => (await then.said(), answer!)
      const it = v.voice.hear(`add ${line}`)
      await new Promise((r) => setTimeout(r))
      if (end) await v.voice.hear(end)
      else v.voice.drop()
      await then.go('now')
      await it
      expect([lines(v), v.w.s.calendar.events.length], `${answer} ${end}`).toEqual([1, 1])
    }
  })

  it('takes the next words for an answer to a question of its own that came up after another assistant was called', async () => {
    const v = shell()
    const it = later()
    v.ai.then = it.said
    const talk = v.voice.hear('tell the makers that the tomato is lovely')
    await new Promise((r) => setTimeout(r))
    await v.voice.hear('hey Siri what is the weather')
    await it.go({ do: [{ op: 'feedback', text: 'The tomato is lovely.' }] })
    await talk
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm' })
    await v.voice.hear('yes')
    expect(v.sent).toEqual(['The tomato is lovely.'])
  })

  it('leaves a question up that came meanwhile, when it is added late', async () => {
    const v = shell()
    const then = later()
    v.ai.then = async () => (await then.said(), null as unknown as string)
    const it = v.voice.hear('add buy stamps tomorrow')
    await v.voice.hear('switch to the')
    v.w.run({ type: 'entry/add', title: 'Fix the lamp', ledgerId: null, estimateMin: null })
    await v.voice.hear('fix')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'choose' })
    await then.go('now')
    await it
    expect(v.shown.at(-1)).toMatchObject({ kind: 'capture', line: 'buy stamps tomorrow', keeps: true })
    await v.voice.hear('the second one')
    expect(onDeskId(v.w.s)).toBe(v.w.entry((v.shown.findLast((r) => r.kind === 'choose') as { options: { title: string }[] }).options[1].title).id)
  })

  it('leaves a line alone that was added just before an answer came', async () => {
    const v = shell()
    const [then, lands] = [later(), later()]
    v.ai.then = then.said
    const it = v.voice.hear('how many coins do I have')
    v.ai.lands = lands.said().then(() => {})
    await v.voice.hear('add buy milk')
    v.w.run({ type: 'entry/add', title: 'Fix the lamp', ledgerId: null, estimateMin: null })
    await v.voice.hear('switch to fix')
    await then.go({ say: 'You have 3 coins.' })
    await it
    expect(v.shown.at(-1)).toMatchObject({ kind: 'say', says: 'You have 3 coins.', keeps: true })
    await v.voice.hear('the second one')
    await lands.go('now')
    expect([v.w.entry('buy milk')?.title, v.w.s.trash.length]).toEqual(['buy milk', 0])
  })
})

describe('what is done, and what is left of it', () => {
  it('does the rest and asks about the one thing that is open, and undo takes them back one after the other', async () => {
    const v = shell()
    await v.says('the report is due tomorrow, and put lunch with Mike on Friday', { do: [{ op: 'edit', id: 'e1', due: '2026-12-24' }], ask: 'What time on Friday?' })
    expect(v.shown.at(-1)).toEqual({ kind: 'asks', says: 'What time on Friday?', ms: OPEN_MS, shown: 'Write the report: due tomorrow' })
    v.ai.then = JSON.stringify(lunch('12'))
    await v.voice.hear('noon')
    expect(v.asked.at(-1)).toContain('Of that this is done, and not to be done again: "Write the report: due tomorrow"')
    expect([v.said(), v.w.s.calendar.events.length]).toEqual(['On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM', 2])
    await v.voice.hear('undo')
    expect([v.w.s.calendar.events.length, v.w.entry('Write the report').due !== null]).toEqual([1, true])
    await v.voice.hear('undo')
    expect(v.w.entry('Write the report').due).toBeNull()
  })

  it('goes on to what the same breath did before the question, whoever did it and however that was answered', async () => {
    const [bank, sink] = [(v: ReturnType<typeof shell>) => v.w.entry('Call the bank').due, (v: ReturnType<typeof shell>) => v.w.entry('Fix the sink').due]
    // Asked in words.
    const v = shell()
    await v.says('pause it and put lunch with Ana on Friday', { ask: 'What time on Friday?' }, 'pause\nmore put lunch with Ana on Friday')
    expect(v.voice.state.window).toMatchObject({ kind: 'more', done: 'Paused' })
    await v.says('at noon', { ...lunch('12'), answers: true })
    // The AI that reads the answer is told what is done.
    expect(v.asked.at(-1)).toContain('Of that this is done, and not to be done again: "Paused"')
    await v.voice.hear('undo')
    expect([v.w.s.calendar.events.length, v.w.s.desk.status]).toEqual([1, 'paused'])
    await v.voice.hear('undo')
    expect(v.w.s.desk.status).toBe('running')
    // Which one, and a yes; by the book, by hand and by an AI.
    for (const answer of ['the second one', 'hand', 'ai']) {
      const x = shell()
      await x.says('pause it, and that one is due Friday', { do: [{ op: 'edit', id: ['e2', 'e3'], due: '2026-12-25' }] }, 'pause\nmore that one is due Friday')
      if (answer === 'hand') await x.voice.choose(x.w.entry('Call the bank').id)
      else if (answer === 'ai') await x.says('the bank I mean', null, 'pick 2')
      else await x.voice.hear(answer)
      expect([!!bank(x), !!sink(x)], answer).toEqual([true, false])
      await x.voice.hear('undo')
      expect([bank(x), x.w.s.desk.status], answer).toEqual([null, 'paused'])
      await x.voice.hear('undo')
      expect(x.w.s.desk.status, answer).toBe('running')
    }
    const y = shell()
    y.w.run({ type: 'entry/delete', id: y.w.entry('Fix the sink').id })
    await y.says('pause it and empty the trash', { do: [{ op: 'empty_trash' }, { op: 'edit', id: 'e2', due: '2026-12-25' }] }, 'pause\nmore empty the trash')
    await y.voice.hear('yes')
    expect(y.w.s.trash.length).toBe(0)
    await y.voice.hear('undo')
    await y.voice.hear('undo')
    expect(y.w.s.desk.status).toBe('running')
  })

  it('says what could not be done, and what was not clear', async () => {
    const v = shell()
    await v.says('the report by Friday, buy towels, and the other thing', { do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }, { op: 'pause' }, { op: 'pause' }, { op: 'delete', id: 'e77' }] })
    expect(v.said()).toBe('Write the report: due Fri. Paused. One part of it was not clear. Already paused')
  })

  it('does the rest where a message could not be sent, and nothing more of it after never mind', async () => {
    const v = shell()
    v.ai.refuses = 'Mayorly is offline'
    await v.says('tell the makers it is great and make the report due Friday', { do: [{ op: 'feedback', text: 'It is great' }, { op: 'edit', id: 'e1', due: '2026-12-25' }] })
    expect(v.said()).toBe('Send this to Mayorly\'s makers: "It is great". Write the report: due Fri?')
    await v.voice.hear('yes')
    expect([v.said(), v.w.entry('Write the report').due !== null]).toEqual(['Write the report: due Fri. Not sent: Mayorly is offline', true])
    const w = shell()
    const slow = later()
    w.ai.refuses = async () => (await slow.said(), null)
    await w.says('tell the makers it is great and make the report due Friday', { do: [{ op: 'feedback', text: 'It is great' }, { op: 'edit', id: 'e1', due: '2026-12-25' }] })
    const yes = w.voice.hear('yes')
    await w.voice.hear('never mind')
    await slow.go('now')
    await yes
    expect([w.said(), !!w.w.entry('Write the report').due]).toEqual(['The message was sent already', false])
  })

  it('names all of it where it asks about all of it', async () => {
    const six = { do: [...[40, 60, 15].map((min, i) => ({ op: 'edit', id: `e${i + 1}`, estimate_min: min })), { op: 'add_chores', titles: ['Vacuum'] }, { op: 'delete', id: 'e4' }, { op: 'delete', id: 'v1' }] }
    for (const opts of [{ askBeforeClear: false, sure: 'careful', reads: () => 1 }, { askBeforeClear: false, reads: () => 0.04 }] as VoiceOptions[]) {
      const v = shell(world(), opts)
      await v.says('the report takes forty minutes, and so on', six)
      expect(v.shown.at(-1)!.kind).toBe('confirm')
      for (const x of ['Write the report', 'Fix the sink', 'Call the bank', 'Vacuum', 'Renew the passport', 'Dentist']) expect(v.said()).toContain(x)
      expect(v.said()).not.toContain('more')
    }
  })

  it('answers and asks back at Careful as well, and asks before it changes something', async () => {
    const v = shell(world(), { askBeforeClear: false, sure: 'careful', reads: () => 0.99 })
    await v.says('how many coins do I have', { say: 'You have 3 coins.' })
    expect(v.said()).toBe('You have 3 coins.')
    await v.says('put lunch with Mike on Friday', { ask: 'What time on Friday?' })
    expect(v.said()).toBe('What time on Friday?')
    v.ai.then = JSON.stringify(lunch('12'))
    await v.voice.hear('noon')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Put Lunch with Mike on the calendar, Fri, 12 PM to 1 PM?' })
    // The AI's own doubt is one, at any level.
    const n = v.shown.length
    await v.says('how many was it', { say: 'You have 3 coins.' }, 'more it?')
    expect(v.shown.length).toBe(n)
  })

  it('answers what it was not sure was meant for it, and asks back, when that was said right after something of its own', async () => {
    const v = shell(world(), { askBeforeClear: false, reads: () => 0.99 })
    const shown = async (words: string, then: object | null) => {
      const n = v.shown.length
      await v.says(words, then, 'more it?')
      return v.shown.slice(n).map((r) => ('says' in r ? r.says : r.kind))
    }
    const enough = { say: 'Yes. Two cost 12 coins, and you have 31.' }
    // Out of nowhere it may well be somebody else who is asked.
    expect(await shown('is that enough for two bubble teas', enough)).toEqual([])
    await v.says('how many coins do I have', { say: 'You have 31 coins.' })
    expect(await shown('is that enough for two bubble teas', enough)).toEqual(['Yes. Two cost 12 coins, and you have 31.'])
    await v.says('the report takes three hours', { do: [{ op: 'edit', id: 'e1', estimate_min: 180 }] })
    // What it would change is asked about all the same, and what cannot be is said. That nobody answered is not.
    expect(await shown('and the sink is an hour', { do: [{ op: 'edit', id: 'e2', estimate_min: 60 }] })).toEqual(['Fix the sink: 60 min?'])
    await v.voice.hear('yes')
    expect(await shown('give me that back', { do: [{ op: 'give_back' }] })).toEqual(['Nothing was bought'])
    expect(await shown('and what about the bank', null)).toEqual([])
    expect(await shown('it is only for this week', { ask: 'What is only for this week?' })).toEqual(['What is only for this week?'])
    v.voice.close()
    v.now.at += 16_000
    expect(await shown('is that enough for two bubble teas', enough)).toEqual([])
    // Nor where every change is to be asked about.
    const w = shell(world(), { askBeforeClear: false, sure: 'careful', reads: () => 0.99 })
    await w.says('how many coins do I have', { say: 'You have 31 coins.' })
    const n = w.shown.length
    await w.says('is that enough for two bubble teas', enough, 'more it?')
    expect(w.shown.length).toBe(n)
  })

  it('hears "done" and "switch to" as what they are, with a question of its own up', async () => {
    const v = shell()
    v.w.run({ type: 'entry/delete', id: v.w.entry('Call the bank').id })
    await v.says('empty the trash', { do: [{ op: 'empty_trash' }] })
    await v.voice.hear('done')
    expect([v.w.s.trash.length, v.w.entry('Write the report').doneAt !== null]).toEqual([1, true])
    const w = shell()
    await w.says('delete the sink or the bank', { do: [{ op: 'delete', id: ['e2', 'e3'] }] })
    expect(w.said()).toBe('Which one?')
    await w.voice.hear('switch to fix the sink')
    expect([w.w.entry('Fix the sink')?.title, onDeskId(w.w.s)]).toEqual(['Fix the sink', w.w.entry('Fix the sink').id])
  })
})

describe('what is asked first', () => {
  it('a task done in a longer request, for those who want to be asked, but no chore', async () => {
    const v = shell(world(), { askBeforeClear: true, reads: () => 1 })
    await v.says('the sink is fixed and the report takes an hour', { do: [{ op: 'done', id: 'e2' }, { op: 'edit', id: 'e1', estimate_min: 60 }] })
    expect([v.shown.at(-1)!.kind, v.said(), v.w.entry('Fix the sink').doneAt]).toEqual(['confirm', expect.stringMatching(/Fix the sink/), null])
    await v.voice.hear('yes')
    expect([v.w.entry('Fix the sink').doneAt !== null, v.w.entry('Write the report').estimateMin]).toEqual([true, 60])
    await v.says('the plates are clean and the passport takes an hour', { do: [{ op: 'done', id: 'h1' }, { op: 'edit', id: 'e4', estimate_min: 60 }] })
    expect(v.shown.at(-1)!.kind).toBe('act')
    const w = shell()
    await w.says('the sink is fixed and the report takes an hour', { do: [{ op: 'done', id: 'e2' }, { op: 'edit', id: 'e1', estimate_min: 60 }] })
    expect(w.shown.at(-1)!.kind).toBe('act')
  })
})

describe('undo, part by part', () => {
  it('brings back the task that was on the desk, whatever took its place', async () => {
    for (const [line, ops] of [
      ['done with it, start buy milk', [{ op: 'done', id: 'e1' }, { op: 'add', title: 'Buy milk', start: true }]], ['delete it, start the sink', [{ op: 'delete', id: 'e1' }, { op: 'start', id: 'e2' }]], ['it is a couch thing, start buy milk', [{ op: 'to_couch', id: 'e1' }, { op: 'add', title: 'Buy milk', start: true }]],
      ['done with it, start my rotation', [{ op: 'done', id: 'e1' }, { op: 'start', superset: 's1' }]], ['done with it, blitz', [{ op: 'done', id: 'e1' }, { op: 'start', blitz: true }]], ['done with it and pause', [{ op: 'done', id: 'e1' }, { op: 'pause' }]],
      ['the flow from the sink', [{ op: 'start', id: 'e2', blitz: true }]],
    ] as const) {
      const v = shell()
      const id = v.w.entry('Write the report').id
      await v.says(line, { do: ops })
      expect(v.w.s.desk.block?.entryId === id && v.w.s.desk.status === 'running', line).toBe(false)
      await v.voice.hear('undo')
      expect([v.said(), onDeskId(v.w.s), v.w.s.desk.status, v.w.s.desk.plan?.mode, v.w.entry('Write the report').doneAt, v.w.entry('Buy milk')], line).toEqual(['Back as it was', id, 'running', 'pomodoro', null, undefined])
    }
  })

  it('starts the flow, from the top or from a task', async () => {
    for (const [line, op, on, says] of [['start the flow', { op: 'start', blitz: true }, 0, 'The flow: one task after another'], ['the flow, from the sink', { op: 'start', id: 'e2', blitz: true }, 1, 'The flow, from ']] as const) {
      const v = shell()
      const flow = openFlow(v.w.s)
      await v.says(line, { do: [op] })
      expect([v.w.s.desk.plan?.mode, v.w.s.desk.block?.entryId, v.w.s.desk.block?.durationMs], line).toEqual(['blitz', flow[on].id, v.w.s.settings.focusMin * 60_000])
      expect(v.said(), line).toContain(says)
    }
  })

  it('brings back the time on the clock with it, and says where that starts over', async () => {
    const got: Record<string, unknown> = {}
    for (const [line, ops, inRest] of [
      ['skip it', [{ op: 'skip' }], false], ['start the sink', [{ op: 'start', id: 'e2' }], false], ['start buy milk', [{ op: 'add', title: 'Buy milk', start: true }], false], ['pause it', [{ op: 'pause' }], false],
      ['no rest', [{ op: 'skip_rest' }], true], ['the sink, no rest', [{ op: 'start', id: 'e2' }], true], ['enough for today', [{ op: 'stand_down' }], false], ['done with it', [{ op: 'done', id: 'e1' }], false],
    ] as const) {
      const v = shell()
      const at = (min: number) => { v.now.at = T0 + min * 60_000; v.w.run({ type: 'desk/tick' }, v.now.at) }
      at(6)
      if (inRest) { v.w.run({ type: 'desk/skip' }, v.now.at); at(8) }
      const was = [v.w.s.desk.block!.kind, Math.round(blockElapsed(v.w.s, v.now.at) / 60_000)]
      await v.says(`${line}, and the bank is due Friday`, { do: [...ops, { op: 'edit', id: 'e3', due: '2026-12-25' }] })
      v.now.at += 10_000
      await v.voice.hear('undo')
      const is = [v.w.s.desk.block?.kind, Math.round(blockElapsed(v.w.s, v.now.at) / 60_000)]
      got[line] = [JSON.stringify(was) === JSON.stringify(is), v.said(), v.w.s.desk.status, !!v.w.entry('Call the bank').due]
    }
    expect(got).toEqual({
      'skip it': [true, 'Back as it was', 'running', false], 'start the sink': [true, 'Back as it was', 'running', false], 'start buy milk': [true, 'Back as it was', 'running', false], 'pause it': [true, 'Back as it was', 'running', false],
      'no rest': [true, 'Back as it was', 'running', false], 'the sink, no rest': [true, 'Back as it was', 'running', false], 'enough for today': [false, 'Back on Write the report', 'running', false], 'done with it': [true, 'Back as it was', 'running', false],
    })
  })

  it('takes back the rest where one part was touched since, and names it', async () => {
    const v = shell()
    await v.says('pause it and delete the bank', { do: [{ op: 'pause' }, { op: 'delete', id: 'e3' }] })
    v.w.run({ type: 'desk/resume' })
    await v.voice.hear('undo')
    expect([v.said(), v.w.entry('Call the bank')?.title, v.w.s.desk.status]).toEqual(['Back, but for the clock (used since)', 'Call the bank', 'running'])
    await v.says('start the sink and delete the bank', { do: [{ op: 'start', id: 'e2' }, { op: 'delete', id: 'e3' }] })
    v.w.run({ type: 'desk/select', entryId: v.w.entry('Renew the passport').id })
    await v.voice.hear('undo')
    expect([v.said(), v.w.entry('Call the bank')?.title, onDeskId(v.w.s)]).toEqual(['Back, but for the desk (moved since)', 'Call the bank', v.w.entry('Renew the passport').id])
  })

  it('keeps what was done before a request that changed nothing', async () => {
    const v = shell()
    await v.voice.hear('pause')
    await v.says('buy the towels', { do: [{ op: 'pause' }] })
    expect(v.said()).toBe('Already paused')
    await v.says('coins', { say: 'You have 3 coins.' })
    await v.voice.hear('undo')
    expect(v.w.s.desk.status).toBe('running')
  })

  it('leaves a size and a voice setting that were set by hand since', async () => {
    const v = shell()
    await v.voice.hear('increase my pet size')
    const { hudScale } = v.w.s.settings
    v.w.run({ type: 'settings/update', patch: { hudScale: 1.4 } })
    await v.voice.hear('undo')
    expect([v.said(), v.w.s.settings.hudScale]).toEqual(['Nothing to undo: it was set by hand since', 1.4])
    v.w.run({ type: 'settings/update', patch: { hudScale } })
    await v.voice.hear('increase my pet size')
    await v.voice.hear('undo')
    expect(v.w.s.settings.hudScale).toBeCloseTo(hudScale)
  })
})

