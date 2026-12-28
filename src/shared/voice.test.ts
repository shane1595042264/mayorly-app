import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { blockView, reduce, sampleState, type Action, type MayorlyState, type VoiceTrigger } from '../core/index'
import { stepsOf, type Room, type Step } from './meaning'
import { asSaid, digitsOf } from './numbers'
import { expected, hear, isCommand, makeVoice, pauseAfter, picked, plainly, sayable, shaped, taskAsked, taskNamed, tidy, titled, VOICE_START, WINDOW_MS, type Asked, type Said, type VoiceOptions, type VoiceReply, type VoiceState } from './voice'
import { showing } from './voiceboard'

const T0 = Date.UTC(2026, 11, 21, 15, 0)
const EAGER: VoiceOptions = { askBeforeClear: false }

/** Legal's lease on the desk and running, the dishes in the tray, two Baldur's Gates on the couch. */
function world() {
  let n = 0
  let s = sampleState(T0, () => `id${++n}`)
  // Coins for the couch.
  s.tokens = [{ id: 'gift', at: T0, amount: 9, reason: 'harvest', tomatoes: 9, sittingId: 'old' }]
  const run = (a: Action, now = T0) => {
    s = reduce(s, a, { now, newId: () => `id${++n}`, random: () => 0.5, device: 'here' }).state
  }
  run({ type: 'entry/capture', text: 'LGL: Review lease renewal' })
  run({ type: 'entry/capture', text: 'Do the dishes' })
  run({ type: 'entry/capture', text: 'DNC: Footwork drills' })
  run({ type: 'leisure/add', title: "Baldur's Gate 3" })
  run({ type: 'leisure/add', title: "Baldur's Gate stream" })
  const entry = (title: string) => s.entries.find((e) => e.title === title)!
  const couch = (title: string) => s.leisure.find((l) => l.title === title)!
  run({ type: 'desk/select', entryId: entry('Review lease renewal').id, ledgerId: entry('Review lease renewal').ledgerId })
  return { get s() { return s }, set s(to) { s = to }, run, entry, couch }
}

/** Says each line in turn from a fresh conversation, the replies in order. */
function say(s: MayorlyState, lines: string[], opts = EAGER, at = T0): { v: VoiceState; replies: VoiceReply[] } {
  let v = VOICE_START
  const replies: VoiceReply[] = []
  for (const line of lines) {
    const r = hear(v, line, s, at, opts)
    v = r.v
    replies.push(r.reply)
  }
  return { v, replies }
}
const one = (s: MayorlyState, line: string, opts = EAGER) => say(s, [line], opts).replies[0]

describe('voice: the words', () => {
  it('takes filler and the app\'s name, however it is heard, off both ends', () => {
    expect(tidy('Um, okay, switch to the dishes please.')).toBe('switch to the dishes')
    expect(tidy('Hey Mayorly, pause.')).toBe('pause')
    expect(tidy('merely pause')).toBe('pause')
    expect(tidy('pause in Mayorly')).toBe('pause')
    expect(tidy('Okay.')).toBe('okay')
  })

  it('reads number words as digits', () => {
    expect(digitsOf('baldurs gate three')).toBe('baldurs gate 3')
    expect(digitsOf('part twenty')).toBe('part 20')
  })
})

// The founder, 2026-12-24, into the choices being read out (MAYOR-94). Half of what is said into Mayorly's own voice may
// be lost under it, and its own words get in front.
describe('voice: an answer said into its voice', () => {
  const w = world()
  const open = say(w.s, ["switch to Baldur's Gate"]).v
  const into = (text: string, plain = text, sure = 0.5) => hear(open, { text, plain, sure, strain: text === plain ? 0 : 0.5, ms: 700, into: true }, w.s, T0 + 1_000, { ...EAGER, reads: () => 1 }).reply
  const first = { kind: 'act', says: "On Baldur's Gate 3" }
  const second = { kind: 'act', says: "On Baldur's Gate stream" }

  it.each(['first one', 'yes, first one', 'hey, first one', 'hey, first one, dude', 'yo first one bro', 'stop, first one', 'I said the first one', 'first one is fine', 'first one yes', 'the first one I guess', 'number one', 'okay number one'])('"%s" is the first, in the quiet after it as well', (words) => {
    expect(into(words)).toMatchObject(first)
    expect(hear(open, words, w.s, T0 + 1_000, EAGER).reply).toMatchObject(first)
  })

  it('its own words in front of it, or what it made of the first word, are no part of it; what turns it round is', () => {
    for (const words of ['Add the second one', 'One, the second one', 'Kong Yes, the second one.', 'the the second one', 'One number two']) expect(into(words, words, 0.2), words).toMatchObject(second)
    for (const words of ['not the second one', 'delete the second one', 'anything but the second one', 'he said that he took the second one']) expect(into(words, words, 0.2).kind, words).toBe('none')
    // Said in the quiet, words nobody knows in front of it are somebody's.
    expect(hear(open, 'Add the second one', w.s, T0 + 1_000, EAGER).reply).not.toMatchObject(second)
  })

  it('a word alone counts when it was heard well, but never "one", which the second one ends with too', () => {
    expect(into('two', 'two', 0.35)).toMatchObject(second)
    expect(into('two', 'two', 0.25).kind).toBe('none')
    expect(into('one', 'one', 0.9).kind).toBe('none')
    // In the quiet it is as good as any, and so it is as soon as nothing is over it, when words a recognizer makes of "hey" may still stand in front.
    const after = (text: string) => hear(open, { text, plain: text, sure: 0.25, strain: 0, ms: 700, into: 'after' }, w.s, T0 + 1_000, EAGER).reply
    expect(hear(open, 'one', w.s, T0 + 1_000, EAGER).reply).toMatchObject(first)
    expect(after('one')).toMatchObject(first)
    expect(after('Add the second one.')).toMatchObject(second)
  })

  it('and so does any other clear way to say which, without its "one"', () => {
    for (const words of ['second', 'the second', 'the last', 'option two', "I'll take two", "it's two", 'um, the second', 'yes, the second']) expect(into(words, words, 0.6), words).toMatchObject(second)
    // "First of all" begins like it: heard half, it is none.
    for (const words of ['second', 'the last', 'no, first']) expect(into(words, words, 0.4).kind, words).toBe('none')
    for (const words of ['yes, one', "it's one", 'the one', 'to', 'too', 'for']) expect(into(words, words, 0.9).kind, words).toBe('none')
  })

  it('a bare "no" is what is left of "yes, the first one" or "two" as often as not: it takes both hearings, and among several choices it is asked again', () => {
    const never = { says: 'Never mind' }
    for (const [text, plain] of [['Yes.', 'No.'], ['No.', 'Yes.'], ['No.', 'No.'], ['No.', 'So.']]) expect(into(text, plain).kind, `${text} ${plain}`).toBe('none')
    for (const words of ['Never mind.', 'None of them.', 'Cancel that.']) expect(into(words), words).toMatchObject(never)
    // Right behind it, by both of them, or in the quiet it is one.
    const after = (text: string, plain: string, said: 'after' | undefined) => hear(open, { text, plain, sure: 0.3, strain: 0.1, ms: 300, ...(said && { into: said }) }, w.s, T0 + 1_000, EAGER).reply
    expect(after('No.', 'So', 'after').kind).toBe('none')
    expect(after('No.', 'No.', 'after')).toMatchObject(never)
    expect(after('No.', 'No.', undefined)).toMatchObject(never)
    // To a question that takes one it is an answer, also said into it.
    const other = world()
    other.run({ type: 'entry/capture', text: '1:1 with Mike' })
    const one = say(other.s, ['switch to 1:1 with Dana'])
    expect(one.replies[0]).toMatchObject({ kind: 'choose', says: 'Did you mean 1:1 with Mike?' })
    expect(hear(one.v, { text: 'No.', plain: 'No.', sure: 0.7, strain: 0, ms: 300, into: true }, other.s, T0 + 1_000, EAGER).reply).toMatchObject(never)
  })

  it('a question, a refusal or something about somebody that ends in "the last one" is none', () => {
    for (const words of ['who ate the last one', 'what was the second one', 'wait, what was the second one', "what's number two", 'she took the last one', "I didn't mean the first one", "that isn't the first one", "don't take the last one", 'undo the last one', 'repeat the first one', 'you had the last one', 'where is the second one', 'we got the first one', 'is that the last one', 'did you see the first one']) {
      for (const sure of [0.35, 0.9]) expect(into(words, words, sure).kind, words).not.toBe('act')
    }
    // What asks for one of them is an answer.
    for (const words of ['get the second one', 'can we do the second one', 'how about the second one', 'what about the second one', 'you know, the second one', 'could you take the second one']) expect(into(words, words, 0.35), words).toMatchObject(second)
  })

  it('the end of another name is no number: "five" may be what is left of "IEM twelve five"', () => {
    const d = world()
    for (const day of [8, 7, 6, 5, 4]) d.run({ type: 'entry/capture', text: `legal: IEM 12/${day}` })
    const list = say(d.s, ['switch to IEM']).v
    const says = (words: string, more = {}) => hear(list, { text: words, plain: words, sure: 0.8, strain: 0, ms: 700, ...more }, d.s, T0 + 1_000, EAGER).reply
    for (const words of ['five', "that's five", 'four', 'yes, four']) expect(says(words, { into: true }).kind, words).toBe('none')
    for (const [words, on] of [['number five', 'IEM 12/4'], ['option four', 'IEM 12/5'], ['the fifth one', 'IEM 12/4'], ['two', 'IEM 12/7'], ['twelve five', 'IEM 12/5']] as const) expect(says(words, { into: true }), words).toMatchObject({ kind: 'act', says: `On ${on}` })
    // In the quiet nothing of it is lost, and they are numbered on the screen.
    expect(says('five')).toMatchObject({ kind: 'act', says: 'On IEM 12/4' })
  })

  it('a name nothing matches, barely heard, is read by an AI and not left to the clerk; a command the plain hearing made out is that one', () => {
    for (const sure of [0.2, 0.4, 0.8]) expect(into('switch to the plumbing', undefined, sure).kind).toBe('ask')
    expect(into('switch to the dishes', 'switch to footwork drills', 0.6)).toMatchObject({ kind: 'act', says: 'On Footwork drills' })
  })

  it('half of something is no answer, and no AI is asked what the rest was', () => {
    for (const [words, plain, sure] of [['and one', 'and one', 0.57], ['to one', 'to land', 0.25], ['Number two One.', 'one.', 0.2], ['no', 'oh', 0.29], ['first one', 'one', 0.29], ['first one', 'last one', 0.4], ['Number two.', 'Next one.', 0.19], ['Yes Number one.', '', 0.14], ['Dana', '', 0.33], ["Hey, what's on you", 'who is one Jew', 0.41]] as const) expect(into(words, plain, sure).kind, words).toBe('none')
    // Enough of it is read as ever.
    expect(into('could you take me to the streaming one', undefined, 0.8).kind).toBe('ask')
  })

  it('knows the short answers by themselves, each by what it is; a yes and a no are none', () => {
    expect(['first one', 'number one', 'one', 'Two.', 'the last one', 'stop', 'shut up', 'never mind', 'none of them'].map(plainly)).toEqual(['0', '0', '0', '1', 'last', 'hush', 'hush', 'never mind', 'never mind'])
    for (const words of ['yes', 'no', 'nothing', 'switch to the dishes', 'what', '']) expect(plainly(words), words).toBeNull()
  })
})

// With a list on the screen, people go on talking (the review of MAYOR-94).
describe('voice: said beside a list in the quiet', () => {
  const w = world()
  for (const side of ['left', 'right']) w.run({ type: 'entry/capture', text: `legal: Paint the ${side} wall` })
  const open = say(w.s, ["switch to Baldur's Gate"]).v
  const quiet = (v: VoiceState, text: string) => hear(v, text, w.s, T0 + 1_000, { ...EAGER, reads: () => 1 }).reply

  it.each(['for sure', 'yeah, for sure', "that's for sure", "that's cool too", "it's okay too", 'look for one', 'to one', 'for one', 'no no, for sure'])('"%s" is no number', (words) => {
    expect(quiet(open, words).kind).toBe('ask')
  })

  it('and what sounds like a number is one with little around it', () => {
    for (const words of ['to', 'too', 'number to', 'go with to', 'the to']) expect(quiet(open, words), words).toMatchObject({ kind: 'act', says: "On Baldur's Gate stream" })
    for (const words of ['won', 'one', 'yes, one', 'sure, one', 'one, dude', 'one is fine']) expect(quiet(open, words), words).toMatchObject({ kind: 'act', says: "On Baldur's Gate 3" })
    // Which of the two?
    expect(quiet(open, "that's the one").kind).toBe('ask')
  })

  it('"read chapter one" is that chapter, though most names that end with one do not mean a number', () => {
    const d = world()
    for (const n of [3, 2, 1]) d.run({ type: 'entry/capture', text: `legal: Read chapter ${n}` })
    d.run({ type: 'entry/capture', text: 'legal: 1:1 with Dana' })
    d.run({ type: 'entry/capture', text: 'legal: Call Dana' })
    d.run({ type: 'entry/capture', text: 'legal: Lunch with Dana' })
    const list = say(d.s, ['switch to read chapter']).v
    expect(list.window).toMatchObject({ kind: 'choose' })
    for (const words of ['read chapter one', 'chapter one', 'yes, chapter one', 'switch to chapter one']) expect(hear(list, words, d.s, T0 + 1_000, EAGER).reply, words).toMatchObject({ kind: 'act', says: 'On Read chapter 1' })
    for (const day of [22, 21, 20]) d.run({ type: 'entry/capture', text: `legal: IEM 12/${day}` })
    const days = say(d.s, ['switch to IEM']).v
    for (const [words, on] of [['twelve twenty one', '12/21'], ['IEM twelve twenty one', '12/21'], ['the twelve twenty one', '12/21'], ['twelve twenty', '12/20'], ['the twelve twenty one one', '12/21']] as const) expect(hear(days, words, d.s, T0 + 1_000, EAGER).reply, words).toMatchObject({ kind: 'act', says: `On IEM ${on}` })
    const dana = say(d.s, ['switch to Dana']).v
    expect(dana.window).toMatchObject({ kind: 'choose' })
    for (const words of ['the Dana one', 'Dana one']) expect(hear(dana, words, d.s, T0 + 1_000, { ...EAGER, reads: () => 1 }).reply.kind, words).not.toBe('act')
    const m = world()
    for (const n of [3, 2, 1]) m.run({ type: 'entry/capture', text: `legal: Mock exam ${n}` })
    const mocks = say(m.s, ['switch to mock exam']).v
    expect(hear(mocks, 'the mock exam one', m.s, T0 + 1_000, { ...EAGER, reads: () => 1 }).reply.kind).not.toBe('act')
    expect(hear(mocks, 'mock exam one', m.s, T0 + 1_000, EAGER).reply).toMatchObject({ kind: 'act', says: 'On Mock exam 1' })
  })

  it('"the right one" is the right wall: of a name nothing is taken off that a name may begin with', () => {
    const walls = say(w.s, ['switch to paint the']).v
    expect(walls.window).toMatchObject({ kind: 'choose' })
    expect(quiet(walls, 'the right one')).toMatchObject({ kind: 'act', says: 'On Paint the right wall' })
    for (const words of ['yes, the left one', 'I meant the left one', 'hey, the left one']) expect(quiet(walls, words), words).toMatchObject({ kind: 'act', says: 'On Paint the left wall' })
  })
})

describe('voice: what must do nothing', () => {
  const w = world()
  it.each([
    "I'll switch to the dishes later",
    'okay, pause the video for a sec',
    'we should pause and think',
    'that game was done',
    'can you play the next song',
    'go to the store',
    'open the window',
    'switch it up a bit, you know',
    'hold on',
    'change to channel five',
    'start the car',
    'switch on the lights',
    'jump to conclusions',
    'yes',
    'the second one',
    // Said to a teammate, over a pan, to a friend: none of it to Mayorly.
    'go', 'hold', 'play', 'clear', "I'm done", 'well done', 'oh, well done', 'take that back', 'continue', 'go on',
    'add some salt', 'add the milk', 'add two eggs', 'add it to the list', 'add that', 'new task force', 'capture the flag',
    'switch the lights off', 'player one', 'to do that you need a key',
    // Asked of somebody, or said to a child.
    'can you clear this', 'can you pause it', 'could you switch', 'so done', 'done thanks', 'clear it for me', 'go to sleep now', "let's switch", 'can you add salt',
    // Names nobody has.
    'switch to it', 'switch to that', 'switch to me', 'switch to something else', 'switch to low heat', 'swap to mid', 'can you switch to decaf',
    'last task', 'no break', 'back to work',
    // In the pan, in a page, in a call.
    'add salt', 'add garlic and onions', 'add water', 'add water to the pot', 'add both sides', 'add Sarah to the group chat', 'add comments', 'add John as a reviewer',
    'to do well in this class you have to study', 'to do nothing', 'new tasks every day', 'new task everyone', 'remind me to never do that again', 'remind me to tell you something', 'Add garlic. Then stir it.',
  ])('"%s"', (line) => {
    expect(one(w.s, line)).toEqual({ kind: 'none' })
  })

  it('a command that is said to people too, with one word of a title: "open the door" is not Fix the front door', () => {
    const v = world()
    for (const title of ['Fix the front door', 'Wash the car', 'Work on the Q4 deck', 'Call the dentist', 'Clean the windows', 'Laundry', 'Take out the trash']) v.run({ type: 'entry/capture', text: `LGL: ${title}` })
    v.run({ type: 'leisure/add', title: 'League of Legends' })
    for (const line of ['open the door', 'start the car', 'go to work', 'go to the dentist', 'open the window please', 'switch it on', 'switch cars', 'switch the laundry', 'swap the laundry', 'start League'])
      expect(one(v.s, line), line).toEqual({ kind: 'none' })
    for (const [line, says] of [['open the front door', 'On Fix the front door'], ['start the laundry', 'On Laundry'], ['switch to the door', 'On Fix the front door'], ['switch to laundry', 'On Laundry'], ['play League', 'On League of Legends'], ['start working on the deck', 'On Work on the Q4 deck'], ['switch the windows', 'On Clean the windows'], ['can you switch to the car', 'On Wash the car']] as const)
      expect(one(v.s, line), line).toMatchObject({ kind: 'act', says })
  })
})

