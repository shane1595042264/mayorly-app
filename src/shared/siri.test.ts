import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptyState, onDeskId, reduce, sampleState, titleSaid, type Action, type Ctx, type Entry, type MayorlyState } from '../core/index'
import { actOnPhone } from './away'
import { stepsOf, type Room } from './meaning'
import { askSiri, SIRI_TASKS, siriTasks, talkOf, type SiriAnswer, type SiriCommand, whereIs } from './siri'
import { VOICE_START, type Choice } from './voice'

const T0 = Date.UTC(2026, 11, 21, 15, 0)
type Asked = Omit<Partial<SiriCommand>, 'id'> | string

/** A task as it was said, its day in its words. */
const said = (w: { now: number; s: MayorlyState }, e: Entry) => titleSaid(e, w.now, w.s.settings.calendar.tz)

/** An iPhone with the lease on its desk, the dishes in the tray and two Baldur's Gates on the couch. */
function world(o: { coins?: number; clerk?: (words: string, options: Choice[]) => Promise<number | null>; ai?: string | null; then?: object | null } = {}) {
  let n = 0
  const w = {
    /** What an AI answers, a task by its title in braces, or null for no answer; and what it was asked. */
    ai: o.ai,
    rooms: [] as Room[],
    /** What it answers to a longer request, a thing by its title in braces, or null; what it was asked; and the words for Mayorly's makers, or why they do not go. */
    then: o.then as object | null | undefined,
    prompts: [] as string[],
    letters: [] as string[],
    refuses: null as string | null,
    s: sampleState(T0, () => `id${++n}`) as MayorlyState,
    now: T0,
    talk: VOICE_START,
    id: (title: string): string => [...w.s.entries, ...w.s.leisure].find((x) => x.title === title)!.id,
    title: (id: string | null): string | null => [...w.s.entries, ...w.s.leisure].find((x) => x.id === id)?.title ?? null,
    ctx: (device = 'phone-1'): Ctx => ({ now: w.now, newId: () => `id${++n}`, random: () => 0.5, device }),
    run: (a: Action, device?: string): void => { w.s = reduce(w.s, a, w.ctx(device)).state },
    /** By a tap on the phone. */
    tap: (a: Action): void => { w.s = actOnPhone(w.s, a, 'iPhone', w.ctx()).state },
    /** What the desk is on, and how it stands. */
    desk: (): string => `${w.title(onDeskId(w.s))}, ${w.s.desk.status}`,
    async ask(c: Asked): Promise<SiriAnswer> {
      const r = await askSiri({
        state: () => w.s,
        now: () => w.now,
        act: (actions) => { for (const a of actions) w.s = actOnPhone(w.s, a, 'iPhone', w.ctx()).state },
        add: async (line) => {
          const had = new Set(w.s.entries.map((e) => e.id))
          w.run({ type: 'entry/capture', text: line })
          const undo = w.s.entries.filter((e) => !had.has(e.id)).map((e) => ({ type: 'entry/delete' as const, id: e.id }))
          return { undo, where: whereIs(w.s, undo) }
        },
        pickTask: o.clerk,
        understand: w.ai === undefined ? undefined : async (room) => {
          w.rooms.push(room)
          return w.ai === null ? null : stepsOf(w.ai!.replace(/\{([^}]+)\}/g, (_, t) => String(room.tasks.findIndex((x) => x.title === t) + 1)), room)
        },
        more: w.then === undefined ? undefined : async (q, read) => {
          w.prompts.push(q.prompt)
          return w.then === null ? null : read(JSON.stringify(w.then).replace(/\{([^{}"]+)\}/g, (_, t) => q.prompt.match(new RegExp(`^([a-z]\\d+) "${t}"`, 'm'))?.[1] ?? 'none'))
        },
        tellMakers: async (text) => (w.refuses ?? (w.letters.push(text), null)),
        // Kept on the phone as JSON between two commands.
      }, talkOf(JSON.parse(JSON.stringify(w.talk))), { id: `c${++n}`, kind: 'say', text: '', ...(typeof c === 'string' ? { text: c } : c) })
      w.talk = r.talk
      w.now += 5_000
      return r
    },
    async says(c: Asked): Promise<string> {
      return (await w.ask(c)).says
    },
  }
  w.s.tokens = o.coins === 0 ? [] : [{ id: 'gift', at: T0, amount: 9, reason: 'harvest', tomatoes: 9, sittingId: 'old' }]
  for (const a of [
    { type: 'entry/capture', text: 'LGL: Review lease renewal' }, { type: 'entry/capture', text: 'Do the dishes' }, { type: 'entry/capture', text: 'IEM 12/22' },
    { type: 'leisure/add', title: "Baldur's Gate 3" }, { type: 'leisure/add', title: "Baldur's Gate stream" },
  ] as Action[]) w.run(a)
  w.run({ type: 'desk/claim', name: 'iPhone' })
  w.run({ type: 'desk/select', entryId: w.id('Review lease renewal'), ledgerId: w.s.entries.find((e) => e.title === 'Review lease renewal')!.ledgerId })
  w.s = { ...w.s, settings: { ...w.s.settings, calendar: { ...w.s.settings.calendar, tz: 'UTC' } } }
  return w
}

describe('Siri: a longer request', () => {
  const entry = (w: ReturnType<typeof world>, title: string) => w.s.entries.find((e) => said(w, e) === title)

  it('does what it comes to, says what that was, and takes it back', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 45, notes: 'Mind the glasses' }] } })
    expect(await w.says('the dishes are more like 45 minutes, and mind the glasses')).toBe('Do the dishes: 45 minutes, new notes "Mind the glasses"')
    expect(entry(w, 'Do the dishes')).toMatchObject({ estimateMin: 45, notes: 'Mind the glasses' })
    // To Siri nothing of its hearing is there to set, and the words were meant for it.
    expect(w.prompts[0]).toContain('They said: "the dishes are more like 45 minutes, and mind the glasses"')
    expect(w.prompts[0]).not.toMatch(/how_sure|Do only this part/)
    expect(await w.says('undo')).toBe('Back as it was')
    expect([entry(w, 'Do the dishes')!.estimateMin, entry(w, 'Do the dishes')!.notes ?? '']).toEqual([null, ''])
    w.then = { say: 'Nine coins.' }
    expect(await w.says('how many coins have I got')).toBe('Nine coins.')
  })

  it('asks what it still needs, and takes the next thing said for the answer', async () => {
    const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
    const r = await w.ask('put lunch with Mike on Friday')
    expect([r.says, r.asks, r.options]).toEqual(['What time on Friday?', true, undefined])
    w.then = { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] }
    const done = await w.ask('oh, around noon')
    expect([done.says, done.asks]).toEqual(['On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM', undefined])
    expect(w.rooms).toHaveLength(1)
    expect(w.prompts[1]).toMatch(/Before this they said: "put lunch with Mike on Friday"\nMayorly asked them: "What time on Friday\?"\nThey said now: "oh, around noon"/)
    expect(await w.says('undo')).toBe('Back as it was')
    expect(w.s.calendar.events).toEqual([])
  })

  it('a question nobody answers is over after two minutes, and one that is refused at once', async () => {
    for (const how of ['later', 'no'] as const) {
      const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
      await w.ask('put lunch with Mike on Friday')
      if (how === 'later') w.now += 2 * 60_000
      else expect(await w.says('never mind')).toBe('Nothing done')
      w.then = { say: 'It is quiet.' }
      await w.ask('is anything on at noon')
      expect(w.prompts.at(-1), how).not.toContain('What time on Friday?')
    }
  })

  it('a command in place of an answer is one, and so is another task', async () => {
    const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
    await w.ask('put lunch with Mike on Friday')
    expect(await w.says('pause')).toBe('Paused')
    await w.ask('put lunch with Mike on Friday')
    expect(await w.says({ kind: 'switch', taskId: w.id('Do the dishes'), text: 'Do the dishes' })).toBe('On Do the dishes')
    expect(w.talk.window).toBeNull()
  })

  it('has her ask which of several, and changes the one that is picked instead of going to it', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'edit', id: ["{Baldur's Gate 3}", "{Baldur's Gate stream}"], append_notes: 'Ask Sam' }] } })
    const on = w.desk()
    for (const how of ['tap', 'words'] as const) {
      const r = await w.ask('note on the gate game to ask Sam')
      expect([r.says, r.asks, r.options?.map((x) => x.title)]).toEqual(['Which one?', undefined, ["Baldur's Gate 3", "Baldur's Gate stream"]])
      const title = how === 'tap' ? "Baldur's Gate stream" : "Baldur's Gate 3"
      expect(await w.says(how === 'tap' ? { kind: 'switch', taskId: w.id(title), text: title, picked: true } : 'the first one')).toBe(`${title}: noted "Ask Sam"`)
      expect(w.s.leisure.find((x) => x.title === title)!.notes).toBe('Ask Sam')
    }
    expect(w.desk()).toBe(on)
  })

  it('asks before what cannot be taken back, and does it on a yes', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'empty_trash' }] } })
    w.run({ type: 'entry/delete', id: w.id('IEM 12/22') })
    const r = await w.ask('get rid of everything in the trash')
    expect([r.says, r.asks, w.s.trash.length]).toEqual(['Empty the trash for good, with 1 task in it?', true, 1])
    w.ai = 'none'
    expect([await w.says('no'), await w.says('yes'), w.s.trash.length]).toEqual(['Nothing done', expect.any(String), 1])
    w.ai = 'more'
    await w.ask('get rid of everything in the trash')
    w.ai = 'yes'
    expect([await w.says('out with it'), w.s.trash.length]).toEqual(['The trash is empty: 1 task is gone for good', 0])
  })

  it('a thing to add to something that is there is no line for the list, unless no AI can do it', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'add_chores', titles: ['Sweep the porch'] }] } })
    expect(await w.says('add a chore: sweep the porch')).toBe('New on the chores: Sweep the porch')
    expect(w.s.chores.map((c) => c.title)).toEqual(['Sweep the porch'])
    w.then = null
    expect(await w.says('add an event on Friday at two')).toMatch(/^Added/)
    const off = world()
    expect(await off.says('add a chore: sweep the porch')).toMatch(/^Added/)
  })

  it('"done" and the other commands are commands, with a question of hers still open', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'empty_trash' }] } })
    w.run({ type: 'entry/delete', id: w.id('IEM 12/22') })
    await w.ask('get rid of everything in the trash')
    // Done in Mayorly: with the task on the desk, and no yes.
    expect(await w.says('done')).toMatch(/^Cleared Review lease renewal/)
    expect([w.s.trash.length, entry(w, 'Review lease renewal')!.doneAt !== null, w.talk.window]).toEqual([1, true, null])
    for (const [line, says] of [['pause', 'Paused'], ['resume', 'Go']] as const) {
      await w.ask('get rid of everything in the trash')
      expect(await w.says(line), line).toMatch(says)
      expect([w.s.trash.length, w.talk.window], line).toEqual([1, null])
    }
  })

  it('goes to a task that was named by itself, though she had asked which of them to delete', async () => {
    const then = { do: [{ op: 'delete', id: ['{Do the dishes}', '{IEM 12/22}'] }] }
    const dishes = (w: ReturnType<typeof world>, picked?: boolean): Asked => ({ kind: 'switch', taskId: w.id('Do the dishes'), text: 'Do the dishes', ...(picked === undefined ? {} : { picked }) })
    // An app from before she asked such things does not say which it was, and nothing is deleted for that.
    for (const [how, on] of [[false, true], [true, false], [undefined, true]] as const) {
      const w = world({ ai: 'more', then })
      expect(await w.says('get that kitchen thing off my list')).toBe('Which one?')
      const id = w.id('Do the dishes')
      await w.ask(dishes(w, how))
      expect([w.title(id) !== null, onDeskId(w.s) === id], String(how)).toEqual([on, on])
      expect(w.talk.window).toBeNull()
    }
    // The same in words: "switch to the dishes".
    const w = world({ ai: 'more', then })
    await w.ask('get that kitchen thing off my list')
    expect([await w.says('switch to do the dishes'), w.desk()]).toEqual(['On Do the dishes', 'Do the dishes, running'])
  })

  it('Add Task adds the line whatever an AI would like to know, and one undo takes it back', async () => {
    for (const then of [{ ask: 'What time on Friday?' }, { do: [{ op: 'empty_trash' }] }, { do: [{ op: 'edit', id: ['{Do the dishes}', '{IEM 12/22}'], due: '2026-12-25' }] }]) {
      const w = world({ ai: 'more', then })
      w.run({ type: 'leisure/add', title: 'Chess' })
      w.run({ type: 'entry/capture', text: 'gone' })
      w.run({ type: 'entry/delete', id: w.id('gone') })
      const r = await w.ask({ kind: 'add', text: 'lunch with Mike on Friday' })
      expect([r.says, r.asks, r.options, w.talk.window], JSON.stringify(then)).toEqual(['Added to the tray: lunch with Mike on Friday', undefined, undefined, null])
      expect(w.s.entries.filter((e) => said(w, e) === 'lunch with Mike on Friday')).toHaveLength(1)
      await w.ask('undo')
      expect(entry(w, 'lunch with Mike on Friday')).toBeUndefined()
    }
  })

  it('a line she asks about is in as it was said until that is answered: nobody may', async () => {
    const line = 'lunch with Mike on Friday'
    const asks = async () => {
      const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
      expect(await w.ask(`add ${line}`)).toMatchObject({ says: 'What time on Friday?', asks: true })
      expect(entry(w, line)).toBeDefined()
      return w
    }
    const noon = { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] }
    const lines = (w: ReturnType<typeof world>) => [w.s.entries.filter((e) => said(w, e) === line).length, w.s.calendar.events.length]
    // Answered, it is what was made of it, also after a second question.
    let w = await asks()
    w.then = { ask: 'In the morning?' }
    await w.ask('at eleven')
    expect(lines(w)).toEqual([1, 0])
    w.then = noon
    expect([await w.says('make it noon'), lines(w)]).toEqual(['On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM', [0, 1]])
    await w.ask('undo')
    expect(lines(w)).toEqual([0, 0])
    // Never mind, in any of its wordings, or undo.
    for (const no of ['never mind', 'forget it', 'leave it', 'undo', 'actually never mind']) {
      w = await asks()
      expect([await w.says(no), lines(w), w.talk.window], no).toEqual(['Nothing done', [0, 0], null])
    }
    // Left alone, or something else asked: it stays.
    w = await asks()
    w.now += 10 * 60_000
    w.then = noon
    await w.ask('pause')
    expect(lines(w)).toEqual([1, 0])
    w = await asks()
    w.then = { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 20 }] }
    w.ai = 'none'
    await w.ask({ kind: 'switch', taskId: w.id('Do the dishes'), text: 'Do the dishes', picked: false })
    expect(lines(w)).toEqual([1, 0])
    // Changed itself, it is what they wanted; and a picked answer counts as a spoken one.
    w = await asks()
    w.then = { do: [{ op: 'edit', id: '{lunch with Mike}', title: 'Lunch with Mike', due: '2026-12-25' }] }
    await w.ask('just put it down for that day')
    expect(entry(w, 'Lunch with Mike on Friday')).toBeDefined()
    // Another line with a question of its own leaves the first where it is.
    w = await asks()
    w.then = { ask: 'What time on Saturday?' }
    await w.ask('add dinner with Ana on Saturday')
    w.then = noon
    await w.ask('at noon')
    expect([entry(w, line) !== undefined, entry(w, 'dinner with Ana on Saturday')]).toEqual([true, undefined])
  })

  it('keeps such a line whatever else of the breath, or of the answer, is done', async () => {
    const line = 'lunch with Mike on Friday'
    const lines = (w: ReturnType<typeof world>) => [w.s.entries.filter((e) => /^lunch with Mike/.test(e.title)).length, w.s.calendar.events.length]
    const dishes = { op: 'edit', id: '{Do the dishes}', estimate_min: 20 }
    // Another part was done before she asked.
    let w = world({ ai: 'more', then: { do: [{ op: 'settings', timer: { focus_min: 45 } }], ask: 'What time on Friday?' } })
    expect(await w.says(`add ${line} and make my blocks 45 minutes`)).toBe('Focus: 45 minutes. What time on Friday?')
    expect([w.s.settings.focusMin, lines(w)]).toEqual([45, [1, 0]])
    // Another part of the answer was, and she asks once more.
    const asks = async () => {
      const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
      await w.ask(`add ${line}`)
      return w
    }
    w = await asks()
    w.then = { do: [dishes], ask: 'Noon or midnight?', answers: true }
    expect([await w.says('at twelve, and the dishes are twenty minutes'), lines(w)]).toEqual(['Do the dishes: 20 minutes. Noon or midnight?', [1, 0]])
    w.then = { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }], answers: true }
    await w.ask('noon')
    expect(lines(w)).toEqual([0, 1])
    // Or its own part of it cannot be done.
    w = await asks()
    w.then = { do: [dishes, { op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', end: '2026-12-25T11:00' }], answers: true }
    await w.ask('at noon, and the dishes are twenty minutes')
    expect([entry(w, 'Do the dishes')!.estimateMin, lines(w)]).toEqual([20, [1, 0]])
  })

  it('has it once, said again or whole this time, and two lines as two', async () => {
    const lunch = (w: ReturnType<typeof world>) => w.s.entries.filter((e) => /lunch|dinner/.test(e.title)).map((e) => said(w, e))
    const asks = async () => {
      const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
      await w.ask('add lunch with Sam on Friday')
      return w
    }
    let w = await asks()
    w.then = { ask: 'What time on Friday?', answers: false }
    await w.ask('add lunch with Sam on Friday')
    expect(lunch(w)).toEqual(['lunch with Sam on Friday'])
    w.then = { do: [{ op: 'add_event', title: 'Lunch with Sam', start: '2026-12-25T12:00', minutes: 60 }], answers: true }
    await w.ask('at noon')
    expect([lunch(w), w.s.calendar.events.length]).toEqual([[], 1])
    w = await asks()
    w.then = {}
    await w.ask('add lunch with Sam on Friday at noon')
    expect(lunch(w)).toEqual(['lunch with Sam on Friday at noon'])
    w = world({ ai: 'add lunch with Sam on Friday\nadd dinner with Ann on Saturday', then: { ask: 'What time are they?' } })
    expect([await w.says('add lunch with Sam on Friday and add dinner with Ann on Saturday'), lunch(w)]).toEqual(['What time are they?', ['lunch with Sam on Friday', 'dinner with Ann on Saturday']])
    await w.ask('never mind')
    expect(lunch(w)).toEqual([])
  })

  it('says once nobody answered that the line is in, and takes that back with an undo, not what was done before', async () => {
    const added = (w: ReturnType<typeof world>) => w.s.entries.some((e) => /lunch/.test(e.title))
    const asks = async (then: object | null = { ask: 'What time on Friday?' }) => {
      const w = world({ ai: 'more', then })
      await w.ask({ kind: 'switch', taskId: w.id('Do the dishes'), text: 'Do the dishes' })
      await w.ask('add lunch with Mike on Friday')
      return w
    }
    // Its time went by.
    let w = await asks()
    w.now += 3 * 60_000
    expect([await w.says('undo'), added(w), w.desk()]).toEqual(['Took back: lunch with Mike on Friday', false, 'Do the dishes, running'])
    // No AI could make anything of the answers.
    w = await asks()
    w.then = null
    await w.ask('at noon')
    expect(await w.says('at noon I said')).toMatch(/^Added: lunch with Mike on Friday\. /)
    expect([await w.says('undo'), added(w), w.desk()]).toEqual(['Took back: lunch with Mike on Friday', false, 'Do the dishes, running'])
  })

  it('waits when she is asked to, and takes a length that sounds like it for the answer', async () => {
    for (const words of ['hang on', 'hold on', 'wait', 'one second', 'just a moment']) {
      const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
      await w.ask('add lunch with Mike on Friday')
      const n = w.prompts.length
      expect(await w.ask(words), words).toMatchObject({ says: 'What time on Friday?', asks: true })
      expect([w.prompts.length, entry(w, 'lunch with Mike on Friday') !== undefined], words).toEqual([n, true])
      w.then = { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }], answers: true }
      await w.ask('at noon')
      expect(w.s.calendar.events, words).toHaveLength(1)
    }
    const w = world({ ai: 'more', then: { ask: 'How many minutes should the rest be?' } })
    await w.ask('make my short rests shorter')
    w.then = { do: [{ op: 'settings', timer: { short_rest_min: 1 } }], answers: true }
    await w.ask('one minute')
    expect(w.s.settings.shortRestMin).toBe(1)
    // At a yes or no it is no answer either, and nothing goes out.
    const x = world({ ai: 'more', then: { do: [{ op: 'feedback', text: 'The eye is too small.' }] } })
    await x.ask('tell your makers the eye is too small')
    expect([(await x.ask('hang on')).asks, x.letters]).toEqual([true, []])
    await x.ask('yes')
    expect(x.letters).toHaveLength(1)
    // With nothing asked it is nothing.
    expect(await x.says('hang on')).toBe('Nothing done')
  })

  it('knows at "never mind" and at an undo what the breath had done before she asked', async () => {
    const asks = async (then: object = { ask: 'What time on Friday?' }) => {
      const w = world({ ai: 'pause\nmore put lunch on the calendar on Friday', then })
      await w.ask('pause it and put lunch on the calendar on Friday')
      w.ai = 'none'
      return w
    }
    for (const then of [undefined, { do: [{ op: 'edit', id: ['{Do the dishes}', '{IEM 12/22}'], due: '2026-12-25' }] }]) {
      let w = await asks(then)
      expect([await w.says('never mind'), w.desk()]).toEqual(['The rest is left out', 'Review lease renewal, paused'])
      w = await asks(then)
      expect([await w.says('undo'), w.desk()]).toEqual(['Going again', 'Review lease renewal, running'])
    }
    // Answered, and all of it taken back at once.
    const w = await asks()
    w.then = { do: [{ op: 'add_event', title: 'Lunch', start: '2026-12-25T12:00', minutes: 60 }], answers: true }
    await w.ask('at noon')
    await w.ask('undo')
    expect([w.s.calendar.events.length, w.desk()]).toEqual([0, 'Review lease renewal, running'])
  })

  it('takes back nothing older at a question, and no line that waits for an answer is left', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'edit', id: ['{Do the dishes}', '{IEM 12/22}'], due: '2026-12-25' }] } })
    await w.ask({ kind: 'switch', taskId: w.id("Baldur's Gate 3"), text: "Baldur's Gate 3" })
    await w.ask('that one is due on Friday')
    expect([await w.says('undo'), w.desk()]).toEqual(['Nothing done', "Baldur's Gate 3, running"])
    await w.ask('add that thing with Sam on Friday')
    expect(entry(w, 'that thing with Sam on Friday')).toBeDefined()
    await w.ask('undo')
    expect([entry(w, 'that thing with Sam on Friday'), w.desk()]).toEqual([undefined, "Baldur's Gate 3, running"])
  })

  it('knows what she only answered, for what is said of that', async () => {
    const w = world({ ai: 'more', then: { say: 'Lunch with Mike is on Friday at noon.' } })
    await w.ask('when is lunch with Mike')
    w.then = {}
    await w.ask('move it to one')
    expect(w.prompts.at(-1)).toMatch(/Before this they said: "when is lunch with Mike"\nMayorly answered: "Lunch with Mike is on Friday at noon\."\nThey said now: "move it to one"/)
    expect(w.rooms.at(-1)!.answered).toMatchObject({ says: 'Lunch with Mike is on Friday at noon.' })
  })

  it('writes down a longer request so that an app from before it says that there is nothing to take back', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 45 }] } })
    await w.ask('the dishes are more like 45 minutes')
    // It took any list for all there is to take back, an empty one too.
    expect(w.talk.last).toMatchObject({ undo: null, changed: expect.any(Object) })
    expect([await w.says('undo'), entry(w, 'Do the dishes')!.estimateMin === 45]).toEqual(['Back as it was', false])
  })

  it('takes "no" for an answer to what she asked back, and says what was done before a question', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 20 }], ask: 'Should it repeat?' } })
    expect(await w.ask('the dishes are twenty minutes, and I do them a lot')).toMatchObject({ says: 'Do the dishes: 20 minutes. Should it repeat?', asks: true })
    w.then = { say: 'Then it stays as it is.', answers: true }
    expect(await w.says('no')).toBe('Then it stays as it is.')
    expect(w.prompts.at(-1)).toContain('They said now: "no"')
    // The same from an AI that does not say what it is, and from one that has nothing to say.
    for (const [then, says] of [[{ say: 'Then it stays as it is.' }, 'Then it stays as it is.'], [{ answers: true }, 'The rest is left out']] as const) {
      w.then = { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 25 }], ask: 'Should it repeat?' }
      await w.ask('the dishes are twenty five minutes, and I do them a lot')
      w.then = then
      expect([await w.says('no'), w.talk.window]).toEqual([says, null])
    }
    // Part of it is done by then, and "never mind" takes nothing of that back.
    w.then = { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 30 }], ask: 'Should it repeat?' }
    await w.ask('the dishes are thirty minutes, and I do them a lot')
    expect([await w.says('never mind'), entry(w, 'Do the dishes')!.estimateMin]).toEqual(['The rest is left out', 30])
  })

  it('asks again after what was no answer, and does another request beside it without losing the first', async () => {
    const w = world({ ai: 'more', then: { ask: 'What time on Friday?' } })
    await w.ask('add lunch with Mike on Friday')
    const line = said(w, w.s.entries.at(-1)!)
    w.then = { say: 'You have 3 coins.', answers: false }
    expect(await w.ask('how many coins do I have')).toMatchObject({ says: 'You have 3 coins. What time on Friday?', asks: true })
    w.then = { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 20 }], answers: false }
    expect(await w.ask('the dishes are twenty minutes')).toMatchObject({ says: 'Do the dishes: 20 minutes. What time on Friday?', asks: true })
    expect(entry(w, line)).toBeDefined()
    // Undo is of what was done last, and not of the line she has a question about.
    expect(await w.ask('undo')).toMatchObject({ says: 'Back as it was. What time on Friday?', asks: true })
    expect([entry(w, line) !== undefined, entry(w, 'Do the dishes')!.estimateMin === 20]).toEqual([true, false])
    w.then = { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }], answers: true }
    expect(await w.says('at noon')).toMatch(/^On the calendar: Lunch with Mike/)
    expect([entry(w, line), w.talk.window]).toEqual([undefined, null])
  })

  it('takes back both halves of what she had asked about with one undo, and says so once', async () => {
    const both = async () => {
      const w = world({ ai: 'more', then: { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 20 }], ask: 'What time on Friday?' } })
      await w.ask('the dishes are twenty minutes, and put lunch with Mike on Friday')
      w.then = { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }], answers: true }
      await w.ask('at noon')
      return w
    }
    const w = await both()
    expect([await w.says('undo'), entry(w, 'Do the dishes')!.estimateMin === 20, w.s.calendar.events.some((e) => e.title === 'Lunch with Mike')]).toEqual(['Back as it was', false, false])
    // One half was moved by hand since: the other goes back all the same, and that one is named.
    const x = await both()
    x.run({ type: 'calendar/event-update', id: x.s.calendar.events.find((e) => e.title === 'Lunch with Mike')!.id, patch: { title: 'Lunch with Mike and Ana' } })
    expect([await x.says('undo'), entry(x, 'Do the dishes')!.estimateMin === 20]).toEqual(['Back, but for Lunch with Mike (changed since)', false])
  })

  it('refuses in plain words, whatever was asked', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'empty_trash' }] } })
    w.run({ type: 'entry/delete', id: w.id('IEM 12/22') })
    for (const no of ['no', 'nope', 'no thanks', 'not now', 'never mind', "don't"]) {
      w.ai = 'more'
      await w.ask('get rid of everything in the trash')
      w.ai = 'no'
      expect([await w.says(no), w.s.trash.length], no).toEqual(['Nothing done', 1])
    }
  })

  it('a line with a day has it, asked for in one sentence or in two, and is a line where no AI answers', async () => {
    const w = world({ ai: 'none', then: { do: [{ op: 'add', title: 'Buy stamps', due: '2026-12-24' }] } })
    expect(await w.says('add buy stamps tomorrow')).toMatch(/^New in .*: Buy stamps, due Thu$/)
    // It is known to be one: nothing has to be read to tell.
    expect(w.rooms).toEqual([])
    await w.says('undo')
    expect(entry(w, 'Buy stamps')).toBeUndefined()
    expect(await w.says({ kind: 'add', text: 'buy stamps tomorrow' })).toMatch(/^New in .*: Buy stamps, due Thu$/)
    expect(w.prompts[1]).toContain('They said: "add buy stamps tomorrow"')
    w.then = null
    expect(await w.says('remind me on Sunday to call my mom')).toBe('Added to the tray: call my mom, rings Sun, Dec 27, 9 AM')
    expect(await w.says({ kind: 'add', text: 'water the plants every Friday' })).toBe('Added to the tray: water the plants every Friday')
    w.then = {}
    expect(await w.says('add a card for Dana by Tuesday')).toBe('Added to the tray: a card for Dana by tomorrow')
  })

  it('does the rest of the breath as well, and only its part as the longer one', async () => {
    const w = world({ ai: 'go {Do the dishes}\nmore the lease is due on Friday', then: { do: [{ op: 'edit', id: '{Review lease renewal}', due: '2026-12-25' }] } })
    expect(await w.says('I am on to the dishes, and the lease is due on Friday')).toBe('On Do the dishes. Review lease renewal: due Fri')
    expect(w.prompts[0]).toContain('Do only this part: "the lease is due on Friday"')
    await w.says('undo')
    expect([w.desk(), entry(w, 'Review lease renewal')!.due]).toEqual(['Review lease renewal, running', null])
  })

  it('reads a word to its makers back, sends it on a yes, and says when it did not go', async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'feedback', text: 'The eye is too small on my phone.' }] } })
    const r = await w.ask('tell your makers the eye is too small on my phone')
    expect([r.says, r.asks, w.letters]).toEqual(['Send this to Mayorly\'s makers: "The eye is too small on my phone."?', true, []])
    expect([await w.says('yes'), w.letters]).toEqual(['Sent. Thank you', ['The eye is too small on my phone.']])
    w.refuses = 'the server answered 500'
    await w.ask('tell your makers the eye is too small on my phone')
    expect(await w.says('yes')).toBe('Not sent: the server answered 500')
  })

  it("changes this iPhone's settings here, the account's for all, and asks the computer for its own", async () => {
    const w = world({ ai: 'more', then: { do: [{ op: 'settings', timer: { focus_min: 45 }, phone: { eye_breaks: true }, computer: { gaming_mode: true, tips: { on: false } } }] } })
    w.run({ type: 'desk/claim', name: 'MacBook' }, 'mac-1')
    w.run({ type: 'desk/pause' }, 'mac-1')
    expect(await w.says('45 minute blocks, eye breaks on here, and gaming mode and no tips on my computer'))
      .toBe('Focus: 45 minutes. Gaming mode on your computer: on. Tips on your computer: off. Eye breaks on this iPhone: on')
    expect([w.s.settings.focusMin, w.s.settings.eyes.on, w.s.settings.gaming, w.s.settings.tips.on]).toEqual([45, true, false, true])
    expect(w.s.deviceOrders.map((o) => [o.device, o.patch])).toEqual([['mac-1', { gaming: true, tips: { on: false } }]])
    expect(w.prompts[0]).toMatch(/^phone: sound true, eye_breaks false /m)
    expect(w.prompts[0]).toMatch(/^computer \(of the computer they work at: how they are now is not known here\): sound \(true or false\), gaming_mode \(true or false; /m)
    await w.says('undo')
    expect([w.s.settings.focusMin, w.s.settings.eyes.on]).toEqual([25, false])
  })
})

