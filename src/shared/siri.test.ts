import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptyState, onDeskId, reduce, sampleState, type Action, type Ctx, type MayorlyState } from '../core/index'
import { actOnPhone } from './away'
import { stepsOf, type Room } from './meaning'
import { askSiri, SIRI_TASKS, siriTasks, talkOf, type SiriAnswer, type SiriCommand, whereIs } from './siri'
import { VOICE_START, type Choice } from './voice'

const T0 = Date.UTC(2026, 11, 21, 15, 0)
type Asked = Omit<Partial<SiriCommand>, 'id'> | string

/** An iPhone with the lease on its desk, the dishes in the tray and two Baldur's Gates on the couch. */
function world(o: { coins?: number; clerk?: (words: string, options: Choice[]) => Promise<number | null>; ai?: string | null } = {}) {
  let n = 0
  const w = {
    /** What an AI answers, a task by its title in braces, or null for no answer; and what it was asked. */
    ai: o.ai,
    rooms: [] as Room[],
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
  return w
}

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
    for (const [text, title] of [['add an hour of reading', 'an hour of reading'], ['add 30 minutes of guitar', 'guitar'], ['add meeting minutes', 'meeting minutes'], ['add call mom in 10 minutes', 'call mom in 10 minutes'], ['add time sheet', 'time sheet']]) {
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
    expect(await w.says('remind me in 10 minutes to check the oven')).toBe('Added to the tray: check the oven in 10 minutes. It will not ring')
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