describe('voice: the commands', () => {
  it('"switch" is Alt+Q: back to the task before, and says where', () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    const r = one(w.s, 'Switch.')
    expect(r).toMatchObject({ kind: 'act', actions: [{ type: 'desk/switch' }], says: 'On Review lease renewal', why: { cause: 'voice', via: 'Said "Switch."' } })
  })

  it('"switch to" a name settles it when one title is the name, numbers spoken or written', () => {
    const w = world()
    const bg3 = w.couch("Baldur's Gate 3").id
    for (const line of ["Switch to Baldur's Gate three", 'switch to baldurs gate 3', "Play Baldur's Gate 3"]) {
      expect(one(w.s, line)).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: bg3 }], says: "On Baldur's Gate 3" })
    }
    expect(one(w.s, 'switch to dishes')).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', entryId: w.entry('Do the dishes').id }] })
  })

  it('says so when the desk is already on it', () => {
    const w = world()
    expect(one(w.s, 'switch to review lease renewal')).toEqual({ kind: 'say', says: 'Already on Review lease renewal' })
  })

  it('pauses, resumes, and says when there is nothing to do', () => {
    const w = world()
    expect(one(w.s, 'Hey Mayorly, pause.')).toMatchObject({ kind: 'act', actions: [{ type: 'desk/pause' }], says: 'Paused' })
    expect(one(w.s, 'resume')).toEqual({ kind: 'say', says: 'Already going' })
    w.run({ type: 'desk/pause' })
    expect(one(w.s, 'pause the timer')).toEqual({ kind: 'say', says: 'Already paused' })
    expect(one(w.s, 'keep going')).toMatchObject({ kind: 'act', actions: [{ type: 'desk/resume' }] })
    expect(one(w.s, 'skip the rest')).toEqual({ kind: 'say', says: 'No rest to skip' })
  })

  it('"done" clears at once, and undo reopens it', () => {
    const w = world()
    const id = w.entry('Review lease renewal').id
    const { replies } = say(w.s, ['done', 'undo', 'undo'])
    expect(replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'entry/complete', id }], says: 'Cleared Review lease renewal' })
    expect(replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'entry/reopen', id }], says: 'Reopened Review lease renewal' })
    expect(replies[2]).toEqual({ kind: 'say', says: 'Nothing to undo' })
  })

  it('"done" in a rest that asks for a chore is the chore, never asked about, and undo takes it back', () => {
    const w = world()
    w.run({ type: 'chore/add', title: 'Take out the trash' })
    w.run({ type: 'desk/skip' })
    const id = w.s.chores[0].id
    for (const opts of [EAGER, { askBeforeClear: true }]) {
      const { replies } = say(w.s, ['done', 'undo'], opts)
      expect(replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'chore/done', id }], says: 'Done: Take out the trash' })
      expect(replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'chore/done', id, done: false }], says: 'Take out the trash is not done' })
    }
    w.run({ type: 'chore/add', title: 'Dishes' })
    w.run({ type: 'settings/update', patch: { chores: { ...w.s.settings.chores, pick: 'choose' } } })
    w.run({ type: 'desk/skipRest' })
    w.run({ type: 'desk/skip' })
    expect(one(w.s, 'done')).toEqual({ kind: 'say', says: 'Pick a chore first' })
  })

  it('"done" asks first when the setting says so, and takes yes or no', () => {
    const w = world()
    const ask = { askBeforeClear: true }
    const yes = say(w.s, ['done', 'yeah'], ask).replies
    expect(yes[0]).toEqual({ kind: 'confirm', says: 'Clear Review lease renewal?' })
    expect(yes[1]).toMatchObject({ kind: 'act', actions: [{ type: 'entry/complete' }] })
    const no = say(w.s, ['done', 'never mind', 'yes'], ask).replies
    expect(no.slice(1)).toEqual([{ kind: 'say', says: 'Never mind', own: true }, { kind: 'none' }])
  })

  it('says what is on, and how long is left', () => {
    const w = world()
    expect(one(w.s, "What's on?")).toEqual({ kind: 'say', says: 'Review lease renewal, 25 min left' })
  })

  it('hands a line after "add" to the capture box as it was said', () => {
    const w = world()
    expect(one(w.s, 'Add buy eggs.')).toEqual({ kind: 'capture', line: 'buy eggs', says: 'Added: buy eggs' })
    expect(one(w.s, 'Hey Mayorly, remind me to call Mom at 5.')).toMatchObject({ kind: 'capture', line: 'remind me to call Mom at 5' })
  })

  it('adds what is named a task, put on a list or given a time, however it begins', () => {
    const w = world()
    for (const [line, added] of [
      ['Add milk to my list.', 'milk'], ['add a task to call the bank', 'call the bank'], ['Add a meeting with Bob tomorrow at 3', 'a meeting with Bob tomorrow at 3'],
      ['new task clean the garage', 'clean the garage'], ['Add by milk.', 'buy milk'], ['Remind me to call the dentist to morrow.', 'remind me to call the dentist tomorrow'],
    ]) expect(one(w.s, line), line).toMatchObject({ kind: 'capture', line: added })
  })

  it('takes what is put on a list of things to buy as something to buy, and a reminder with its time where it was said', () => {
    const w = world()
    for (const [line, added] of [
      ['Add milk to my shopping list.', 'buy milk'], ['add buy milk to the grocery list', 'buy milk'], ['put eggs on the shopping list', 'buy eggs'], ['add two eggs to my list', 'two eggs'],
      ['Remind me tomorrow to buy milk.', 'remind me to buy milk tomorrow'], ['Set a reminder to call Dr. Lee', 'call Dr. Lee'], ['Add buy milk. Tomorrow at 3.', 'buy milk tomorrow at 3'], ['add dentist appointment', 'dentist appointment'],
      ['add water the plants', 'water the plants'], ['Can you remind me to call Mom?', 'call Mom'],
    ]) expect(one(w.s, line), line).toMatchObject({ kind: 'capture', line: added })
    // A thing with nothing to do about it only where it is to be eager.
    expect(one(w.s, 'add math homework')).toMatchObject({ kind: 'capture' })
    expect(one(w.s, 'add math homework', { ...EAGER, sure: 'steady' })).toEqual({ kind: 'none' })
  })

  it('takes a command in more than one wording', () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    for (const line of ['go back to the last task', 'switch to the previous task', 'switch to the other one', 'switch again', 'Switch. Switch.', 'can you switch tasks']) expect(one(w.s, line), line).toMatchObject({ actions: [{ type: 'desk/switch' }] })
    for (const line of ['pause my timer', 'pause this task', 'stop my timer', 'can you pause the timer', 'Mayorly, can you pause it']) expect(one(w.s, line), line).toMatchObject({ says: 'Paused' })
    for (const line of ['mark this task as done', 'clear my task', 'task complete', 'check this task off', 'okay, done']) expect(one(w.s, line), line).toMatchObject({ says: 'Cleared Do the dishes' })
    for (const line of ['what is on', "what's on right now", 'what am I working on', 'how much time do I have left', 'how long is left']) expect(one(w.s, line), line).toEqual({ kind: 'say', says: 'Do the dishes, 25 min left' })
    for (const line of ["now switch to Baldur's Gate three", "let's switch to Baldur's Gate three", "Switch to Baldur's Gate three instead.", 'switch me to baldurs gate 3', "switch to um Baldur's Gate three", 'switch to BG three', "no wait, switch to playing Baldur's Gate three"])
      expect(one(w.s, line), line).toMatchObject({ says: "On Baldur's Gate 3" })
    expect(one(w.s, 'skip my break')).toEqual({ kind: 'say', says: 'No rest to skip' })
    w.run({ type: 'desk/pause' })
    for (const line of ['unpause the timer', 'start my timer', 'continue the timer', 'back to work', 'start again']) expect(one(w.s, line), line).toMatchObject({ says: 'Going again' })
  })

  it('takes a number as it is said: a date, a time, letters and a year', () => {
    const w = world()
    for (const title of ['IEM 12/22', 'IEM 12/8', 'Read chapter 20', 'Read chapter 21', '1:1 with Dana', '2026 taxes', '401k rollover', 'MAYOR-82', 'Q4 planning', 'CS 101 homework']) w.run({ type: 'entry/capture', text: `LGL: ${title}` })
    for (const [name, title] of [
      ['IEM twelve twenty two', 'IEM 12/22'], ['IEM twelve eight', 'IEM 12/8'], ['I E M December eighth', 'IEM 12/8'], ['chapter twenty one', 'Read chapter 21'], ['chapter twenty-one', 'Read chapter 21'], ['chapter twenty', 'Read chapter 20'],
      ['one on one with Dana', '1:1 with Dana'], ['one on one', '1:1 with Dana'], ['twenty twenty six taxes', '2026 taxes'], ['four oh one K', '401k rollover'], ['mayor eighty two', 'MAYOR-82'], ['Q four', 'Q4 planning'], ['CS one oh one', 'CS 101 homework'],
    ]) expect(one(w.s, `switch to ${name}`), name).toMatchObject({ kind: 'act', says: `On ${title}` })
    // One that is not there goes to no other.
    for (const name of ['chapter twenty two', 'IEM twelve nine', 'mayor eighty three']) expect(one(w.s, `switch to ${name}`), name).toMatchObject({ kind: 'clerk' })
  })

  it('takes what a recognizer writes for a command it half heard', () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    for (const line of ['Switched back.', 'Switched bag.', 'Switchback.']) expect(one(w.s, line), line).toMatchObject({ kind: 'act', actions: [{ type: 'desk/switch' }] })
    for (const line of ["Clear, it's.", 'clear it is']) expect(one(w.s, line), line).toMatchObject({ kind: 'act', says: 'Cleared Do the dishes' })
    for (const line of ["Switched or Baldur's Gate three", 'switch a footwork drills', 'Switch boulders gate three.']) expect(one(w.s, line), line).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select' }] })
    expect(one(w.s, "Player Baldur's Gate three.")).toMatchObject({ kind: 'act', says: "On Baldur's Gate 3" })
  })

  it('finds a name said as letters, however those were written down', () => {
    const w = world()
    for (const title of ['AIM warmup', 'Read the ICC rules']) w.run({ type: 'entry/capture', text: `LGL: ${title}` })
    const aim = w.s.entries.find((e) => e.title === 'AIM warmup')!.id
    for (const heard of ['AIM', 'A I M', 'A.I.M.', "I'm", 'I M', 'IM', 'A M', 'a.m.']) expect([heard, one(w.s, `switch to ${heard}`)]).toMatchObject([heard, { kind: 'act', says: 'On AIM warmup' }])
    expect(w.s.entries.some((e) => e.id === aim)).toBe(true)
    // Words are no letters.
    for (const heard of ['him', 'them', 'it', 'my mom']) expect([heard, one(w.s, `switch to ${heard}`).kind]).not.toEqual([heard, 'act'])
  })

  it('finds a name by its sound when no title is written so, and offers those that sound as much alike', () => {
    const w = world()
    expect(one(w.s, 'Switch to boulders gate three.')).toMatchObject({ kind: 'act', says: "On Baldur's Gate 3" })
    expect(one(w.s, 'Switch to boulders gate.')).toMatchObject({ kind: 'choose' })
    expect(one(w.s, 'Switch to the lighthouse.')).toMatchObject({ kind: 'clerk' })
  })

  it('sleeps until "wake up", acting on nothing meanwhile', () => {
    const w = world()
    const { replies, v } = say(w.s, ['go to sleep', 'pause', 'switch', 'wake up', 'pause'])
    expect(replies.map((r) => r.kind)).toEqual(['say', 'none', 'none', 'say', 'act'])
    expect(v.asleep).toBe(false)
  })
})

describe('voice: the pet a step bigger or smaller (MAYOR-93)', () => {
  const w = world()
  const sized = (r: VoiceReply) => (r.kind === 'act' && r.actions.length === 1 && r.actions[0].type === 'settings/update' ? r.actions[0].patch.hudScale : null)
  /** Says these to a Mayorly that does what it answers, `gap` ms apart: the size after each, or the words where nothing changed. */
  const talk = (from: number, lines: string[], gap = 4_000) => {
    w.run({ type: 'settings/update', patch: { hudScale: from } })
    let v = VOICE_START
    return lines.map((line, i) => {
      const r = hear(v, line, w.s, T0 + i * gap, EAGER)
      v = r.v
      if (r.reply.kind === 'act') r.reply.actions.forEach((a) => w.run(a))
      return r.reply.kind === 'act' ? w.s.settings.hudScale : r.reply.kind === 'say' ? r.reply.says : r.reply.kind
    })
  }

  it('takes the ways to say it, and what is heard for them', () => {
    for (const line of [
      'Increase my pet size', 'increase pet size', 'Increase the pet size please', "increase my pet's size", 'increase the size of my pet', 'increase the tomato size', 'make my pet bigger', 'make the pet a little bit bigger', 'make my pet bigger again', 'can you make the tomato bigger',
      'okay Mayorly, make my pet larger', 'make Mayorly bigger', 'enlarge my pet', 'bigger pet', 'pet size up', 'i want my pet to be bigger', "increase my pet's eyes", 'increased my pet sides', 'increase my pet size by one step',
      'Increase pit size.', 'Increase the size of my pack.', 'that increase my pet size', 'made the tomato bigger',
    ]) expect([line, sized(one(w.s, line))]).toEqual([line, 1.1])
    for (const line of ['decrease my pet size', 'reduce the pet size', 'make my pet smaller', 'make the tomato one step smaller', 'shrink my pet', 'smaller pet', 'pet size down', 'lower my pet size a bit', 'Could you make my pet a bit smaller?', 'Shrink my pad.', 'shink my pets'])
      expect([line, sized(one(w.s, line))]).toEqual([line, 0.9])
  })

  it('goes a step at a time, says so, and says when that is all there is', () => {
    expect(one(w.s, 'increase my pet size')).toMatchObject({ kind: 'act', says: 'Bigger: 110%' })
    expect(one(w.s, 'make my pet smaller')).toMatchObject({ kind: 'act', says: 'Smaller: 90%' })
    expect(talk(0.9, ['increase my pet size', 'increase my pet size', 'increase my pet size'])).toEqual([1, 1.1, 1.2])
    expect(talk(1.55, ['make my pet bigger', 'make my pet bigger'])).toEqual([1.6, 'As big as it gets'])
    expect(talk(0.8, ['make my pet smaller', 'make my pet smaller'])).toEqual([0.7, 'As small as it gets'])
  })

  it('goes on with it in a word right after, and not later', () => {
    expect(talk(1, ['make my pet bigger', 'bigger', 'again', 'even bigger', 'a bit more', "that's too big", 'smaller', 'too much'])).toEqual([1.1, 1.2, 1.3, 1.4, 1.5, 1.4, 1.3, 1.4])
    expect(talk(1, ['make my pet bigger', 'bigger'], 20_000)).toEqual([1.1, 'none'])
    for (const line of ['bigger', 'again', 'more', 'too big', 'too much', 'even smaller', 'one more']) expect([line, one(w.s, line).kind]).toEqual([line, 'none'])
  })

  it('takes a step back with undo, whatever else was set since', () => {
    w.run({ type: 'settings/update', patch: { hudScale: 1 } })
    let r = hear(VOICE_START, 'make my pet bigger', w.s, T0, EAGER)
    if (r.reply.kind === 'act') r.reply.actions.forEach((a) => w.run(a))
    w.run({ type: 'settings/update', patch: { sound: false } })
    r = hear(r.v, 'undo', w.s, T0 + 5_000, EAGER)
    expect(r.reply).toMatchObject({ kind: 'act', says: 'Back to 100%', actions: [{ type: 'settings/update', patch: { hudScale: 1 } }] })
    w.run({ type: 'settings/update', patch: { sound: true } })
  })

  it('leaves alone what is said of real pets and real tomatoes, and a phone, which has no pet', () => {
    for (const line of [
      'increase my pet insurance', 'my pet is getting bigger', 'I want a bigger pet', 'a bigger pet', 'we should get a bigger tomato', 'cut the tomatoes smaller', 'make the tomatoes smaller', 'grow the tomatoes', 'reduce the tomatoes', 'raise a pet', 'raise my pet', 'grow my pet', 'lower the tomato',
      'make it bigger', 'make the pack bigger', 'make my bed bigger', 'shrink the pad', 'shrink the pack', 'increase the size of the pack', 'increase the pack size', 'reduce the pack size', 'increase the patch size', 'increase the pad size', 'increase the font size', 'make the text bigger', 'what size is your pet', 'the pet size is wrong', 'increase', 'size up',
    ]) expect([line, one(w.s, line).kind]).toEqual([line, 'none'])
    expect(one(w.s, 'increase my pet size', { ...EAGER, direct: true }).kind).toBe('none')
  })

  it('is short to wait for, and worth a second look', () => {
    for (const line of ['increase my pet size', 'make my pet smaller']) {
      expect(pauseAfter(line)).toBe(320)
      expect(shaped(line)).toBe(true)
    }
    expect(expected(VOICE_START, w.s)).toContain('increase my pet size')
  })
})