describe('Siri: in your own words', () => {
  it('has an AI read what is no command, told that it was said to Mayorly, and does it', async () => {
    const w = world({ ai: 'go {Do the dishes}' })
    expect(await w.says("alright, kitchen duty it is")).toBe('On Do the dishes')
    expect(w.rooms[0]).toMatchObject({ words: 'alright, kitchen duty it is', told: true, asking: null })
    expect(w.desk()).toBe('Do the dishes, running')
    expect(await w.says('undo')).toBe('Back on Review lease renewal')
  })

  it('asks nobody about a command, nor a name it finds itself', async () => {
    const w = world({ ai: 'none' })
    for (const line of ['pause', 'back to work', 'the dishes', 'switch to the lease', "what's on", 'add buy milk', 'five more minutes', 'never mind']) await w.says(line)
    expect(w.rooms).toEqual([])
  })

  it('asks about a name nothing matches, and says so when it is none of them', async () => {
    const w = world({ ai: "go {Baldur's Gate 3}" })
    expect(await w.says('switch to the game with the mind flayers')).toMatch(/^On Baldur's Gate 3/)
    w.ai = 'none'
    expect(await w.says('switch to the violin')).toBe('No task like "the violin"')
    expect(w.rooms).toHaveLength(2)
  })

  it('does what the AI is not sure of: it was said to Mayorly on purpose, and there is an undo', async () => {
    const w = world({ ai: 'done {Do the dishes} ?' })
    expect(await w.says('the kitchen is spotless')).toBe('Cleared Do the dishes')
    expect(w.s.entries.find((e) => e.title === 'Do the dishes')!.doneAt).not.toBeNull()
    expect(w.desk()).toBe('Review lease renewal, running')
    w.ai = 'undo'
    expect(await w.says('oh no it is not, put that one back')).toBe('Reopened Do the dishes')
    expect(w.s.entries.find((e) => e.title === 'Do the dishes')!.doneAt).toBeNull()
  })

  it('does two things in the order said, asks which of several, and adds what is only named', async () => {
    const w = world({ ai: 'done\ngo {Do the dishes}' })
    expect(await w.says('lease is through, kitchen next')).toBe('Cleared Review lease renewal. On Do the dishes')
    expect(w.s.entries.find((e) => e.title === 'Review lease renewal')!.doneAt).not.toBeNull()
    w.ai = "go {Baldur's Gate 3} {Baldur's Gate stream}"
    const r = await w.ask('something with that gate')
    expect([r.says, r.options?.map((x) => x.title).sort()]).toEqual(['Which one?', ["Baldur's Gate 3", "Baldur's Gate stream"]])
    w.ai = 'add buy milk'
    expect(await w.says('buy milk')).toBe('Added to the tray: buy milk')
  })

  it('starts nothing that is not on the list, and says how to add it', async () => {
    const w = world({ ai: 'new baking bread' })
    const had = w.s.entries.length
    expect(await w.says('put me on baking bread')).toBe('No task like baking bread. To add it, say "add" and the task')
    expect([w.s.entries.length, w.desk()]).toEqual([had, 'Review lease renewal, running'])
  })

  it('says all that was done in one breath, and one undo takes all of it back', async () => {
    const w = world({ ai: 'done\nnew the taxes' })
    const open = () => w.s.entries.filter((e) => !e.doneAt).map((e) => e.title)
    const before = open()
    // What was done is said, though the other half of it is on no list.
    expect(await w.says("this one's finished, put me on the taxes")).toMatch(/^Cleared Review lease renewal\. No task like the taxes\. To add it, say "add" and the task$/)
    expect(await w.says('undo')).toBe('Reopened Review lease renewal')
    expect([open(), w.desk()]).toEqual([before, 'Review lease renewal, running'])
    w.ai = 'done\ngo {Do the dishes}\nadd call the bank'
    expect(await w.says("that one's finished, kitchen duty now, and I still have to call the bank")).toBe('Cleared Review lease renewal. On Do the dishes. Added to the tray: call the bank')
    expect(open()).toContain('call the bank')
    expect(await w.says('undo')).toMatch(/^Took back: call the bank\. Back.*\. Reopened Review lease renewal$/)
    expect([open(), w.desk()]).toEqual([before, 'Review lease renewal, running'])
    // One thing at a time is taken back one at a time.
    await w.says('the dishes')
    await w.says('pause')
    expect([await w.says('undo'), await w.says('undo'), w.desk()]).toEqual(['Going again', 'Nothing to undo', 'Do the dishes, running'])
  })

  it('leaves to the AI what only sounds done, and where to go next', async () => {
    const w = world({ ai: 'none' })
    w.run({ type: 'entry/capture', text: 'laundry' })
    const asked = async (text: string) => {
      const [n, desk] = [w.rooms.length, w.desk()]
      const says = await w.says(text)
      expect([w.rooms.length, w.desk()], `${text}: ${says}`).toEqual([n + 1, desk])
    }
    for (const line of [
      // To be finished yet, or done with only for now.
      'let me finish', 'let me finish this', 'I need to finish this', 'I have to finish the lease', "let's finish this", 'time to finish the lease', 'can I finish this', "I'm getting the lease done", "I'm done with this for now", "I'm done for today",
      // Two things.
      "I'm done, switch to the dishes", 'done, on to the dishes', "finished, let's do the dishes", 'done and switch to the dishes', 'pause, I need to do the dishes', 'stop, I have to do the dishes', 'add buy milk and switch to the dishes', 'put the timer on hold and put milk on the shopping list', 'the dishes and then the lease', 'first the dishes then a break',
      // Not the dishes, and asked.
      "I'm skipping the dishes today", "I'm avoiding the dishes", 'hating the dishes', 'bring the lease', 'do I have to do the dishes', 'do I need to do the dishes', "I'm skipping the laundry",
      // A while for oneself.
      'I need a minute', 'give me five minutes',
    ]) await asked(line)
    // Where it makes nothing of it, a line to add is one all the same, but the timer is no milk.
    expect(w.s.entries.slice(-2).map((e) => e.title)).toEqual(['laundry', 'buy milk and switch to the dishes'])
    // By the book as before: at it, and an order.
    const v = world({ ai: 'none' })
    expect(await v.says('finishing the dishes')).toBe('On Do the dishes')
    expect(await v.says('finish this')).toMatch(/^Cleared Do the dishes/)
    expect(v.rooms).toEqual([])
  })

  it('pauses what they are done with for today, and never clears it', async () => {
    for (const line of ["I'm done with the lease for today", 'done with the lease for now', "I'm finished with the lease for tonight"]) {
      const w = world({ ai: 'none' })
      expect(await w.says(line), line).toBe('Paused')
      expect([w.desk(), w.rooms]).toEqual(['Review lease renewal, paused', []])
      expect(await w.says("I'm done with the dishes for today")).toBe('Do the dishes is not on the desk')
      expect(w.s.entries.every((e) => !e.doneAt)).toBe(true)
    }
  })

  it('goes to the first of two that come one after the other, and leaves the second for later', async () => {
    for (const [line, ai, says, desk] of [
      ['switch to the dishes and then IEM', 'go {Do the dishes}\ngo {IEM 12/22}', 'On Do the dishes', 'Do the dishes, running'],
      ['the dishes and after that a break', 'go {Do the dishes}\nrest', 'On Do the dishes', 'Do the dishes, running'],
      // Put right in the same breath, it is the last that counts.
      ['the dishes, no wait, IEM', 'go {Do the dishes}\ngo {IEM 12/22}', 'On Do the dishes. On IEM 12/22', 'IEM 12/22, running'],
      // To clear this one, or to add a line, is no place to go.
      ['this is finished, then the dishes', 'done\ngo {Do the dishes}', 'Cleared Review lease renewal. On Do the dishes', 'Do the dishes, running'],
      ['add buy eggs and then go to the dishes', 'add buy eggs\ngo {Do the dishes}', 'Added to the tray: buy eggs. On Do the dishes', 'Do the dishes, running'],
    ]) {
      const w = world({ ai })
      expect(await w.says(line), line).toBe(says)
      expect(w.desk(), line).toBe(desk)
    }
  })

  it('takes a list off the line an AI made of it', async () => {
    const w = world({ ai: 'pause\nadd milk on the shopping list' })
    expect(await w.says('put the timer on hold and put milk on the shopping list')).toBe('Paused. Added to the tray: buy milk')
    w.ai = 'add call the bank to my to-do list'
    expect(await w.says('oh and I still owe the bank a call, on my list please')).toBe('Added to the tray: call the bank')
  })

  it('clears a task that was named and is not on the desk, but pauses none', async () => {
    const w = world({ ai: 'done {Do the dishes}' })
    expect(await w.says('I finished the dishes')).toBe('Cleared Do the dishes')
    expect(w.desk()).toBe('Review lease renewal, running')
    expect(await w.says('pause IEM 12/22')).toBe('IEM 12/22 is not on the desk')
    // Without an answer it says what stands in the way.
    w.ai = null
    expect(await w.says('done with IEM 12/22')).toBe('IEM 12/22 is not on the desk')
  })

  it('ends a rest with "I\'m back", by the book and by the AI', async () => {
    for (const [ai, line] of [['none', "I'm back"], ['none', 'resume'], ['none', "let's go"], ['resume', "okay I'm sitting down again"]]) {
      const w = world({ ai })
      expect(await w.says('take a break')).toBe('A rest, 5 minutes')
      expect(await w.says(line), line).toBe('On Review lease renewal')
      expect(w.desk()).toBe('Review lease renewal, running')
      // And undo is the rest again, with what is left of it.
      w.now += 115_000
      expect(await w.says('undo')).toMatch(/^Back to the rest, [45] minutes$/)
    }
  })

  it('says what it can do when the AI makes nothing of it, or does not answer', async () => {
    for (const ai of ['none', null]) {
      const w = world({ ai })
      expect(await w.says('is it going to rain tonight')).toMatch(/^Not sure what to do/)
      expect(await w.says('buy milk')).toBe('No task like that. To add it, say "add" and the task')
      expect(w.desk()).toBe('Review lease renewal, running')
    }
  })
})

describe('Siri: a command', () => {
  it('switches to a task she knows by name, and back', async () => {
    const w = world()
    expect(await w.says({ kind: 'switch', taskId: w.id('Do the dishes'), text: 'Do the dishes' })).toBe('On Do the dishes')
    expect(w.desk()).toBe('Do the dishes, running')
    expect(await w.says('undo')).toBe('Back on Review lease renewal')
    expect(w.desk()).toBe('Review lease renewal, running')
    expect(await w.says('undo')).toBe('Nothing to undo')
  })

  it('says why nothing happened: the task is gone, it is on the desk already, there is no coin for the couch', async () => {
    const w = world({ coins: 0 })
    expect(await w.says({ kind: 'switch', taskId: 'gone', text: 'Old task' })).toBe('No task like "Old task"')
    expect(await w.says({ kind: 'switch', taskId: w.id('Review lease renewal'), text: 'Review lease renewal' })).toBe('Already on Review lease renewal')
    expect(await w.says({ kind: 'switch', taskId: w.id("Baldur's Gate 3"), text: "Baldur's Gate 3" })).toMatch(/^No coins/)
    expect(w.desk()).toBe('Review lease renewal, running')
  })

  it.each([
    ['Switch to the dishes.', 'On Do the dishes'],
    ['Can you switch to the dishes?', 'On Do the dishes'],
    ['Hey, could you please pause it', 'Paused'],
    ['Pause.', 'Paused'],
    ['the dishes', 'On Do the dishes'],
    ['Do the dishes', 'On Do the dishes'],
    ["Baldur's Gate three", "On Baldur's Gate 3"],
    ['IEM twelve twenty two', 'On IEM 12/22'],
    ["What's on?", 'Review lease renewal, 25 minutes left'],
    ['How much time is left', 'Review lease renewal, 25 minutes left'],
    ['add buy milk', 'Added to the tray: buy milk'],
    // Said in a room this is about the pan. Said to Siri it is a line.
    ['add salt', 'Added to the tray: salt'],
    ['remind me to water the plants', 'Added to the tray: water the plants'],
    ['skip the rest', 'No rest to skip'],
    ['resume', 'Already going'],
    ['go to sleep', 'That is for a computer that listens'],
    ['wake up', 'That is for a computer that listens'],
    ['what is the weather like in Dallas tomorrow', 'Not sure what to do with that. Try "switch to" and a task, "pause", or "what\'s on".'],
    ['', 'Not sure what to do with that. Try "switch to" and a task, "pause", or "what\'s on".'],
    ['switch to', 'Not sure what to do with that. Try "switch to" and a task, "pause", or "what\'s on".'],
    ['switch to paint the garage', 'No task like "paint the garage"'],
    // Said to Mayorly on purpose, these are commands too.
    ...['Stop.', 'stop the timer', "Let's pause", 'I want to pause', 'Ask Mayorly to pause', 'Hey Siri, pause', 'can we pause', 'Pause the lease renewal', 'stop working on the lease'].map((x) => [x, 'Paused']),
    ['Pause for five minutes', 'Paused. Say resume to go on'],
    ...['Take a break', 'Break time, please', 'Can I take five?', 'I need a break', 'a quick breather'].map((x) => [x, 'A rest, 5 minutes']),
    // A question, and nothing to write down.
    ...["Remind me where I'm at", "remind me what I'm supposed to be doing"].map((x) => [x, 'Not sure what to do with that. Try "switch to" and a task, "pause", or "what\'s on".']),
    ...['Start', 'keep going', 'Get back to work'].map((x) => [x, 'Already going']),
    ...['Where am I?', 'When is my break', 'Is it running', 'how long do I have'].map((x) => [x, 'Review lease renewal, 25 minutes left']),
    ...['next', 'skip it'].map((x) => [x, 'No rest to skip']),
    ...['No', 'Never mind', 'switch to never mind', 'Hold on', 'wait', 'just a second'].map((x) => [x, 'Nothing done']),
    // A name, however one comes to it.
    ...['The dishes I guess', "I'm doing the dishes", 'I need to do the dishes', 'move to the dishes', 'Start the timer for the dishes', 'the dishes for now'].map((x) => [x, 'On Do the dishes']),
    ['Boulders gate three', "On Baldur's Gate 3"],
    ['BG3', "On Baldur's Gate 3"],
  ])('"%s": %s', async (line, says) => {
    expect(await world().says(line)).toBe(says)
  })

  it('starts no task that a sentence only speaks of', async () => {
    const not = async (line: string, says: string | RegExp) => {
      const w = world()
      w.run({ type: 'leisure/add', title: 'League of Legends' })
      w.run({ type: 'entry/capture', text: 'Email the landlord' })
      w.run({ type: 'entry/capture', text: 'Write the quarterly business review deck for the paid search team, covering spend, the new landing pages, the budget and the questions Dana raised' })
      expect(await w.says(line), line).toMatch(says)
      expect(w.desk(), line).toBe('Review lease renewal, running')
    }
    for (const line of ["Pause Baldur's Gate 3", "I finished Baldur's Gate 3", "Done with Baldur's Gate 3", "Clear Baldur's Gate 3", "Baldur's Gate 3 is done", "Mark Baldur's Gate 3 as done"]) await not(line, /^Baldur's Gate 3 is not on the desk$/)
    for (const line of ["Delete Baldur's Gate 3", "Not Baldur's Gate 3", 'I read chapter 5', 'I emailed the landlord', 'Log off', 'End session', 'Is anybody there', 'Meeting', 'Sure', "Don't switch to the dishes", 'Cancel IEM 12/22', 'Set a timer for ten minutes']) await not(line, /^Not sure what to do/)
    for (const line of ['Buy milk', 'Call the bank']) await not(line, /^No task like that\. To add it, say "add"/)
    for (const line of ['tea', 'the car', 'undo'].map((x) => `switch to ${x}`)) await not(line, /^No task like "/)
  })

  it('takes a title for a title, whatever else its words could be', async () => {
    for (const title of ['Capture the flag', 'Go', 'Break', 'Write down the recipe', 'Start again']) {
      const w = world()
      w.run({ type: 'leisure/add', title })
      expect(await w.says(title.toLowerCase()), title).toBe(`On ${title}`)
    }
  })

  it('says what the clock runs on with, once a task is off the desk', async () => {
    const w = world()
    w.run({ type: 'entry/capture', text: 'LGL: Read the contract' })
    expect(await w.says("I'm done")).toBe('Cleared Review lease renewal. Now on Read the contract')
    expect(await w.says('undo')).toBe('Reopened Review lease renewal')
    expect(w.desk()).toBe('Review lease renewal, running')
    for (const line of ['Finished with the lease', 'The lease is done', 'mark it as done', 'Done with it', 'clear my task']) {
      const v = world()
      expect(await v.says(line), line).toBe('Cleared Review lease renewal. Now on Legal')
      expect(v.desk()).toBe('null, running')
    }
    const paused = world()
    paused.run({ type: 'desk/pause' })
    expect(await paused.says('done')).toBe('Cleared Review lease renewal')
    // The way back, by every name it has.
    for (const line of ['go back', 'Back', 'change task', 'the last task', 'switch to back']) {
      const v = world()
      await v.ask('the dishes')
      expect(await v.says(line), line).toBe('On Review lease renewal')
    }
  })

  it('reads out only how a title as long as a paragraph begins', async () => {
    const w = world()
    w.run({ type: 'entry/capture', text: 'Write the quarterly business review deck for the paid search team, covering spend and the new landing pages' })
    expect(await w.says('switch to the quarterly review')).toBe('On Write the quarterly business review deck for the paid')
  })

  it('takes time for the clock for no task, and says that a block keeps its length', async () => {
    const w = world()
    const n = w.s.entries.length
    for (const text of ['add 5 minutes', 'add an hour', 'add half an hour', 'add five more minutes', 'add another 10 minutes', 'add ten minutes to the timer', 'add 5 minutes to my rest', 'add some more time', 'new task 30 minutes']) expect(await w.says(text), text).toBe('Nothing was added. A block keeps its length')
    for (const text of ['5 minutes', 'an hour and a half', '10 minutes to the timer']) expect(await w.says({ kind: 'add', text }), text).toBe('Nothing was added. A block keeps its length')
    for (const text of ['five more minutes', 'give me 5 more minutes', 'can I have ten more minutes', 'extend the timer', 'extend it by ten minutes']) expect(await w.says(text), text).toBe('A block keeps its length')
    for (const text of ['remind me in 5 minutes', 'set a reminder for 5 minutes']) expect(await w.says(text), text).toMatch(/^Nothing was added. Say/)
    expect([w.s.entries.length, w.desk()]).toEqual([n, 'Review lease renewal, running'])
    // Time as part of a task is one.
    for (const [text, title] of [['add an hour of reading', 'an hour of reading'], ['add 30 minutes of guitar', 'guitar'], ['add meeting minutes', 'meeting minutes'], ['add call mom in 10 minutes', 'call mom'], ['add time sheet', 'time sheet']]) {
      await w.says(text)
      expect(w.s.entries.at(-1)!.title, text).toBe(title)
    }
  })

  it('asks about a name that may well be another task\'s, and goes there on a yes', async () => {
    const w = world()
    w.run({ type: 'entry/capture', text: '1:1 with Mike' })
    const r = await w.ask('switch to 1:1 with Dana')
    expect([r.says, r.options?.map((c) => c.title), w.desk()]).toEqual(['Did you mean 1:1 with Mike?', ['1:1 with Mike'], 'Review lease renewal, running'])
    // iOS takes the yes, and hands the task over as any other she knows.
    expect(await w.says({ kind: 'switch', taskId: r.options![0].id, text: '1:1 with Mike' })).toBe('On 1:1 with Mike')
  })

  it('leaves the desk where a hand put it while the clerk was looking, and says what is on', async () => {
    let found: (i: number | null) => void = () => {}
    const w = world({ clerk: () => new Promise((yes) => (found = yes)) })
    const asked = w.says('switch to washing up')
    w.tap({ type: 'desk/select', entryId: w.id('IEM 12/22') })
    found(0)
    expect(await asked).toBe('IEM 12/22, 25 minutes left')
    expect(w.desk()).toBe('IEM 12/22, running')
    const paused = w.says('switch to washing up')
    w.tap({ type: 'desk/pause' })
    found(0)
    expect(await paused).toMatch(/^IEM 12\/22, paused/)
    expect(w.desk()).toBe('IEM 12/22, paused')
  })

  it('asks which when several fit, and takes the one that was meant', async () => {
    const w = world()
    const r = await w.ask("Baldur's Gate")
    expect([r.says, r.options?.map((c) => c.title).sort()]).toEqual(['Which one?', ["Baldur's Gate 3", "Baldur's Gate stream"]])
    expect(w.desk()).toBe('Review lease renewal, running')
    const { id, title } = r.options!.find((c) => c.title.endsWith('stream'))!
    expect(await w.says({ kind: 'switch', taskId: id, text: title })).toBe("On Baldur's Gate stream")
  })

  it('asks the clerk for a name nothing matches, where there is one', async () => {
    const w = world({ clerk: async (_, options) => options.findIndex((c) => c.title === 'Do the dishes') })
    expect(await w.says('switch to washing up')).toBe('On Do the dishes')
  })

  it('adds a line as it stands, and takes it back', async () => {
    const w = world()
    expect(await w.says({ kind: 'add', text: ' LGL: call the landlord ' })).toBe('Added to Legal: call the landlord')
    expect(await w.says('undo')).toBe('Took back: LGL: call the landlord')
    expect(w.s.entries.some((e) => e.title === 'call the landlord')).toBe(false)
  })

  it('adds the thing to do, not what is said around it, and nothing where there is none', async () => {
    const w = world()
    const added = async (c: Asked) => { const r = await w.says(c); return r.replace(/^Added to the tray: /, '') }
    for (const [said, line] of [['Add buy milk please', 'buy milk'], ['new task to write the essay', 'write the essay'], ['Could you add call the bank to the list please', 'call the bank'], ["Don't forget to buy eggs", 'buy eggs'], ['add salt in Mayorly', 'salt'], ['Add 30 minutes of reading', 'reading']]) expect(await added(said), said).toBe(line)
    // "What should I add?"
    for (const [said, line] of [['Add buy bread to groceries', 'buy bread'], ['Add tests to the parser', 'Add tests to the parser'], ['call mom, thanks', 'call mom'], ['send Dana thanks', 'send Dana thanks'], ['write a thank you please', 'write a thank you']]) expect(await added({ kind: 'add', text: said }), said).toBe(line)
    const n = w.s.entries.length
    for (const said of ['Add a task', 'New task in Mayorly', 'add it', 'add something', 'Add', 'remind me']) expect(await w.says(said), said).toBe('Nothing was added. Say "add" and the task')
    for (const text of ['  ', 'legal:', '?', 'never mind', 'nothing']) expect(await w.says({ kind: 'add', text }), text).toBe('Nothing was added. Say "add" and the task')
    expect(w.s.entries).toHaveLength(n)
    expect(await w.says('remind me in 10 minutes to check the oven')).toBe('Added to the tray: check the oven, rings 3:11 PM')
  })

  it('takes the desk from the computer that runs it, as a tap on the phone does', async () => {
    const w = world()
    w.run({ type: 'desk/claim', name: 'Mac' }, 'mac')
    const mac = w.s
    const held = () => reduce(emptyState(), { type: 'sync/replace', state: mac }, w.ctx()).state
    w.now += 10 * 60_000
    w.s = held()
    expect(w.s.desk.heldAt).not.toBeNull()
    expect(await w.says('pause')).toBe('Paused')
    expect([w.desk(), w.s.desk.device?.id]).toEqual(['Review lease renewal, paused', 'phone-1'])
    w.s = held()
    expect(await w.says("what's on")).toBe('Review lease renewal, 15 minutes left')
    expect(w.s.desk.heldAt).not.toBeNull()
  })
})

describe('Siri: what is kept between two commands', () => {
  it('takes nothing back that an earlier version wrote down in another way', () => {
    const last = { at: T0, says: 'Focus: 45 min', undo: [], did: 'Focus: 45 min' }
    const kept = (more: object) => talkOf({ ...VOICE_START, last: { ...last, ...more } }).last
    expect(kept({})).toMatchObject(last)
    expect(kept({ settings: { was: { focusMin: 25 }, is: { focusMin: 45 } } })).not.toBeNull()
    expect(kept({ settings: { focusMin: 25 } })).toBeNull()
    expect(kept({ changed: { things: [] } })).not.toBeNull()
    expect(kept({ changed: {} })).toBeNull()
    expect(kept({ first: { ...last, settings: { focusMin: 25 } } })).toBeNull()
  })

  it('starts over from what another version kept, or nothing', () => {
    for (const raw of [undefined, null, 'x', {}, { last: null }, { last: { at: 'x' } }, { last: { at: 1, says: 'x', undo: 'x' } }, { last: { at: 1, says: 'x', undo: [], desk: {} } }]) expect(talkOf(raw)).toEqual(VOICE_START)
  })

  it('keeps no question open: Siri asks her own', async () => {
    const w = world()
    await w.ask("Baldur's Gate")
    expect(w.talk).toEqual(VOICE_START)
    expect(await w.says('the second one')).not.toMatch(/^On/)
  })
})

describe('Siri: where a line went', () => {
  it('is said by what would take it back', () => {
    const w = world()
    w.run({ type: 'leisure/add', title: 'Hades' })
    const entry = (title: string) => whereIs(w.s, [{ type: 'entry/delete', id: w.id(title) }])
    expect([entry('Review lease renewal'), entry('Do the dishes'), whereIs(w.s, [{ type: 'leisure/delete', id: w.id('Hades') }]), whereIs(w.s, [{ type: 'calendar/event-delete', id: 'x' }]), whereIs(w.s, [])])
      .toEqual(['Legal', 'the tray', 'the couch', 'the calendar', null])
  })
})

describe('a button on the lock screen', () => {
  it('clears what it stood beside, and nothing that is on the desk since', async () => {
    const w = world()
    await w.ask({ kind: 'switch', taskId: w.id('Do the dishes'), text: 'Do the dishes' })
    const other = w.id("Baldur's Gate 3")
    expect((await w.ask({ text: 'done', of: other })).says).toBe('That one is over')
    expect(w.desk()).toBe('Do the dishes, running')
    await w.ask({ text: 'done', of: w.id('Do the dishes') })
    expect(w.s.entries.find((e) => e.title === 'Do the dishes')?.doneAt).not.toBeNull()
  })
})

describe('Siri: the tasks she knows by name', () => {
  it('has the ones worked on last first, each with its place and what else it is called', () => {
    const w = world()
    const tasks = siriTasks(w.s)
    const of = (title: string) => tasks.find((t) => t.title === title)
    expect(tasks[0]).toMatchObject({ title: 'Review lease renewal', place: 'Legal', also: ['lease renewal'] })
    expect(of('IEM 12/22')).toMatchObject({ place: 'Tray', also: ['IEM twelve twenty two'] })
    expect(of("Baldur's Gate 3")).toMatchObject({ place: 'Couch', also: ["Baldur's Gate three"] })
    expect(of('Do the dishes')).toMatchObject({ also: ['the dishes'] })
    expect(of("Baldur's Gate stream")).not.toHaveProperty('also')
  })

  it('is given one of two tasks with one title, no paragraph as another name, and a meeting as it is said', () => {
    const w = world()
    for (const text of ['Laundry', 'laundry', 'IEM: 1:1 with Sam', 'Write the quarterly business review deck for the paid search team, covering spend and the new landing pages 12/8']) w.run({ type: 'entry/capture', text })
    const tasks = siriTasks(w.s)
    expect(tasks.filter((t) => /laundry/i.test(t.title))).toHaveLength(1)
    expect(tasks.find((t) => t.title.includes('1:1'))?.also?.[0]).toContain('one on one with Sam')
    expect(tasks.find((t) => t.title.startsWith('Write the quarterly'))).not.toHaveProperty('also')
  })

  it('leaves out a name two tasks could mean', () => {
    const w = world()
    for (const text of ['Write the report', 'Send the report', 'Buy milk', 'Milk', 'Read 1:1 notes', 'Do it', 'Get up', '写报告', 'Finish writing chapter 3']) w.run({ type: 'entry/capture', text })
    const also = Object.fromEntries(siriTasks(w.s).map((t) => [t.title, t.also]))
    expect(also['Write the report']).toBeUndefined()
    expect(also['Send the report']).toBeUndefined()
    expect(also['Buy milk']).toBeUndefined()
    expect(also['Do it']).toBeUndefined()
    expect(also['Get up']).toBeUndefined()
    expect(also['写报告']).toBeUndefined()
    expect(also['Finish writing chapter 3']).toEqual(['Finish writing chapter three', 'writing chapter three'])
  })

  it('stays within the phrases Apple allows an app', () => {
    const w = world()
    for (let i = 0; i < 300; i++) w.run({ type: 'entry/capture', text: `Do task ${i}` })
    const tasks = siriTasks(w.s)
    expect(tasks).toHaveLength(SIRI_TASKS)
    const native = (name: string) => readFileSync(new URL(`../../mobile/ios/App/App/${name}`, import.meta.url), 'utf8')
    const phrases = native('SiriIntents.swift').split('phrases: [').slice(1).map((x) => x.slice(0, x.indexOf('],')).match(/".+"/g)!)
    expect(phrases.length).toBeGreaterThan(5)
    expect(phrases.length).toBeLessThanOrEqual(10)
    const all = phrases.flat()
    expect(all.filter((x) => !x.includes('\\(.applicationName)'))).toEqual([])
    const names = 1 + native('Info.plist').split('<key>INAlternativeAppName</key>').length - 1
    expect(names).toBe(4)
    // As iOS counts them: each once for every name, and one that names a task once for every task.
    const ofTasks = all.filter((x) => x.includes('$task')).length
    expect(ofTasks).toBeGreaterThan(0)
    expect((all.length - ofTasks + ofTasks * SIRI_TASKS) * names).toBeLessThanOrEqual(1000)
  })
})
