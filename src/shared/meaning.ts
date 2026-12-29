/**
 * Any wording (MAYOR-82, docs/voice.md): what an AI is told of something said in the room, and its answer as steps.
 * There is no list of commands to learn: the exact ones (voice.ts) act at once, and what is none of them but may be meant
 * for Mayorly is read here, by meaning, with the desk, the tasks and the question on the screen in view: "learning
 * Shanbei", "swap the task", "oh go to that one". Pure: voice.ts makes the room and does the steps, the clerk
 * (ai/service.ts) asks.
 *
 * The answer is a few short words a line, not JSON: any model writes them right, and in a third of the time.
 */

import { cut } from '../core/format'

/** A task or a choice as the AI sees it. */
export interface Named {
  title: string
  where: string
}

/** What it is told. */
export interface Room {
  /** The words with no lean toward what was expected, and leaning, where that made a difference. */
  words: string
  or: string | null
  /** The day and the time, as the person's clock shows them. */
  now: string
  /** The desk in words, its tasks by their number in the list. */
  desk: string
  /** What Mayorly did last because of something said, when that was a moment ago. */
  did: string | null
  /** What was said last that it only answered, or could not do, and its words to that. */
  answered?: { so: string; says: string } | null
  /** The question on the screen: which of these, or yes or no. */
  asking: { says: string; options: Named[]; yes: boolean; /** It is being said out loud, or somebody has just spoken into that. */ aloud?: true } | null
  /** The open tasks and the couch, the last used first. */
  tasks: Named[]
  /** The names of the chores, and of what is on the calendar from today on, each with its day: "the dishes are done already", "Mike cancelled lunch". */
  chores?: string[]
  events?: string[]
  /** An AI's answer to a question of theirs is on the screen, in a window of its own. */
  answer?: true
  /** Said to Mayorly on purpose, through Siri (siri.ts), and not heard in a room: all of it is meant for the timer. */
  told?: true
}

/** One thing to do. `maybe`: it may well be meant otherwise. */
export type Step = { maybe?: true } & (
  | { do: 'back' | 'next' | 'pause' | 'resume' | 'work' | 'rest' | 'undo' | 'what' | 'stop' | 'sleep' | 'quiet' | 'talk' | 'hush' | 'close' | 'yes' | 'no' }
  /** By their numbers from 1: of the tasks, and of the choices for `pick`. None for the task on the desk (`done`), or for the whole day (`today`). */
  | { do: 'go' | 'done' | 'pick' | 'today'; n: number[] }
  /** `more`: a change to what Mayorly keeps, or a question about it, which another reading takes on with all of that in view (more.ts); its words, where the rest of what was said is something else. */
  | { do: 'new' | 'add' | 'more'; text: string }
)

/** What a recognizer does to a name, whoever it is that was told. */
const HEARD_BADLY = `The words were written down by a speech recognizer that hears badly and writes names as other words. Say them out loud: "shan bay", "shanbei" or "champagne" may be Shanbay, "lead code" LeetCode, "b g three" Baldur's Gate 3, "you too" YouTube. A task may also be called by what it is or by a part of it: "the vocabulary thing", "that rent stuff", "my game", "the train one", "today's one".`