describe('voice: words of the person\'s own (MAYOR-89)', () => {
  const w = world()
  const ask: VoiceTrigger = { id: 'ask', words: 'ask AI', does: 'ask', keys: '', enter: true }
  const mute: VoiceTrigger = { id: 'mute', words: 'mute me', does: 'keys', keys: 'Cmd+Shift+M', enter: true }
  const scene: VoiceTrigger = { id: 'scene', words: 'Scene 2', does: 'keys', keys: 'Ctrl+2', enter: true }
  const type: VoiceTrigger = { id: 'claude', words: 'ask Claude', does: 'type', keys: 'Alt+Space', enter: true }
  const hey: VoiceTrigger = { id: 'hey', words: 'hey Claude', does: 'type', keys: 'Alt+Space', enter: true }
  const own = { ...EAGER, own: [ask, mute, scene, type] }
  /** Heard both ways: with no lean, and leaning toward what is expected; bent so far for each piece, and in all. */
  const both = (plain: string, text: string, strain: number, bent = strain * 12, sure = 0.7): Said => ({ plain, text, strain, bent, sure })
  const heard = (x: Said | string, opts: VoiceOptions = own) => hear(VOICE_START, x, w.s, T0, opts).reply

  it('hands on the question behind "ask AI", as it was said', () => {
    expect(heard('Hey, ask AI, how far is the sun from Earth?')).toEqual({ kind: 'own', trigger: ask, words: 'how far is the sun from Earth?', or: null })
    expect(heard('Ask AI to pause the video')).toMatchObject({ kind: 'own', words: 'to pause the video' })
    expect(heard("Ask AI when's my next haircut")).toMatchObject({ kind: 'own', words: "when's my next haircut" })
    expect(heard(both("Ask I what's the capital of Australia.", "Ask AI what's the capital of Australia.", 0.22))).toEqual({ kind: 'own', trigger: ask, words: "what's the capital of Australia.", or: null })
    // Listened to for these words alone, the rest is written worse: that is taken from the line as it was heard without.
    expect(heard(both('Hey, ask how do I get red wine out of the carpet?', 'hey ask AI do I get red wine out of a carpet', 0.39))).toEqual({ kind: 'own', trigger: ask, words: 'how do I get red wine out of the carpet?', or: 'do I get red wine out of a carpet' })
    // Bent further than it is believed for, or out of something else altogether.
    expect(heard(both('Ask I what is it called', 'Ask AI what is it called', 0.6), { ...own, sure: 'careful' }).kind).not.toBe('own')
    expect(heard(both('June.', 'Ask AI.', 2.17, 6, 0.11)).kind).toBe('none')
  })

  it('leaves what is said of asking somebody, or of asking an AI', () => {
    for (const [plain, lean] of [
      ['Ask Kai what he wants for dinner.', 'Ask AI what he wants for dinner.'], ['Ask Kai to bring the folder.', 'Ask AI to bring the folder.'], ["Ask her what's wrong with the car.", "Ask AI what's wrong with the car."],
      ['Ask Kai whether the plumber is coming on Tuesday.', 'Ask AI whether the plumber is coming on Tuesday.'], ['Ask Amy how to get there.', 'Ask AI how to get there.'], ["Ask her, I don't know a doctor.", "Ask AI don't know a doctor."],
    ]) expect([plain, heard(both(plain, lean, 0.2)).kind]).toEqual([plain, 'none'])
    for (const line of ['ask AI later', 'I need to ask AI about that', 'I want to ask AI for help', 'ask AI, it knows everything', 'ask the AI team about it', 'I want to ask AI', "I'd like to ask Claude about the wedding"]) expect([line, heard(line).kind]).toEqual([line, 'none'])
    expect(heard('I want to ask AI, is a tomato a fruit?')).toMatchObject({ kind: 'own', trigger: ask, words: 'is a tomato a fruit?' })
  })

  it('goes by other words as they are written, or by a bend no longer than half a word', () => {
    expect(heard('Ask Claude, what is a tomato?')).toMatchObject({ kind: 'own', trigger: type, words: 'what is a tomato?' })
    expect(heard('Ask what the doctor said about it.').kind).toBe('none')
    expect(heard(both('Ask Cloud what a tomato is', 'Ask Claude what a tomato is', 0.2, 2.4))).toMatchObject({ kind: 'own', trigger: type, words: 'what a tomato is' })
    // The same for each piece of the line, but it is a long one: that was another word.
    expect(heard(both('Ask Claire about the invoice, and whether she has paid it.', 'Ask Claude the invoice, and whether she has paid it.', 0.2, 4.1)).kind).toBe('none')
    expect(heard(both('Ask Cloud what a tomato is', 'Ask Claude what a tomato is', 0.2, 2.4), { ...own, sure: 'steady' }).kind).toBe('none')
    for (const line of ['scene two', 'Scene 2.', 'okay, scene two please']) expect([line, heard(line)]).toMatchObject([line, { kind: 'own', trigger: scene }])
  })

  it('asks for the question when that is all there was, and takes whatever comes after a breath', () => {
    let r = hear(VOICE_START, 'Ask AI.', w.s, T0, own)
    expect(r.reply).toMatchObject({ kind: 'asks', says: 'What do you want to ask?' })
    const asked = r.v
    const then = (line: string, at = 3_000) => hear(asked, line, w.s, T0 + at, own)
    r = then('Is it hard for a country to switch to the metric system?')
    expect(r.reply).toMatchObject({ kind: 'own', trigger: ask, words: 'Is it hard for a country to switch to the metric system?' })
    expect(r.v.window).toBeNull()
    expect(then('never mind').reply).toEqual({ kind: 'say', says: 'Never mind', own: true })
    // Too late, that is something else.
    expect(then('how far is the sun', 60_000).reply.kind).toBe('none')
    // What one says before the question is there: it waits on, and as long again.
    for (const line of ['um', 'okay', 'hold on', 'wait, let me think', 'one second']) {
      r = then(line, 9_000)
      expect([line, r.reply.kind, r.v.window]).toEqual([line, 'none', { ...asked.window, until: T0 + 9_000 + 15_000 }])
    }
    // A command is one there as anywhere, and "be quiet" is no question.
    expect(then('pause').reply).toMatchObject({ kind: 'act', says: 'Paused' })
    expect(then('switch to the report').reply.kind).not.toBe('own')
    expect(then('be quiet').reply.kind).toBe('none')
    expect(hear({ ...asked, spoke: T0 + 5_000 }, 'shut up', w.s, T0 + 3_000, own).reply.kind).toBe('hush')
  })

  it('hears the next thing said as the question once the window was opened by hand, and nothing after they write it', () => {
    const w = world()
    const now = { at: T0 }
    const seen: string[] = []
    const voice = makeVoice({ state: () => w.s, now: () => now.at, act: () => {}, capture: () => {}, options: () => own, show: () => {}, own: (x) => void seen.push(x.words) })
    const line = (t: string) => voice.hear({ text: t, plain: t, strain: 0 })
    expect(voice.asked('nobody')).toBe(false)
    expect(voice.asked(ask.id)).toBe(true)
    line('what does this error mean')
    expect(seen).toEqual(['what does this error mean'])
    // One question: what is said after it is talk again.
    line('and I told her about it')
    voice.asked(ask.id)
    voice.asked(null)
    line('what does this error mean')
    voice.asked(ask.id)
    now.at += 16_000
    line('what does this error mean')
    expect(seen).toHaveLength(1)
    voice.sleep(true)
    expect(voice.asked(ask.id)).toBe(false)
  })

  it('waits where they stop for thought in the middle of it, and sends what there is when nobody goes on', async () => {
    let r = hear(VOICE_START, 'Ask AI, what is', w.s, T0, own)
    expect(r.reply).toEqual({ kind: 'asks', says: 'What is…', ms: 6_000, waits: true })
    const begun = r.v
    r = hear(begun, 'the tallest mountain in Africa?', w.s, T0 + 2_500, own)
    expect(r.reply).toMatchObject({ kind: 'own', trigger: ask, words: 'what is the tallest mountain in Africa?' })
    r = hear(begun, 'the', w.s, T0 + 2_500, own)
    expect(r.reply).toMatchObject({ kind: 'asks', says: 'What is the…' })
    expect(hear(r.v, 'tallest mountain', w.s, T0 + 5_000, own).reply).toMatchObject({ words: 'what is the tallest mountain' })
    expect(hear(begun, 'um', w.s, T0 + 2_500, own).v.window).toMatchObject({ begun: 'what is', until: T0 + 8_500 })
    // Nothing is read out into the middle of it.
    expect(showing(r.reply, w.s, T0, false)).toMatchObject({ board: { kind: 'ask', says: 'What is the…' }, aloud: [] })

    const now = { at: T0 }
    const seen: string[] = []
    const voice = makeVoice({ state: () => w.s, now: () => now.at, act: () => {}, capture: () => {}, options: () => own, show: () => {}, own: (x) => void seen.push(x.words) })
    await voice.hear('ask AI, how do I')
    now.at += 4_000
    voice.late()
    expect(seen).toEqual([])
    now.at += 3_000
    voice.late()
    expect([seen, voice.state.window]).toEqual([['how do I'], null])
    // But not after "never mind", nor when something else was done instead.
    for (const line of ['never mind', 'pause']) {
      await voice.hear('ask AI, how do I')
      await voice.hear(line)
      now.at += 20_000
      voice.late()
    }
    expect(seen).toHaveLength(1)
  })

  it('presses a shortcut only when its words are all that was said', () => {
    for (const line of ['Mute me.', 'okay, mute me please', 'mute me, mute me', 'mute me right now, thank you', 'can you mute me']) expect([line, heard(line)]).toMatchObject([line, { kind: 'own', trigger: mute, words: '' }])
    for (const line of ['mute me when I start singing', 'I want to mute me', 'mute me, she said']) expect([line, heard(line).kind]).toEqual([line, 'none'])
    expect(heard('ask Claude')).toMatchObject({ kind: 'asks', says: 'What shall I type?' })
    expect(heard('ask Claude to write a haiku')).toMatchObject({ kind: 'own', trigger: type, words: 'to write a haiku' })
  })

  it('gives way to nothing but sleep, a wake phrase of theirs and another assistant', () => {
    const asked = hear(VOICE_START, "switch to baldur's gate", w.s, T0, own).v
    expect(asked.window?.kind).toBe('choose')
    expect(hear(asked, 'ask AI who made it', w.s, T0 + 2_000, own).reply).toMatchObject({ kind: 'own', words: 'who made it' })
    expect(hear({ ...VOICE_START, asleep: true }, 'ask AI how far is the sun', w.s, T0, own).reply.kind).toBe('none')
    const phrase = { ...own, phrase: 'hey tomato' }
    expect(one(w.s, 'ask AI how far is the sun', phrase).kind).toBe('none')
    expect(one(w.s, 'hey tomato ask AI how far is the sun', phrase)).toMatchObject({ kind: 'own', words: 'how far is the sun' })
    for (const line of ['ask AI how far is the sun', 'hey tomato, ask AI how far is the sun']) expect(say(w.s, ['hey tomato', line], phrase).replies[1]).toMatchObject({ kind: 'own', words: 'how far is the sun' })
    expect(say(w.s, ['Hey Siri', 'ask AI how far is the sun'], own).replies[1].kind).toBe('none')
    // Commands stay commands, and without any words of their own nothing changes.
    expect(heard('pause')).toMatchObject({ kind: 'act', says: 'Paused' })
    expect(one(w.s, 'ask AI how far is the sun').kind).toBe('none')
  })

  it('takes the name of another assistant for their own words where it is one of them', () => {
    const named = { ...own, own: [ask, hey] }
    const { v, replies } = say(w.s, ['Hey Claude, write a haiku', 'pause'], named)
    expect(replies).toMatchObject([{ kind: 'own', trigger: hey, words: 'write a haiku' }, { kind: 'act', says: 'Paused' }])
    expect(v.theirs).toBeUndefined()
    // Then nobody listens to Siri any more.
    expect(say(w.s, ['Hey Siri', 'hey Claude, write a haiku', 'pause'], named).replies.map((r) => r.kind)).toEqual(['none', 'own', 'act'])
    expect(say(w.s, ['Hey Claude', 'pause'], own).replies.map((r) => r.kind)).toEqual(['none', 'none'])
  })

  it('closes the window with the answer, or reads it out, only while there is one', () => {
    const up = { ...own, answer: T0 - 20_000 }
    for (const line of ['close it', 'Close the window please', 'never mind', 'okay, hide it', 'go away', 'quit', 'Quit.', 'quit it', 'exit', 'okay, quit', 'quit the AI', 'close the ask AI window', 'close the side panel', 'exit the chat', 'turn off the AI', 'get rid of that', 'ask AI, quit']) expect([line, one(w.s, line, up)]).toEqual([line, { kind: 'window', do: 'close' }])
    for (const line of ['read it out loud', 'read it to me', 'read the answer', 'say that again', 'read that']) expect([line, one(w.s, line, up)]).toEqual([line, { kind: 'window', do: 'read' }])
    for (const line of ['copy it', 'copy that']) expect([line, one(w.s, line, up)]).toEqual([line, { kind: 'window', do: 'copy' }])
    for (const line of ['close it', 'read it out loud', 'copy it', 'quit', 'exit', 'quite']) expect([line, heard(line).kind]).toEqual([line, 'none'])
    for (const line of ['thanks', 'got it', 'close the door', 'quit smoking', 'I want to quit my job', 'exit through the back']) expect([line, one(w.s, line, up).kind]).toEqual([line, 'none'])
    // Also where "ask AI" types into another app's box, and it is that which is up.
    const theirs = { ...up, own: [{ ...ask, does: 'type' as const, keys: 'Alt+Space' }] }
    for (const line of ['ask AI, quit', 'quit']) expect([line, one(w.s, line, theirs)]).toEqual([line, { kind: 'window', do: 'close' }])
    // Left standing there for an hour, only what is said of a window, or of its answer, is of it.
    const old = { ...own, answer: T0 - 3_600_000 }
    for (const line of ['close it', 'close the window', 'read it out loud', 'copy the answer']) expect([line, one(w.s, line, old).kind]).toEqual([line, 'window'])
    for (const line of ['never mind', 'go away', 'say that again', 'read that', 'copy that']) expect([line, one(w.s, line, old).kind]).toEqual([line, 'none'])
    // With a question up, "never mind" is of that; and it needs a wake phrase as all does.
    const asked = hear(VOICE_START, "switch to baldur's gate", w.s, T0, up).v
    expect(hear(asked, 'never mind', w.s, T0 + 1_000, up).reply).toMatchObject({ says: 'Never mind' })
    const phrase = { ...up, phrase: 'hey tomato' }
    expect(say(w.s, ['close it', 'hey tomato', 'close it'], phrase).replies.map((r) => r.kind)).toEqual(['none', 'say', 'window'])
  })

  it('listens until they stop talking, and expects their words', () => {
    const mine = { own: own.own }
    expect(['ask AI', 'ask AI how far is the', 'ask AI how far is the sun', 'mute me', 'mute me when'].map((x) => pauseAfter(x, mine))).toEqual([1_300, 1_300, 1_000, 320, 650])
    expect(shaped('ask AI how far is the sun from the earth in miles', mine)).toBe(true)
    expect(shaped('how far is the sun from the earth in miles', mine)).toBe(false)
    // Whose voice it is has to be known of all that may answer, and of what is said of the window.
    expect(shaped('how far is the sun from the earth in miles, and how long would that take', { open: true })).toBe(true)
    for (const line of ['never mind', 'close the window', 'say that again', 'copy it']) expect([line, shaped(line, { answer: true })]).toEqual([line, true])
    expect(expected(VOICE_START, w.s, '', own.own)).toEqual(expect.arrayContaining(['ask AI', 'mute me', 'Scene two']))
    expect(expected(VOICE_START, w.s, '', own.own, true)).toEqual(expect.arrayContaining(['close it', 'never mind']))
  })

  it('does it through the shell, and says why where it cannot', async () => {
    const seen: string[] = []
    const shell = (no?: string) => makeVoice({ state: () => w.s, now: () => T0, act: () => {}, capture: () => {}, options: () => own, show: (r) => void seen.push(r.kind === 'say' ? r.says : r.kind), own: (r) => (seen.push(`${r.trigger.id}: ${r.words}`), no), window: (d) => void seen.push(d) })
    await shell().hear('ask AI how far is the sun')
    await shell('macOS has not allowed Mayorly to press keys').hear('mute me')
    expect(seen).toEqual(['ask: how far is the sun', 'own', 'mute: ', 'macOS has not allowed Mayorly to press keys'])
  })

  it('lets what an AI was still at come to something, whatever is asked meanwhile', async () => {
    const acts: string[] = []
    let answer: (x: Step[] | null) => void = () => {}
    const voice = makeVoice({ state: () => w.s, now: () => T0, act: (a) => void acts.push(...a.map((x) => x.type)), capture: () => {}, options: () => ({ ...own, reads: () => 1 }), understand: () => new Promise((r) => (answer = r)), show: () => {}, own: () => {}, window: () => {} })
    const first = voice.hear('would you stop the clock for a while')
    await voice.hear('ask AI how far is the sun')
    answer([{ do: 'pause' }])
    expect([(await first).kind, acts]).toEqual(['act', ['desk/pause']])
  })

  it('says that it reads the answer out for as long as it does', async () => {
    const voice: ReturnType<typeof makeVoice> = makeVoice({ state: () => w.s, now: () => T0, act: () => {}, capture: () => {}, options: () => ({ ...own, answer: T0 }), show: () => {}, own: () => {}, window: (d) => void (d === 'read' && voice.speaks(true, false, false)) })
    await voice.hear('read it out loud')
    expect((await voice.hear('stop')).kind).toBe('hush')
  })

  it('knows which words are taken', () => {
    for (const line of ['pause', 'switch', 'switch to', 'add', 'done', 'never mind', 'yes', 'shut up', 'the second one', 'increase my pet size', 'close it', 'copy it']) expect([line, isCommand(line)]).toEqual([line, true])
    for (const line of ['ask AI', 'mute me', 'lights out', 'open the pod bay doors']) expect([line, isCommand(line)]).toEqual([line, false])
  })
})

describe('voice: choosing out loud', () => {
  it('lists the matches and takes "the second one", "two" or a word only one has', () => {
    const w = world()
    const stream = w.couch("Baldur's Gate stream").id
    const list = one(w.s, "switch to Baldur's Gate")
    expect(list).toMatchObject({ kind: 'choose', says: 'Which one?' })
    const options = (list as Extract<VoiceReply, { kind: 'choose' }>).options
    expect(options.map((o) => o.title).sort()).toEqual(["Baldur's Gate 3", "Baldur's Gate stream"])
    expect(options.every((o) => o.where === 'Couch')).toBe(true)
    const second = options[1].id
    for (const answer of ['the second one', 'two', 'number 2', 'the last one']) {
      expect(say(w.s, ["switch to Baldur's Gate", answer]).replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: second }] })
    }
    expect(say(w.s, ["switch to Baldur's Gate", 'the stream one']).replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: stream }] })
  })

  it('closes on "never mind", on another command, and when its time is up', () => {
    const w = world()
    expect(say(w.s, ["switch to Baldur's Gate", 'never mind', 'two']).replies.slice(1)).toEqual([{ kind: 'say', says: 'Never mind', own: true }, { kind: 'none' }])
    expect(say(w.s, ["switch to Baldur's Gate", 'pause', 'two']).replies.slice(1).map((r) => r.kind)).toEqual(['act', 'none'])
    let v = hear(VOICE_START, "switch to Baldur's Gate", w.s, T0, EAGER).v
    v = hear(v, 'what a game that was', w.s, T0 + 1000, EAGER).v
    expect(v.window?.kind).toBe('choose')
    expect(hear(v, 'two', w.s, T0 + WINDOW_MS + 1, EAGER).reply).toEqual({ kind: 'none' })
  })

  it('a third choice out of range is no answer, unless one of them has it for its number', () => {
    const w = world()
    expect(say(w.s, ["switch to Baldur's Gate", 'the fifth one']).replies[1]).toEqual({ kind: 'none' })
    for (const line of ['three', 'number three', 'gate three']) expect(say(w.s, ["switch to Baldur's Gate", line]).replies[1], line).toMatchObject({ says: "On Baldur's Gate 3" })
  })

  it('takes any that matched by its name, not only those shown, asks again of the few that are left, and knows a place', () => {
    const w = world()
    for (const title of ['Report for Dana', 'Report for Sam', 'Q3 report', 'Lab report', 'Expense report', 'Bug report', 'Weekly report', 'Weekly expense report']) w.run({ type: 'entry/capture', text: `${/lab/i.test(title) ? 'DNC' : 'LGL'}: ${title}` })
    const after = (...lines: string[]) => say(w.s, ['switch to the report', ...lines]).replies.at(-1)
    expect(say(w.s, ['switch to the report']).replies[0]).toMatchObject({ kind: 'choose', says: 'More than five: say more of the name, or pick one' })
    expect((after() as { options: unknown[] }).options).toHaveLength(5)
    for (const [line, says] of [['bug report', 'On Bug report'], ['the bug', 'On Bug report'], ['the one for Dana', 'On Report for Dana'], ['the weekly report', 'On Weekly report'], ['the middle one', 'On Q3 report'], ['the second option', 'On Report for Sam'], ['the dance one', 'On Lab report']] as const)
      expect(after(line), line).toMatchObject({ kind: 'act', says })
    expect(after('weekly')).toMatchObject({ kind: 'choose', options: [{ title: 'Weekly report' }, { title: 'Weekly expense report' }] })
    expect(after('weekly', 'two')).toMatchObject({ says: 'On Weekly expense report' })
    for (const line of ['nah', 'cancel that', 'none of these', 'close it']) expect(after(line), line).toMatchObject({ says: 'Never mind' })
    for (const line of ['the', 'is', 'so', 'the other one']) expect(after(line), line).toEqual({ kind: 'none' })
  })

  it('takes an answer with a verb in front, as people give one', () => {
    const w = world()
    for (const line of ['switch to the second one', 'go to number two', 'play the second one', "let's do the second one", "I'll take the second one", 'ye the 2nd one', 'no, the second one', 'switch to the stream', 'play the stream one'])
      expect(say(w.s, ["switch to Baldur's Gate", line]).replies[1], line).toMatchObject({ kind: 'act', says: "On Baldur's Gate stream" })
    // Another name is a switch of its own, and "switch to" by itself no "two".
    expect(say(w.s, ["switch to Baldur's Gate", 'switch to the dishes']).replies[1]).toMatchObject({ says: 'On Do the dishes' })
    expect(say(w.s, ["switch to Baldur's Gate", 'switch to']).replies[1]).toEqual({ kind: 'none' })
  })

  it('takes the day of a date for an answer', () => {
    const w = world()
    for (const title of ['IEM 12/22', 'IEM 12/8']) w.run({ type: 'entry/capture', text: `LGL: ${title}` })
    for (const [line, says] of [['the eighth', 'On IEM 12/8'], ['twelve twenty two', 'On IEM 12/22'], ['December eighth', 'On IEM 12/8'], ['the twenty second', 'On IEM 12/22']] as const)
      expect(say(w.s, ['switch to IEM', line]).replies[1], line).toMatchObject({ kind: 'act', says })
  })
})

describe('voice: a breath in the middle', () => {
  it('waits for the name after "switch to the", for a while', () => {
    const w = world()
    expect(say(w.s, ['Switch to the', 'dishes.']).replies).toMatchObject([{ kind: 'none' }, { kind: 'act', says: 'On Do the dishes' }])
    expect(say(w.s, ['Switch to, um,', 'the store', 'pause']).replies).toMatchObject([{ kind: 'none' }, { kind: 'none' }, { says: 'Paused' }])
    const v = hear(VOICE_START, 'Switch to the', w.s, T0, EAGER).v
    expect(hear(v, 'dishes', w.s, T0 + 6_000, EAGER).reply).toEqual({ kind: 'none' })
    expect(one(w.s, 'dishes')).toEqual({ kind: 'none' })
  })

  it('takes "to the dishes" for the rest of a "switch" it had done, and goes there from where the desk was', () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Footwork drills').id, ledgerId: null })
    const first = hear(VOICE_START, 'Switch.', w.s, T0, EAGER)
    expect(first.reply).toMatchObject({ says: 'On Review lease renewal' })
    for (const a of (first.reply as { actions: Action[] }).actions) w.run(a)
    const then = hear(first.v, 'to the dishes', w.s, T0 + 2_000, EAGER)
    expect(then.reply).toMatchObject({ kind: 'act', says: 'On Do the dishes' })
    for (const a of (then.reply as { actions: Action[] }).actions) w.run(a)
    expect(w.s.desk).toMatchObject({ block: { entryId: w.entry('Do the dishes').id }, previous: { entryId: w.entry('Footwork drills').id } })
    // With a wake phrase too, which was said before the switch; not later, and not after another act.
    expect(hear(first.v, 'to the dishes', w.s, T0 + 2_000, { ...EAGER, phrase: 'hey tomato' }).reply).toMatchObject({ kind: 'say' })
    expect(hear(first.v, 'to the dishes', w.s, T0 + 6_000, EAGER).reply).toEqual({ kind: 'none' })
    expect(one(w.s, 'to the dishes')).toEqual({ kind: 'none' })
    expect(shaped('to the dishes')).toBe(true)
  })
})

describe('voice: undo puts the desk back as it stood', () => {
  const does = (w: ReturnType<typeof world>, v: VoiceState, line: string, at = T0) => {
    const r = hear(v, line, w.s, at, EAGER)
    if (r.reply.kind === 'act') for (const a of r.reply.actions) w.run(a, at)
    return r
  }
  const MIN = 60_000

  it('in the rest it was in, with what was left of it, and paused where it was paused', () => {
    for (const [line, paused] of [['skip the rest', false], ['switch', false], ["switch to Baldur's Gate three", false], ['switch to the dishes', true]] as const) {
      const w = world()
      w.run({ type: 'desk/select', entryId: w.entry('Footwork drills').id, ledgerId: null })
      for (let m = 1; m <= 27; m++) w.run({ type: 'desk/tick' }, T0 + m * MIN)
      if (paused) w.run({ type: 'desk/pause' }, T0 + 27 * MIN)
      expect(w.s.desk.block?.kind, line).toBe('rest')
      const was = w.s.desk
      const { v } = does(w, VOICE_START, line, T0 + 27 * MIN)
      expect(w.s.desk.block?.kind, line).not.toBe('rest')
      expect(does(w, v, 'undo', T0 + 28 * MIN).reply, line).toMatchObject({ kind: 'act' })
      expect(w.s.desk, line).toMatchObject({ status: paused ? 'paused' : 'running', block: was.block, bankMs: 2 * MIN, restTask: { block: { entryId: w.entry('Footwork drills').id } } })
    }
  })

  it('idle where it was idle, and nothing once it has gone somewhere else', () => {
    const w = world()
    w.run({ type: 'desk/standDown' })
    const { v } = does(w, VOICE_START, 'switch to the dishes')
    expect(w.s.desk.status).toBe('running')
    expect(does(w, v, 'undo').reply).toMatchObject({ says: 'Off the desk' })
    expect(w.s.desk.status).toBe('idle')
    const again = does(w, VOICE_START, 'switch to the dishes').v
    w.run({ type: 'desk/select', entryId: w.entry('Footwork drills').id, ledgerId: null })
    expect(does(w, again, 'undo').reply).toEqual({ kind: 'say', says: 'Nothing to undo' })
    expect(w.s.desk.block?.entryId).toBe(w.entry('Footwork drills').id)
  })

  it('only for a while', () => {
    for (const line of ['switch to the dishes', 'done', 'add buy eggs', 'pause']) {
      const w = world()
      const { v } = does(w, VOICE_START, line)
      expect(hear(v, 'undo', w.s, T0 + 9 * MIN, EAGER).reply, line).toMatchObject({ kind: 'act' })
      expect(hear(v, 'undo', w.s, T0 + 11 * MIN, EAGER).reply, line).toEqual({ kind: 'say', says: 'Nothing to undo' })
    }
  })
})

describe('voice: a name like another', () => {
  it('goes by whole words before a slip of a letter, and by that only where it sounds alike', () => {
    const w = world()
    for (const title of ['Quarterly report', 'Repot the plants', 'Booking the hotel', 'Walk the dog']) w.run({ type: 'entry/capture', text: `LGL: ${title}` })
    expect(one(w.s, 'switch to the report')).toMatchObject({ says: 'On Quarterly report' })
    w.run({ type: 'desk/select', entryId: w.entry('Quarterly report').id, ledgerId: null })
    expect(one(w.s, 'switch to the report')).toEqual({ kind: 'say', says: 'Already on Quarterly report' })
    expect(one(w.s, 'switch to the repot')).toMatchObject({ says: 'On Repot the plants' })
    for (const line of ['switch to cooking', 'switch to talk']) expect(one(w.s, line), line).toMatchObject({ kind: 'clerk' })
    for (const line of ['swap to cooking', 'swap to talk', 'swap to my bow', 'swap to the car']) expect(one(w.s, line), line).toEqual({ kind: 'none' })
  })
})

describe('voice: a question nobody answered', () => {
  it('makes nothing easier to say once its time is up, nor a task easier to clear while it is', () => {
    const w = world()
    const open = hear(VOICE_START, "switch to Baldur's Gate", w.s, T0, EAGER).v
    const bent = (plain: string, text: string, strain: number): Said => ({ plain, text, strain })
    expect(hear(open, bent('Play it.', 'Clear it.', 1.4), w.s, T0 + 1_000, EAGER).reply).toEqual({ kind: 'none' })
    expect(hear(open, bent("What's up?", "What's on?", 1.9), w.s, T0 + 60_000, EAGER).reply).toEqual({ kind: 'none' })
    expect(hear(open, bent("What's up?", "What's on?", 1.9), w.s, T0 + 1_000, EAGER).reply).toEqual({ kind: 'none' })
    expect(hear(open, bent('So.', 'Two.', 1.9), w.s, T0 + 1_000, EAGER).reply).toMatchObject({ kind: 'act' })
    const asked = hear(VOICE_START, 'done', w.s, T0, { askBeforeClear: true }).v
    expect(hear(asked, bent('Yet.', 'Yes.', 1.9), w.s, T0 + 1_000, { askBeforeClear: true }).reply).toMatchObject({ says: 'Cleared Review lease renewal' })
  })
})

describe('voice: a desk that runs on another device', () => {
  /** The lease running on the phone since T0, held here as a sync brings it. */
  const held = (now: number) => {
    const w = world()
    let k = 0
    const ctx = (device: string, at: number) => ({ now: at, newId: () => `p${++k}`, random: () => 0.5, device })
    let phone = reduce(w.s, { type: 'desk/claim', name: 'iPhone' }, ctx('phone-1', T0)).state
    phone = reduce(phone, { type: 'desk/select', entryId: w.entry('Do the dishes').id }, ctx('phone-1', T0)).state
    const here = reduce(w.s, { type: 'sync/replace', state: phone }, ctx('here', now)).state
    expect(here.desk).toMatchObject({ status: 'paused', heldAt: now, device: { id: 'phone-1' } })
    return here
  }
  const MIN = 60_000

  it('runs, whatever the copy here looks like: pause pauses it, talk leaves it, and what is on is told as it is there', () => {
    const s = held(T0 + 2 * MIN)
    const at = T0 + 5 * MIN
    expect(say(s, ['pause'], EAGER, at).replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/pause' }], says: 'Paused' })
    for (const line of ['go on', 'continue', 'keep going', 'carry on']) expect(say(s, [line], EAGER, at).replies[0], line).toEqual({ kind: 'none' })
    expect(say(s, ['resume'], EAGER, at).replies[0]).toEqual({ kind: 'say', says: 'Already going' })
    expect(say(s, ["what's on"], EAGER, at).replies[0]).toEqual({ kind: 'say', says: 'Do the dishes, 20 min left' })
    expect(say(s, ['switch to the dishes'], EAGER, at).replies[0]).toEqual({ kind: 'say', says: 'Already on Do the dishes' })
    expect(say(s, ['switch'], EAGER, at).replies[0]).toMatchObject({ kind: 'act', says: 'On Review lease renewal' })
  })

  it('has gone on to what comes next by the time it is asked of: the rest, and the block after it', () => {
    const s = held(T0 + 2 * MIN)
    s.settings = { ...s.settings, focusMin: 25, shortRestMin: 5, autoStartRest: true, autoStartFocus: false }
    expect(say(s, ["what's on"], EAGER, T0 + 27 * MIN).replies[0]).toEqual({ kind: 'say', says: 'Rest, 3 min left' })
    expect(say(s, ['skip the rest'], EAGER, T0 + 27 * MIN).replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/skipRest' }] })
    // Its next block waits, so there is nothing to pause, and going on is a command.
    expect(say(s, ["what's on"], EAGER, T0 + 40 * MIN).replies[0]).toEqual({ kind: 'say', says: 'Do the dishes, waiting to start, 25 min left' })
    expect(say(s, ['pause'], EAGER, T0 + 40 * MIN).replies[0]).toEqual({ kind: 'say', says: 'It has not started' })
    expect(say(s, ['go on'], EAGER, T0 + 40 * MIN).replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/resume' }] })
  })
})

describe('voice: a couch with no coin left', () => {
  const NO_COIN = 'No coins: a tomato at the desk buys a tomato on the couch'
  const broke = () => {
    const w = world()
    w.s = { ...w.s, tokens: [] }
    return w
  }

  it('says so in place of going there, however it is asked for, and nothing is there to undo', () => {
    const w = broke()
    const r = say(w.s, ["switch to Baldur's Gate 3", 'undo'])
    expect(r.replies).toEqual([{ kind: 'say', says: NO_COIN }, { kind: 'say', says: 'Nothing to undo' }])
    expect(say(w.s, ["switch to Baldur's Gate", 'the second one']).replies[1]).toMatchObject({ kind: 'say', says: NO_COIN })
    const item = w.couch("Baldur's Gate 3")
    expect(picked(VOICE_START, item.id, 'the elf game', 'switch to the elf game', w.s, T0).reply).toEqual({ kind: 'say', says: NO_COIN })
    // Work costs nothing.
    expect(one(w.s, 'switch to the dishes')).toMatchObject({ kind: 'act' })
  })

  it('is not gone back to either, by a plain switch', () => {
    const w = world()
    w.run({ type: 'desk/select', leisureId: w.couch("Baldur's Gate 3").id })
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id })
    expect(one(w.s, 'switch')).toMatchObject({ kind: 'act', says: "On Baldur's Gate 3" })
    w.s = { ...w.s, tokens: [] }
    expect(one(w.s, 'switch')).toEqual({ kind: 'say', says: NO_COIN })
  })
})

describe('voice: what is for this computer alone', () => {
  it('is an answer to what it asked, and its own sleep; a command is any computer\'s to do', () => {
    const w = world()
    const asked = say(w.s, ["switch to Baldur's Gate"]).v
    const then = (v: VoiceState, line: string) => hear(v, line, w.s, T0 + 1000, EAGER).reply
    expect(then(asked, 'the second one')).toMatchObject({ kind: 'act', own: true })
    expect(then(asked, 'never mind')).toEqual({ kind: 'say', says: 'Never mind', own: true })
    expect(then(asked, 'pause')).not.toHaveProperty('own')
    expect(then(VOICE_START, 'go to sleep')).toMatchObject({ kind: 'say', own: true })
    expect(then({ ...VOICE_START, asleep: true }, 'wake up')).toMatchObject({ kind: 'say', own: true })
    expect(then(VOICE_START, "what's on")).not.toHaveProperty('own')
  })
})

describe('voice: two readings of one sound', () => {
  const heard = (plain: string, text: string, strain: number): Said => ({ plain, text, strain })
  const kind = (s: MayorlyState, said: Said, opts: VoiceOptions = EAGER, v = VOICE_START) => hear(v, said, s, T0, opts).reply

  it('goes by the plain one when it says something, and by the leaning one when it did not bend too far', () => {
    const w = world()
    // Bent all the way to a command, but what was heard was one already.
    expect(kind(w.s, heard('Pause.', 'Resume.', 0.1))).toMatchObject({ says: 'Paused' })
    expect(kind(w.s, heard('Cause.', 'Pause.', 0.4))).toMatchObject({ says: 'Paused' })
    expect(kind(w.s, heard('Horse.', 'Pause.', 2.4))).toEqual({ kind: 'none' })
    expect(kind(w.s, heard('switched or palders gave three', "Switch to Baldur's Gate three", 0.3))).toMatchObject({ says: "On Baldur's Gate 3" })
  })

  it('takes "switch" by itself only when it was nearly written so: bent further it was something else', () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id })
    const on = { kind: 'act', says: 'On Review lease renewal' }
    expect(kind(w.s, heard('Swedge.', 'Switch.', 0.31))).toMatchObject(on)
    expect(kind(w.s, heard('switched back.', 'Switched bag.', 0.5))).toMatchObject(on)
    expect(kind(w.s, heard('It is.', 'Switch.', 1.39))).toEqual({ kind: 'none' })
    expect(kind(w.s, heard('which bag', 'Switch bag.', 0.95))).toEqual({ kind: 'none' })
    // More words say more: these are as before.
    expect(kind(w.s, heard('which to the last task', 'Switch to the last task.', 0.95))).toMatchObject(on)
    expect(kind(w.s, heard('switch to valuers day three.', "Switch to Baldur's Gate three.", 0.95))).toMatchObject({ says: "On Baldur's Gate 3" })
    // Said right after the wake phrase it was surely for Mayorly.
    const phrase = { ...EAGER, phrase: 'tomato' }
    expect(kind(w.s, heard('It is.', 'Switch.', 1.39), phrase, hear(VOICE_START, 'Tomato', w.s, T0 - 1_000, phrase).v)).toMatchObject(on)
  })

  it('lets go of what was bent far when it is not sure of what came of it, unless it asked', () => {
    const w = world()
    const unsure = (plain: string, text: string, strain: number, sure: number): Said => ({ plain, text, strain, sure })
    expect(kind(w.s, unsure('Goes or plans.', 'Go to sleep.', 1.41, 0.12))).toEqual({ kind: 'none' })
    expect(kind(w.s, unsure('Good as we.', 'Go to sleep.', 1.41, 0.44))).toMatchObject({ says: 'Asleep: say wake up' })
    expect(kind(w.s, unsure('Cars.', 'Pause.', 0.5, 0.12))).toMatchObject({ says: 'Paused' })
    const asked = hear(VOICE_START, "switch to Baldur's Gate", w.s, T0 - 1_000, EAGER).v
    expect(kind(w.s, unsure('So.', 'Two.', 1.88, 0.15), EAGER, asked)).toMatchObject({ kind: 'act' })
  })

  it('wants more for clearing a task than for the rest, and more of everything when it is to be careful', () => {
    const w = world()
    expect(kind(w.s, heard('Go.', 'Done.', 1.3))).toEqual({ kind: 'none' })
    expect(kind(w.s, heard('Dun.', 'Done.', 0.5))).toMatchObject({ says: 'Cleared Review lease renewal' })
    expect(kind(w.s, heard('Dun.', 'Done.', 0.5), { ...EAGER, sure: 'steady' })).toEqual({ kind: 'none' })
    expect(kind(w.s, heard('Cause.', 'Pause.', 0.4), { ...EAGER, sure: 'careful' })).toEqual({ kind: 'none' })
  })

  it('adds only the plain words, and an "add" only the lean heard only before a thing to do', () => {
    const w = world()
    expect(kind(w.s, heard('Add buy milk.', 'Add by milk.', 0.1))).toMatchObject({ kind: 'capture', line: 'buy milk' })
    expect(kind(w.s, heard('And call Mom on Friday.', 'Add call now on Friday.', 0.3))).toMatchObject({ kind: 'capture', line: 'call Mom on Friday' })
    expect(kind(w.s, heard('And then we went home.', 'Add then we went home.', 0.2))).toEqual({ kind: 'none' })
    expect(kind(w.s, heard('And buy milk.', 'Add buy milk.', 1.1))).toEqual({ kind: 'none' })
    expect(kind(w.s, heard('Remind me of the water of the plants.', 'Remind me to water the plants.', 0.1))).toMatchObject({ kind: 'capture', line: 'water the plants' })
  })

  it('expects an answer to an open question more than anything else', () => {
    const w = world()
    const open = hear(VOICE_START, "switch to Baldur's Gate", w.s, T0, EAGER).v
    expect(kind(w.s, heard('So.', 'Two.', 1.9), EAGER, open)).toMatchObject({ kind: 'act' })
    expect(kind(w.s, heard('So.', 'Two.', 1.9))).toEqual({ kind: 'none' })
  })
})

describe('voice: a wake phrase of your own', () => {
  const opts: VoiceOptions = { askBeforeClear: false, phrase: 'Hey tomato' }

  it('is needed by every command, however it is written, and by no answer', () => {
    const w = world()
    expect(one(w.s, 'pause', opts)).toEqual({ kind: 'none' })
    for (const line of ['Hey tomato, pause.', 'hey tomatoe pause', 'Hey to mato pause']) expect(one(w.s, line, opts), line).toMatchObject({ says: 'Paused' })
    for (const line of ['time to pause', 'hey mate, pause', 'done yet, pause']) expect(one(w.s, line, opts), line).toEqual({ kind: 'none' })
    expect(say(w.s, ["Hey tomato, switch to Baldur's Gate", 'the second one'], opts).replies.map((r) => r.kind)).toEqual(['choose', 'act'])
    expect(say(w.s, ['hey tomato go to sleep', 'wake up', 'hey tomato wake up'], opts).replies.map((r) => r.kind)).toEqual(['say', 'none', 'say'])
  })

  it('is said where it says how to wake it, and by itself waits for "wake up" too', () => {
    const w = world()
    const { replies, v } = say(w.s, ['hey tomato go to sleep', 'wake up', 'hey tomato', 'pause', 'wake up'], opts)
    expect(replies.map((r) => ('says' in r ? r.says : r.kind))).toEqual(['Asleep: say Hey tomato, wake up', 'none', 'Asleep: say wake up', 'none', 'Listening'])
    expect(v).toMatchObject({ asleep: false, window: null })
    expect(one(w.s, 'go to sleep')).toMatchObject({ says: 'Asleep: say wake up' })
  })

  it('is one the recognizer can write', () => {
    for (const phrase of ['Hey tomato', 'Computer', 'Café, listen!', "Let's go", 'hey tomato 🍅', 'R2']) expect(sayable(phrase), phrase).toBe(true)
    for (const phrase of ['你好番茄', 'hey 番茄', '🍅', '!!!', '', 'привет']) expect(sayable(phrase), phrase).toBe(false)
  })

  it('does no harm said again right after itself, or before an answer', () => {
    const w = world()
    expect(say(w.s, ['Hey tomato.', 'Hey tomato.', 'Hey tomato, pause.'], opts).replies.map((r) => ('says' in r ? r.says : r.kind))).toEqual(['Listening', 'Listening', 'Paused'])
    const choosing = say(w.s, ["Hey tomato, switch to Baldur's Gate", 'Hey tomato.', 'Hey tomato, the second one.'], opts).replies
    expect(choosing.map((r) => r.kind)).toEqual(['choose', 'none', 'act'])
    expect(choosing[2]).toMatchObject({ actions: [{ leisureId: w.couch("Baldur's Gate stream").id }] })
    expect(say(w.s, ['Hey tomato, switch to the gate game', 'pause', 'never mind'], opts).replies).toMatchObject([{ kind: 'clerk' }, { kind: 'none' }, { says: 'Never mind' }])
  })

  it('said by itself waits for the command', () => {
    const w = world()
    expect(say(w.s, ['Hey tomato.', 'pause', 'resume'], opts).replies.map((r) => ('says' in r ? r.says : r.kind))).toEqual(['Listening', 'Paused', 'none'])
    const v = hear(VOICE_START, 'Hey tomato.', w.s, T0, opts).v
    expect(hear(v, 'pause', w.s, T0 + WINDOW_MS + 1, opts).reply).toEqual({ kind: 'none' })
  })
})

describe('voice: what the words around a name say', () => {
  it('takes no word for a part of another: tea is not the steak', () => {
    const w = world()
    for (const title of ['Defrost the steak', 'Clean the headphones', 'Launch the campaign', 'Business cards', 'Statistics homework', 'Skateboarding lesson', 'Write the quarterly business review deck for the paid search team, covering spend, conversions, the landing pages Dana raised, and attribution']) w.run({ type: 'entry/capture', text: title })
    // Nor does a title as long as a paragraph sound like whatever is said.
    for (const name of ['tea', 'the phone', 'art', 'undo', 'the rest', 'the race']) expect(one(w.s, `switch to ${name}`), name).toMatchObject({ kind: 'clerk' })
    // The beginning of one is how it is said for short, and a recognizer writes one word as two.
    for (const [name, title] of [['the stat homework', 'Statistics homework'], ['skate boarding', 'Skateboarding lesson'], ['headphone', 'Clean the headphones'], ['the business card', 'Business cards']]) expect(one(w.s, `switch to ${name}`), name).toMatchObject({ kind: 'act', says: `On ${title}` })
  })

  it('says that it rings where a reminder with a time is asked for, and keeps the words that make it', () => {
    const w = world()
    expect(one(w.s, 'remind me in 10 minutes to check the oven')).toEqual({ kind: 'capture', line: 'remind me to check the oven in 10 minutes', says: 'Added: check the oven in 10 minutes. It will ring' })
    expect(one(w.s, 'remind me to call mom tomorrow')).toMatchObject({ says: 'Added: call mom tomorrow. It will ring' })
    expect(one(w.s, 'remind me to water the plants')).toMatchObject({ says: 'Added: water the plants' })
    expect(one(w.s, 'add call mom tomorrow')).toMatchObject({ says: 'Added: call mom tomorrow' })
  })

  it('takes the line without what is only said around it', () => {
    const w = world()
    for (const [said, line] of [['add buy milk please', 'buy milk'], ['Could you add milk to the shopping list, please?', 'buy milk'], ['add call the bank to the list, thanks', 'call the bank'], ['new task to write the essay', 'write the essay'], ['make a task called clean the garage', 'clean the garage'], ['add buy milk in Mayorly', 'buy milk']]) expect(one(w.s, said), said).toMatchObject({ kind: 'capture', line })
    // Thanks that go to somebody else are part of it.
    for (const [said, line] of [['add send Dana thanks', 'send Dana thanks'], ['add write a thank you', 'write a thank you'], ['add give thanks, please', 'give thanks'], ['add tell the team thank you', 'tell the team thank you'], ['add ask mom to say please', 'ask mom to say please'], ['add buy milk thanks', 'buy milk'], ['add call the bank, thank you', 'call the bank'], ['add send the invoice, thanks', 'send the invoice'], ['Add write the essay please, thanks!', 'write the essay']]) expect(one(w.s, said), said).toMatchObject({ kind: 'capture', line })
  })

  it('names the chore a rest asks for', () => {
    const w = world()
    w.run({ type: 'chore/add', title: 'Take out the trash' })
    w.run({ type: 'desk/skip' })
    expect(one(w.s, "what's on")).toEqual({ kind: 'say', says: 'Rest, 5 min left. The chore: Take out the trash' })
    w.run({ type: 'chore/done', id: w.s.chores[0].id })
    expect(one(w.s, "what's on")).toEqual({ kind: 'say', says: 'Rest, 5 min left' })
  })
})

describe('voice: said to another assistant', () => {
  const w = world()
  const back = () => { w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id }, T0 + 1000); w.run({ type: 'desk/select', entryId: w.entry('Review lease renewal').id }, T0 + 2000) }
  back()
  const kinds = (lines: (string | [string, number])[], opts = EAGER) => {
    let v = VOICE_START
    return lines.map((l) => {
      const [line, at] = typeof l === 'string' ? [l, 5_000] : l
      const r = hear(v, line, w.s, T0 + at, opts)
      v = r.v
      return r.reply.kind
    })
  }

  it('leaves what is said with its name, and what follows it, to that one', () => {
    for (const line of ['Hey Siri, pause.', 'Hey, Siri, switch to the dishes in Mayorly.', 'Siri, resume', 'Alexa, pause', 'Okay Google, add milk', 'Hey Claude, done']) expect(kinds([line]), line).toEqual(['none'])
    // A breath, "Hey Siri", and then the command; and her question answered.
    expect(kinds([['Hey Siri.', 0], ['Pause.', 2_000]])).toEqual(['none', 'none'])
    expect(kinds([['Hey Siri, ask Mayorly', 0], ['switch', 7_000]])).toEqual(['none', 'none'])
    // Then it is ours again.
    expect(kinds([['Hey Siri.', 0], ['Pause.', 13_000]])).toEqual(['none', 'act'])
  })

  it('still hears its own name, or the phrase of your own', () => {
    expect(kinds([['Hey Siri.', 0], ['Mayorly, pause.', 2_000], ['switch', 3_000]])).toEqual(['none', 'act', 'act'])
    const opts = { ...EAGER, phrase: 'hey tomato' }
    expect(kinds([['Hey Siri.', 0], ['hey tomato pause', 2_000]], opts)).toEqual(['none', 'act'])
    expect(kinds(['hey siri pause'], { ...EAGER, phrase: 'hey siri' })).toEqual(['act'])
  })

  it('is no answer to a question of ours, but a name alone may be', () => {
    w.run({ type: 'leisure/add', title: 'Siri: the film' }, T0 + 3000)
    w.run({ type: 'leisure/add', title: 'Siri: the book' }, T0 + 3000)
    const open = hear(VOICE_START, 'switch to siri', w.s, T0 + 5_000, EAGER)
    expect(open.reply.kind).toBe('choose')
    expect(hear(open.v, 'Siri the book', w.s, T0 + 6_000, EAGER).reply.kind).toBe('act')
    const other = hear(open.v, 'Hey Siri, the second one', w.s, T0 + 6_000, EAGER)
    expect(other.reply.kind).toBe('none')
  })

  it('leaning toward its name takes nothing from what was plainly ours, and is looked at twice', () => {
    expect(shaped('Hey Google.')).toBe(true)
    const said = (text: string, plain: string) => hear(VOICE_START, { text, plain, strain: 0.2 }, w.s, T0 + 5_000, EAGER)
    expect(said('Hey Google.', 'Pause.').reply.kind).toBe('act')
    expect(said('Hey Google.', 'a google').v.theirs).toBe(T0 + 17_000)
    expect(said('Pause.', 'Hey Claude.').reply.kind).toBe('none')
  })
})

describe('voice: how long to wait, and what to expect', () => {
  it('acts almost at once on a whole command, and waits for the rest of half a one', () => {
    for (const [line, ms] of [['Pause.', 320], ['Done', 320], ['Switch.', 480], ['Switch to the dishes', 480], ['switch to', 1200], ['add', 1200], ['switch to the', 1200], ['add buy', 1200], ['remind me to', 1200], ['to the dishes', 480], ['Add buy milk', 900], ['and then he said', 650]] as const) expect(pauseAfter(line), line).toBe(ms)
    expect(pauseAfter('the second one', { choosing: true })).toBe(320)
    expect(pauseAfter('the second one')).toBe(650)
    expect(pauseAfter('hey tomato pause', { phrase: 'hey tomato' })).toBe(320)
  })

  it('looks twice only at what has the shape of a command', () => {
    for (const line of ['pause', 'switch to the dishes', 'add buy milk', 'play the game']) expect(shaped(line), line).toBe(true)
    for (const line of ['what a game that was', 'are you coming home tonight', 'yes']) expect(shaped(line), line).toBe(false)
    expect([shaped("Baldur's Gate stream", { choosing: true }), shaped('pause', { phrase: 'hey tomato' }), shaped('hey tomato pause', { phrase: 'hey tomato' })]).toEqual([true, false, true])
  })

  it('expects the commands and the tasks as they are said, the answers first while a question is open, and "wake up" alone while asleep', () => {
    const w = world()
    expect(asSaid("Baldur's Gate 3")).toBe("Baldur's Gate three")
    expect(asSaid('GTA VI')).toBe('GTA six')
    const all = expected(VOICE_START, w.s)
    expect(all).toEqual(expect.arrayContaining(['switch to', 'pause', "Baldur's Gate three", 'Do the dishes']))
    const open = hear(VOICE_START, "switch to Baldur's Gate", w.s, T0, EAGER).v
    expect(expected(open, w.s).slice(0, 2)).toEqual(['the first one', 'the second one'])
    expect(expected({ ...VOICE_START, asleep: true }, w.s, 'hey tomato')).toEqual(['hey tomato', 'wake up', 'start listening'])
  })
})