/** What it may answer. Three of the lines read otherwise when all that is said is meant for Mayorly. */
const answers = (is: { none: string; fresh: string; add: string; more: string }) => `Answer with these lines only, one for each thing to do, in the order said:
none - ${is.none}
back - to the task before this one: they want to switch, or to go on with what they were on earlier, and no task is named or described
go N - to task N of the list
go N M - two or more fit the words equally well: all of them, the likeliest first
new NAME - ${is.fresh}
next - to whatever comes next in the plan
pause - stop the clock for now ("stop the timer", "don't count this"), or they step away for a moment
resume - start the stopped clock again, or they are back
work - end the rest and get on with the work
rest - a break now, if only for a few minutes
done - the task you are told is on the desk is finished
done N - another task of the list is finished; "go back to the other one and check it off" is back, then done N
undo - take back what Mayorly just did ("put it back", "that wasn't for you"), or it was the wrong one. When they say which one they meant instead: go N where it had put a task on the desk; after any other change undo, then more WORDS with the one they meant
what - they ask what they are on, how long is left or how it stands
today - they ask how much they did today; today N - how long they were on task N today. What is still to do is more
add WORDS - ${is.add}
more - ${is.more}. When they ask for something of the other lines in the same breath, more WORDS, with only the words that are for this
stop - they are done for the day, or with working at all ("stand down"): the timer off`
/** What Mayorly does besides timing, which the lines above have no word for. */
const ALL_ELSE = `anything else Mayorly can do or be asked, which none of the other lines is. It keeps the tasks with their list (ledger), due day, length, notes and checklist; a couch list of games and shows; a calendar with events, days off and a plan; chores for the rests, done once or on their days ("I need to clean the bathroom every Sunday"); coins and a small market to spend them in; tasks that repeat; and its settings: how long a block or a rest is, its sounds, shortcuts, gaming mode, eye breaks, the microphone, when it switches by itself, and the small tomato it shows at the edge of the screen, its side and size. So: to change, move, rename, delete or bring back any of that ("move the dentist to Friday", "put the eggs on the shopping checklist", "make the blocks 45 minutes", "gaming mode on"), to say how it is now ("the report is due tomorrow", "the lease only takes ten minutes"), a complaint about what Mayorly does, which asks for another setting ("no more black screens", "you keep listening to the TV", "you're in the way over there"), a chore they are given that is done already ("I did the dishes before lunch"), what became of something on their calendar ("Mike cancelled lunch", "we ran until two"), a question about it ("how many coins do I have", "what's left today", "is the lease done yet"), or a word to the people who make Mayorly`
const UNSURE = 'Put ? at the end of a line when it may well be meant otherwise.'

export const MEANING_SYSTEM = `You are the ears of Mayorly, a task timer on a person's computer. It keeps one task on the desk and times it in blocks with rests between them. A microphone in the room is always on. You are given one stretch of speech, what is on the desk, and the person's tasks. Work out what they want the timer to do now, if anything.

There are no set commands, and nobody says the app's name first. "swap", "the other one", "learning Spanish", "okay, dishes", "I'm back", "that one's finished" are all requests, in whatever words they come, also with a word to somebody else around them ("babe, I'm gonna work out now, back in an hour").

${HEARD_BADLY}

Most of what a room says is not for the timer: talk to another person, a call, a meeting, a game's voice chat, a stream or a TV, a story, a joke, a question to somebody, something about somebody else, about the past, about later or tomorrow, about another thing than the timer and these tasks. All of that is none, also when a task's name is in it: "did you call your dad", "Nina is learning Spanish", "I went to the gym yesterday", "the lease is so expensive". So are words that people say to each other all the time, alone: "okay", "hold on", "let's go", "I'm done", "wait", "stop it", and what is said of a video or a game: "pause it, look at that guy", "wait for me, don't pull yet". Ask yourself: would this person be glad if the timer did it now?

But when they say that they do a task of the list now, or are about to, or want to, or that it begins, that is a request to go to it, even said to nobody or to somebody in the room: "I'm gonna call my dad", "alright, laundry time", "I wanna play some League", "just TV for a bit", "he's live, put the stream on", "oh, my dad's calling, I'm taking it". So is a task's name with next to nothing around it: "uh, dishes", "queue popped, League". And when they say that a task of the list is finished, it is done: "we signed the lease, so that's off the list".

${answers({
  none: 'it is not for the timer',
  fresh: 'they ask for something to be started that is not on the list ("start a task for the taxes", "put me on baking bread"); only saying that they do such a thing is none',
  add: 'something new to do or remember for later: the thing itself in their words, with its day or time, without the asking',
  more: `${ALL_ELSE}. They tell or ask the app, not somebody in the room: "the dentist moved us to Friday" in a talk is none`,
})}
sleep - stop listening for a while
quiet - Mayorly asks its questions out loud, and is never to do so again ("shut up forever", "I don't want to hear your voice any more"); telling a person, a dog or a video to be quiet is none
talk - it may ask them out loud again (that it says its answers out loud as well is more)

${UNSURE}`