describe('voice: a name nothing matches', () => {
  it('goes to the clerk only after "switch to", with the tasks there are', () => {
    const w = world()
    const r = one(w.s, 'switch to the gate game')
    expect(r).toMatchObject({ kind: 'clerk', words: 'the gate game' })
    const titles = (r as Extract<VoiceReply, { kind: 'clerk' }>).options.map((o) => o.title)
    expect(titles).toContain("Baldur's Gate 3")
    expect(titles).not.toContain('Review lease renewal')
    expect(one(w.s, 'play the gate game')).toEqual({ kind: 'none' })
  })

  it('takes the clerk\'s pick, or says it found nothing', () => {
    const w = world()
    const bg3 = w.couch("Baldur's Gate 3").id
    expect(picked(VOICE_START, bg3, 'the gate game', 'switch to the gate game', w.s, T0).reply).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: bg3 }] })
    expect(picked(VOICE_START, null, 'the gate game', 'switch to the gate game', w.s, T0).reply).toEqual({ kind: 'say', says: 'No task like "the gate game"' })
  })
})

describe('voice: running it', () => {
  function shell(w: ReturnType<typeof world>, pick: number | null | (() => Promise<number | null>) = null, opts = EAGER) {
    const shown: VoiceReply[] = []
    const captured: string[] = []
    const acted: { type: string; why: string }[] = []
    const voice = makeVoice({
      state: () => w.s,
      now: () => T0,
      act: (actions, why) => actions.forEach((a) => {
        acted.push({ type: a.type, why: why.via })
        w.run(a)
      }),
      capture: (line, landed) => {
        captured.push(line)
        w.run({ type: 'entry/capture', text: line })
        landed([{ type: 'entry/delete', id: w.s.entries.find((e) => e.title === line)!.id }])
      },
      pickTask: vi.fn(async () => (typeof pick === 'function' ? pick() : pick)),
      options: () => opts,
      show: (r) => shown.push(r),
    })
    return { voice, shown, captured, acted }
  }

  it('acts, then shows where the desk landed', async () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    const { voice, shown, acted } = shell(w)
    await voice.hear('switch')
    expect(acted).toEqual([{ type: 'desk/switch', why: 'Said "switch"' }])
    expect(shown.at(-1)).toMatchObject({ kind: 'act', says: 'On Review lease renewal' })
    await voice.hear('undo')
    expect(w.s.entries.find((e) => e.id === w.s.desk.block?.entryId)?.title).toBe('Do the dishes')
  })

  /** How the desk stands, and on what: a task, or time on a ledger with nothing left in it. */
  const on = ({ s }: ReturnType<typeof world>) => `${s.desk.status} ${[...s.entries, ...s.leisure].find((x) => x.id === (s.desk.block?.entryId ?? s.desk.block?.leisureId))?.title ?? s.ledgers.find((l) => l.id === s.desk.block?.ledgerId)?.name}`

  it('puts the task back on the desk when a "done" is undone, one of the couch too', async () => {
    for (const opts of [EAGER, { askBeforeClear: true }]) {
      const w = world()
      const { voice, shown } = shell(w, null, opts)
      const done = async () => {
        await voice.hear('done')
        if (opts.askBeforeClear) await voice.hear('yes')
      }
      await done()
      expect(on(w)).toBe('running Legal')
      await voice.hear('undo')
      expect(shown.at(-1)).toMatchObject({ says: 'Reopened Review lease renewal' })
      expect(w.entry('Review lease renewal').doneAt).toBeNull()
      expect(on(w)).toBe('running Review lease renewal')
      await voice.hear("switch to Baldur's Gate three")
      await done()
      expect(w.couch("Baldur's Gate 3").archivedAt).toBe(T0)
      expect(on(w)).toBe('running Review lease renewal')
      await voice.hear('undo')
      expect(w.couch("Baldur's Gate 3").archivedAt).toBeNull()
      expect(on(w)).toBe("running Baldur's Gate 3")
    }
  })

  it('leaves the desk where it has gone since, and standing where it stood', async () => {
    const w = world()
    const { voice } = shell(w)
    await voice.hear('done')
    w.run({ type: 'desk/select', entryId: w.entry('Footwork drills').id, ledgerId: null })
    await voice.hear('undo')
    expect(w.entry('Review lease renewal').doneAt).toBeNull()
    expect(on(w)).toBe('running Footwork drills')
    w.run({ type: 'desk/pause' })
    await voice.hear('done')
    expect(on(w)).toMatch(/^paused (?!Footwork)/)
    await voice.hear('undo')
    expect(on(w)).toBe('paused Footwork drills')
    // The couch has no coin left: the item is on its list again, and the desk stays where it can be.
    await voice.hear("switch to Baldur's Gate three")
    await voice.hear('done')
    w.s = { ...w.s, tokens: [] }
    const before = on(w)
    await voice.hear('undo')
    expect(w.couch("Baldur's Gate 3").archivedAt).toBeNull()
    expect(on(w)).toBe(before)
  })

  it('lets a search for a name go when something else is said meanwhile', async () => {
    const w = world()
    let found: (i: number | null) => void = () => {}
    const { voice, shown, acted } = shell(w, () => new Promise((yes) => (found = yes)))
    for (const [line, says] of [['never mind', 'Never mind'], ['pause', 'Paused'], ['switch', 'On Review lease renewal']] as const) {
      w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
      acted.length = 0
      const looking = voice.hear('switch to the gate game')
      // Talk ends nothing.
      expect(await voice.hear('where did I put it')).toEqual({ kind: 'none' })
      expect(await voice.hear(line)).toMatchObject({ says })
      const n = [shown.length, acted.length]
      found(0)
      expect(await looking).toEqual({ kind: 'none' })
      expect([shown.length, acted.length]).toEqual(n)
    }
    // Turned off, or halted, it comes to nothing either; left alone it does what was asked.
    const off = voice.hear('switch to the gate game')
    voice.close()
    found(0)
    expect(await off).toEqual({ kind: 'none' })
    const last = voice.hear('switch to the gate game')
    found(0)
    expect(await last).toMatchObject({ kind: 'act' })
    expect(voice.state.window).toBeNull()
  })

  it('asks the clerk for a name nothing matched, and acts on its pick', async () => {
    const w = world()
    const { voice, shown } = shell(w, 0)
    const reply = await voice.hear('switch to the gate game')
    expect(reply).toMatchObject({ kind: 'act' })
    expect(shown).toHaveLength(1)
  })

  it('captures a line, and shows nothing for what was not a command', async () => {
    const w = world()
    const { voice, shown, captured } = shell(w)
    await voice.hear('Add buy eggs')
    await voice.hear('and then we went to the beach')
    expect(captured).toEqual(['buy eggs'])
    expect(shown.map((r) => r.kind)).toEqual(['capture'])
    await voice.hear('undo')
    expect(shown.at(-1)).toMatchObject({ kind: 'act', says: 'Took back: buy eggs' })
    expect(w.s.entries.some((e) => e.title === 'buy eggs')).toBe(false)
  })

  it('leaves what was done by hand since: a clock stopped or started, a line worked on', async () => {
    const w = world()
    const { voice, shown } = shell(w)
    await voice.hear('pause')
    w.run({ type: 'desk/resume' })
    w.run({ type: 'desk/pause' }, T0 + 60_000)
    await voice.hear('undo')
    expect([w.s.desk.status, shown.at(-1)]).toEqual(['paused', { kind: 'say', says: 'Nothing to undo' }])
    await voice.hear('resume')
    await voice.hear('undo')
    expect(w.s.desk.status).toBe('paused')
    await voice.hear('add write the grant proposal')
    w.run({ type: 'desk/select', entryId: w.entry('write the grant proposal').id, ledgerId: null })
    await voice.hear('undo')
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    expect(shown.at(-1)).toEqual({ kind: 'say', says: 'Nothing to undo' })
    expect(w.entry('write the grant proposal').doneAt).toBeNull()
  })

  it('is over with a word said over and over in no time, the app\'s name among them', () => {
    const w = world()
    const began = performance.now()
    // Twenty-six are enough: at two ways to read each, the work doubles with every one more.
    for (const word of ['mayorly', 'merely', 'mayor lee', 'marley', 'please', 'thank you', 'in mayorly', 'can you', 'um', 'so', 'switch to', 'the', 'add', 'to the list', 'and then', 'for now', 'one', 'twenty', 'over', 'undo']) {
      for (const line of [`${`${word} `.repeat(26)}x`, `x${` ${word}`.repeat(26)} x`, `switch to ${`${word} `.repeat(26)}x`, `add ${`${word} `.repeat(26)}x`]) one(w.s, line)
    }
    // Nor with a Chinese word that many titles hold.
    for (let i = 0; i < 22; i++) w.run({ type: 'entry/capture', text: `日语作业 ${i}` })
    for (const word of ['日语', '作业', '日语作业']) one(w.s, `switch to ${`${word} `.repeat(120)}`)
    expect(performance.now() - began).toBeLessThan(8_000)
  })

  it('leaves the desk where a hand put it while the clerk was looking', async () => {
    const w = world()
    let found: (i: number | null) => void = () => {}
    const { voice, acted } = shell(w, () => new Promise((yes) => (found = yes)))
    const looking = voice.hear('switch to the gate game')
    w.run({ type: 'desk/select', entryId: w.entry('Footwork drills').id, ledgerId: null })
    found(0)
    expect(await looking).toEqual({ kind: 'none' })
    expect([acted.length, voice.state.window]).toEqual([0, null])
  })

  it('goes there all the same when a sync brings an older desk while the clerk is looking', async () => {
    const w = world()
    let found: (i: number | null) => void = () => {}
    const { voice, shown } = shell(w, () => new Promise((yes) => (found = yes)))
    const looking = voice.hear('switch to the gate game')
    w.run({ type: 'desk/claim', name: 'Mac' }, T0 - 60_000)
    w.run({ type: 'desk/select', entryId: w.entry('Footwork drills').id, ledgerId: null }, T0 - 60_000)
    found(0)
    await looking
    expect(shown.at(-1)).toMatchObject({ kind: 'act' })
  })

  it('leaves a clock standing that a hand stopped while the clerk was looking', async () => {
    const w = world()
    let found: (i: number | null) => void = () => {}
    const { voice, acted } = shell(w, () => new Promise((yes) => (found = yes)))
    const looking = voice.hear('switch to the gate game')
    w.run({ type: 'desk/pause' })
    found(0)
    expect(await looking).toEqual({ kind: 'none' })
    expect([acted.length, w.s.desk.status]).toEqual([0, 'paused'])
  })

  it('says so when what it is to take back is not there, and can once it is', async () => {
    for (const [line, meanwhile] of [
      ['add buy milk', (w) => w.run({ type: 'entry/delete', id: w.entry('buy milk').id })],
      ['add buy milk', (w) => w.run({ type: 'entry/toLeisure', id: w.entry('buy milk').id })],
      ['done', (w) => w.run({ type: 'entry/delete', id: w.entry('Review lease renewal').id })],
    ] as [string, (w: ReturnType<typeof world>) => void][]) {
      const w = world()
      const { voice, shown } = shell(w)
      await voice.hear(line)
      meanwhile(w)
      await voice.hear('undo')
      expect(shown.at(-1), line).toMatchObject({ kind: 'say', says: 'That is not here to take back' })
    }
    // Added elsewhere, and this copy has not heard of it: the same word a moment later does it.
    const w = world()
    const { voice, shown } = shell(w)
    await voice.hear('add buy milk')
    const { id } = w.entry('buy milk')
    w.run({ type: 'entry/delete', id })
    await voice.hear('undo')
    w.run({ type: 'entry/restore', id })
    await voice.hear('undo')
    expect([shown.at(-1), w.s.entries.some((e) => e.id === id)]).toMatchObject([{ says: 'Took back: buy milk' }, false])
  })

  it('asks whether that is it when the name may well be another task\'s, and starts nothing', () => {
    const w = world()
    for (const text of ['1:1 with Mike', 'Book flights to Shanghai', 'Reply to Dana', 'write IEM report', 'Book haircut']) w.run({ type: 'entry/capture', text })
    for (const [name, title] of [['1:1 with Dana', '1:1 with Mike'], ['one on one with Dana', '1:1 with Mike'], ['book flights to Tokyo', 'Book flights to Shanghai'], ['write the IEM budget', 'write IEM report']]) {
      const r = one(w.s, `switch to ${name}`)
      expect([r.kind, 'says' in r && r.says, r.kind === 'choose' && r.options.map((c) => c.title)], name).toEqual(['choose', `Did you mean ${title}?`, [title]])
      for (const yes of ['yes', 'yeah', 'the first one', 'that one']) expect(say(w.s, [`switch to ${name}`, yes]).replies[1], yes).toMatchObject({ kind: 'act', says: `On ${title}` })
      expect(say(w.s, [`switch to ${name}`, 'no']).replies[1]).toMatchObject({ kind: 'say', says: 'Never mind' })
    }
    // A word more than the title has, or a slip of the ear, is no other task.
    for (const [name, title] of [['the IEM report draft', 'write IEM report'], ['book haircut tomorrow', 'Book haircut'], ['one on one with Mic', '1:1 with Mike'], ['footwork drills practice', 'Footwork drills'], ['book the flight to Shanghai', 'Book flights to Shanghai'], ['balancers gay three', "Baldur's Gate 3"]]) expect(one(w.s, `switch to ${name}`), name).toMatchObject({ kind: 'act', says: `On ${title}` })
  })

  it('takes a line back that is still with the clerk, and only that one', async () => {
    const w = world()
    const landing: (() => void)[] = []
    const shown: VoiceReply[] = []
    const voice = makeVoice({
      state: () => w.s, now: () => T0, options: () => EAGER, show: (r) => shown.push(r), act: (actions) => actions.forEach((a) => w.run(a)),
      capture: (line, landed) => landing.push(() => {
        w.run({ type: 'entry/capture', text: line })
        landed([{ type: 'entry/delete', id: w.s.entries.find((e) => e.title === line)!.id }])
      }),
    })
    const open = (title: string) => w.s.entries.some((e) => e.title === title)
    await voice.hear('add buy eggs')
    await voice.hear('undo')
    expect(shown.at(-1)).toMatchObject({ says: 'Took back: buy eggs' })
    await voice.hear('add buy milk')
    landing.forEach((land) => land())
    expect([open('buy eggs'), open('buy milk')]).toEqual([false, true])
    await voice.hear('undo')
    expect(open('buy milk')).toBe(false)
    // Something else done meanwhile is what undo takes back; the line stays.
    await voice.hear('add buy bread')
    await voice.hear('pause')
    landing.at(-1)!()
    await voice.hear('undo')
    expect([w.s.desk.status, open('buy bread')]).toEqual(['running', true])
  })
})