/** The same for what was said to Siri: nobody else was meant, so what a room is full of needs no telling apart, and a thing to do is one to add. */
export const TOLD_SYSTEM = `You are Mayorly, a task timer on a person's iPhone. It keeps one task on the desk and times it in blocks with rests between them. The person said "Ask Mayorly" to Siri, and then this. So it is meant for you, all of it. You are given their words, what is on the desk, and their tasks. Work out what they want.

There are no set commands. "swap", "the other one", "learning Spanish", "okay, dishes", "I'm back", "that one's finished" are all requests, in whatever words they come, and so is a task's name alone.

${HEARD_BADLY}

${answers({
  none: 'none of the lines below does it: the weather, music, a question about something else',
  fresh: 'they ask for something to be started now that is not on the list ("start a task for the taxes", "put me on baking bread")',
  add: 'something new to do or remember, also when they only say what it is and no task on the list is it ("buy milk", "call the bank tomorrow"): the thing itself in their words, with its day or time, without the asking',
  more: ALL_ELSE,
})}

${UNSURE}`

/** Said besides when a question is on the screen. */
const ASKED = `

Mayorly has just asked something, and they are looking at it on the screen, so what is said now is most likely the answer. Two more lines:
pick N - choice N of those on the screen, meant by its number, its place ("the top one", "the last"), its name, a part of it or what it is, or by pointing ("oh go to that" is the first)
no - none of them, never mind, not now
What names another task of the list is go N. Talk that answers nothing is none, and so is what they say to somebody else in the room, also when it begins with yes or no.`
const YES_NO = `

Mayorly has just asked a yes or no question on the screen, so what is said now is most likely the answer. Two more lines:
yes - they agree, in any words
no - they do not, or never mind
Anything else is as above. What they say to somebody else in the room is none, also when it begins with yes or no: "sure, sure, tell her I said hi", "no, I don't want any more rice".`

/** And when it was asking that out loud. */
const ALOUD = `

They spoke while Mayorly was reading that out loud. One more line:
hush - it is to stop reading, and this is no answer yet: they read it themselves ("I can read, thanks", "yeah yeah, I see them"), it is too loud or too long ("not so loud"), or they want a moment to think ("hold on", "let me think"). Only when they never want to hear it again is it quiet`

/** An answer is up (ask.ts), and they may be done with it. */
const ANSWERED = `

An AI's answer to a question they asked is on the screen, in a window of its own. One more line:
close - they are done with that window and want it gone ("quit", "I'm finished with the AI", "get that off my screen")`

export const systemFor = (r: Room): string => (r.told ? TOLD_SYSTEM : MEANING_SYSTEM) + (r.answer ? ANSWERED : '') + (r.asking ? (r.asking.yes ? YES_NO : ASKED) + (r.asking.aloud ? ALOUD : '') : '')