describe('voice: any wording, read by an AI', () => {
  const OPEN: VoiceOptions = { askBeforeClear: false, reads: () => 1 }
  /** The app with an AI that answers what it is told to; what it was asked, and what came of it. */
  function shell(w: ReturnType<typeof world>, opts: VoiceOptions = OPEN) {
    const shown: VoiceReply[] = []
    const rooms: Room[] = []
    const acts: string[] = []
    const captured: [string, boolean][] = []
    const at = { now: T0, answer: null as null | string | (() => Promise<string>) }
    const voice = makeVoice({
      state: () => w.s, now: () => at.now, options: () => opts, show: (r) => shown.push(r),
      act: (actions) => actions.forEach((a) => (acts.push(a.type), w.run(a, at.now))),
      capture: (line, landed, start) => {
        captured.push([line, start])
        w.run({ type: 'entry/capture', text: line, start }, at.now)
        landed([{ type: 'entry/delete', id: w.s.entries.find((e) => e.title === line)!.id }])
      },
      understand: async (room) => {
        rooms.push(room)
        const answer = typeof at.answer === 'function' ? await at.answer() : at.answer
        return answer === null ? null : stepsOf(answer, room)
      },
    })
    const title = () => [...w.s.entries, ...w.s.leisure].find((x) => x.id === (w.s.desk.block?.entryId ?? w.s.desk.block?.leisureId))?.title ?? null
    /** Says it, with this for the AI's answer: tasks and choices by their names, in braces. */
    const says = async (line: string, answer: string | null) => {
      const r = hear(voice.state, line, w.s, at.now, opts).reply
      const list = r.kind === 'ask' ? r.room.tasks : []
      const own = r.kind === 'ask' ? (r.room.asking?.options ?? []) : []
      at.answer = answer && answer.replace(/\{([^}]+)\}/g, (_, t) => String((answer.startsWith('pick') ? own : list).findIndex((x) => x.title === t) + 1))
      return voice.hear(line)
    }
    return { voice, shown, rooms, acts, captured, at, title, says }
  }

  it('goes where the AI says, in whatever words it was asked for', async () => {
    const w = world()
    const v = shell(w)
    await v.says('footwork, I guess', 'go {Footwork drills}')
    expect(v.title()).toBe('Footwork drills')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'act', says: 'On Footwork drills' })
    await v.says('take me back to the other thing', 'back')
    expect(v.title()).toBe('Review lease renewal')
    await v.says('hang on, the phone', 'pause')
    expect(w.s.desk.status).toBe('paused')
    await v.says("alright I'm here again", 'resume')
    expect(w.s.desk.status).toBe('running')
    await v.says('oh no, undo it', 'undo')
    expect(w.s.desk.status).toBe('paused')
  })

  it('of two places in one breath goes to the first, where the second is for later', async () => {
    const w = world()
    const v = shell(w)
    // By the book, and nobody is asked.
    await v.voice.hear('switch to the dishes and then footwork')
    expect([v.title(), v.rooms.length]).toEqual(['Do the dishes', 0])
    await v.says('footwork for now, after that the lease', 'go {Footwork drills}\ngo {Review lease renewal}')
    expect(v.title()).toBe('Footwork drills')
    // Said to be put right, the last one is the one.
    await v.says('the dishes, no, wait, the lease', 'go {Do the dishes}\ngo {Review lease renewal}')
    expect(v.title()).toBe('Review lease renewal')
    // Any other two things are both done.
    await v.says('hold it there and then put eggs on the list', 'pause\nadd eggs')
    expect([w.s.desk.status, v.captured.at(-1)?.[0]]).toEqual(['paused', 'eggs'])
  })

  it('acts at once on a command by the book, and asks nobody', async () => {
    const w = world()
    const v = shell(w)
    await v.voice.hear('pause')
    await v.voice.hear('resume')
    await v.voice.hear('switch to the dishes')
    expect(v.title()).toBe('Do the dishes')
    expect(v.rooms).toEqual([])
  })

  it('tells it the desk, the task before, and what was just done', async () => {
    const w = world()
    const v = shell(w)
    await v.voice.hear('switch to the dishes')
    v.at.now += 6_000
    await v.says('no, not that one', 'undo')
    const [room] = v.rooms
    expect(room.tasks[0].title).toBe('Do the dishes')
    expect(room.desk).toMatch(/^On the desk: task 1, running, \d+ min left\. Before it: task 2\.$/)
    expect(room.did).toBe('On Do the dishes, 6 seconds ago')
    expect(v.title()).toBe('Review lease renewal')
  })

  it('reads whatever is said right after it did something: that may have been wrong', async () => {
    const w = world()
    const v = shell(w, { ...OPEN, reads: (_words, _names, righting) => (righting ? 0 : null) })
    await v.says('no no I said footwork', 'go {Footwork drills}')
    expect(v.rooms).toEqual([])
    await v.voice.hear('switch to the dishes')
    v.at.now += 9_000
    await v.says('no no I said footwork', 'go {Footwork drills}')
    expect(v.title()).toBe('Footwork drills')
    v.at.now += 16_000
    await v.says('no no I said the dishes', 'go {Do the dishes}')
    expect([v.rooms.length, v.title()]).toEqual([1, 'Footwork drills'])
  })

  it('asks first when it was hardly likely to be meant so', async () => {
    const w = world()
    const v = shell(w, { ...OPEN, reads: () => 0.03 })
    await v.says('be right back, chat', 'pause')
    expect([w.s.desk.status, v.shown.at(-1)]).toEqual(['running', expect.objectContaining({ kind: 'confirm', says: 'Pause?' })])
    await v.voice.hear('yes')
    expect(w.s.desk.status).toBe('paused')
    v.at.now += 60_000
    await v.says('footwork, that was a thing', 'go {Footwork drills}')
    expect([v.title(), v.shown.at(-1)]).toEqual(['Review lease renewal', expect.objectContaining({ kind: 'choose', options: [expect.objectContaining({ title: 'Footwork drills' })] })])
    await v.voice.hear('yes')
    expect(v.title()).toBe('Footwork drills')
    // A line that is no surer wants more at steady; one that is likely acts at both.
    for (const [sure, likely, asks] of [['eager', 0.1, false], ['steady', 0.1, true], ['steady', 0.5, false], ['careful', 0.99, true]] as const) {
      const x = shell(world(), { ...OPEN, sure, reads: () => likely })
      await x.says('hang on, the phone', 'pause')
      expect([sure, likely, x.shown.at(-1)?.kind]).toEqual([sure, likely, asks ? 'confirm' : 'act'])
    }
  })

  it('takes back only what it did lately, and asks when that is a while ago', async () => {
    const w = world()
    const v = shell(w)
    await v.says('control z, control z, oh thank god', 'undo')
    expect(v.shown).toEqual([])
    await v.voice.hear('switch to the dishes')
    v.at.now += 5 * 60_000
    await v.says('control z, control z, oh thank god', 'undo')
    expect([v.title(), v.shown.at(-1)]).toEqual(['Do the dishes', expect.objectContaining({ kind: 'confirm', says: 'Undo that?' })])
    await v.voice.hear('yes')
    expect(v.title()).toBe('Review lease renewal')
  })

  it('does nothing with talk, and shows nothing', async () => {
    const w = world()
    const v = shell(w)
    const before = w.s
    expect(await v.says('did you see what she wrote', 'none')).toEqual({ kind: 'none' })
    // Nor when nothing answered.
    expect(await v.says('did you see what she wrote', null)).toEqual({ kind: 'none' })
    expect(v.shown).toEqual([])
    expect(w.s).toBe(before)
  })

  it('asks which when two fit, and takes the answer in any words', async () => {
    const w = world()
    const v = shell(w)
    await v.says('time for the gate', "go {Baldur's Gate 3} {Baldur's Gate stream}")
    expect(v.shown.at(-1)).toMatchObject({ kind: 'choose', options: [{ title: "Baldur's Gate 3" }, { title: "Baldur's Gate stream" }] })
    await v.says('oh go to the one I play myself', "pick {Baldur's Gate 3}")
    expect(v.rooms.at(-1)!.asking).toMatchObject({ says: 'Which one?', yes: false, options: [{ title: "Baldur's Gate 3" }, { title: "Baldur's Gate stream" }] })
    expect(v.title()).toBe("Baldur's Gate 3")
  })

  it('goes by the later of two answers that are read at once, whichever comes back first', async () => {
    for (const first of [0, 1]) {
      const v = shell(world())
      await v.says('time for the gate', "go {Baldur's Gate 3} {Baldur's Gate stream}")
      const [read, back] = [v.voice.state.window as { options: { id: string }[] }, [] as (() => void)[]]
      const how = (n: number) => ({ read: () => new Promise<Step[]>((r) => back.push(() => r([{ do: 'pick', n: [n] }]))) })
      expect(read.options).toHaveLength(2)
      const one = v.voice.hear('oh go to the one I play myself', how(1))
      const two = v.voice.hear('hm, let me rather watch somebody', how(2))
      await new Promise((r) => setTimeout(r))
      for (const i of [first, 1 - first]) (back[i](), await [one, two][i])
      expect(v.title(), `${first}`).toBe("Baldur's Gate stream")
    }
  })

  it('leaves the choices up when what was said is none of an answer', async () => {
    const w = world()
    const v = shell(w)
    await v.says('time for the gate', "go {Baldur's Gate 3} {Baldur's Gate stream}")
    await v.says('hey, dinner is ready', 'none')
    expect(v.voice.state.window).toMatchObject({ kind: 'choose' })
    await v.voice.hear('the second one')
    expect(v.title()).toBe("Baldur's Gate stream")
  })

  it('asks when it is not sure, and does it on a yes in any words', async () => {
    const w = world()
    const v = shell(w)
    await v.says('hold on a second', 'pause?')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Pause?' })
    expect(w.s.desk.status).toBe('running')
    await v.says('yeah why not', 'yes')
    expect(w.s.desk.status).toBe('paused')
    await v.says('hm, footwork', 'go {Footwork drills}?')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'choose', says: 'Did you mean Footwork drills?' })
    await v.voice.hear('no')
    expect(v.title()).toBe('Review lease renewal')
  })

  it('in doubt about what would change nothing, takes it for talk', async () => {
    const w = world()
    const v = shell(w)
    for (const [line, answer] of [["okay I'm back, sorry", 'resume?'], ['enough of a break', 'work?'], ['oh no, not that', 'undo?'], ['the lease is what I am at', 'go {Review lease renewal}?']]) expect(await v.says(line, answer)).toEqual({ kind: 'none' })
    expect(v.shown).toEqual([])
    // Sure of it, it says how things stand.
    await v.says("okay I'm back", 'resume')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'say', says: 'Already going' })
    w.run({ type: 'desk/pause' })
    await v.says("okay I'm back, sorry", 'resume?')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Start the clock?' })
  })

  it('says how the day went, and how long one task had of it', async () => {
    const w = world()
    const v = shell(w)
    // The gift is yesterday's.
    w.s = { ...w.s, tokens: w.s.tokens.map((c) => ({ ...c, at: c.at - 24 * 60 * 60_000 })) }
    await v.says('did I even do anything today', 'today')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'say', says: 'Nothing yet today' })
    v.at.now += 65 * 60_000
    w.run({ type: 'desk/tick' }, v.at.now)
    await v.says('footwork for a bit', 'go {Footwork drills}')
    v.at.now += 10 * 60_000
    await v.says('dishes are finished too', 'done {Do the dishes}')
    await v.says('so how did today go', 'today')
    expect((v.shown.at(-1) as { says: string }).says).toMatch(/^Today: 1 h 5 min of focus, 1 cleared$/)
    await v.says('how long was I on the footwork', 'today {Footwork drills}')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'say', says: 'Footwork drills today: 10 min' })
    await v.says('and the gate', "today {Baldur's Gate 3}")
    expect(v.shown.at(-1)).toMatchObject({ kind: 'say', says: "No time on Baldur's Gate 3 today" })
    // Asked about, the desk is as it was.
    expect(v.title()).toBe('Footwork drills')
  })

  it('told to be careful, asks before it does what an AI made of other words, and never before a command by the book', async () => {
    const w = world()
    const v = shell(w, { ...OPEN, sure: 'careful' })
    await v.says('hang on, the phone', 'pause')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Pause?' })
    expect(w.s.desk.status).toBe('running')
    await v.voice.hear('yes')
    expect(w.s.desk.status).toBe('paused')
    await v.voice.hear('resume')
    expect(w.s.desk.status).toBe('running')
    await v.says('footwork, I guess', 'go {Footwork drills}')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'choose', says: 'Did you mean Footwork drills?' })
    // The answer to its own question it takes as it is.
    await v.says('yeah that is the one', 'yes')
    expect(v.title()).toBe('Footwork drills')
  })

  it('offers to start what is on no list, and puts it on the desk on a yes', async () => {
    const w = world()
    const v = shell(w)
    await v.says('time to bake some bread', 'new Bake bread')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Not on your list. Start "Bake bread"?' })
    expect(v.captured).toEqual([])
    await v.voice.hear('yes')
    expect(v.captured).toEqual([['Bake bread', true]])
    expect(v.title()).toBe('Bake bread')
  })

  it('does two things said in one breath, and takes them back one at a time', async () => {
    const w = world()
    const v = shell(w)
    await v.says('finished here, now footwork', 'done\ngo {Footwork drills}')
    expect(w.entry('Review lease renewal').doneAt).not.toBeNull()
    expect(v.title()).toBe('Footwork drills')
    await v.voice.hear('undo')
    expect(v.title()).not.toBe('Footwork drills')
    await v.voice.hear('undo')
    expect(w.entry('Review lease renewal').doneAt).toBeNull()
  })

  it('stops at a question, and does the rest of the breath once that is answered with a yes', async () => {
    for (const [answer, ai] of [['yes', null], ['yeah that is right', 'yes']] as const) {
      const w = world()
      const v = shell(w, { ...OPEN, askBeforeClear: true })
      await v.says('finished here, now footwork', 'done\ngo {Footwork drills}')
      expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Clear Review lease renewal?' })
      expect(v.title()).toBe('Review lease renewal')
      await v.says(answer, ai)
      expect([w.entry('Review lease renewal').doneAt !== null, v.title()]).toEqual([true, 'Footwork drills'])
    }
    // A no is a no to all of it, and so is a yes that comes too late.
    const w = world()
    const v = shell(w, { ...OPEN, askBeforeClear: true })
    await v.says('finished here, now footwork', 'done\ngo {Footwork drills}')
    await v.voice.hear('no')
    await v.voice.hear('yes')
    expect([w.entry('Review lease renewal').doneAt, v.title()]).toEqual([null, 'Review lease renewal'])
  })

  it('clears what was on the desk when it was said, whatever is there by the time it is done', async () => {
    const w = world()
    const v = shell(w)
    await v.says("I'm gonna do the dishes now, the lease thing is finished", 'go {Do the dishes}\ndone')
    expect([w.entry('Review lease renewal').doneAt !== null, w.entry('Do the dishes').doneAt, v.title()]).toEqual([true, null, 'Do the dishes'])
    // Gone from the list meanwhile.
    let land = (_: string) => {}
    v.at.answer = () => new Promise((r) => (land = r))
    const late = v.voice.hear('that one is finished as well')
    w.run({ type: 'leisure/clear', id: 'none' } as never)
    w.run({ type: 'entry/delete', id: w.entry('Do the dishes').id })
    land('done')
    await late
    expect(w.s.entries.every((e) => e.title === 'Review lease renewal' || e.doneAt === null)).toBe(true)
  })

  it('clears the task behind a rest when "done" comes with its name, and what else is done there is the chore', async () => {
    for (const [line, off, chore] of [['the lease is finished, finally', true, false], ['okay, that is finished', false, true], ['the trash is all done', false, true]] as const) {
      const w = world()
      w.run({ type: 'settings/update', patch: { chores: { ...w.s.settings.chores, on: true } } } as Action)
      w.run({ type: 'chore/add', title: 'Take out the trash' } as Action)
      w.run({ type: 'desk/skip' }, T0 + 60_000)
      const v = shell(w)
      v.at.now = T0 + 90_000
      expect(w.s.desk.block?.kind).toBe('rest')
      await v.says(line, 'done')
      expect([line, w.entry('Review lease renewal').doneAt !== null, w.s.chores.some((c) => !!c.doneAt)]).toEqual([line, off, chore])
    }
  })

  it('once the breath has gone on to another task, asks which of the two is finished, unless it is named', async () => {
    const w = world()
    const v = shell(w)
    await v.says('start the dishes, no wait, already finished', 'go {Do the dishes}\ndone')
    expect([v.title(), w.entry('Review lease renewal').doneAt, v.shown.at(-1)]).toEqual(['Do the dishes', null, expect.objectContaining({ kind: 'confirm', says: 'Clear Review lease renewal?' })])
    const x = world()
    const u = shell(x)
    await u.says('dishes now, the lease is through', 'go {Do the dishes}\ndone')
    expect([u.title(), x.entry('Review lease renewal').doneAt !== null]).toEqual(['Do the dishes', true])
    // The other way round it was said of the desk as it stands.
    const y = world()
    const t = shell(y)
    await t.says('finished with this, dishes now', 'done\ngo {Do the dishes}')
    expect([t.title(), y.entry('Review lease renewal').doneAt !== null]).toEqual(['Do the dishes', true])
  })

  it('asks about what it barely heard, beside the task that sounds like it, and not where the words name the task', async () => {
    const blurred = async (line: string, answer: string, sure: number, opts: VoiceOptions = OPEN) => {
      const w = world()
      w.run({ type: 'entry/capture', text: 'IEM 12/23' })
      const v = shell(w, opts)
      const list = hear(v.voice.state, line, w.s, T0, opts).reply
      const tasks = list.kind === 'ask' ? list.room.tasks : []
      v.at.answer = answer.replace(/\{([^}]+)\}/g, (_, t) => String(tasks.findIndex((x) => x.title === t) + 1))
      const r = await v.voice.hear({ text: line, plain: line, strain: 0.98, sure })
      return [r.kind, r.kind === 'choose' ? r.options.map((o) => o.title) : 'says' in r ? r.says : null]
    }
    const [gate, feet] = ["Baldur's Gate 3", 'Footwork drills']
    expect(await blurred('Foe work, foe work.', `go {${gate}}`, 0.22)).toEqual(['choose', [feet, gate]])
    expect(await blurred('Foe work, foe work.', `go {${gate}}`, 0.6)).toEqual(['act', `On ${gate}`])
    // With nothing on the list like it, or only a word in passing: that one alone, with a yes to give.
    expect(await blurred('Like dang, let us get it.', `go {${gate}}`, 0.3)).toEqual(['choose', [gate]])
    expect(await blurred('And then foe work was all he ever wanted.', `go {${gate}}`, 0.3)).toEqual(['choose', [gate]])
    // Named, or as good as: done at once, a name of two letters where it sounds the same.
    expect(await blurred('Honestly I would rather do footwork.', `go {${feet}}`, 0.2)).toEqual(['act', `On ${feet}`])
    expect(await blurred('Bowl ders gate, come on.', `go {${gate}}`, 0.2)).toEqual(['act', `On ${gate}`])
    expect(await blurred('Um, IM.', 'go {IEM 12/23}', 0.34)).toEqual(['act', 'On IEM 12/23'])
    // What moves the desk without a name, and what goes on the list, is asked about; how things stand is only told.
    expect(await blurred('Hold it there a sec.', 'pause', 0.3)).toEqual(['confirm', 'Pause?'])
    expect(await blurred('Remember the eggs.', 'add buy eggs', 0.3)).toEqual(['confirm', 'Add buy eggs?'])
    expect((await blurred('How long do I have here.', 'what', 0.3))[0]).toBe('say')
    // Steady wants to have heard it better.
    expect(await blurred('Hold it there a sec.', 'pause', 0.45)).toEqual(['act', 'Paused'])
    expect(await blurred('Hold it there a sec.', 'pause', 0.45, { ...OPEN, sure: 'steady' })).toEqual(['confirm', 'Pause?'])
  })

  it('clears the task a rest interrupts when that is named, and never the chore for it', async () => {
    const w = world()
    const v = shell(w)
    w.run({ type: 'chore/add', title: 'Water the plants' })
    w.run({ type: 'desk/skip' })
    expect(w.s.desk.block?.chore).toBeTruthy()
    await v.says('the lease review is finished', 'done {Review lease renewal}')
    expect([w.entry('Review lease renewal').doneAt !== null, w.s.chores[0].doneAt ?? null]).toEqual([true, null])
  })

  it('asks when two fit what is finished', async () => {
    const w = world()
    w.run({ type: 'entry/capture', text: 'Call the bank' })
    w.run({ type: 'entry/capture', text: 'Call the dentist' })
    const v = shell(w)
    await v.says('okay the call is finished', `done ${['Call the bank', 'Call the dentist'].map((t) => `{${t}}`).join(' ')}`)
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Clear Call the bank?' })
  })

  it('takes a new task back that it started, and a line that is still with the clerk', async () => {
    const w = world()
    const v = shell(w)
    await v.says("I'm gonna bake some bread", 'new Bake bread')
    await v.voice.hear('yes')
    expect(v.title()).toBe('Bake bread')
    await v.voice.hear('undo')
    expect([v.title(), w.s.entries.some((e) => e.title === 'Bake bread')]).toEqual(['Review lease renewal', false])
  })

  it('takes both of two lines back, though the first landed after the second was said', async () => {
    const w = world()
    const waiting: (() => void)[] = []
    const voice = makeVoice({
      state: () => w.s, now: () => T0, options: () => OPEN, show: () => {}, act: (actions) => actions.forEach((a) => w.run(a)),
      capture: (line, landed) => void waiting.push(() => { w.run({ type: 'entry/capture', text: line }); landed([{ type: 'entry/delete', id: w.entry(line).id }]) }),
      understand: async () => [{ do: 'add', text: 'buy eggs' }, { do: 'add', text: 'put the laundry away' }],
    })
    await voice.hear('we are out of eggs, and the laundry has to go away later')
    waiting.forEach((land) => land())
    await voice.hear('undo')
    await voice.hear('undo')
    expect(w.s.entries.map((e) => e.title)).not.toEqual(expect.arrayContaining(['buy eggs']))
    expect(w.s.entries.map((e) => e.title)).not.toEqual(expect.arrayContaining(['put the laundry away']))
  })

  it('takes back all of a breath, also where its end has no way back', async () => {
    const w = world()
    const v = shell(w)
    await v.says("that one's finished, I'm done for today", 'done\nstop')
    expect(w.s.desk.status).toBe('idle')
    await v.voice.hear('undo')
    await v.voice.hear('undo')
    expect(w.entry('Review lease renewal').doneAt).toBeNull()
    // Back to the one it came from, not to what was left last on the way.
    const x = world()
    x.run({ type: 'desk/select', entryId: x.entry('Do the dishes').id, ledgerId: x.entry('Do the dishes').ledgerId })
    x.run({ type: 'desk/select', entryId: x.entry('Review lease renewal').id, ledgerId: x.entry('Review lease renewal').ledgerId })
    const u = shell(x)
    await u.says('go back to the other one and mark it done', 'back\ndone {Do the dishes}')
    expect([x.entry('Do the dishes').doneAt !== null, x.entry('Review lease renewal').doneAt]).toEqual([true, null])
    await u.voice.hear('undo')
    await u.voice.hear('undo')
    expect([x.entry('Do the dishes').doneAt, u.title()]).toEqual([null, 'Review lease renewal'])
  })

  it('leaves a clock that stood standing, once a break or the end of the day is taken back', async () => {
    for (const [words, answer] of [['I need a break', 'rest'], ["okay I'm done working for today", 'stop']]) {
      const w = world()
      w.run({ type: 'desk/pause' })
      const v = shell(w)
      await v.says(words, answer)
      await v.voice.hear('undo')
      expect([w.s.desk.status, v.title()], answer).toEqual(['paused', 'Review lease renewal'])
    }
  })

  it('waits for the name after half of a switch, and asks nobody meanwhile', async () => {
    const w = world()
    const v = shell(w)
    await v.says('switch to the', 'back')
    expect([v.rooms.length, v.voice.state.window?.kind]).toEqual([0, 'half'])
    v.at.now += 1500
    await v.says('dishes', 'none')
    expect([v.rooms.length, v.title()]).toEqual([0, 'Do the dishes'])
  })

  it('"switch to the", a breath and "second one" answers what it asked, and a name of its own is one all the same', () => {
    const w = world()
    for (const [then, title] of [['the second one', "Baldur's Gate stream"], ['two', "Baldur's Gate stream"], ['stream', "Baldur's Gate stream"], ['dishes', 'Do the dishes']] as const) {
      const asked = say(w.s, ["switch to Baldur's Gate"])
      const options = asked.v.window?.kind === 'choose' ? asked.v.window.options.map((o) => o.title) : []
      const half = hear(asked.v, 'switch to the', w.s, T0 + 2_000, EAGER)
      expect([half.reply.kind, half.v.window?.kind]).toEqual(['none', 'half'])
      const { reply } = hear(half.v, then, w.s, T0 + 4_000, EAGER)
      expect(reply, then).toMatchObject({ kind: 'act', says: expect.stringContaining(title === 'Do the dishes' ? title : options[1]) })
    }
    // With nothing it asked there is no second one.
    const half = hear(VOICE_START, 'switch to the', w.s, T0, EAGER)
    expect(hear(half.v, 'second one', w.s, T0 + 2_000, EAGER).reply.kind).not.toBe('act')
  })

  it('goes on looking for a name through what else is said, until "never mind"', async () => {
    const give: ((x: string) => void)[] = []
    const looking = async (between: string) => {
      give.length = 0
      const w = world()
      const v = shell(w)
      v.at.answer = () => new Promise((r) => give.push(r))
      const first = v.voice.hear('switch to the soapy water thing')
      v.at.now += 500
      const other = v.voice.hear(between)
      give[1]?.('none')
      await other
      give[0]('go 2')
      return [(await first).kind, v.title()]
    }
    expect(await looking('she is coming at six')).toEqual(['act', 'Do the dishes'])
    expect(await looking('never mind')).toEqual(['none', 'Review lease renewal'])
    // The filter is asked of it as at any other time: most of what a room says goes no further.
    const asked: [string, boolean][] = []
    const v = shell(world(), { ...OPEN, reads: (words, _, righting) => (asked.push([words, righting]), null) })
    v.at.answer = () => new Promise(() => {})
    void v.voice.hear('switch to the soapy water thing')
    await v.voice.hear('she is coming at six')
    expect([v.rooms.length, asked]).toEqual([1, [['she is coming at six', false]]])
    // The wake phrase waits for its command as patiently.
    const w = world()
    const c = shell(w, { ...OPEN, phrase: 'hey tomato' })
    await c.voice.hear('hey tomato')
    await c.says('um', 'none')
    await c.voice.hear('pause')
    expect(w.s.desk.status).toBe('paused')
  })

  it('does both of two things said while the first is still being read, and the later one where they differ', async () => {
    const two = async (first: string, second: string, answers: [string, string], order = [0, 1]) => {
      const w = world()
      const v = shell(w)
      const give: ((x: string) => void)[] = []
      v.at.answer = () => new Promise((r) => give.push(r))
      const said = [v.voice.hear(first), v.voice.hear(second)]
      for (const i of order) {
        give[i]?.(answers[i].replace(/\{([^}]+)\}/g, (_, t) => String(v.rooms[i].tasks.findIndex((x) => x.title === t) + 1)))
        await said[i]
      }
      return [v.title(), v.captured.map(([line]) => line)]
    }
    expect(await two('I am off to the dishes', 'no wait, footwork', ['go {Do the dishes}', 'go {Footwork drills}'])).toEqual(['Footwork drills', []])
    // Whichever is read first.
    expect(await two('I am off to the dishes', 'no wait, footwork', ['go {Do the dishes}', 'go {Footwork drills}'], [1, 0])).toEqual(['Footwork drills', []])
    for (const order of [[0, 1], [1, 0]]) expect(await two('I am off to the dishes', 'and I need to buy soap', ['go {Do the dishes}', 'add buy soap'], order)).toEqual(['Do the dishes', ['buy soap']])
    expect(await two('I am off to the dishes', 'never mind', ['go {Do the dishes}', 'none'])).toEqual(['Review lease renewal', []])
  })

  it('offers those that fit a name at once, however many there are, and reads what is said to that in any words', async () => {
    const w = world()
    for (let i = 1; i < 9; i++) w.run({ type: 'entry/capture', text: `Read chapter ${i} of the biology book` })
    const v = shell(w)
    await v.says('switch to chapter', 'none')
    expect([v.rooms.length, v.shown.at(-1)]).toEqual([0, expect.objectContaining({ kind: 'choose', says: 'More than five: say more of the name, or pick one' })])
    await v.voice.hear('chapter three')
    expect(v.title()).toBe('Read chapter 3 of the biology book')
    await v.voice.hear('switch to chapter')
    // One of them that is not among the five shown.
    await v.says('the last one, eight I think it is', 'go {Read chapter 8 of the biology book}')
    expect([v.rooms.at(-1)!.asking!.options.length, v.title()]).toEqual([5, 'Read chapter 8 of the biology book'])
  })

  it('leaves what is said to another assistant alone, also with a question on the screen', async () => {
    const w = world()
    const v = shell(w)
    await v.voice.hear("switch to Baldur's Gate")
    expect(v.shown.at(-1)).toMatchObject({ kind: 'choose' })
    await v.says('Alexa, turn off the kitchen light', 'pick 1')
    await v.says('and the hallway too', 'pick 1')
    expect([v.rooms, v.title()]).toEqual([[], 'Review lease renewal'])
  })

  it('asks before it starts a clock or ends a rest in doubt, and at careful before anything', async () => {
    const paused = world()
    paused.run({ type: 'desk/pause' })
    const a = shell(paused)
    await a.says('the lease thing, then', 'go {Review lease renewal}?')
    expect([a.shown.at(-1), paused.s.desk.status]).toEqual([{ kind: 'confirm', says: 'Start the clock?' }, 'paused'])
    await a.voice.hear('yes')
    expect(paused.s.desk.status).toBe('running')
    const resting = world()
    resting.run({ type: 'desk/skip' })
    const b = shell(resting)
    await b.says('the lease thing, then', 'go {Review lease renewal}?')
    expect([b.shown.at(-1), resting.s.desk.block?.kind]).toEqual([{ kind: 'confirm', says: 'Skip the rest?' }, 'rest'])
    // A question on the screen is answered at careful as anywhere; what is no answer to it is asked about.
    const careful = world()
    const c = shell(careful, { ...OPEN, sure: 'careful' })
    await c.voice.hear("switch to Baldur's Gate")
    await c.says('she finished all of it yesterday', 'done')
    expect([c.shown.at(-1), careful.entry('Review lease renewal').doneAt]).toEqual([{ kind: 'confirm', says: 'Clear Review lease renewal?' }, null])
    // What it asked about, said in full instead of a yes, is one; anything else is asked about in its turn.
    await c.says('yep the lease thing is through', 'done {Review lease renewal}')
    expect(careful.entry('Review lease renewal').doneAt).not.toBeNull()
    await c.says('hang on, the phone', 'pause')
    expect([c.shown.at(-1), careful.s.desk.status]).toEqual([{ kind: 'confirm', says: 'Pause?' }, 'running'])
    await c.says('ugh, coffee first', 'rest')
    expect([c.shown.at(-1), careful.s.desk.block?.kind]).toEqual([{ kind: 'confirm', says: 'Take a rest?' }, 'focus'])
    await c.says('a rest, please, yes', 'rest')
    expect(careful.s.desk.block?.kind).toBe('rest')
    // Another new one is a question of its own.
    const d = shell(world())
    await d.says('time to bake some bread', 'new Bake bread')
    await d.says('I mean start cleaning the oven', 'new Clean the oven')
    expect([d.shown.at(-1), d.captured]).toEqual([{ kind: 'confirm', says: 'Not on your list. Start "Clean the oven"?' }, []])
  })

  it('asks nothing about the task that runs already, and says what a doubtful switch back would leave', async () => {
    const v = shell(world(), { ...OPEN, sure: 'careful' })
    await v.says('yeah the lease thing it is', 'go {Review lease renewal}')
    expect(v.shown).toEqual([])
    // Time on a ledger, with no task to name.
    const w = world()
    w.run({ type: 'desk/select', entryId: null, ledgerId: w.entry('Footwork drills').ledgerId })
    w.run({ type: 'desk/select', entryId: w.entry('Review lease renewal').id, ledgerId: w.entry('Review lease renewal').ledgerId })
    const u = shell(w)
    await u.says('take me back to the other thing', 'back?')
    expect(u.shown.at(-1)).toMatchObject({ kind: 'confirm', says: expect.stringMatching(/^Switch /) })
  })

  it('hears an answer that was begun while the question stood, and none that was begun after it', async () => {
    for (const [ago, title] of [[2_600, "Baldur's Gate 3"], [900, 'Review lease renewal']] as const) {
      const w = world()
      const v = shell(w)
      await v.voice.hear("switch to Baldur's Gate")
      const first = v.shown.at(-1) as { options: { title: string }[] }
      v.at.now += WINDOW_MS + 1_500
      const at = first.options.findIndex((o) => o.title === "Baldur's Gate 3") + 1
      await v.voice.hear({ text: `number ${at}`, plain: `number ${at}`, strain: 0, ago })
      expect(v.title(), `${ago} ms ago`).toBe(title)
    }
  })

  it('says what wakes it, with a phrase of your own', async () => {
    const v = shell(world(), { ...OPEN, phrase: 'hey tomato' })
    await v.says('hey tomato be quiet for a while', 'sleep?')
    await v.voice.hear('yes')
    expect(v.shown.at(-1)).toMatchObject({ says: 'Asleep: say hey tomato, wake up' })
  })

  it('is told of the couch, and of whatever the words name, however long the list', async () => {
    const w = world()
    w.run({ type: 'entry/capture', text: 'Kombucha batch' })
    w.run({ type: 'entry/capture', text: 'Repaint the garden fence' })
    for (const e of w.s.entries) e.createdAt = T0 - 90 * 86_400_000
    for (let i = 0; i < 130; i++) w.run({ type: 'entry/capture', text: `Errand ${i}` })
    w.s.entries.at(-1)!.createdAt = T0 + 60_000
    const v = shell(w)
    for (const line of ['I wanna play my game', 'okay, garden fence time', 'learning com bucha, go to that']) await v.says(line, 'none')
    const told = v.rooms.map((r) => r.tasks.map((t) => t.title))
    expect(told.map((t) => t.length)).toEqual([120, 120, 120])
    for (const t of told) expect(t).toEqual(expect.arrayContaining(["Baldur's Gate 3", 'Errand 129', 'Review lease renewal']))
    expect([told[1], told[2]]).toEqual([expect.arrayContaining(['Repaint the garden fence']), expect.arrayContaining(['Kombucha batch'])])
  })

  it('takes a break early, ends the session, and gives either back', async () => {
    const w = world()
    const v = shell(w)
    v.at.now += 9 * 60_000
    const left = blockView(w.s, v.at.now)?.remainingMs
    await v.says('I need five', 'rest')
    expect(w.s.desk.block?.kind).toBe('rest')
    v.at.now += 20_000
    await v.voice.hear('undo')
    // Where it was, not a new block.
    expect([w.s.desk.block?.kind, v.title(), blockView(w.s, v.at.now)?.remainingMs]).toEqual(['focus', 'Review lease renewal', left])
    await v.says('that is it for today', 'stop')
    expect(w.s.desk.status).toBe('idle')
    await v.voice.hear('undo')
    expect(v.title()).toBe('Review lease renewal')
  })

  it('clears another task only when it was named, and asks where it was only described', async () => {
    const w = world()
    const v = shell(w)
    await v.says('dishes are finished too', 'done {Do the dishes}')
    expect(w.entry('Do the dishes').doneAt).not.toBeNull()
    await v.says('and the dancing thing I did yesterday', 'done {Footwork drills}')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'confirm', says: 'Clear Footwork drills?' })
    expect(w.entry('Footwork drills').doneAt).toBeNull()
  })

  it('lets an answer go that comes after something else was done, said or by hand', async () => {
    const w = world()
    const v = shell(w)
    let land = (_: string) => {}
    v.at.answer = () => new Promise((r) => (land = r))
    const late = v.voice.hear('footwork, I guess')
    await v.voice.hear('switch to the dishes')
    land('go 1')
    expect(await late).toEqual({ kind: 'none' })
    expect(v.title()).toBe('Do the dishes')
    v.at.answer = () => new Promise((r) => (land = r))
    const later = v.voice.hear('footwork, I guess')
    w.run({ type: 'desk/pause' })
    land('go 1')
    await later
    expect([w.s.desk.status, v.title()]).toEqual(['paused', 'Do the dishes'])
  })

  it('is asked nothing while asleep, of a whole speech, without the wake phrase, or where the filter says no', async () => {
    const w = world()
    const v = shell(w)
    await v.voice.hear('go to sleep')
    await v.voice.hear('footwork, I guess')
    await v.voice.hear('wake up')
    await v.voice.hear(`well ${'and then some more of it '.repeat(12)}`)
    expect(v.rooms).toEqual([])
    // A few changes in one breath, or a word to its makers, may take many words: where the filter finds that likely.
    const long = `well ${'and then some more of it '.repeat(6)}`
    const half = shell(world(), { ...OPEN, reads: () => 0.4 })
    await half.voice.hear(long)
    expect(half.rooms).toEqual([])
    await v.voice.hear(long)
    expect(v.rooms.length).toBe(1)
    const called = shell(world(), { ...OPEN, phrase: 'hey tomato' })
    await called.voice.hear('footwork, I guess')
    expect(called.rooms).toEqual([])
    await called.says('hey tomato footwork, I guess', 'go {Footwork drills}')
    expect(called.rooms[0].words).toBe('footwork, I guess')
    const asked: [string, string[]][] = []
    const shut = shell(world(), { ...OPEN, reads: (words, names) => (asked.push([words, names]), null) })
    await shut.voice.hear('footwork, I guess')
    expect(shut.rooms).toEqual([])
    expect(asked[0][1]).toEqual(expect.arrayContaining(['footwork', 'dishes', 'lease']))
  })

  it('without one it is as it was: only the commands by the book', async () => {
    const w = world()
    const v = shell(w, EAGER)
    await v.voice.hear('footwork, I guess')
    expect([v.rooms, v.shown, v.title()]).toEqual([[], [], 'Review lease renewal'])
  })

  it('looks for a name nothing matched with everything in view, and says so when there is none', async () => {
    const w = world()
    const v = shell(w)
    await v.says('switch to the kitchen thing', 'go {Do the dishes}')
    expect(v.title()).toBe('Do the dishes')
    await v.says('switch to the moon landing', 'none')
    expect(v.shown.at(-1)).toMatchObject({ kind: 'say', says: 'No task like "the moon landing"' })
  })
})