/** One line, with nothing in it that could be taken for the end of a quote or for another line. */
export const plain = (text: string, most: number): string => cut(text.replace(/[\s\p{Cc}]+/gu, ' ').replace(/"/g, "'").trim(), most)

export function promptFor(r: Room): string {
  const list = (items: Named[]) => items.map((t, i) => `${i + 1}. ${plain(t.title, 80)} (${plain(t.where, 30)})`).join('\n')
  return [
    `Tasks, the last used first:\n${list(r.tasks) || 'none'}`,
    ...(r.chores?.length ? [`\nChores: ${r.chores.map((x) => plain(x, 60)).join('; ')}`] : []),
    ...(r.events?.length ? [`\nOn the calendar: ${r.events.map((x) => plain(x, 80)).join('; ')}`] : []),
    `\nNow: ${r.now}. ${r.desk}`,
    ...(r.did ? [`Mayorly just did: ${plain(r.did, 160)}`] : []),
    ...(r.answered ? [`Before this they said: "${plain(r.answered.so, 160)}"\nMayorly answered: "${plain(r.answered.says, 300)}"`] : []),
    ...(r.asking ? [`On the screen: ${plain(r.asking.says, 160)}${r.asking.yes ? '' : `\n${r.asking.options.map((o, i) => `choice ${i + 1}: ${plain(o.title, 80)} (${plain(o.where, 30)})`).join('\n')}`}`] : []),
    `Heard: "${plain(r.words, 500)}"${r.or ? `\nOr, as it may have been: "${plain(r.or, 500)}"` : ''}`,
  ].join('\n')
}

const ALONE = new Set(['back', 'next', 'pause', 'resume', 'work', 'rest', 'undo', 'what', 'stop', 'sleep', 'quiet', 'talk', 'hush', 'close', 'yes', 'no'])
/** What may stand after a word, or after its numbers, on a line that is an answer: nothing, a doubt, or its reason set off. "Stop is said to the cat" is a sentence. */
const ENDS = /^\s*(?:$|[?:(–—-])/
/** A line that is a step and nothing else. */
const ONLY = /^(?:(?:[a-z]+|[A-Z][a-z]+)(?:[\s,]+\d+)*|(?:new|add|more) .+?)\s*\??$/
/** More than this at once was not asked for. */
const MOST_STEPS = 3

/**
 * The answer as steps: none when it is not for the timer, null when it is no answer at all. A number that stands for
 * nothing on the list is dropped, a line that is none of the words is no step, and what a model goes on to say of its
 * answer is no part of it.
 */
export function stepsOf(text: string, r: Pick<Room, 'tasks' | 'asking'>): Step[] | null {
  const out: Step[] = []
  let [understood, over] = [false, false]
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^[\s>*`"'\-–•\d.)]*(?=[a-z])/i, '').replace(/[\s`"'.*]+$/, '')
    // What stands after an empty line may be its reasons: there only a line that is nothing but a step is one.
    if (!line) over = understood
    const [, word, after] = line.match(/^([a-z]+)\b(.*)$/i) ?? []
    if (!word || (over && !ONLY.test(line))) continue
    const what = word.toLowerCase()
    if (what === 'none') return out.slice(0, MOST_STEPS)
    const maybe = /\?$/.test(line) || /^[^(–—]*?\?\s*[-(–—]/.test(line) ? { maybe: true as const } : {}
    const said = after.replace(/^[\s:]+/, '').replace(/\s*\?$/, '').trim()
    if (ALONE.has(what)) {
      if (!ENDS.test(what === 'back' ? after.replace(/^ to (?:(?:the|their) )?(?:(?:previous|last|other|earlier) )?(?:task(?: \d+)?|one)(?: before(?: this(?: one)?)?)?/i, '') : after)) continue
      out.push({ do: what, ...maybe } as Step)
    } else if (what === 'go' || what === 'done' || what === 'pick' || what === 'today') {
      const most = what === 'pick' ? (r.asking?.options.length ?? 0) : r.tasks.length
      const bare = said.replace(/^(?:[-–—]\s*)?(?:to )?(?:(?:task|choice|number|no\.?) ?)?[#(]? ?(?=\d)/i, '')
      // "go 12 (Write IEM report)" is task 12, whatever numbers are in its name.
      const list = bare.match(/^\d+(?:(?:[\s,]+|,? (?:and|or) )\d+)*(?=\s*(?:$|[?():–—-]))/)?.[0] ?? bare.match(/^\d+/)?.[0] ?? ''
      const n = [...new Set((list.match(/\d+/g) ?? []).map(Number))].filter((x) => x >= 1 && x <= most)
      if (!n.length && !((what === 'done' || what === 'today') && ENDS.test(bare))) continue
      out.push({ do: what, n, ...maybe })
    } else if (what === 'new' || what === 'add' || what === 'more') {
      const name = said.replace(/^(?:[-–—(]\s*)?["']?|["')]*$/g, '').trim()
      if (!name && what !== 'more') continue
      out.push({ do: what, text: cut(name, what === 'more' ? 500 : 200), ...maybe })
    } else continue
    understood = true
  }
  return understood ? out.slice(0, MOST_STEPS) : null
}

// ---- A longer request (more.ts), whose limits stand here, where whoever asks an AI has them without all the rest ----

/** It answers within this, or is let go. */
export const MORE_MS = 15_000
/** Longer than most answers take: another key is asked as well. */
export const MORE_HEDGE_MS = 5_000
export const MORE_TOKENS = 900