describe('a task by the name an agent was given', () => {
  function tasks(lines: string[], couch: string[] = [], onDesk?: string) {
    let n = 0
    let s: MayorlyState = { ...sampleState(T0, () => `t${++n}`), entries: [], leisure: [] }
    const run = (a: Action) => (s = reduce(s, a, { now: T0, newId: () => `t${++n}`, random: () => 0.5, device: 'here' }).state)
    for (const text of lines) run({ type: 'entry/capture', text })
    for (const title of couch) run({ type: 'leisure/add', title })
    if (onDesk) run({ type: 'desk/select', entryId: s.entries.find((e) => e.title === onDesk)!.id })
    return s
  }
  const titles = (a: Asked) => {
    const of = (f: { kind: string; entry?: { title: string }; item?: { title: string } }) => f.entry?.title ?? f.item!.title
    return [a.kind, ...('task' in a ? [of(a.task)] : 'tasks' in a ? a.tasks.map(of).sort() : [])]
  }

  it('starts only a title that holds the whole name', () => {
    const s = tasks(['Chapter 2', 'Email Mike about the lease', 'Restaurant booking', 'Book flights to Rome'], ["Baldur's Gate 3", "Baldur's Gate stream"])
    expect(titles(taskAsked(s, 'Baldur\u2019s Gate three'))).toEqual(['one', "Baldur's Gate 3"])
    expect(titles(taskAsked(s, 'the lease email to Mike'))).toEqual(['one', 'Email Mike about the lease'])
    expect(titles(taskAsked(s, 'booking the restaurant'))).toEqual(['one', 'Restaurant booking'])
    // Not one letter, one word or one number away from what was asked for: those are offered, and nothing starts.
    expect(titles(taskAsked(s, 'Chapter 3'))[0]).not.toBe('one')
    expect(titles(taskAsked(s, 'Email Sarah'))[0]).not.toBe('one')
    expect(titles(taskAsked(s, 'rest'))[0]).not.toBe('one')
    expect(titles(taskAsked(s, "Baldur's Gate"))).toEqual(['many', "Baldur's Gate 3", "Baldur's Gate stream"])
    expect(titles(taskAsked(s, 'the moon landing'))).toEqual(['none'])
    expect(titles(taskAsked(s, '  '))).toEqual(['none'])
  })

  it('prefers the title that is the name to those that only begin with it, and asks between two alike', () => {
    expect(titles(taskAsked(tasks(['Report', 'Report for Ann']), 'report'))).toEqual(['one', 'Report'])
    expect(titles(taskAsked(tasks(['Report for Ann', 'Write the report']), 'report'))).toEqual(['one', 'Report for Ann'])
    expect(titles(taskAsked(tasks(['legal: Report', 'dance: Report', 'Report for Ann']), 'report'))).toEqual(['many', 'Report', 'Report'])
    // Beginning with a word that begins alike is not beginning with it.
    expect(titles(taskAsked(tasks(['Dishes for Ann', 'Buy a dish']), 'dish'))).toEqual(['many', 'Buy a dish', 'Dishes for Ann'])
  })

  it('counts the one on the desk like any other, and says when it is there already', () => {
    const s = tasks(['Write the report', 'Send the report'], [], 'Send the report')
    // To a person at the desk there is one other report to switch to; an agent asks which.
    expect(taskNamed(s, 'report')).toMatchObject({ kind: 'one', task: { entry: { title: 'Write the report' } } })
    expect(titles(taskAsked(s, 'report'))).toEqual(['many', 'Send the report', 'Write the report'])
    expect(titles(taskAsked(s, 'send the report'))).toEqual(['already', 'Send the report'])
    expect(taskNamed(s, 'send the report')).toMatchObject({ kind: 'already' })
  })

  it('reads Chinese, which has no spaces, full-width letters and accents', () => {
    const s = tasks(['给妈妈打电话', '写周报', '周一开会', 'Caf\u00e9 r\u00e9sum\u00e9'], ['博德之门3'])
    expect(titles(taskAsked(s, '打电话'))).toEqual(['one', '给妈妈打电话'])
    expect(titles(taskAsked(s, '周报'))).toEqual(['one', '写周报'])
    expect(titles(taskAsked(s, '博德之门 3'))).toEqual(['one', '博德之门3'])
    expect(titles(taskAsked(s, '周二开会'))[0]).not.toBe('one')
    // Japanese marks a letter as another: not an accent to fold away.
    expect([titled('カレンダー', 'カレンダー'), titled('カレンダー', 'ガレンダー')]).toEqual([true, false])
    expect(titles(taskAsked(s, 'cafe resume'))).toEqual(['one', 'Caf\u00e9 r\u00e9sum\u00e9'])
    expect(titles(taskAsked(s, 'ＣＡＦＥ'))).toEqual(['one', 'Caf\u00e9 r\u00e9sum\u00e9'])
  })

  it('reads a number however it is written, a Roman one too, on either side', () => {
    const s = tasks(['Part II of the essay', 'Read chapter 12'], ['GTA VI', 'Hades II', "Baldur's Gate 3", 'Final Fantasy X'])
    for (const [name, title] of [
      ['GTA 6', 'GTA VI'], ['gta six', 'GTA VI'], ['gta6', 'GTA VI'], ['Hades two', 'Hades II'], ['Baldurs Gate III', "Baldur's Gate 3"],
      ['final fantasy ten', 'Final Fantasy X'], ['part 2 of the essay', 'Part II of the essay'], ['chapter twelve', 'Read chapter 12'],
    ]) expect(titles(taskAsked(s, name)), name).toEqual(['one', title])
    expect(taskNamed(s, 'gta six')).toMatchObject({ kind: 'one', task: { item: { title: 'GTA VI' } } })
    expect(titles(taskAsked(s, 'GTA 5'))).toEqual(['near', 'GTA VI'])
    // I is a word, and one letter is a numeral only where a sequel's is.
    expect(['i mix x and v', 'x', 'season x'].map(digitsOf)).toEqual(['i mix x and 5', 'x', 'season 10'])
  })

  it('takes a number or a mark that says another thing for another name', () => {
    const s = tasks(['C++ homework', 'Day 2 of 3', 'Pack 3 boxes for room 2', 'Form 1040 for 2026'])
    for (const name of ['the C# homework', 'the C homework', 'Day 3', 'Day 3 of 2', 'pack 2 boxes for room 3']) expect(titles(taskAsked(s, name))[0], name).toBe('near')
    for (const [name, title] of [['homework', 'C++ homework'], ['day 2', 'Day 2 of 3'], ['boxes for room 2', 'Pack 3 boxes for room 2'], ['the 2026 form', 'Form 1040 for 2026'], ['form 1040', 'Form 1040 for 2026']]) expect(titles(taskAsked(s, name)), name).toEqual(['one', title])
    expect(taskNamed(s, 'day three').kind).toBe('none')
    // Both open: the very title is the one.
    expect(titles(taskAsked(tasks(['C++ homework', 'C# homework']), 'C# homework'))).toEqual(['one', 'C# homework'])
  })

  it('offers what is somewhat like it when no title holds the name, the most alike first', () => {
    const s = tasks(['Resume', 'Tax return', 'Grocery run', 'Fix the box', 'Call Mom', 'IEM 12/8', 'Email Mom the photos', '简历', '买菜'], ["Baldur's Gate 3", 'League of Legends'])
    for (const [name, ...near] of [
      ['the resume task', 'Resume'], ['updating my resume', 'Resume'], ['taxes', 'Tax return'], ['groceries', 'Grocery run'], ['the boxes', 'Fix the box'], ['IEM 12/08', 'IEM 12/8'],
      ['我的简历', '简历'], ['去买菜', '买菜'], ['BG3', "Baldur's Gate 3"], ['LoL', 'League of Legends'], ['calling mom', 'Call Mom', 'Email Mom the photos'],
    ]) expect(titles(taskAsked(s, name)), name).toEqual(['near', ...near])
    const first = (a: Asked) => (a as { tasks: { entry: { title: string } }[] }).tasks[0].entry.title
    expect(first(taskAsked(s, 'emailing mom photos'))).toBe('Email Mom the photos')
    expect(first(taskAsked(tasks(['Grocery list', 'Grocery run for the party']), 'groceries partying run'))).toBe('Grocery run for the party')
    expect(titles(taskAsked(s, 'the moon landing'))).toEqual(['none'])
    // A word said about any task, one of two letters, or a number that only begins like another is no likeness.
    const other = tasks(['Task board cleanup', 'Golf lesson', '1000 words of the essay'])
    for (const name of ['the budget task', 'go home', '100 squats']) expect(titles(taskAsked(other, name)), name).toEqual(['none'])
  })

  it('starts nothing when a small word, a ledger\'s name or a word that looks like a plural is all that makes it fit', () => {
    for (const [name, title] of [
      ['Part A', 'Part B'], ['plan A', 'Plan B for the launch'], ['plan a trip', 'Plan B trip'], ['check in', 'Check out the new CRM'], ['turn on the heater', 'Turn off the heater'], ['sign in for the race', 'Sign up for the race'],
      ['work out', 'WRK: Figure out the budget'], ['health insurance', 'HLT: Insurance for the car'], ['work on the page', 'WRK: Fix the login page'], ['the news', 'New lease'], ['plan', 'Book planes'],
    ]) {
      const s = tasks([], [])
      const ledger = /^(\w{3}): (.*)$/.exec(title)
      const id = ledger ? 'led' : null
      const at = { ...s, ledgers: ledger ? [{ ...s.ledgers[0], id: 'led', name: ledger[1] === 'WRK' ? 'Work' : 'Health', code: ledger[1] }] : s.ledgers }
      const one = reduce(at, { type: 'entry/add', title: ledger?.[2] ?? title, ledgerId: id, estimateMin: null } as Action, { now: T0, newId: () => 'e', random: () => 0.5, device: 'here' }).state
      expect(titles(taskAsked(one, name)), name).toEqual(['near', ledger?.[2] ?? title])
    }
    // An article goes without saying, and so does where it lives, at the end or before its whole title.
    for (const [name, title, home] of [['write a letter', 'Write letter to Bob', ''], ['a letter to Bob', 'Letter to Bob', ''], ['the email to Ann', 'Email Ann', ''], ['the report in work', 'Quarterly report', 'work wrk'], ['work report', 'Report', 'work wrk'], ['gym legs', 'Legs', 'gym gym'], ['legs at the gym', 'Legs', 'gym gym'], ['log in', 'Fix the log in page', ''], ['the bug', 'Fix 3 bugs', ''], ['box', 'Buy boxes', '']]) {
      expect(titled(title, name, home), name).toBe(true)
    }
    expect(titled('Work', 'work', 'work wrk')).toBe(true)
  })

  it('finds no Chinese name across two other words or inside a longer number, and asks where the cut is anybody\'s guess', () => {
    for (const [title, name] of [['安排明日语音会议', '日语'], ['去北京大学', '京大'], ['作业三十', '作业三'], ['第二十一集', '第二十集'], ['B组会议', 'A组会议']]) expect(titled(title, name), name).toBe(false)
    for (const [title, name] of [['写日语作业', '日语'], ['A组会议', 'A组会议'], ['第二集', '第二集'], ['买花生日用', '花生']]) expect(titled(title, name), name).toBe(true)
    // Nothing starts for want of the other: 写作业 may be cut as 写作 and 业.
    expect(titles(taskAsked(tasks(['写作业', '做作业本']), '作业'))).toEqual(['many', '做作业本', '写作业'].sort((a, b) => Number(b === 'many') - Number(a === 'many') || (a < b ? -1 : 1)))
    expect(titles(taskAsked(tasks(['作业三', '作业三十']), '作业三'))).toEqual(['one', '作业三'])
  })

  it('names the others when only one begins with the name', () => {
    const s = tasks([], ['League of Legends', 'Watch league stream'])
    const a = taskAsked(s, 'league')
    expect(titles(a)).toEqual(['one', 'League of Legends'])
    expect('also' in a && a.also?.map((f) => (f.kind === 'leisure' ? f.item.title : ''))).toEqual(['Watch league stream'])
    expect(taskAsked(s, 'League of Legends')).not.toHaveProperty('also')
  })

  it('knows a ledger by its name or its code, unless a task has that very name', () => {
    const s = tasks(['dance: Footwork', 'legal: Dance contract'])
    for (const name of ['Dance', 'the dance ledger', 'my dance ledger', 'DNC', 'back to dance', 'ledger time in Dance']) expect(titles(taskAsked(s, name)), name).toEqual(['ledger', 'Footwork'])
    expect(titles(taskAsked(tasks(['legal: Dance']), 'dance'))).toEqual(['one', 'Dance'])
    expect(titles(taskAsked(s, 'the dance contract'))).toEqual(['one', 'Dance contract'])
  })

  it('holds a name as a person would say it: plurals, hyphens and words run together', () => {
    expect(titled('Follow-up with Ann', 'follow up')).toBe(true)
    expect(titled('Do the dishes', 'dish')).toBe(true)
    expect(titled('Pay invoices', 'invoice')).toBe(true)
    expect(titled('Stream watch', 'streamwatch')).toBe(true)
    expect(titled('Restaurant booking', 'rest')).toBe(false)
    for (const [title, name] of [['Day 2 of 3', 'day 3'], ['Learn C++', 'learn C'], ['Learn C', 'learn C++']]) expect(titled(title, name), name).toBe(false)
    // Where it lives counts beside a word of the title, never alone.
    expect(titled('Quarterly report', 'the report in work', 'work wrk')).toBe(true)
    expect(titled('Quarterly report', 'work', 'work wrk')).toBe(false)
  })
})

describe('voice: what it says itself, and being told to be quiet', () => {
  function shell(opts: VoiceOptions = { askBeforeClear: false, reads: () => 1 }, answer = 'none') {
    const w = world()
    const shown: VoiceReply[] = []
    const rooms: Room[] = []
    const at = { now: T0, answer }
    const voice = makeVoice({
      state: () => w.s, now: () => at.now, options: () => opts, show: (r) => shown.push(r), act: (actions) => actions.forEach((a) => w.run(a, at.now)),
      capture: () => {},
      understand: async (room) => (rooms.push(room), stepsOf(at.answer, room)),
    })
    return { w, voice, shown, rooms, at, talk: () => w.s.settings.voice.talk, last: () => shown.at(-1)! }
  }
  const QUIET = ['Shut up.', 'be quiet', 'Quiet!', 'stop talking', 'just shut up', 'hush', 'shhh', 'okay, stop', 'Stop.', 'enough', "that's enough", 'shut up, shut up', 'stop, stop, stop', 'quiet, quiet', 'just stop', 'that is enough', 'enough already', 'shut up already', 'stop reading', 'stop speaking', 'stop asking', 'keep quiet', 'quiet down', 'be quiet for a minute', 'oh my god, shut up', 'mute yourself', 'shut it', 'I get it', 'okay I got it', 'can you be quiet please', 'I can read, thanks', 'yeah yeah, I see them']

  it('the words for it stop what it is saying, and nothing else: its question is still open', async () => {
    for (const line of QUIET) {
      const x = shell()
      await x.voice.hear("switch to Baldur's Gate")
      expect(x.last().kind).toBe('choose')
      x.voice.speaks(true)
      x.voice.speaks(false, true)
      await x.voice.hear(line)
      expect(x.last(), line).toMatchObject({ kind: 'hush' })
      expect(x.voice.state.window, line).toMatchObject({ kind: 'choose', until: T0 + WINDOW_MS })
      expect([x.talk(), x.rooms.length], line).toEqual([true, 0])
      await x.voice.hear('the second one')
      expect(x.last().kind).toBe('act')
    }
  })

  it('not now, and no said more than once, are a no to its question', async () => {
    for (const line of ['not now', 'okay not now', 'no no no', 'no, no', 'never mind, never mind']) {
      const x = shell()
      await x.voice.hear("switch to Baldur's Gate")
      x.voice.speaks(true)
      x.voice.speaks(false, true)
      await x.voice.hear(line)
      expect([x.last(), x.voice.state.window], line).toMatchObject([{ kind: 'say', says: 'Never mind' }, null])
    }
  })

  it('in words of one\'s own an AI is told that it was reading out loud, and may say that it need not go on', async () => {
    const x = shell(undefined, 'hush')
    await x.voice.hear("switch to Baldur's Gate")
    await x.voice.hear('I have eyes you know')
    expect(x.rooms.at(-1)!.asking).not.toHaveProperty('aloud')
    x.voice.speaks(true)
    x.voice.speaks(false, true)
    await x.voice.hear('I have eyes you know')
    expect([x.rooms.at(-1)!.asking, x.last(), x.voice.state.window?.kind, x.talk()]).toMatchObject([{ aloud: true }, { kind: 'hush' }, 'choose', true])
  })

  it('they are meant for it while it speaks, for four seconds after somebody spoke into it, and hardly longer than that after it was done', async () => {
    for (const [cut, ms, kind] of [[true, 3900, 'hush'], [true, 4100, 'none'], [false, 1100, 'hush'], [false, 1300, 'none']] as const) {
      const x = shell({ askBeforeClear: false })
      x.voice.speaks(true)
      x.at.now += 30_000
      expect(x.voice.would('shut up').kind).toBe('hush')
      x.voice.speaks(false, cut)
      x.at.now += ms
      expect(x.voice.would('shut up').kind, `${cut} ${ms}`).toBe(kind)
    }
  })

  it('said into its voice it is meant for it, whatever the recognizer made of its end; at any other time it is nothing', async () => {
    const x = shell({ askBeforeClear: false })
    const [quiet, hush] = [['shut off forever.', 'Shut up the river.', 'Shut up for Eva', 'Shut up for ever'], ['Shut up the fire', 'Shut up, Dave.', 'shut off now then', 'shut it down please']]
    for (const line of [...quiet.slice(0, 3), ...hush]) expect(x.voice.would(line).kind, line).toBe('none')
    x.voice.speaks(true)
    for (const line of quiet) expect(x.voice.would(line), line).toMatchObject({ kind: 'act', says: 'Quiet from now on. To undo it, say talk again' })
    for (const line of hush) expect(x.voice.would(line).kind, line).toBe('hush')
    // More was asked for than that.
    expect(x.voice.would('shut up and pause').kind).not.toBe('hush')
  })

  it('a question that ended some other way than by itself leaves nothing behind: "stop" is no word to its voice an hour later', async () => {
    const x = shell()
    await x.voice.hear("switch to Baldur's Gate")
    x.voice.speaks(true)
    // Answered before a sound of it was heard, slept through, or left to another computer.
    await x.voice.hear('the second one')
    expect(x.voice.state.spoke).toBeUndefined()
    for (const end of [() => (x.voice.sleep(true), x.voice.sleep(false)), () => x.voice.close()]) {
      x.voice.speaks(true)
      expect(x.voice.would('stop').kind).toBe('hush')
      end()
      expect(x.voice.would('stop').kind).not.toBe('hush')
    }
  })

  it('the recognizer leans toward what is said into its voice only then, and toward the way back only while it is off', () => {
    const x = shell()
    const told = () => expected(x.voice.state, x.w.s)
    expect(told()).not.toContain('shut up forever')
    expect(told()).not.toContain('talk again')
    x.voice.speaks(true)
    expect(told()).toContain('shut up forever')
    x.w.run({ type: 'settings/update', patch: { voice: { ...x.w.s.settings.voice, talk: false } } })
    expect(told()).toContain('talk again')
  })

  it('what another computer in the room asks out loud goes to no AI, unless it may answer a question here', async () => {
    const x = shell()
    for (const line of ['Did you mean, take a rest?', 'did you mean end the session', "Which one? One, Baldur's Gate 3. Two, Dishes.", 'which one 1 dishes 2 gym']) expect(x.voice.would(line).kind, line).toBe('none')
    await x.voice.hear("switch to Baldur's Gate")
    expect(x.voice.would('did you mean the second').kind).toBe('ask')
  })

  it('at any other time they are said to somebody else, and no AI is asked about them', async () => {
    const x = shell()
    for (const line of QUIET.filter((l) => !/stop\W*$/i.test(l))) await x.voice.hear(line)
    expect([x.rooms, x.talk(), x.w.s.desk.status]).toEqual([[], true, 'running'])
  })

  it('shut up forever: it asks nothing out loud any more, the other settings stay, and undo or talk again brings it back', async () => {
    for (const line of ['Shut up forever.', 'just shut up for good', 'shut the fuck up forever', 'stay silent for ever and ever', 'mute yourself for good', 'be quiet forever', 'stop talking forever', 'no more talking out loud', "don't ask me out loud any more", 'stop asking out loud', 'Mayorly, shut up forever', 'can you shut up forever', 'oh, shut up forever', 'fine, shut up forever', 'shut up forever already', 'shut up forever, okay', 'shut up forever, will you', 'shut up, shut up forever', 'stop asking me questions out loud', 'stop reading out loud', 'be quiet from now on', 'turn off your voice', 'turn your voice off please', 'narration off', 'turn off narration', 'turn the narration off', 'disable narration', 'stop narrating']) {
      const x = shell({ askBeforeClear: false })
      x.w.run({ type: 'settings/update', patch: { voice: { ...x.w.s.settings.voice, on: true, sure: 'steady' } } })
      await x.voice.hear(line)
      expect([x.talk(), x.last().kind], line).toEqual([false, 'act'])
      expect(x.last(), line).toMatchObject({ says: 'Quiet from now on. To undo it, say talk again', keeps: true })
      expect(x.w.s.settings.voice, line).toMatchObject({ on: true, sure: 'steady' })
      await x.voice.hear('undo')
      expect(x.talk(), line).toBe(true)
    }
    for (const line of ['talk again', 'you can talk again', 'you may speak again', 'start talking again', 'ask out loud', 'ask me out loud again', 'talk again now', 'just talk again', 'can you talk again', 'turn your voice back on', 'you can turn your voice on again', 'narration on', 'turn on narration', 'turn the narration back on']) {
      const x = shell({ askBeforeClear: false })
      x.w.run({ type: 'settings/update', patch: { voice: { ...x.w.s.settings.voice, talk: false } } })
      await x.voice.hear(line)
      expect([x.talk(), x.last()], line).toMatchObject([true, { kind: 'act', says: 'Asks out loud again' }])
      // Said once more it is nothing.
      const n = x.shown.length
      await x.voice.hear(line)
      expect(x.shown.slice(n).every((r) => r.kind === 'none'), line).toBe(true)
    }
  })

  it('what people say to each other in a quarrel means it only while it talks, or just after', async () => {
    for (const line of ['never talk to me again', "don't ever speak to me again", "don't talk to me ever again", 'never talk again', "don't talk anymore", 'never ask me again', "I don't want to hear you any more"]) {
      const x = shell({ askBeforeClear: false })
      expect(x.voice.would(line).kind, line).toBe('none')
      x.voice.speaks(true)
      expect(x.voice.would(line), line).toMatchObject({ kind: 'act', says: 'Quiet from now on. To undo it, say talk again' })
      x.voice.speaks(false)
      x.at.now += 5000
      expect(x.voice.would(line).kind, line).toBe('none')
    }
    const x = shell({ askBeforeClear: false })
    x.w.run({ type: 'settings/update', patch: { voice: { ...x.w.s.settings.voice, talk: false } } })
    expect(x.voice.would('talk to me again').kind).toBe('none')
  })

  it('with a wake phrase it is heard with it and without, and the way back says it', async () => {
    const x = shell({ askBeforeClear: false, phrase: 'hey tomato' })
    x.voice.speaks(true)
    for (const line of ['shut up', 'hey tomato, shut up', 'hey tomato stop']) expect(x.voice.would(line), line).toEqual({ kind: 'hush', own: true })
    x.voice.speaks(false)
    x.at.now += 5000
    await x.voice.hear('hey tomato, shut up forever')
    expect([x.last(), x.talk()]).toMatchObject([{ says: 'Quiet from now on. To undo it, say hey tomato, talk again' }, false])
    await x.voice.hear('talk again')
    expect(x.talk()).toBe(false)
    await x.voice.hear('hey tomato, talk again')
    expect(x.talk()).toBe(true)
  })

  it('it is said to people as well, and those lines do nothing', async () => {
    const x = shell({ askBeforeClear: false })
    for (const line of ['they never talk any more', 'we never talk', 'tell him to shut up forever', 'stop talking to the cat', "she won't shut up", 'I had to be quiet for an hour', 'we should talk again soon', 'nobody talks out loud in here']) expect(x.voice.would(line).kind, line).toBe('none')
  })

  it('undone, only the talking goes back, not what was set beside it since', async () => {
    const x = shell({ askBeforeClear: false })
    await x.voice.hear('shut up forever')
    x.w.run({ type: 'settings/update', patch: { voice: { ...x.w.s.settings.voice, sure: 'steady', askBeforeClear: true, speak: true } } })
    await x.voice.hear('undo')
    expect(x.w.s.settings.voice).toMatchObject({ talk: true, sure: 'steady', askBeforeClear: true, speak: true })
  })

  it('in the middle of a question it leaves the question open', async () => {
    const x = shell()
    await x.voice.hear("switch to Baldur's Gate")
    x.voice.speaks(true)
    x.voice.speaks(false, true)
    await x.voice.hear('shut up forever')
    expect([x.talk(), x.voice.state.window?.kind]).toEqual([false, 'choose'])
    await x.voice.hear('the first one')
    expect(x.last().kind).toBe('act')
  })

  it('in words of one\'s own an AI reads it, and asks first where it doubts', async () => {
    const x = shell(undefined, 'quiet')
    await x.voice.hear("I really don't want to hear that voice of yours any more")
    expect(x.talk()).toBe(false)
    const y = shell(undefined, 'quiet ?')
    await y.voice.hear("I really don't want to hear that voice of yours any more")
    expect([y.talk(), y.last()]).toMatchObject([true, { kind: 'confirm', says: 'Ask nothing out loud any more?' }])
    await y.voice.hear('yes')
    expect(y.talk()).toBe(false)
    // It is answered with that: a no after it is no answer to anything.
    expect(y.voice.state.window).toBeNull()
    expect(y.last()).not.toHaveProperty('keeps')
    y.at.answer = 'talk'
    y.at.now += 60_000
    await y.voice.hear('actually I would like you to speak to me once more')
    expect(y.talk()).toBe(true)
  })

  it('what it asks waits as long as it speaks, and what else was asked for in the same breath still hangs on it', async () => {
    const x = shell(undefined, `go 3 ?
add buy milk`)
    await x.voice.hear('I think I will do my drills and somebody has to buy milk')
    expect(x.last()).toMatchObject({ kind: 'choose', says: 'Did you mean Footwork drills?' })
    x.voice.speaks(true)
    x.at.now += 60_000
    expect(x.voice.state.window).toMatchObject({ until: Infinity })
    x.voice.speaks(false)
    expect(x.voice.state.window).toMatchObject({ until: x.at.now + WINDOW_MS })
    x.at.now += 7000
    await x.voice.hear('yes')
    expect(x.w.s.desk.block?.entryId).toBe(x.w.entry('Footwork drills').id)
    expect(x.last()).toMatchObject({ kind: 'capture', line: 'buy milk' })
  })

  it('Siri has a voice of her own, so none of it is for her', () => {
    const w = world()
    for (const line of ['shut up', 'shut up forever', 'talk again']) expect(hear(VOICE_START, line, w.s, T0, { askBeforeClear: false, direct: true } as VoiceOptions).reply.kind, line).toBe('none')
    // What she hands over is all meant for Mayorly: "enough" may be read as a pause.
    for (const line of ['enough', 'quiet', 'mute', 'stop talking']) expect(hear(VOICE_START, line, w.s, T0, { askBeforeClear: false, direct: true, reads: () => 1 } as VoiceOptions).reply.kind, line).toBe('ask')
  })
})

describe('voice: words barely heard', () => {
  /** The app with a filter that finds this likely, and an AI that would switch to the dishes. */
  function shell(likely: number) {
    const w = world()
    const shown: VoiceReply[] = []
    const rooms: Room[] = []
    const at = { now: T0 }
    const voice = makeVoice({
      state: () => w.s, now: () => at.now, options: () => ({ askBeforeClear: false, reads: () => likely }), show: (r) => shown.push(r), act: (actions) => actions.forEach((a) => w.run(a, at.now)),
      capture: () => {},
      understand: async (room) => (rooms.push(room), stepsOf(`go ${room.tasks.findIndex((t) => t.title === 'Do the dishes') + 1}`, room)),
    })
    return { w, voice, shown, rooms, at }
  }
  const said = (plain: string, sure: number, ms = 1500): Said => ({ plain, text: plain, strain: 0, sure, ms })

  it('go to an AI only when they look like a request, more so the longer they took', async () => {
    for (const [likely, sure, ms, read] of [[0.24, 0.3, 1500, 0], [0.26, 0.3, 1500, 1], [0.02, 0.36, 1500, 1], [0.4, 0.3, 4500, 0], [0.6, 0.3, 4500, 1], [0.02, 0.9, 6000, 1]] as const) {
      const x = shell(likely)
      await x.voice.hear(said('the tap was dripping over there', sure, ms))
      expect(x.rooms.length, `${likely} ${sure} ${ms}`).toBe(read)
    }
  })

  it('and not because the hearing that leans toward commands was bent into one', async () => {
    for (const [strain, sure, read] of [[1.4, 0.3, 0], [0.9, 0.3, 1], [1.4, 0.5, 1]] as const) {
      const w = world()
      const rooms: Room[] = []
      const voice = makeVoice({
        state: () => w.s, now: () => T0, options: () => ({ askBeforeClear: false, reads: (text) => (/dishes/.test(text) ? 0.9 : 0) }), show: () => {}, act: () => {}, capture: () => {},
        understand: async (room) => (rooms.push(room), stepsOf('none', room)),
      })
      await voice.hear({ plain: 'the kissers in the drink', text: 'the dishes in the sink', strain, sure, ms: 1500 })
      expect(rooms.length, `${strain} ${sure}`).toBe(read)
    }
  })

  it('a switch to a name nobody has is looked for, but not one out of seconds of talk', async () => {
    const x = shell(0.9)
    await x.voice.hear(said('switch to the moon landing', 0.3, 1800))
    expect(x.rooms).toHaveLength(1)
    const y = shell(0.9)
    await y.voice.hear(said('switch to the moon landing', 0.3, 6700))
    expect([y.rooms, y.shown]).toEqual([[], []])
    const z = shell(0.9)
    await z.voice.hear(said('switch to the moon landing', 0.8, 6700))
    expect(z.rooms).toHaveLength(1)
  })

  it('right after it did something, or with its question on the screen, they may be the answer', async () => {
    const x = shell(0)
    await x.voice.hear('switch to the drills')
    x.at.now += 3000
    await x.voice.hear(said('no the other thing in the sink', 0.2))
    expect(x.rooms).toHaveLength(1)
    const y = shell(0)
    await y.voice.hear("switch to Baldur's Gate")
    await y.voice.hear(said('the one you play', 0.2))
    expect(y.rooms).toHaveLength(1)
  })

  it('what comes of a guess is marked, so that it is not said into the room; what was heard well is not', async () => {
    const x = shell(0.9)
    await x.voice.hear(said('the plates I suppose', 0.3))
    expect(x.shown.at(-1)).toMatchObject({ kind: 'choose', faint: true })
    // Hardly likely to be meant for it, however well it was heard.
    const y = shell(0.02)
    await y.voice.hear(said('the plates I suppose', 0.9))
    expect(y.shown.at(-1)).toMatchObject({ kind: 'choose', faint: true })
    const z = shell(0.9)
    await z.voice.hear(said('the plates I suppose', 0.9))
    expect(z.shown.at(-1)).toMatchObject({ kind: 'act' })
    expect(z.shown.at(-1)).not.toHaveProperty('faint')
    await z.voice.hear("switch to Baldur's Gate")
    expect(z.shown.at(-1)).not.toHaveProperty('faint')
  })
})

// The save the Windows runner starts the packaged app with (scripts/e2e-voice.ps1): voice turned on on that computer,
// Alpha on the desk and running, the dishes in the tray, built through the reducer like any save.
it.runIf(!!process.env.E2E_VOICE_SEED)('writes the e2e seed', () => {
  const dir = process.env.E2E_VOICE_SEED as string
  const at = Date.now()
  let n = 0
  let s = sampleState(at, () => `id${++n}`)
  const run = (a: Action) => {
    s = reduce(s, a, { now: at, newId: () => `id${++n}`, random: () => 0.5, device: 'runner' }).state
  }
  run({ type: 'entry/capture', text: 'LGL: Alpha' })
  run({ type: 'entry/capture', text: 'Wash the dishes' })
  // For the check that it asks out loud (scripts/e2e-talk.ps1): several that one name fits, and which way it listens.
  for (const text of process.env.E2E_VOICE_TASKS?.split('|') ?? []) run({ type: 'entry/capture', text })
  const own = process.env.E2E_VOICE_OWN
  // Whoever speaks there is played by another program of the same computer, which is what it would rest for.
  run({ type: 'settings/update', patch: { voice: { ...s.settings.voice, on: true, playing: 'listen', ...(own ? { ownSound: own === 'on' } : {}) } } })
  const alpha = s.entries.find((e) => e.title === 'Alpha')!
  run({ type: 'desk/claim', name: 'runner' })
  run({ type: 'desk/select', entryId: alpha.id, ledgerId: alpha.ledgerId })
  writeFileSync(join(dir, 'device.json'), JSON.stringify({ id: 'runner' }))
  writeFileSync(join(dir, 'mayorly.json'), JSON.stringify({ lastBeat: at, state: s }))
})
