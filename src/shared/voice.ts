/**
 * Voice: what was heard becomes an act (MAYOR-80, docs/voice.md). There is no wake word, so
 * everything said in the room may arrive here, and almost all of it must do nothing: a command
 * acts only when it is the whole of what was said ("switch", "switch to Baldur's Gate 3",
 * "pause"), and nothing else is ever sent to the clerk.
 *
 * `hear` is pure: the state of the conversation (asleep, a window of choices or of a yes, what
 * undo would take back), the words, the state and the time in; the next state and a reply out.
 * What is no command by these rules, but may be meant for Mayorly in words of the person's own, comes
 * out as `ask`: an AI reads it (meaning.ts), and `meant` does what it makes of it.
 * `makeVoice` at the foot runs it for a platform: it acts, captures, asks the AI, and shows the reply.
 */
import { askedChore, blockElapsed, blockView, clearing, dayStats, findTasks, foldSearch, onDeskId, openFlow, quickSwitch, recentTasks, reduce, scheduledNow, searchWords, startAction, startOfDay, switchBack, switchSession, switchToAction, type Action, type Clearing, type FoundTask, type Id, type Ledger, type MayorlyState, type VoiceSettings } from '../core/index'
import { deskTitle } from './impact'
import type { Room, Step } from './meaning'
import { samePhrase, soundingLike, soundsApart, soundsLike } from './sounds'
import { deskEnd, type SwitchWhy } from './switchlog'
import { startOfDayIn } from './windows'

/** How long a list of choices, or a "Clear it?", waits for its answer. */
export const WINDOW_MS = 8_000
/** How long the clerk may take to find a name; said meanwhile, "never mind" and any command put an end to it. */
const SEEK_MS = 20_000
/** "Undo" is said of what was just done: later, whatever it took back would come as a surprise. */
const UNDO_MS = 10 * 60_000
/** The most choices read out; past this, more of the name is asked for. */
export const MAX_CHOICES = 5

/** A task offered by name, kept by id so a list still points at the right one a few seconds later. */
export interface Choice {
  id: Id
  title: string
  /** Where it lives: its ledger's name, the tray or the couch. */
  where: string
}

export interface VoiceState {
  /** "Go to sleep" until "wake up": nothing else is acted on meanwhile. */
  asleep: boolean
  /**
   * A question waiting for an answer with no command word, until `until` (of the tasks to choose from, the first
   * MAX_CHOICES are shown, and any may be named); `called`, the wake phrase said on its own, for
   * the command after it; `half`, a "switch to the" that stopped there, for the name, or for one `of` those it had to choose from; `looking`, while the clerk
   * looks for one; or `maybe`, what an AI made of something said and was not sure of, for a yes.
   */
  window: { kind: 'choose'; options: Choice[]; until: number } | { kind: 'confirm'; clear: Clearing; until: number } | { kind: 'called'; until: number } | { kind: 'half'; of?: Choice[]; until: number } | { kind: 'looking'; until: number } | { kind: 'maybe'; deed: Deed; says: string; until: number } | null
  last: Done | null
  /** Another assistant was called by its name, and until then nothing said is Mayorly's. */
  theirs?: number
  /** It says something out loud, or did a moment ago: until then "shut up" is meant for it. */
  spoke?: number
}

/** What "undo" takes back: the last act's opposite, when it has one. */
export interface Done {
  /** When it was. */
  at: number
  /** What puts back what is not the desk's; null for a line that is still with the clerk, which is taken back as it lands. */
  undo: Action[] | null
  says: string
  /** The desk as the act left it (deskEnd), and the way back from there. Gone somewhere else since, it stays there. */
  desk?: { at: string | null; back: Action[]; /** The task it goes back to. */ to?: Id | null; /** Its clock, where that is all the act touched (makeVoice): stopped or started by hand since, it stays so. */ clock?: string }
  /** A task it took off the desk, and what the desk went to then. */
  off?: { id: Id; next: Id | null }
  /** When it was a plain "switch", which may go on "to the dishes" after a breath. */
  went?: number
  /** What was done, in words, for the AI that reads "no, not that one". */
  did?: string
  /** What was done just before it, of the same thing said: undone next. */
  first?: Done
}

/** What an AI made of something said (meaning.ts), by the tasks' ids: the list may change while it thinks. */
export type Deed = { maybe?: true } & (
  | { do: 'back' | 'next' | 'pause' | 'resume' | 'work' | 'rest' | 'undo' | 'what' | 'stop' | 'sleep' | 'quiet' | 'talk' | 'hush' | 'yes' | 'no' }
  /** `was`: what `done` with no task means, by the desk the AI was told of: it may have moved on since. */
  | { do: 'go' | 'done' | 'pick' | 'today'; ids: Id[]; was?: Clearing | null }
  | { do: 'new' | 'add'; text: string }
)

export const VOICE_START: VoiceState = { asleep: false, window: null, last: null }

/** The person's own choices (Settings, Voice). */
export interface VoiceOptions {
  /** "Done" asks "Clear X?" and waits for a yes, instead of clearing at once. */
  askBeforeClear: boolean
  /** How far it may lean on what it expected to hear before it acts. */
  sure?: VoiceSettings['sure']
  /** A command counts only after this; empty, none is needed. */
  phrase?: string
  /**
   * An AI is there to read what is no command by the book, where this says how likely it is one, 0 to 1 (gate.ts), and
   * not null: from the words, those that tell the open tasks, and whether voice did something a moment ago (`righting`).
   */
  reads?: (words: string, names: string[], righting: boolean) => number | null
  /** Said to Mayorly and to nobody else, through Siri: what an AI makes of it is done, and not asked about. */
  direct?: boolean
  /** The AI alone is to read this one, though a command by the book would take all of it: there are two things in it. */
  aiOnly?: boolean
  /** The zone the person's day goes by, where this runs somewhere else (the server, for Siri); else this computer's. */
  tz?: string
}

/**
 * What a recognizer made of something said, both ways: `text`, leaning toward what it was told to expect, and `plain`,
 * with no lean; and `strain`, how far the lean bent what was heard, 0 for not at all.
 */
export interface Said {
  text: string
  plain: string
  strain: number
  /** How sure the recognizer is of `text`, 0 to 1. */
  sure?: number
  /** How long ago the first of the words was said, in ms. */
  ago?: number
  /** How long it took to say, in ms. */
  ms?: number
  /** Said into something Mayorly was saying out loud, or in the two seconds `after` it: nothing was over it, but what a recognizer makes of its first word is as odd ("Add the second one"). */
  into?: boolean | 'after'
}
/**
 * Of what is said into its own voice, half may be lost under it: "to one" was "yes, first one", and "and one" "second
 * one". So a word or two that are not clearly an answer are none then, nor are they an AI's to guess at: it asks again.
 */
const INTO_SURE = 0.3
const INTO_READ = { sure: 0.5, words: 3 }
/** An answer that only the hearing which leans toward them made out, less surely than this: one in five was another. */
const INTO_LEANT = 0.2

/**
 * How much strain is still believed, for a command and for one that takes a task off the desk. Measured on 2,700
 * recordings, near and across a kitchen (docs/voice.md): a name misheard and put right strains 0.1 to 1.5, and so
 * do "go" for "done" and "what's up" for "what's on", from 1.
 */
const STRAIN: Record<VoiceSettings['sure'], { act: number; clear: number }> = {
  eager: { act: 1.5, clear: 0.9 },
  steady: { act: 0.6, clear: 0.3 },
  careful: { act: 0.15, clear: 0.1 },
}
/**
 * The most for "switch" by itself, at any level. A recognizer writes that word without leaning, near and across a
 * kitchen: of twenty times it was said, 0.31 was the most it took, and 0.5 for "switch back". Bent further it was
 * something else, and it would move the desk.
 */
const SWITCH_STRAIN = 0.6
/**
 * Bent further than this and less sure than that of what came of it, it was something else: the end of somebody's word,
 * a cough. Of 299 commands without a name, near and across a kitchen, one was, and so were four of the ten things that
 * four hours of other talk did wrong.
 */
const BENT = 0.6
const UNSURE = 0.2

export type VoiceReply = {
  /** For the computer that heard it alone, where several in the room did: an answer to what it asked, or its own sleep. */
  own?: true
  /** It may not have been meant for Mayorly at all: what it asks is shown, and not said into the room. */
  faint?: true
} & (
  /** Not a command: nothing at all, not even a sign that it was heard. */
  | { kind: 'none' }
  /** Do these. `says` is null when only the state after can say it (where a plain switch landed). `keeps`: a question that is up stays there. */
  | { kind: 'act'; actions: Action[]; says: string | null; why: SwitchWhy; keeps?: true }
  /** Show these numbered and wait for "the second one". */
  | { kind: 'choose'; options: Choice[]; says: string }
  /** Ask, and wait for a yes. */
  | { kind: 'confirm'; says: string }
  /** The capture box takes this line, as typed into Capture; `start`, and puts it on the desk. */
  | { kind: 'capture'; line: string; says: string; start?: true }
  /** No task matched these words: the clerk may pick one of these (`picked` takes its answer). */
  | { kind: 'clerk'; words: string; options: Choice[] }
  /**
   * No command by the book, but it may be meant for Mayorly: an AI reads it with this in view, and `meant` takes its
   * answer. `ids`: the tasks and the choices by their numbers there. `name`: it is a switch to this, whatever it is.
   * `unsure`: it was hardly likely to be meant so, and what an AI finds in it is asked about first; `likely`, by the more
   * likely of the two ways it was heard.
   */
  | { kind: 'ask'; room: Room; ids: { tasks: Id[]; options: Id[] }; name: string | null; unsure: boolean; likely: number; clerk?: Choice[] }
  /** Only words for the person: where things stand, or why nothing happened. */
  | { kind: 'say'; says: string }
  /** What it is saying out loud ends there. Its question stays up. */
  | { kind: 'hush' }
)

/** What was said comes to: the conversation after it, and the reply. */
interface Turn {
  v: VoiceState
  reply: VoiceReply
  /** It answers the open question. */
  answers?: boolean
  /** It takes a task off, which wants more to be sure of than anything else. */
  clears?: boolean
  /** It only says how things stand. */
  tells?: boolean
  /** The most strain it is believed with, where the level would believe more. */
  most?: number
}

const NONE: VoiceReply = { kind: 'none' }

// ---- the words ----

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const TENS: Record<string, number> = { thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 }
const numberOf = (w: string): number | null => {
  const i = NUMBER_WORDS.indexOf(w)
  return i >= 0 ? i : TENS[w] ?? null
}
/** Folding takes the hyphen out of "twenty-one". */
const RUN_ON = /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(one|two|three|four|five|six|seven|eight|nine)\b/g
/** A number as it is said, up to 99: "twenty one". */
export const inWords = (n: number): string | null => NUMBER_WORDS[n] ?? (n > 99 ? null : [Object.keys(TENS).find((k) => TENS[k] === n - (n % 10)) ?? 'twenty', n % 10 ? NUMBER_WORDS[n % 10] : ''].join(' ').trim())

/** A sequel's number as its makers write it: "GTA VI", "Hades II". */
const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi']
export const romanAt = (w: string, i: number, all: string[]): number | null => {
  const n = ROMAN.indexOf(w)
  // One letter is a numeral only at the end ("Final Fantasy X"), and I never is.
  return n > 1 && (w.length > 1 || (i > 0 && i === all.length - 1)) ? n : null
}

/**
 * Number words and Roman numerals as digits, "Baldur's Gate three" as "baldurs gate 3", so a title written any way is
 * found. The words of one number are one: "twenty one" 21, "a hundred and five" 105, "four oh one" 401.
 */
export function digitsOf(folded: string): string {
  const all = folded.replace(RUN_ON, '$1 $2').split(' ')
  const out: string[] = []
  const at = (i: number, from: number, to: number) => {
    const n = numberOf(all[i] ?? '')
    return n !== null && n >= from && n <= to ? n : 0
  }
  for (let i = 0; i < all.length; i++) {
    let n = numberOf(all[i])
    if (n === null) {
      out.push(String(romanAt(all[i], i, all) ?? all[i]))
      continue
    }
    if (n > 0 && n < 10 && all[i + 1] === 'hundred') [n, i] = [n * 100, i + 1]
    if (n >= 100) {
      const j = all[i + 1] === 'and' ? i + 2 : i + 1
      if (at(j, 1, 99)) [n, i] = [n + at(j, 1, 99), j]
    }
    if (n % 10 === 0 && n % 100 >= 20 && at(i + 1, 1, 9)) [n, i] = [n + at(i + 1, 1, 9), i + 1]
    let said = String(n)
    while (n < 10 && /^(?:oh|o)$/.test(all[i + 1] ?? '') && at(i + 2, 1, 9)) [said, i] = [`${said}0${at(i + 2, 1, 9)}`, i + 2]
    out.push(said)
  }
  return out.join(' ')
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const ORDINAL_WORDS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth']
/** The day a word or two says: "eighth", "8th", "twenty second", "thirty first", "8". */
function dayOf(words: string): number | null {
  const [a, b] = words.split(' ')
  const ones = ORDINAL_WORDS.indexOf(b ?? a) + 1
  const n = /^\d{1,2}(?:st|nd|rd|th)?$/.test(words) ? parseInt(words, 10) : b ? (/^(?:20|twenty)$/.test(a) && ones && ones < 10 ? 20 + ones : /^(?:30|thirty)$/.test(a) && ones === 1 ? 31 : 0) : a === 'thirtieth' ? 30 : ones
  return n > 0 && n < 32 ? n : null
}
const MONTH_FIRST = new RegExp(`\\b(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')}) (?:the )?(\\S+(?: \\S+)?)`)
const DAY_FIRST = new RegExp(`(?:\\bthe )?\\b(\\S+(?: \\S+)?) (?:of )?(${MONTHS.join('|')})\\b`)
/** A day of the year as a title may write it, "december eighth" as "12/8", "dec 8" and the like. */
function dated(digits: string): string[] {
  for (const re of [MONTH_FIRST, DAY_FIRST]) {
    const m = digits.match(re)
    if (!m) continue
    const [month, words] = re === MONTH_FIRST ? [m[1], m[2]] : [m[2], m[1]]
    const two = words.split(' ')
    for (const said of re === MONTH_FIRST ? [words, two[0]] : [words, two.at(-1)!]) {
      const day = dayOf(said)
      if (!day) continue
      const i = MONTHS.findIndex((x) => x.startsWith(month.slice(0, 3)))
      const whole = re === MONTH_FIRST ? m[0].slice(0, m[0].length - words.length + said.length) : m[0].slice(m[0].indexOf(said))
      return [`${i + 1}/${day}`, `${MONTHS[i]} ${day}`, `${MONTHS[i].slice(0, 3)} ${day}`].map((as) => digits.replace(whole, as))
    }
  }
  return []
}

/**
 * The ways a title may write these words, as they are searched for: as heard; its numbers as digits, as words or as
 * Roman numerals; a number run into a word or off it ("gta6", "mayor 21"); two numbers in a row as a date, a time or one
 * number ("twelve eight", "one on one", "twenty twenty six"); a day of a month; letters said one by one.
 */
function spellings(words: string): string[] {
  const digits = digitsOf(words)
  const apart = digits.replace(/(\p{L})(\d+)(?= |$)/gu, '$1 $2')
  const as = (list: string[]) => apart.split(' ').map((w) => (/^\d+$/.test(w) && list[+w]) || w).join(' ')
  const out = [digits, words, as(NUMBER_WORDS), as(ROMAN), apart, apart.replace(/(?<=\p{L}) (?=\d)|(?<=\d) (?=\p{L}(?: |$))/gu, '')]
  const TWO = /(?<![^ ])(\d{1,2}) (?:slash |on |to )?(\d{1,2})(?= |$)/
  if (TWO.test(apart)) for (const seam of ['/', ':', '']) out.push(apart.replace(TWO, `$1${seam}$2`))
  else out.push(apart.replace(/(?<![^ ])(1[0-2]|[1-9])(\d\d)(?= |$)/, '$1/$2'))
  out.push(...dated(digits))
  for (const x of [...out]) out.push(x.replace(/(?<![^ ])\p{L}(?: \p{L}(?![^ ]))+/gu, (m) => m.replace(/ /g, '')))
  return [...new Set(out)]
}

/** A title as it is said: "Baldur's Gate 3" as "Baldur's Gate three", "GTA VI" as "GTA six", "IEM 12/8" as "IEM twelve eight", "1:1" as "one on one". */
export function asSaid(title: string): string {
  return title.split(/\s+/).map((w, i, all) => {
    if (w === '1:1') return 'one on one'
    const [, a, b] = w.match(/^(\d{1,2})(?:[/:.](\d{1,2}))?$/) ?? w.match(/^((?:1[0-9]|20))([1-9]\d)$/) ?? []
    if (a) return [inWords(+a), b && +b ? inWords(+b) : ''].join(' ').trim()
    const n = romanAt(w.toLowerCase(), i, all)
    return (n !== null && NUMBER_WORDS[n]) || w
  }).join(' ')
}

// The app's name as recognizers write it: "Mayorly" is hard to say, and is heard as "merely". Each spelling once: two
// ways to read one, inside the repeats below, and the work doubles with every time it is said.
const NAME = '(?:merely|mayor ?lee|mayor ?ly|marley)'
const LEADING = new RegExp(`^(?:(?:um|uh|er|erm|hmm|okay|ok|so|hey|alright|yo|well(?! done\\b)|oh|please|(?:can|could|would|will) you|${NAME}) )+`)
const TRAILING = new RegExp(`(?: (?:please|right now|now|thanks|thank you|for me|(?:in |on )?${NAME}))+$`)
/** All that is taken off what clears a task or puts voice to sleep: "can you clear this" and "go to sleep now" are said to people. */
const BARELY = new RegExp(`^(?:(?:um|uh|okay|ok|hey|alright|please|${NAME}) )+|(?: (?:please|${NAME}))+$`, 'g')

/** The words as one folded line, filler and the app's name off both ends. What is left is never empty when something was said. */
export function tidy(heard: string): string {
  const folded = foldSearch(heard)
  const t = ` ${folded}`.replace(TRAILING, '').trim()
  const u = `${t} `.replace(LEADING, '').trim()
  return u || folded
}

/** "Switch, switch" and "no no no", said for good measure, once. */
const once = (t: string): string => t.replace(/^(.+?)(?: \1)+$/, '$1')
/** What tells Mayorly to be quiet, or to talk, without what is said round it. */
const core = (heard: string): string => once(once(tidy(heard)).replace(PUT_AFTER, '').replace(PUT_BEFORE, ''))

const bare = (heard: string): string => {
  const folded = foldSearch(heard)
  return folded.replace(BARELY, '') || folded
}

// "Hey Siri", a breath, "pause": that is hers, and so is the "Done" she answers with.
const OTHERS = ['Hey Siri', 'Siri', 'Alexa', 'Hey Google', 'Okay Google', 'Hey Claude']
const CALLS_ANOTHER = /^(?:(?:hey|hi|ok|okay) (?:siri|google|alexa|claude|gemini|copilot|cortana|chat ?gpt)|(siri|alexa))\b/
const THEIRS_MS = 12_000
const CALLS_US = new RegExp(`^(?:(?:hey|hi|ok|okay) )?${NAME}\\b`)
/** Whether these words call another assistant, and not Mayorly by its name or by a phrase of your own. A name alone may be the answer to a question. */
const callsAnother = (heard: string, asking: boolean): boolean => {
  const m = foldSearch(heard).match(CALLS_ANOTHER)
  return !!m && !(asking && m[1])
}

/** Asked of somebody in the room, unless the app's name is in it: "can you pause it". */
const ASKED = /^(?:(?:um|uh|okay|ok|so|hey|alright|yo|well|oh|please|then|and) )*(?:can|could|would|will) you /
const NAMED = new RegExp(`\\b${NAME}\\b`)
const asked = (heard: string): boolean => ((f) => ASKED.test(f) && !NAMED.test(f))(foldSearch(heard))

// ---- the grammar: each must be the whole utterance ----
//
// The microphone is on all day, so a word people say on its own for other reasons ("go", "hold", "play", "clear",
// "I'm done", "take that back", "let's switch") is no command, however handy: a game's voice chat is full of them. What
// a recognizer writes for a command it half heard is one ("switched bag", "clear it's"), where nobody would say that itself.

const CLOCK = '(?:(?:the|my|this) )?(?:timer|clock)'
const TASK = '(?:(?:the|my|this) )?task'
const ITS = '(?:(?:the|my|this) )?(?:timer|clock|task|desk)'
/** What is Mayorly's by name, so that "can you pause the timer" is a command, and "can you pause it" said to somebody. */
const OURS = /\b(?:timer|clock|tasks?|desk|rest|break)\b/

const SWITCH_BACK = /^(?:switch|swap|(?:switch|switched|swap|swapped) (?:back|bag|bank)|switchba(?:ck|g|nk)|switch again|(?:switch|swap)(?: (?:the|my))? tasks?|(?:go|(?:switch|swap)(?: over)?)(?: back)? to (?:the |my )?(?:last|previous|other) task|(?:switch|swap)(?: over| back)? to (?:the )?(?:last|previous|other) one)$/
/** Said only to switch: a name nothing matches is looked for by its sound, then goes to the clerk. */
const SWITCH_TO = new RegExp(`^(?:switch|swap)(?: me| ${TASK})?(?: over| back)? to (.+)$`)
/** "Switch to" with its small word misheard or missed: only a name that is surely a task's makes it one ("switch the lights off" is not). */
const SWITCH_NEAR = /^(?:switch|switched|swap|swapped)((?: (?:it|to|two|too|2|the|a|his|this|into|for|or|as|of))*) (.+)$/
/** Said to people too ("go to the store", "play the next song", "open the door"): only a name that says which task (enough). */
const START = /^(go to|go back to|change to|jump to|start working on|start|play|open|work on|resume) (.+)$/
/** "Play" with a name after it, misheard: only a task's whole title makes it one. */
const PLAY_NEAR = /^(?:player|players|glay) (.+)$/
/** The rest of a "switch" that was taken for all of it: "switch", a breath, "to the dishes". */
const GOES_ON = /^(?:to|two|too) (.+)$/
/** How long after a plain switch that still counts. */
const GOES_ON_MS = 5_000
/** Half a switch: what is said within as long is where to. */
const HALF_SWITCH = /^(?:switch|swap)(?: over| back)? to(?: (?:the|my|um|uh|er|like|do))*$/
/** Before a switch to a name and before an undo these say nothing; before anything else they make it talk. */
const LEAD_IN = new RegExp(`^(?:(?:now|and|then|just|lets|actually|no|wait|oops|yeah) )+(?=(?:switch|swap)(?: me| ${TASK})?(?: over| back)? to |(?:undo|undue)\\b)`)
const PAUSE = new RegExp(`^(?:pause(?: it| ${ITS})?|(?:stop|hold) ${CLOCK})$`)
const RESUME = new RegExp(`^(?:(?:resume|unpause)(?: it| ${ITS})?|(?:start|continue) ${CLOCK})$`)
/** Said to people too: they resume a clock that is stopped, and are nothing while it runs. */
const GO_ON = /^(?:go on|keep going|continue|carry on|start again|back to work)$/
const SKIP = /^(?:(?:skip|end) (?:(?:the|this|my) )?(?:rest|break)|no (?:rest|break))$/
const DONE = new RegExp(`^(?:done|clear its?|clear it is|clear this|clear ${TASK}|task (?:done|complete)|mark (?:(?:it|this|that|${TASK}) )?(?:as )?done|done with (?:it|this|${TASK})|check ${TASK} off|check off ${TASK})$`)
const UNDO = /^(?:undo|undue)(?: (?:it|that|this|the last (?:one|thing)))?$/
const STATUS = /^(?:(?:whats|what is) (?:on|running)(?: (?:the|my) desk)?|what am i (?:on|doing|working on)|(?:whats|what is) (?:the|my) task|(?:what|which) task am i on|(?:(?:how (?:much time|long|many minutes)(?: (?:is|are))?)|time) left|how (?:much time|long) do i have left)$/
const SLEEP = /^(?:go to sleep|stop listening)$/
/** Said while it talks, or just after (core): at any other time that is for somebody else. */
const HUSH = /^(?:shut (?:the (?:fuck|hell|heck) )?up|shut it|(?:be|keep|stay) (?:quiet|silent)|quiet(?: down)?|hush|shush|sh+|zip it|mute(?: yourself| it)?|stop (?:it|that)|stop (?:talking|speaking|reading)(?: me)?(?: (?:it|them|that))?(?: out loud)?|stop asking(?: me)?|enough|(?:thats|that is) enough|silence|(?:i )?(?:got|get) it|i see (?:it|them)|i can (?:read|see)(?: (?:it|them))?)$/
/** Two or three words after it, which may be anything the recognizer made of them: said into its own voice, that much is meant for it. */
const SHUT = /^shut (?:up|off|it)(?: (?!and\b)\S+){1,3}$/
/** What it makes of "shut up forever" now and then, and what is left of that where the canceller, still busy with its own voice, took the first word along. */
const LIKE_FOR_GOOD = /^(?:shut up (?:for (?:eva|ava|evan|over|other)|(?:the |a )?(?:river|fever|ever)|forevers|four ever)|(?:\S+ )?(?:up|off) for ?ever)$/
const LIKE_HUSH = /^up$/
/** A question it asks is closed by this, but not one it is still asking: that it stops for, and the choices stay up. */
const STOPS = /^stop$/
/** So long after somebody spoke into it, and after it was done by itself. */
const HUSH_MS = 4_000
const HUSHED_MS = 1_200
/** Its own voice off for good, and on again (core): not what is said to people, "stop talking" least of all. */
const FOR_GOOD = /^(?:(?:shut up )*(?:shut (?:the (?:fuck|hell|heck) )?up|(?:be|stay|keep) (?:quiet|silent)|quiet|hush|stop (?:talking|speaking|reading|asking(?: me)?)(?: to me| questions)?|mute(?: yourself)?)(?: now)? (?:for ?ever(?: and ever)?|for good|from now on)|(?:no more|stop) (?:talking|speaking|reading|asking(?: me)?)(?: (?:questions|things|them|it))? out loud|(?:dont|do not|never) (?:talk|speak|read|ask(?: me)?)(?: (?:questions|things|them|it))? out loud(?: again| any ?more)?|(?:turn|switch) (?:your voice off|off your voice)|(?:mute|silence) your voice|your voice off)$/
/** What people say to each other as well, in a quarrel or a film: it means Mayorly only while that talks, or just after. */
const TO_ITS_FACE = /^(?:(?:never|dont ever|do not ever) (?:talk|speak|ask)(?: to)?(?: me)?(?: (?:anything|questions?))? again|(?:dont|do not) (?:talk|speak|ask)(?: to)?(?: me)?(?: (?:anything|questions?))? (?:ever again|any ?more)|i (?:dont|do not|never) want to hear (?:you|your voice)(?: (?:ever )?again| any ?more)?)$/
const TALKS = /^(?:(?:start )?(?:talk|speak|talking|speaking)(?: out loud)? again|(?:start )?(?:talk|speak|ask(?: me)?|talking|speaking|asking(?: me)?) out loud(?: again)?|(?:turn|switch) (?:your voice (?:back )?on|on your voice)(?: again)?|unmute your voice)$/
/** How another computer in the room begins its question (voiceboard.ts), where the word that it talks has not come here yet: neither that nor its choices are a request. */
const ANOTHER_ASKS = /^(?:(?:(?:did|do) )?you mean|which (?:one|1) (?:one|1))\b/
/** What is said round any of these, both ends, and changes nothing: "oh my god, shut up already". */
const PUT_BEFORE = /^(?:(?:oh|just|okay|ok|now|please|hey|no(?! more)|well|so|and|ugh|man|dude|bro|fine|alright|right|yeah|yes|um|uh|(?:oh )?my (?:god|gosh)|omg|god|gosh|jesus|jeez|for (?:gods|fucks|christs|petes) sake|(?:can|could|will|would) you|you(?: (?:can|may))?) )+/
const PUT_AFTER = /(?: (?:already|now|please|thanks|thank you|okay|ok|man|dude|bro|for now|will you|would you|for (?:a|one) (?:second|sec|minute|min|moment|bit)|for (?:gods|fucks|christs|petes) sake))+$/
const WAKE = /^(?:wake up|start listening)(?: again)?$/

// ---- a line to add ----

const LATER = '(?:today|tonight|tomorrow(?: (?:morning|afternoon|evening|night))?|(?:on |next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|next week|at (?:\\d+(?::\\d+)?|noon|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: ?(?:am|pm))?|in (?:\\S+ ){1,3}?(?:minutes?|hours?|days?|weeks?))'
const ADD = new RegExp(`^(add|put|remind me(?: ${LATER})? to|new tasks?|todo|to do|(?:create|make|set) (?:an? )?(?:new )?(?:task|entry|reminder|note)(?: (?:to|for|about))?) (.+)$`)
/** The line after "add", taken from what was heard so its capitals and marks stay. */
const ADD_LINE = new RegExp(`^[\\s,.!?]*(?:(?:um|uh|okay|ok|so|hey|please|(?:can|could|would|will) you|${NAME})\\b[\\s,.!?]*)*(?:add|put|remind me(?: (${LATER}))? to|new tasks?|to-?do|to do|(?:create|make|set) (?:an? )?(?:new )?(?:task|entry|reminder|note)(?: (?:to|for|about))?)\\b[\\s,:.-]*(.+?)[\\s,.!?]*$`, 'i')
/** Added to something already spoken of: "add it to the list", "add that", "to do so". */
const ADD_THAT = /^(?:it|its|them|that|this|these|those|to|up|on|in|so|you|me|him|her|us|both|everything|all)\b/
/** Said over a pan: "add some salt", "add two eggs", "add the milk". Only a list named, a task called one or a time makes it a line. */
const ADD_SOME = /^(?:some|more|another|extra|a|an|the|any|half|\d+|one|two|three|four|five|six|ten|your|his|our|their)\b/
const ADD_TIME = new RegExp(`\\b(?:${LATER}|\\d+ ?(?:am|pm))(?= |$)`)
/** When, and not what: "remind me tomorrow". */
export const ONLY_WHEN = new RegExp(`^(?:(?:for|by) )?(?:later(?: on)?|soon|${LATER}|\\d+(?::\\d+)? ?(?:am|pm))$|^(?:when|once|after|before) (?:the|my|this) (?:timer|clock|block|rest|break|session)\\b`)
/** What has a time, said or not. */
const ON_CALENDAR = /\b(?:appointment|meeting|interview|reservation|deadline)$|^(?:an? |the )?(?:appointment|meeting|interview|reservation|deadline)\b/
const TO_LIST = /[\s,]+(?:to|on|in) (?:(?:my|the|our) )?(?:lists?|to-?do(?: list|s)?|to do(?: list)?|tasks?(?: list)?|inbox|tray|mayorly|calendar)$/i
/** What is put on a list of things to buy is something to buy. */
const TO_BUY = /[\s,]+(?:to|on) (?:(?:my|the|our) )?(?:(?:shopping|grocery|groceries) list|groceries|shopping)$/i
/** A line in the words that were said, without the list it was to go on: "milk on the shopping list" is to buy milk. */
const listed = (text: string): string => {
  const line = text.replace(TO_LIST, '').replace(TO_BUY, '').trim()
  return !line ? text : TO_BUY.test(text) && !TO_DO.test(foldSearch(line)) ? `buy ${line}` : line
}
/** Said with a line and no part of it. */
const POLITE = /^(.*?)([\s,.!?]+)(please|thanks|thank you|in (?:mayorly|merely|mayor ?lee|tomato))[\s,.!?]*$/is
/** And thanks that are somebody else's: "send Dana thanks", "write a thank you", "say please". */
const GIVEN = /(?:^|\s)(?:say|saying|give|write|an?|my|our|some|many|big|quick|of|with|(?:say|give|write|send|text|message|email|mail|tell)\s+[^\s,.!?]+|(?:tell|give|text|message)\s+(?:the|my|our)\s+[^\s,.!?]+)$/i

/** A line without what is said to Mayorly at its end. */
export function unthanked(line: string): string {
  for (;;) {
    const [, rest, gap, word] = line.match(POLITE) ?? []
    if (!rest || (/^\s+$/.test(gap) && (/^thank/i.test(word) ? GIVEN.test(rest) : /^please/i.test(word) && /(?:^|\s)say(?:ing)?$/i.test(rest)))) return line
    line = rest
  }
}
/** "New task to write the essay", "make a task called groceries". */
const CALLED = /^(?:to|called|named)\s+(?=\S)/i
const A_TASK = /^(?:a |an )?(?:new )?(?:task|entry|note|reminder|to-?do|to do)(?: (?:to|called|for|named))?[\s,:]+(?=\S)/i
/** What a thing to do begins with. */
export const TO_DO = /^(?:apply|arrange|ask|attend|back up|backup|bake|begin|book|bring|build|buy|call|cancel|change|charge|check|clean|clear|collect|complete|confirm|contact|cook|copy|create|cut|debug|decide|deposit|design|do|donate|download|draft|draw|drop|edit|email|enroll|exercise|feed|figure|file|fill|find|finish|fix|fold|follow|get|give|go|grab|hang|help|install|invite|iron|join|learn|look|mail|make|meet|merge|message|mop|move|mow|order|organi[sz]e|pack|paint|pay|pick|plan|play|post|practi[cs]e|prep|prepare|print|publish|put|read|refill|register|renew|repair|replace|reply|research|reschedule|reserve|respond|return|review|run|schedule|sell|send|set|ship|shop|sign|sort|start|study|submit|sweep|take|talk|tell|test|text|thank|think|throw|tidy|transfer|translate|try|turn|update|upload|vacuum|visit|vote|walk|wash|watch|water|wipe|work|wrap|write)(?= \S)/
/** What goes in a pan or a bowl. */
const FOOD = /\b(?:salt|pepper|garlic|onions?|oil|butter|water(?! (?:the|my|our) (?:plants?|flowers?|garden|lawn|grass|trees?|cactus)\b)|milk|sugar|flour|eggs?|cheese|sauce|vinegar|lemons?|limes?|rice|pasta|noodles?|chicken|beef|pork|bacon|sausages?|fish|salmon|shrimps?|tofu|spices?|herbs?|basil|cilantro|parsley|oregano|thyme|rosemary|ginger|chil[il]i?(?:es|s)?|cream|yogh?urt|broth|stock|wine|yeast|baking (?:soda|powder)|vanilla|honey|syrup|ice|seasoning|paprika|cumin|turmeric|curry|cinnamon|veggies|vegetables?|carrots?|celery|potato(?:es)?|tomato(?:es)?|mushrooms?|spinach|lettuce|cabbage|broccoli|peppers|corn|beans?|peas|lentils|nuts?|chocolate|mayo|mayonnaise|ketchup|mustard|breadcrumbs|bread|dressing|toppings?|fruit|berries|apples?|bananas?|heat|scallions?|sesame|starch|cornstarch|msg|soy)\b/
/** What people add to a page, a program, a post or a game. */
const PIECES = /\b(?:comments?|notes?|tests?|reviewers?|friends?|people|members?|users?|buttons?|links?|columns?|rows?|fields?|features?|images?|photos?|pictures?|captions?|effects?|filters?|songs?|music|subtitles?|emojis?|hashtags?|tags?|labels?|props?|imports?|logs?|logging|spaces?|lines?|code|support|numbers?|names?|text|colou?rs?|borders?|padding|slides?|pages?|sections?|paragraphs?|weight|reps|friction|more|detail|details|context)\b/

const YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|do it|yes please|confirm|go ahead|clear it|yes clear it|done)$/
/** To "Did you mean this one?" */
const THAT_ONE = /^(?:(?:yes|yeah) )?(?:(?:thats )?(?:that|this|the) one|thats (?:it|right)|right|correct|exactly)$/
const NO = /^(?:no|nope|nah|never ?mind|cancel(?: (?:it|that))?|none|neither|none of (?:them|these|those)|nothing|stop|forget it|not (?:that|now)|leave it|close it|go away)$/
/** The same with its "now" and all: "not now". */
const refuses = (heard: string): boolean => NO.test(once(tidy(heard))) || NO.test(once(bare(heard)))
/** What an answer may begin with: "yeah, the second one", "switch to number two", "I'll take the stream one". */
const CHOOSES = 'ye|yea|yeah|yep|yes|no|actually|wait|and|then|just|(?:switch|swap|go)(?: over| back)? to|play|open|start|do|lets (?:do|play|go with)|(?:i|ill) (?:want|mean|choose|pick|take|do|have|go with)|its|thats|make it|give me|the|number|option|choice|pick|take|go with'
/** And said to somebody, or once more: no word of a title. */
const SAID_TO = `${CHOOSES}|sure|hey|yo|dude|bro|i said|i meant`
/** What may also begin much else, a title among it ("the right wall"), and so counts only before what is clearly one of them. */
const CHOSEN = `(?:(?:${SAID_TO}|ok|okay|right|cool|great|man|look|stop) )*`
/** And end with: "first one, dude", "the second one is fine". */
const CHOSE = '(?: (?:dude|bro|man|buddy|mate|then|yes|yeah|yep|ok|okay|sure|stop|i guess|i think|i said|is (?:fine|good|it|great)|works|sounds good))*'
/** Which one: said as it is, and as a recognizer may write it. */
const NTH = 'first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|middle|last|top|bottom'
const NUMBER = 'two|three|four|five|2|3|4|5'
/**
 * An answer while choices are up, where "two" is as often written "to". What only sounds like a number is one with little
 * around it: "for sure", "it's okay too" and "look for one" are none. And "to one" is the end of "the third one".
 */
const ORDINAL = new RegExp(`^(?:(?:(?:${CHOOSES}) )*(won|to|too|for)|(?:(?:${SAID_TO}) )*(one|1)${CHOSE}|${CHOSEN}(?:(${NTH})(?: (?:one|option|choice))?|(${NUMBER}))${CHOSE})$`)
/** That one, with nothing to say which of several. */
const THE_ONE = /\b(?:its|thats) the one\b/
/**
 * The same said into what Mayorly was saying, whose own words get in front of it, or bend what stands there: "Add the
 * second one" was "Hey, the second one", and "Two, first one" its own "Two" and an answer. All that is clearly one of
 * them counts then, after three words at the most and none that makes it a question, a refusal or something about
 * somebody ("who ate the last one"); "how about the first one" is no question.
 */
const A_QUESTION = '(?:what|how)(?! about\\b)|whats|which|who|whos|whose|where|wheres|when|whens|why|is|are|was|were|did|have|has'
const TURNS_IT = 'not|dont|didnt|isnt|wasnt|arent|never|nor|except|but|without|than|or|delete|remove|skip|forget|clear|undo|cancel|repeat|rid|was|had|took|got|ate|gave|lost'
const INTO = new RegExp(`^(?!(?:${A_QUESTION})\\b)(?:(?!(?:${TURNS_IT})\\b)\\S+ ){0,3}(?:the )?(?:(${NTH}) (?:one|option|choice)|number (one|two|three|four|five|1|2|3|4|5))${CHOSE}$`)
const ONE = /^(?:one|won|1)$/
/** Said into its voice without its "one", or by its number alone: as clear. Never "one" by itself, which every other one ends with: what was "second" before it may have gone under. */
const AS_CLEAR = new RegExp(`^(?:um |uh )*${CHOSEN}(?:${NTH}|(?:option|choice|number) (?:one|1)|${NUMBER})${CHOSE}$`)
/** Only its number, and no word that says that it is one of these. */
const BARE = new RegExp(`^(?:um |uh )*(?!.*\\b(?:number|option|choice)\\b)${CHOSEN}(?:${NUMBER})${CHOSE}$`)
/** Of a name only what no name begins with is taken off: "the right one" may be the right wall. */
const BEFORE_NAME = new RegExp(`^(?:(?:${SAID_TO}) )*`)
const ORDINALS: Record<string, number> = { first: 0, '1st': 0, one: 0, won: 0, '1': 0, top: 0, second: 1, '2nd': 1, two: 1, to: 1, too: 1, '2': 1, third: 2, '3rd': 2, three: 2, '3': 2, fourth: 3, '4th': 3, four: 3, for: 3, '4': 3, fifth: 4, '5th': 4, five: 4, '5': 4 }
const which = (t: string, by: RegExp): string | undefined => t.match(by)?.slice(1).find(Boolean)
/** Which of the short answers these words are, if they are one and nothing else: which choice, that it is to be quiet, or never mind. Never a yes, which may take a task off, nor a no, which "two" and "now" are half of. */
export function plainly(heard: string): string | null {
  const t = once(tidy(heard))
  const word = which(t, ORDINAL)
  if (word !== undefined) return `${ORDINALS[word] ?? word}`
  return HUSH.test(core(heard)) || STOPS.test(core(heard)) ? 'hush' : NO.test(t) && t.includes(' ') ? 'never mind' : null
}

/** A yes or a no and nothing else. Said into its voice they may be half of something: it asks again. */
export const nodded = (heard: string): 'yes' | 'no' | null => (YES.test(once(tidy(heard))) || THAT_ONE.test(once(tidy(heard))) ? 'yes' : refuses(heard) ? 'no' : null)
/** "First", "the last": which one, or how "first of all" begins. */
const BEGINS = new RegExp(`^(?:um |uh )*${CHOSEN}(?:${NTH})$`)
export const fragment = (heard: string): boolean => BEGINS.test(once(tidy(heard)))

// ---- tasks ----

const idOf = (f: FoundTask): Id => (f.kind === 'entry' ? f.entry.id : f.item.id)
const titleOf = (f: FoundTask): string => (f.kind === 'entry' ? f.entry.title : f.item.title)

function choiceOf(s: MayorlyState, f: FoundTask): Choice {
  const where = f.kind === 'leisure' ? 'Couch' : f.entry.ledgerId ? (s.ledgers.find((l) => l.id === f.entry.ledgerId)?.name ?? 'Tray') : 'Tray'
  return { id: idOf(f), title: titleOf(f), where }
}

/** An open entry or a couch item still on the list, by id. */
function foundById(s: MayorlyState, id: Id): FoundTask | null {
  const entry = s.entries.find((e) => e.id === id && e.doneAt === null)
  if (entry) return { kind: 'entry', entry }
  const item = s.leisure.find((l) => l.id === id && l.archivedAt === null)
  return item ? { kind: 'leisure', item } : null
}

/** Folded, with numbers as digits and a leading "the" dropped: how a name and a title are compared. */
const key = (text: string) => digitsOf(foldSearch(text)).replace(/^the /, '')
/** The ways a name may be written, each as a title's `key` is. */
const ways = (name: string) => [...new Set(spellings(foldSearch(name)).map((x) => x.replace(/^the /, '')))]
const isTitle = (title: string, name: string) => ways(name).includes(key(title))
/** Whether a title starts with this, no number of its cut in two: "chapter 2" does not begin "Chapter 21". */
const begins = (title: string, q: string) => title.startsWith(q) && !/^\d\d/.test(q.slice(-1) + title.slice(q.length))
const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? []

/** Where a task lives, as findTasks searches it: its ledger's name and code, the tray, or the couch. */
function homeOf(s: MayorlyState, f: FoundTask): string {
  if (f.kind === 'leisure') return 'couch leisure'
  const l = s.ledgers.find((x) => x.id === f.entry.ledgerId)
  return l ? key(`${l.name} ${l.code}`) : 'tray'
}

/** Whether two folded texts put different numbers to the same thing: "day 3" and "day 2 of 3", "pack 2 boxes" and "pack 3 boxes". */
function otherNumber(a: string, b: string): boolean {
  const beside = (text: string) => {
    const by = new Map<string, Set<string>>()
    text.split(' ').forEach((n, i, all) => {
      if (!/^\d/.test(n)) return
      for (const word of [i > 0 && `${all[i - 1]} _`, i < all.length - 1 && `_ ${all[i + 1]}`]) if (word) by.set(word, (by.get(word) ?? new Set()).add(n))
    })
    return by
  }
  const there = beside(b)
  return [...beside(a)].some(([word, ns]) => there.has(word) && [...ns].some((n) => !there.get(word)!.has(n)))
}

/**
 * The tasks these words could mean, best first, however the numbers in them are written. A number says
 * which one: "chapter three" is never Chapter 2, nor "day 3" Day 2 of 3.
 */
function matchesFor(s: MayorlyState, words: string): FoundTask[] {
  const seen = new Set<Id>()
  const out: FoundTask[] = []
  for (const q of spellings(words)) {
    const said = key(q)
    // Letters said one by one are a word: apart, each would be found at the start of any.
    const letters = q.match(/(?<![^ ])\p{L}(?: \p{L}(?![^ ]))+/u)?.[0]
    // And a numeral: the I that "one" may be is not the start of IEM.
    const numerals = q.split(' ').filter((w) => /^[ivx]$/.test(w))
    for (const f of findTasks(s, q, 20)) {
      if (seen.has(idOf(f))) continue
      const title = key(titleOf(f))
      if (letters && !` ${title} `.includes(` ${letters} `)) continue
      if (numerals.some((w) => !foldSearch(titleOf(f)).split(' ').includes(w))) continue
      const there = numbersIn(`${title} ${homeOf(s, f)}`)
      if (!numbersIn(said).every((n) => there.includes(n)) || otherNumber(said, title)) continue
      seen.add(idOf(f))
      out.push(f)
    }
  }
  return out
}

/**
 * The one task the words mean, when they settle it: the only match, the only title that is the
 * words exactly, or the only title that starts with them (findTasks' first tier). Otherwise null,
 * and the person chooses.
 */
function settle(words: string, matches: FoundTask[]): FoundTask | null {
  if (matches.length === 1) return matches[0]
  const exact = matches.filter((f) => isTitle(titleOf(f), words))
  if (exact.length === 1) return exact[0]
  const starts = matches.filter((f) => ways(words).some((q) => begins(key(titleOf(f)), q)))
  return starts.length === 1 ? starts[0] : null
}

/** What a name comes to: one task, the one already on the desk, several to choose from, or nothing. */
export type Named = { kind: 'one'; task: FoundTask } | { kind: 'already'; task: FoundTask } | { kind: 'many'; tasks: FoundTask[] } | { kind: 'none' }

/**
 * The task a person means by a name said to voice ("Baldur's Gate three", "the stream"). The one on the
 * desk is no place to switch to, so it counts only when nothing else has the name, or when the name is
 * its very title.
 */
export function taskNamed(s: MayorlyState, name: string): Named {
  const words = foldSearch(name)
  if (!words) return { kind: 'none' }
  const found = matchesFor(s, words)
  // Whole words beat a part of one and a slip of a letter: "the report" is Quarterly report, and never Repot the plants.
  const held = found.filter((f) => titled(titleOf(f), words, homeOf(s, f)))
  return meantBy(s, words, held.length ? held : found)
}

/** Of the tasks a name fits, the one it means. */
function meantBy(s: MayorlyState, words: string, all: FoundTask[]): Named {
  const desk = onDeskId(s)
  const exact = all.filter((f) => isTitle(titleOf(f), words))
  if (exact.length === 1 && idOf(exact[0]) === desk) return { kind: 'already', task: exact[0] }
  const others = all.filter((f) => idOf(f) !== desk)
  if (others.length === 0) return all.length ? { kind: 'already', task: all[0] } : { kind: 'none' }
  const one = settle(words, others)
  return one ? { kind: 'one', task: one } : { kind: 'many', tasks: others }
}

const SPACELESS = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/u

/** Whether a word one of them marks, "C++" or "C#", stands in the other without that mark: another name, though a search drops both. */
function otherMark(a: string, b: string): boolean {
  const marks = (text: string) => new Map([...text.toLowerCase().matchAll(/(\p{L}+)([+#]+)/gu)].map((m) => [m[1], m[2]]))
  const differs = (x: string, y: string) => [...marks(x)].some(([w, m]) => key(y).split(' ').includes(w) && marks(y).get(w) !== m)
  return differs(a, b) || differs(b, a)
}

let segmenter: Intl.Segmenter | null = null
/** Where the words of a text with no spaces begin and end. */
const seamsOf = (text: string): Set<number> => new Set([0, text.length, ...[...(segmenter ??= new Intl.Segmenter('zh', { granularity: 'word' })).segment(text)].map((x) => x.index)])

/**
 * Whether a run of Chinese or Japanese stands in the text as words of its own: "日语" is not in "明日语音", nor "作业三"
 * in "作业三十". `anywhere`: wherever its characters do, since where a word begins with no space before it is a guess.
 */
function standsIn(text: string, run: string, anywhere: boolean, seams: (text: string) => Set<number>): boolean {
  const NUMERAL = /[零〇一二两三四五六七八九十百千万]/
  for (let i = text.indexOf(run); i >= 0; i = text.indexOf(run, i + 1)) {
    const end = i + run.length
    const goesOn = [[i - 1, i], [end - 1, end]].some((pair) => pair.every((n) => NUMERAL.test(text[n] ?? '')))
    if (!goesOn && (anywhere || (seams(text).has(i) && seams(text).has(end)))) return true
  }
  return false
}

/** Small words a title may lack: "review the lease" is "Review lease renewal". Not "in" and "on", which can be all that tells two apart. */
const UNSAID = /^(?:the|my|an|to|for|of|and|at|with)$/

/**
 * Whether a title holds a name: every word of it is a word of the title, but for an article or the like that is not
 * its last word ("Part A" is not "Part B", nor is "turn on" "turn off"), and for where the task lives, said at the
 * end ("the report in work") or before its whole title ("work report"). No typo, no missing word and no word
 * inside another ("rest" is not in "Restaurant booking"), but "follow up" is "follow-up", a plural is its
 * singular when that is no other word ("news" is not two of "new"), and Chinese and Japanese, written with no
 * spaces, may stand anywhere a word begins and ends (`anywhere`: or in the middle of what looks like one).
 */
export function titled(title: string, name: string, home = '', anywhere = false): boolean {
  return !otherMark(title, name) && ways(name).some((q) => holds(key(title), q, home, anywhere))
}

const plural = (one: string, many: string) => one.length > 2 && many !== 'news' && (many === `${one}s` || (/(?:s|x|z|ch|sh|o)$/.test(one) && many === `${one}es`))
/** One word of a title and one that was said: the same, or the other's plural. */
const sameWord = (a: string, b: string) => a === b || plural(a, b) || plural(b, a)

function holds(t: string, q: string, home: string, anywhere: boolean): boolean {
  if (otherNumber(q, t)) return false
  // Each text's once: a name of many words asks of them over and over.
  const known = new Map<string, Set<number>>()
  const seams = (text: string) => known.get(text) ?? known.set(text, seamsOf(text)).get(text)!
  const has = (text: string, w: string) => (SPACELESS.test(w) ? standsIn(text, w, anywhere, seams) : text.split(' ').some((x) => sameWord(x, w)))
  const said = q.split(' ')
  const place = (words: string[]) => words.length > 0 && words.some((w) => has(home, w)) && words.every((w) => /^(?:the|my)$/.test(w) || has(home, w))
  if (said.some((_, i) => place(said.slice(0, i)) && said.slice(i).join(' ') === t)) return true
  const lives = said.findIndex((w, i) => i > 0 && /^(?:in|on|at|from|under|for)$/.test(w) && place(said.slice(i + 1)))
  const words = lives < 0 ? said : said.slice(0, lives)
  // "Write a letter" is "Write letter to Bob", but "plan a trip" is not "Plan B trip", nor is the A of a Chinese name an article.
  const letter = t.split(' ').some((x) => /^(?:[b-z]|\d+)$/.test(x) && !words.includes(x))
  const small = (w: string, i: number) => i < words.length - 1 && (w === 'a' ? !letter && !SPACELESS.test(words[i + 1]) : UNSAID.test(w))
  if (words.some((w, i) => !small(w, i) && has(t, w)) && words.every((w, i) => has(t, w) || small(w, i))) return true
  const run = q.replace(/ /g, '')
  const parts = t.split(' ')
  return parts.some((_, i) => parts.slice(i).some((_x, n) => parts.slice(i, i + n + 1).join('') === run))
}

/** Said of a task and not its name: "the resume task", "working on the resume". */
const ABOUT = /^(?:task|entry|game|thing|item|doing|going|playing|working)$/

/**
 * Open tasks with a word that begins as one of these does ("taxes", "Tax return"), or for Chinese and Japanese two
 * characters in a row, or whose first letters they are ("BG3"), the most alike first.
 */
function alike(s: MayorlyState, words: string): FoundTask[] {
  const said = searchWords(key(words)).filter((w) => !ABOUT.test(w))
  const runs = said.filter((w) => SPACELESS.test(w)).flatMap((w) => [...w].slice(1).map((c, i) => `${[...w][i]}${c}`))
  const begins = (a: string, b: string) => {
    const n = Math.min(4, a.length, b.length)
    return n > 2 && !/^\d/.test(a) && a.slice(0, n) === b.slice(0, n)
  }
  return findTasks(s, '', 500).map((f) => {
    const title = key(titleOf(f))
    const first = title.split(' ').map((x) => (/^\d/.test(x) ? x : x[0])).join('')
    const n = said.filter((w) => title.split(' ').some((x) => begins(w, x))).length + runs.filter((r) => title.includes(r)).length
    return { f, n: first.length > 1 && said.includes(first) ? n + 1 : n }
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.f)
}

/** The ledger this is the name or the code of, said on its own or as time in it ("back to work", "ledger time in Garden"). */
function ledgerCalled(s: MayorlyState, words: string): Ledger | null {
  const name = key(words.replace(/^(?:back to |ledger time (?:in|on) |time (?:in|on) )/, '').replace(/ ledger$/, '')).replace(/^my /, '')
  return s.ledgers.find((l) => key(l.name) === name || foldSearch(l.code) === name) ?? null
}

/**
 * What a name an agent passed on comes to: as `Named`, or `ledger`, one whose name it is, with its open entries, or
 * `near`, only tasks somewhat like it. `also`: others whose title holds the name too, though only one begins with it.
 */
export type Asked = (Named & { also?: FoundTask[] }) | { kind: 'ledger'; ledger: Ledger; tasks: FoundTask[] } | { kind: 'near'; tasks: FoundTask[] }

/**
 * The task a person means by a name they gave an AI agent (the connector's mayorly_start). Nobody sees what
 * was found before it starts, and a model spells names right, so only a title that holds the whole name
 * settles it; "Email Sarah" never starts "Email Mike". The task on the desk counts like any other: sending the
 * agent the prompt may just have put it there (the AI prompt rule).
 */
export function taskAsked(s: MayorlyState, name: string): Asked {
  const words = foldSearch(name)
  if (!words) return { kind: 'none' }
  const all = matchesFor(s, words)
  const held = all.filter((f) => titled(titleOf(f), name, homeOf(s, f)))
  const exact = held.filter((f) => isTitle(titleOf(f), words))
  const ledger = exact.length ? null : ledgerCalled(s, words)
  if (ledger) return { kind: 'ledger', ledger, tasks: openFlow(s).filter((e) => e.ledgerId === ledger.id).map((entry) => ({ kind: 'entry', entry })) }
  if (!held.length) {
    const tasks = [...all, ...alike(s, words).filter((f) => !all.some((x) => idOf(x) === idOf(f)))]
    return tasks.length ? { kind: 'near', tasks } : { kind: 'none' }
  }
  // Where words are cut in Chinese is a guess: a title with the name's characters anywhere may be the one meant.
  const maybe = exact.length ? [] : all.filter((f) => !held.includes(f) && titled(titleOf(f), name, homeOf(s, f), true))
  if (maybe.length) return { kind: 'many', tasks: [...held, ...maybe] }
  const first = held.filter((f) => ways(words).some((q) => `${key(titleOf(f))} `.startsWith(`${q} `)))
  const one = [exact, held, first].find((x) => x.length === 1)?.[0]
  if (!one) return { kind: 'many', tasks: exact.length > 1 ? exact : held }
  const also = exact.length ? [] : held.filter((f) => f !== one)
  return { kind: idOf(one) === onDeskId(s) ? 'already' : 'one', task: one, ...(also.length ? { also } : {}) }
}

/** A task as a list offers it: its id, its title and where it lives. */
export const offered = (s: MayorlyState, f: FoundTask): Choice => choiceOf(s, f)

// ---- acting ----

/** What wakes it, as it is said: a wake phrase, if there is one, comes before everything. */
export const wakeWords = (phrase: string | undefined): string => (phrase ? `${phrase}, wake up` : 'wake up')

/** What is only tried on a copy, to see what comes of it. */
const TRIED = (now: number) => ({ now, newId: () => 'tried', random: () => 0, device: 'tried' })

/** The desk as it stands. One that runs on another device is held here, looking paused as it was heard of: it goes by where it has got to there, as it would be taken over. */
const standing = (s: MayorlyState, now: number): MayorlyState => (s.desk.heldAt === null ? s : reduce(s, { type: 'desk/claim', name: 'tried' }, TRIED(now)).state)

/** What these would come to: the state after them, and why it is nothing, in the words the reducer refuses them with (the couch without a coin). */
function tried(s: MayorlyState, actions: Action[], now: number): { s: MayorlyState; no: string | null } {
  for (const a of actions) {
    const { state, events } = reduce(s, a, TRIED(now))
    const no = events.find((e) => e.type === 'notice')
    if (no) return { s, no: no.text }
    s = state
  }
  return { s, no: null }
}

/** An act that would be refused is no act: why, in its place. */
function allowed(v: VoiceState, r: Turn, s: MayorlyState, now: number): Turn {
  const no = r.reply.kind === 'act' ? tried(s, r.reply.actions, now).no : null
  return no === null ? r : { v: { ...v, window: null }, reply: { kind: 'say', says: no, ...(r.reply.own ? { own: true } : {}) } }
}

const why = (heard: string): SwitchWhy => ({ cause: 'voice', via: `Said "${heard.trim().replace(/\s+/g, ' ').slice(0, 80)}"` })

/** Where the plain switch goes, in words, when the list or the desk can say it before it happens. */
function switchTarget(s: MayorlyState, a: Action): string | null {
  if (a.type === 'desk/select') {
    const id = a.entryId ?? a.leisureId
    const f = id ? foundById(s, id) : null
    return f ? titleOf(f) : null
  }
  const back = switchBack(s)
  const id = back?.entryId ?? back?.leisureId ?? switchSession(s)?.block.entryId ?? switchSession(s)?.block.leisureId
  const f = id ? foundById(s, id) : null
  return f ? titleOf(f) : null
}

const deskAt = (s: MayorlyState): string | null => deskEnd(s)?.key ?? null
const clockOf = ({ desk }: MayorlyState): string => `${desk.status} ${desk.bankMs} ${desk.runStartedAt}`

/**
 * What puts the desk back as it stands now, after this act: the task that was on it, the rest it was in with what
 * was left of it, and its clock stopped if it stood. Null when nothing does.
 */
function wayBack(s: MayorlyState, a: Action, now: number): Done['desk'] | null {
  const { status, block, plan } = s.desk
  const after = tried(s, [a], now).s
  const to = onDeskId(s)
  // A break taken early goes back to the task it left, and to the block as it was.
  if (a.type === 'desk/skip') return { at: deskAt(after), back: [{ type: 'desk/skipRest', ...(block ? { cut: { durationMs: block.durationMs, spentMs: blockElapsed(s, now) } } : {}) }, ...stood(s)] }
  if (a.type === 'desk/pause' || a.type === 'desk/resume') return { at: deskAt(after), back: [{ type: a.type === 'desk/pause' ? 'desk/resume' : 'desk/pause' }] }
  const resting = block?.kind === 'rest'
  const rest: Action[] = resting && (plan?.mode === 'pomodoro' || plan?.mode === 'couch') ? [{ type: 'desk/rest', block, spentMs: blockElapsed(s, now) }] : []
  if (a.type === 'desk/skipRest' && !rest.length) return null
  const there: Action[] = status === 'idle' ? [{ type: 'desk/standDown' }] : a.type === 'desk/skipRest' ? [] : [{ type: 'desk/switch' }]
  const back = [...there, ...rest, ...stood(s)]
  return deskAt(tried(after, back, now).s) === deskAt(s) ? { at: deskAt(after), back, to } : null
}
/** A desk that stood goes on standing. */
const stood = ({ desk: { status } }: MayorlyState): Action[] => (status === 'paused' || status === 'ready' ? [{ type: 'desk/pause' }] : [])

/** The way back as it is by now: a switch goes to what was left last, which may be another task than the one it came from. */
function wayThere(s: MayorlyState, { back, to }: NonNullable<Done['desk']>, now: number): Action[] {
  if (!to || back[0]?.type !== 'desk/switch' || onDeskId(tried(s, back, now).s) === to) return back
  const f = foundById(s, to)
  const go = f && switchToAction(s, f)
  return go ? [go, ...back.slice(1)] : back
}

/** An act on the desk, which undo takes back. */
function act(v: VoiceState, s: MayorlyState, a: Action, says: string | null, undone: string, heard: string, now: number, went?: number): Turn {
  const desk = wayBack(s, a, now)
  return { v: { ...v, window: null, last: desk ? { at: now, undo: [], says: s.desk.status === 'idle' ? 'Off the desk' : undone, desk, ...(went ? { went } : {}), did: says ?? 'Back to work' } : null }, reply: { kind: 'act', actions: [a], says, why: why(heard) } }
}

/** Going to one task: the switcher's own way there. On the desk already, its clock starts if it is stopped. */
function goTo(v: VoiceState, s: MayorlyState, f: FoundTask, heard: string, now: number): Turn {
  const a = startAction(s, f)
  if (!a) return { v: { ...v, window: null }, reply: { kind: 'say', says: `Already on ${titleOf(f)}` } }
  return act(v, s, a, `On ${titleOf(f)}`, a.type === 'desk/resume' ? 'Paused' : 'Back', heard, now)
}

/** How much more alike than the next a name has to sound to be the one meant (sounds.ts). */
const AHEAD = 0.08

/**
 * The tasks whose names sound like these words, for a name no search finds: the likeliest first, and only those about
 * as likely. A number that was said is in the name. `most`: how unlike it may be at most; `whole`: like all of the name.
 */
function bySound(s: MayorlyState, words: string, most = 1, whole = false): FoundTask[] {
  const said = asSaid(words)
  const numbers = numbersIn(key(words))
  const near = findTasks(s, '', 500).flatMap((f) => {
    const there = numbersIn(key(titleOf(f)))
    const d = numbers.every((n) => there.includes(n)) ? soundsLike(said, asSaid(foldSearch(titleOf(f))), whole) : null
    return d === null || d > most ? [] : [{ f, d }]
  }).sort((a, b) => a.d - b.d)
  return near.filter((x) => x.d < near[0].d + AHEAD).map((x) => x.f)
}

const initials = (words: string) => words.split(' ').map((w) => (/^\d/.test(w) ? w : w[0])).join('')

/** The tasks a name is the first letters of, or the other way round: "BG three" for Baldur's Gate 3, "grand theft auto six" for GTA VI. */
function byInitials(s: MayorlyState, name: string): FoundTask[] {
  const said = key(name)
  const letters = said.replace(/ /g, '')
  const long = said.match(/^((?:[^\d ]\S* ){2,}[^\d ]\S*)( \d+)?$/)
  return findTasks(s, '', 500).filter((f) => {
    const title = key(titleOf(f))
    return (/^\p{L}{2,4}\d*$/u.test(letters) && initials(title).startsWith(letters)) || (!!long && title.startsWith(initials(long[1]) + (long[2] ?? '')))
  })
}

/** Before a name said by itself: "let's do the dishes", "I need to work on the resume", "back to the report". */
const TOWARD = /^(?:(?:now|and|then|next|lets|let (?:us|me)|i (?:need|want|have|would like) to|id like to|(?:im |i am )?(?:going to|about to|gonna)|im|i am|ill|i will|(?:its )?time (?:to|for)|(?:move|change|switch)(?: (?:on|back|over|(?:the |my )?task))? to|(?:go|get)(?: back)? to|back to|on to|onto|to|put me(?: back)? on|(?:start|set) (?:a |the |my )?(?:timer|clock|desk) (?:for|on|to)|get started (?:on|with)|start|begin|continue|resume|do|doing|work on|working on|focus on|track|time|play|playing|watch|watching|open|(?:the |my )?task) )+(?=\S)/
/** Being at something. Of any other word in -ing nobody knows: "skipping the dishes", "bring the laptop". */
const AT_IT = /^(?:begin|build|clean|cod|continu|cook|debugg|design|do|draft|draw|edit|finish|fix|learn|mak|plann|practi[cs]|prepar|read|resum|review|start|study|tackl|test|wash|work|writ)ing$/
/** Asked, and not said to be done: "do I have to do the dishes". */
const WONDERS = /^(?:am|are|did|do|does|had|has|have|is|must|should|was|were|will|would) (?:he|i|it|she|they|we|you)\b/
/** After one: "the dishes I guess", and what is left of "the dishes for now". */
const AFTER = /(?: (?:i guess|i think|for|today))+$/

/**
 * The tasks a name means that somebody says by itself, on purpose (siri.ts), with the words that were the name: titles
 * that hold every word of it, a ledger's tasks by its name, titles by their first letters ("BG3") or that sound like it from
 * end to end. "Pause Baldur's Gate 3" is no name: no title has the "pause", and nobody would see what was made of it.
 */
export function tasksCalled(s: MayorlyState, said: string): { name: string; tasks: FoundTask[] } {
  const t = tidy(said)
  if (WONDERS.test(t)) return { name: t, tasks: [] }
  const to = t.replace(TOWARD, '').replace(AFTER, '')
  // "Finishing the report" is the report, and "reading chapter 5" Read chapter 5.
  const [, at, it] = to.match(/^(\p{L}+ing) (\S.*)$/u) ?? []
  const names = [...new Set([...namesIn(t), ...namesIn(to), ...(it ? [it] : [])])]
  const isAt = (name: string) => (f: FoundTask) => name !== it || AT_IT.test(at) || ((verb) => verb.length > 2 && at.startsWith(verb))(key(titleOf(f)).split(' ')[0].replace(/e$/, ''))
  // "One on one" is a title with 1:1 in it.
  const nothing = (x: string) => x.split(' ').every((w) => NOTHING.has(w)) && !/\d[/:]\d/.test(ways(x).join(' '))
  for (const name of names) {
    const found = matchesFor(s, name).filter(isAt(name))
    // By its name alone: "the car" is not the ledger with the code CAR.
    const its = s.ledgers.find((l) => foldSearch(l.name) === name)
    const tasks = found.filter((f) => isTitle(titleOf(f), name)
      || (its ? f.kind === 'entry' && f.entry.ledgerId === its.id
        // One word of a title as long as a sentence says nothing of it, but for "the deck".
        : !nothing(name) && titled(titleOf(f), name, homeOf(s, f)) && (telling(key(titleOf(f))).length <= 6 || told(f, name).n > 1 || /^(?:the|my) /.test(name))))
    if (tasks.length) return { name, tasks }
  }
  const name = namesIn(to).at(-1)!
  // "I emailed the landlord" tells of it, however much it sounds like Email the landlord.
  if (nothing(name) || /^(?:i|we|you|he|she|they) /.test(to)) return { name, tasks: [] }
  const letters = key(name).replace(/ /g, '')
  const short = byInitials(s, name).filter((f) => /\d/.test(letters) || (letters.length > 2 && initials(key(titleOf(f))) === letters))
  if (short.length) return { name, tasks: short.filter(isAt(name)) }
  const all = bySound(s, name, 0.12, true)
  return { name, tasks: (all.length ? all : findTasks(s, '', 500).filter((f) => halfBySound(titleOf(f), name))).filter(isAt(name)) }
}

/** Whether a name sounds like a good half of a title that says which it is: "boulders gate" for Baldur's Gate 3, but never "log off" for the "League of" in one. */
function halfBySound(title: string, name: string): boolean {
  const words = key(title).split(' ')
  const n = name.split(' ').length
  const its = telling(key(title))
  if (n < 2) return false
  return [n - 1, n, n + 1].some((size) => size > 1 && words.some((_, i) => {
    const part = words.slice(i, i + size)
    const tells = part.filter((w) => its.includes(w)).length
    return part.length === size && tells > 1 && tells * 2 >= its.length && (soundsLike(asSaid(name), asSaid(part.join(' ')), true) ?? 1) <= 0.12
  }))
}

/** The choice between several, or the one. */
function between(v: VoiceState, s: MayorlyState, tasks: FoundTask[], heard: string, now: number): Turn {
  return tasks.length === 1 ? goTo(v, s, tasks[0], heard, now) : offer(v, tasks.map((f) => choiceOf(s, f)), now)
}

/** Which one? The first few are shown, and any of them may be named. Of one alone: whether that is it. */
function offer(v: VoiceState, options: Choice[], now: number): Turn {
  const says = options.length > MAX_CHOICES ? 'More than five: say more of the name, or pick one' : options.length === 1 ? `Did you mean ${options[0].title}?` : 'Which one?'
  return { v: { ...v, window: { kind: 'choose', options, until: now + WINDOW_MS } }, reply: { kind: 'choose', options: options.slice(0, MAX_CHOICES), says } }
}

/** Words that say nothing of which task is meant: a name of only these is no name ("switch to the other one", "to that"). */
const NOTHING = new Set('the a an it its that this these those him her me you us them what which who how on off in out up down one ones other others another next new old same something anything someone else thing things stuff here there now then again last first second my your his our their to and or for of at with by from uh um like so just too two is do be go'.split(' '))
/** Of a title, the words that say which task it is; all of them when none does. */
const telling = (title: string): string[] => {
  const all = title.split(' ')
  const some = all.filter((w) => !/^(?:the|my|a|an|to|for|of|and|at|with|in|on|do|it|is|\d.*)$/.test(w))
  return some.length ? some : all
}

/** How many of the words that tell a title these words have, and whether they are all of them. */
const told = (f: FoundTask, words: string, verb = '') => toldOfTitle(titleOf(f), words, verb)
function toldOfTitle(title: string, words: string, verb = ''): { n: number; all: boolean } {
  const its = telling(key(title))
  const said = ways(words).flatMap((q) => q.split(' ')).concat(verb.split(' '))
  const n = its.filter((w) => said.some((x) => sameWord(w, x))).length
  return { n, all: n === its.length }
}

/** Of what was said, the words that may be part of a name. */
const wordsIn = (said: string): Set<string> => new Set(said.split(' ').filter((w) => !NOTHING.has(w)))
/** Whether so many of them are most of what was said: one that a word in passing sounds like was not meant. */
const mostOf = (some: Iterable<string>, all: Set<string>): boolean => [...some].filter((w) => all.has(w)).length * 2 >= Math.max(1, all.size)

/**
 * Whether these words have one that tells the task, or that sounds like it: "gio guess her" for GeoGuessr. A name as short
 * as IEM sounds like something in every other sentence, "get" like Gate: there "im" has to be most of what was said.
 */
function bears(title: string, words: string): boolean {
  const its = telling(key(title))
  const all = wordsIn(words)
  return toldOfTitle(title, words).n > 0 || soundingLike(words, its).size > 0 || mostOf([...all].filter((w) => its.some((x) => soundsApart(w, x) === 0)), all)
}

/**
 * Whether a name says enough of a title to be meant when its command is also said to people: "open the door" is not
 * Fix the front door. All that tells it from others, or two such words, the command itself counting as one where the
 * title has it ("play the piano"). One is enough of what is worked on, or played on the couch.
 */
function enough(f: FoundTask, words: string, verb: string): boolean {
  const { n, all } = told(f, words, verb)
  return titled(titleOf(f), words) && (all || n > 1 || (n === 1 && (/work/.test(verb) || (verb === 'play' && f.kind === 'leisure'))))
}

/** The name in what came after "switch to": as it was said, then without the words around it that are part of none. */
function namesIn(said: string): string[] {
  const from = said.replace(/^(?:(?:um|uh|er|erm|hmm|like|okay|(?:the )?task) )+(?=\S)/, '').replace(/ task$/, '')
  const to = from.replace(/(?: (?:then|instead|again|first|(?:real|really) quick|for (?:now|a (?:bit|while|sec|second|minute))|and start(?: the (?:timer|clock))?))+$/, '')
  return [...new Set([said, from, to, to.replace(/^(?:playing |watching |working on |\w+ing (?=(?:the|my) ))/, '')])]
}

/** People, and what is somebody else's or nobody's in particular: no name for the clerk to look for. */
const NOT_A_NAME = /^(?:your|his|her|their|our|this|that|these|those|some|any|another|an?)\b|\b(?:heat|flame|burner|channel|hands?|side|gear)\b/

/**
 * Whether a task was found by a word that is only a letter off one of its title's and does not sound like it, or that
 * stands inside one: a recognizer writes words that there are, so "Gale" is no typo of "Gate", nor "cooking" of
 * "booking", but another name.
 */
function onlyNear(s: MayorlyState, f: FoundTask, name: string): boolean {
  const words = searchWords(name)
  return words.length < 3 && !words.every(hasWord(s, f))
}

/** Whether a word somebody said is one of a task's title or of where it lives. Nobody who says "tea" means the steak, or the team: it is there whole, or is short for one, as "bio" is, or sounds like it. */
function hasWord(s: MayorlyState, f: FoundTask): (w: string) => boolean {
  const title = foldSearch(titleOf(f))
  const text = `${title} ${key(titleOf(f))} ${homeOf(s, f)}`
  const its = text.split(' ')
  const starts = (w: string) => (SPACELESS.test(w) ? text.includes(w) : its.some((x) => x === w || plural(w, x) || (x.startsWith(w) && (w.length > 3 || (x.length > w.length + 2 && telling(key(titleOf(f))).length <= 6)))))
  return (w) => /\d/.test(w) || starts(w) || ways(w).some((x) => (/\d/.test(x) ? text.includes(x) : starts(x))) || title.split(' ').some((x) => soundsLike(w, x, true) !== null)
}

/**
 * Whether a name may well be another task's, though a search finds this one: it has a word this title has not, and the
 * title one it has not, besides the verb it begins with. "One on one with Dana" is not 1:1 with Mike, but "the IEM report
 * draft" is Write IEM report.
 */
function anothers(s: MayorlyState, f: FoundTask, name: string): boolean {
  const has = hasWord(s, f)
  const title = key(titleOf(f))
  // In any way its numbers may be written, "four oh one K", or a word cut in two: "skate boarding".
  if (ways(name).some((q) => title.replace(/ /g, '').includes(q.replace(/ /g, '')) || searchWords(q).every((w) => NOTHING.has(w) || ABOUT.test(w) || has(w)))) return false
  const said = searchWords(name)
  // Not one word of it as it may be written, or a number alone: all of it misheard ("GDA zigs" for GTA 6), and like it as a whole.
  if (!ways(name).some((q) => searchWords(q).some((w) => !/^\d+$/.test(w) && title.split(' ').some((x) => sameWord(w, x))))) return false
  const its = telling(TO_DO.test(title) ? title.replace(/^\S+ /, '') : title)
  return !its.every((x) => said.some((w) => sameWord(w, x) || x.startsWith(w) || soundsLike(w, x, true) !== null))
}

/** Of "the laundry and then the kitchen" the laundry, unless a title says all of it. */
function nowOf(s: MayorlyState, name: string): string {
  const first = name.replace(/ (?:and )?(?:then|after that) (?=\S).*$/, '')
  return first === name || findTasks(s, '', 500).some((f) => isTitle(titleOf(f), name)) ? name : first
}

/** Of two places to go to in one breath, the second is for later where one of these was said. */
const THEN = /\b(?:then|after (?:that|this|it)|afterwards)\b/
const GOES = new Set<Deed['do']>(['go', 'pick', 'next', 'back', 'rest'])

/**
 * "Switch to X": settled, a list to choose from, or the clerk's turn when nothing matched. `how` far it may go to find
 * it: only a task's own words (`sure`), by its `sound`, or by the `clerk`.
 */
function switchTo(v: VoiceState, s: MayorlyState, all: string, heard: string, now: number, how: 'sure' | 'sound' | 'clerk'): Turn {
  const said = nowOf(s, all)
  const names = namesIn(said)
  const none: Turn = { v, reply: NONE }
  const name = names.at(-1)!
  // "One on one" is a title with 1:1 in it.
  if (name.split(' ').every((w) => NOTHING.has(w)) && !/\d[/:]\d/.test(ways(name).join(' '))) {
    const its = findTasks(s, '', 500).filter((f) => names.some((x) => isTitle(titleOf(f), x)))
    return its.length ? between(v, s, its, heard, now) : none
  }
  for (const x of names) {
    const named = taskNamed(s, x)
    const tasks = named.kind === 'none' ? [] : named.kind === 'many' ? named.tasks : [named.task]
    const meant = tasks.filter((f) => (how === 'sure' ? titled(titleOf(f), x, homeOf(s, f)) : !onlyNear(s, f, x)))
    if (meant.length === 1 && anothers(s, meant[0], x)) return offer(v, [choiceOf(s, meant[0])], now)
    if (meant.length) return between(v, s, meant, heard, now)
  }
  // A name of more than a few words is not a task's name said to Mayorly.
  if (how === 'sure' || name.split(' ').length > 6) return none
  const short = byInitials(s, name)
  if (short.length) return between(v, s, short, heard, now)
  const near = bySound(s, name)
  if (near.length === 1 && anothers(s, near[0], name)) return offer(v, [choiceOf(s, near[0])], now)
  if (near.length) return between(v, s, near, heard, now)
  if (how === 'sound' || NOT_A_NAME.test(name)) return none
  // Nothing found by the words or by their sound: the clerk, which hears "BG three" as Baldur's Gate 3,
  // may pick among the tasks there are, most recent first.
  const desk = onDeskId(s)
  const options = findTasks(s, '', 20).filter((f) => idOf(f) !== desk).map((f) => choiceOf(s, f))
  if (options.length === 0) return { v: { ...v, window: null }, reply: { kind: 'say', says: 'No tasks to switch to' } }
  return { v: { ...v, window: { kind: 'looking', until: now + SEEK_MS } }, reply: { kind: 'clerk', words: name, options } }
}

/** "Play X", "go to X", which people say to each other: only a name that says which task it is, and never a guess. */
function start(v: VoiceState, s: MayorlyState, verb: string, said: string, heard: string, now: number): Turn {
  for (const x of namesIn(said)) {
    const named = taskNamed(s, x)
    const tasks = (named.kind === 'none' ? [] : named.kind === 'many' ? named.tasks : [named.task]).filter((f) => enough(f, x, verb))
    if (tasks.length) return between(v, s, tasks, heard, now)
  }
  return { v, reply: NONE }
}

/** What is switched by hand: "switch the laundry", "swap the batteries". */
const BY_HAND = /^(?:laundry|lights?|lamps?|channels?|sides?|seats?|places?|gears?|batter(?:y|ies)|cars?|keys?|tires?|sheets?|towels?|bags?|shoes?|books?|plates?|pans?|filters?|images?|colou?rs?|columns?|values?|order|songs?|music|phones?|weapons?|items?|roles?|lanes?)$/

/**
 * "Switch" and a name with the "to" between them misheard or lost. "Switch two" is as good as "switch to", and so are
 * "switch as a" and "switch the" ("switch the taxes"), but for what is switched by hand; another small word needs all
 * that tells a title or two of its words, and none at all two of them ("switch cars").
 */
function switchNear(v: VoiceState, s: MayorlyState, small: string, said: string, heard: string, now: number): Turn {
  const [to, some] = [/^ (?:(?:to|two|too|2)\b|(?:the|(?:as|or)(?: a| the)?)$)/.test(small) && !BY_HAND.test(said), small !== '']
  const named = taskNamed(s, said)
  const tasks = (named.kind === 'none' ? [] : named.kind === 'many' ? named.tasks : [named.task]).filter((f) => {
    const { n, all } = told(f, said)
    return titled(titleOf(f), said) && (to || n > 1 || (some && all && !BY_HAND.test(said)))
  })
  if (tasks.length) return between(v, s, tasks, heard, now)
  const near = said.split(' ').length > 1 || (some && !BY_HAND.test(said)) ? bySound(s, said, 0.12, !to && !said.includes(' ')) : []
  return near.length ? between(v, s, near, heard, now) : { v, reply: NONE }
}

/** The clerk's answer to a `clerk` reply: the task it picked, or why nothing happened. */
export function picked(v: VoiceState, id: Id | null, words: string, heard: string, there: MayorlyState, now: number): Turn {
  const f = id ? foundById(there, id) : null
  if (!f) return { v: { ...v, window: null }, reply: { kind: 'say', says: `No task like "${words}"` } }
  const s = standing(there, now)
  return allowed(v, goTo(v, s, f, heard, now), s, now)
}

/** Taking a task off, and what "undo" does of it later. */
function clear(v: VoiceState, s: MayorlyState, c: Clearing, heard: string, now: number): Turn {
  const id = 'id' in c.action ? c.action.id : undefined
  const off = c.what !== 'chore' && id && id === onDeskId(s) ? { id, next: onDeskId(tried(s, [c.action], now).s) } : undefined
  const last = { at: now, undo: [c.undo], says: c.what === 'chore' ? `${c.title} is not done` : `Reopened ${c.title}`, off, did: `Cleared ${c.title}` }
  return { v: { ...v, window: null, last }, clears: c.what !== 'chore', reply: { kind: 'act', actions: [c.action], says: `${c.what === 'chore' ? 'Done:' : 'Cleared'} ${c.title}`, why: why(heard) } }
}

/**
 * The last act taken back, for a while. The desk goes back the way it came, but not once it has gone somewhere else; a
 * task taken off it goes back on it, on the same condition. A line that is still with the clerk is taken back as it
 * lands, an act of nothing yet, and one that has been worked on since is no slip any more.
 */
function undone(v: VoiceState, s: MayorlyState, heard: string, now: number): Turn {
  const { at, undo, says, off, desk } = v.last ?? { at: 0, undo: [], says: '' }
  // One that voice put on the desk itself, as it was added, is worked on from the start.
  const worked = !desk && (undo ?? []).some((a) => (a.type === 'entry/delete' || a.type === 'leisure/delete') && (a.id === onDeskId(s) || s.segments.some((x) => x.entryId === a.id || x.leisureId === a.id)))
  const moved = desk && (desk.at !== deskAt(s) || (desk.clock !== undefined && desk.clock !== clockOf(s)))
  // Taken off the list since, or made something else; or added elsewhere and not heard of here yet, so it is asked for again.
  const gone = (undo ?? []).some((a) => ((a.type === 'entry/delete' || a.type === 'entry/reopen') && !s.entries.some((e) => e.id === a.id)) || (a.type === 'leisure/delete' && !s.leisure.some((l) => l.id === a.id && l.archivedAt === null)) || (a.type === 'calendar/event-delete' && !s.calendar.events.some((e) => e.id === a.id)))
  if (!v.last || now - at > UNDO_MS || moved || worked) return { v: { ...v, window: null, last: null }, reply: { kind: 'say', says: 'Nothing to undo' } }
  if (gone) return { v: { ...v, window: null }, reply: { kind: 'say', says: 'That is not here to take back' } }
  // Its voice settings are one group: only the talking goes back, whatever was set beside it since.
  const back = (undo ?? []).map((a): Action => (a.type === 'settings/update' && a.patch.voice ? { ...a, patch: { voice: { ...s.settings.voice, talk: a.patch.voice.talk } } } : a))
  const actions = [...(desk ? wayThere(s, desk, now) : []), ...back]
  if (undo && off && onDeskId(s) === off.next) {
    const open = tried(s, undo, now).s
    const f = foundById(open, off.id)
    const go = f && switchToAction(open, f)
    const back: Action[] = go ? [go, ...stood(s)] : []
    if (tried(open, back, now).no === null) actions.push(...back)
  }
  return { v: { ...v, window: null, last: v.last.first ?? null }, reply: { kind: 'act', actions, says, why: why(heard) } }
}

// What the plain commands come to, however they were said: by the book, or as an AI read them.

const saying = (v: VoiceState, says: string, tells = false): Turn => ({ v: { ...v, window: null }, reply: { kind: 'say', says }, tells })
const switching = (v: VoiceState, s: MayorlyState, heard: string, now: number): Turn => {
  const a = quickSwitch(s)
  if (!a) return saying(v, 'Nowhere to switch to')
  const target = switchTarget(s, a)
  return act(v, s, a, target ? `On ${target}` : null, 'Back', heard, now, now)
}
const pausing = (v: VoiceState, s: MayorlyState, heard: string, now: number): Turn =>
  s.desk.status === 'running' ? act(v, s, { type: 'desk/pause' }, 'Paused', 'Going again', heard, now) : saying(v, s.desk.status === 'idle' ? 'Nothing on the desk' : s.desk.status === 'ready' ? 'It has not started' : 'Already paused')
const resuming = (v: VoiceState, s: MayorlyState, heard: string, now: number): Turn =>
  s.desk.status === 'paused' || s.desk.status === 'ready' ? act(v, s, { type: 'desk/resume' }, 'Going again', 'Paused', heard, now) : saying(v, s.desk.status === 'idle' ? 'Nothing on the desk' : 'Already going')
const working = (v: VoiceState, s: MayorlyState, heard: string, now: number): Turn => act(v, s, { type: 'desk/skipRest' }, null, 'Back to the rest', heard, now)
const sleeping = (v: VoiceState, opts: VoiceOptions): Turn => ({ v: { ...v, window: null, asleep: true }, reply: { kind: 'say', says: `Asleep: say ${wakeWords(opts.phrase)}`, own: true } })
/** Its own voice, on this computer: off for good, or on again. A question on the screen stays there, but for the one this answers. Siri has a voice of her own. */
function talking(v: VoiceState, s: MayorlyState, on: boolean, heard: string, now: number, opts: VoiceOptions): Turn {
  const asked = v.window?.kind === 'maybe' && (v.window.deed.do === 'quiet' || v.window.deed.do === 'talk')
  if (opts.direct || s.settings.voice.talk === on) return asked ? saying(v, on ? 'It asks out loud already' : 'It is quiet already') : { v, reply: NONE }
  const set = (talk: boolean): Action => ({ type: 'settings/update', patch: { voice: { ...s.settings.voice, talk } } })
  const last = { at: now, undo: [set(!on)], says: on ? 'Quiet again' : 'Asks out loud again', did: on ? 'It asks its questions out loud again' : 'It asks nothing out loud any more' }
  return { v: { ...v, last, ...(asked ? { window: null } : {}) }, reply: { kind: 'act', actions: [set(on)], says: on ? 'Asks out loud again' : `Quiet from now on. To undo it, say ${opts.phrase ? `${opts.phrase}, ` : ''}talk again`, why: why(heard), own: true, ...(asked ? {} : { keeps: true }) } }
}
/** What is on the desk is done. A chore is no task: nothing is lost by hearing it wrong, so it never asks first. */
function finishing(v: VoiceState, s: MayorlyState, heard: string, now: number, ask: boolean, was?: Clearing | null): Turn {
  const c = was === undefined ? clearing(s, now) : was
  if (c && c.what !== 'chore' && 'id' in c.action && c.action.id && !foundById(s, c.action.id)) return saying(v, 'That one is gone')
  if (!c) return saying(v, ((x) => x && !x.chore)(askedChore(s)) ? 'Pick a chore first' : 'Nothing on the desk to clear')
  return ask && c.what !== 'chore' ? unsureOf(v, c, now) : clear(v, s, c, heard, now)
}
const unsureOf = (v: VoiceState, c: Clearing, now: number): Turn => ({ v: { ...v, window: { kind: 'confirm', clear: c, until: now + WINDOW_MS } }, clears: true, reply: { kind: 'confirm', says: `Clear ${c.title}?` } })

/** "What's on?" in a line: the task, how it stands and the time left. */
function status(s: MayorlyState, now: number): string {
  const view = blockView(s, now)
  if (!view || s.desk.status === 'idle') return 'Nothing on the desk'
  const left = view.remainingMs === null ? '' : `, ${Math.max(0, Math.ceil(view.remainingMs / 60_000))} min left`
  if (view.block.kind === 'rest') {
    const asked = askedChore(s)
    return `Rest${left}${asked?.chore && !asked.done ? `. The chore: ${asked.chore.title}` : ''}`
  }
  const stands = s.desk.status === 'running' ? '' : s.desk.status === 'ready' ? ', waiting to start' : ', paused'
  return `${deskTitle(s) ?? 'Ledger time'}${stands}${left}`
}

const long = (ms: number): string => ((m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`))(Math.round(ms / 60_000))
/** "How much did I do today?" in a line, or how long it was for one task. */
function today(s: MayorlyState, now: number, id?: Id, tz?: string): string {
  const from = tz ? startOfDayIn(now, tz) : startOfDay(now)
  const f = id ? foundById(s, id) : null
  if (f) {
    const ms = s.segments.reduce((sum, x) => sum + (x.entryId === id || x.leisureId === id ? Math.max(0, (x.end ?? now) - Math.max(x.start, from)) : 0), 0)
    return ms < 30_000 ? `No time on ${titleOf(f)} today` : `${titleOf(f)} today: ${long(ms)}`
  }
  const d = dayStats(s, from, now)
  const parts = [d.focusMs >= 30_000 ? `${long(d.focusMs)} of focus` : '', d.tomatoes ? `${d.tomatoes} ${d.tomatoes === 1 ? 'tomato' : 'tomatoes'}` : '', d.cleared ? `${d.cleared} cleared` : ''].filter(Boolean)
  return parts.length ? `Today: ${parts.join(', ')}` : 'Nothing yet today'
}

/** Which of the choices a name means: the one that is all of it, or those that hold its words, where they live included; then by its sound. */
function amongst(options: Choice[], name: string, sound: boolean): Choice[] {
  const qs = ways(name)
  const all = options.filter((c) => qs.includes(key(c.title)))
  if (all.length) return all
  // "The eighth" is the day of a date.
  const day = dayOf(foldSearch(name))
  if (day) qs.push(String(day))
  const words = qs.map((q) => q.split(' ').filter((w) => w && !/^(?:the|my|a|an|of|for)$/.test(w))).filter((q) => q.length)
  const held = options.filter((c) => {
    const its = `${key(c.title)} ${key(c.where)}`.split(' ').flatMap((w) => [w, ...(/^\d+[/:]\d+$/.test(w) ? w.split(/[/:]/) : [])])
    return words.some((q) => q.every((w) => its.some((x) => sameWord(x, w) || (w.length > 2 && !/^\d/.test(w) && x.startsWith(w)))))
  })
  if (held.length || !sound) return held
  const near = options.flatMap((c) => ((d) => (d === null ? [] : [{ c, d }]))(soundsLike(asSaid(name), asSaid(foldSearch(c.title))))).sort((a, b) => a.d - b.d)
  return near.filter((x) => x.d < near[0].d + AHEAD).map((x) => x.c)
}

/** An answer to the open window, or null when these words are not one (they may still be a command). */
function answer(v: VoiceState, t: string, s: MayorlyState, heard: string, now: number, opts: VoiceOptions, into?: number | 'after'): Turn | null {
  // "Which one?", "switch to the", a breath, "second one".
  const w = v.window?.kind === 'half' && v.window.of ? { kind: 'choose' as const, options: v.window.of, until: v.window.until } : v.window
  if (!w || w.kind === 'called' || w.kind === 'half') return null
  // To "Did you mean this one?" there is no other one that "that's the one" may be the end of.
  const several = w.kind === 'choose' && w.options.length > 1
  if (typeof into === 'number' && !INTO.test(t) && t !== 'never mind' && (into < INTO_SURE || (several && ORDINAL.test(t) && !AS_CLEAR.test(t)) || (into < INTO_READ.sure && BEGINS.test(t)))) return null
  if (NO.test(t) || refuses(heard)) return { v: { ...v, window: null }, reply: { kind: 'say', says: 'Never mind' } }
  if (w.kind === 'looking') return null
  if (w.kind === 'confirm') return YES.test(t) ? { ...clear(v, s, w.clear, heard, now), clears: false } : null
  if (w.kind === 'maybe') return YES.test(t) || THAT_ONE.test(t) ? { ...doing(v, w.deed, heard, s, now, { ...opts, askBeforeClear: false }), clears: false } : null
  const pick = (c: Choice | undefined) => {
    const f = c ? foundById(s, c.id) : null
    return f ? goTo(v, s, f, heard, now) : { v: { ...v, window: null }, reply: { kind: 'say', says: 'That one is gone' } as VoiceReply }
  }
  if (w.options.length === 1 && (YES.test(t) || THAT_ONE.test(t))) return pick(w.options[0])
  const shown = Math.min(w.options.length, MAX_CHOICES)
  const word = several && THE_ONE.test(t) ? undefined : which(t, ORDINAL) ?? (into === undefined ? undefined : which(t, INTO))
  const i = word === undefined ? -1 : word === 'last' || word === 'bottom' ? shown - 1 : word === 'middle' ? (shown % 2 ? (shown - 1) / 2 : -1) : ORDINALS[word]
  // "Five", said into its voice, may be all that is left of "IEM twelve five", which is another one of them.
  if (typeof into === 'number' && BARE.test(t) && w.options.some((c, j) => j !== i && key(c.title).split(/[ /:.-]+/).at(-1) === String(i + 1))) return null
  if (i >= 0 && i < shown) return pick(w.options[i])
  // A name, a word only one of them has, or where it lives: "Baldur's Gate stream", "the stream one", "the one for Dana".
  const full = t.replace(BEFORE_NAME, '').replace(/^one (?:(?:for|with|about|in|on|from|of|to|called) )?/, '')
  const name = full.replace(/(?: (?:one|option|choice))+$/, '')
  if (!name || name.split(' ').every((x) => NOTHING.has(x) && !numberOf(x))) return null
  // "Switch to the dishes" may be a command of its own: only words of a title make it an answer.
  // "Read chapter one" and "the twelve twenty one one" are names with a number at their end, "the stream one" is not.
  if ((numberOf(name.split(' ').at(-1)!) ?? 0) >= 20 || !/\b(?:the|that|this) /.test(t)) {
    for (const x of [full, full.replace(/ (?:one|option|choice)$/, '')]) {
      const numbered = x === name ? [] : amongst(w.options, x, false).filter((c) => /\d$/.test(key(c.title)))
      if (numbered.length === 1) return pick(numbered[0])
    }
  }
  const left = amongst(w.options, name, !SWITCH_TO.test(t) && !START.test(t))
  if (left.length === 1) return pick(left[0])
  return left.length > 1 && left.length < w.options.length ? offer(v, left, now) : null
}

/** A line in one sentence. One that has a second is talk, and none, unless that says when: "buy milk. Tomorrow." */
function joined(line: string): string {
  const end = [...line.matchAll(/[.!?]+\s+(?=\S)/g)].find((m) => !/\b(?:dr|mr|mrs|ms|st|vs|no|jr|sr|[ap]\.m|[a-z])$/i.test(line.slice(0, m.index)))
  if (!end) return line
  const when = line.slice(end.index + end[0].length)
  return new RegExp(`^${LATER}`).test(foldSearch(when)) ? `${line.slice(0, end.index)} ${when[0].toLowerCase()}${when.slice(1)}` : ''
}

/** The line these words add, or null when they are said of something else: what goes in the pan, "add that", "add a button". */
function lineOf(heard: string, t: string, sure: VoiceSettings['sure'], toSomebody = false): string | null {
  const [, verb, after] = t.match(ADD) ?? []
  if (!after) return null
  const [, later, words] = heard.match(ADD_LINE) ?? []
  const alone = (line: string) => (/^(?:add|put|remind)/.test(verb) ? line : line.replace(CALLED, ''))
  const [rest, said] = [alone(after), alone(unthanked((words ?? '').trim()) || after)]
  // "Put the timer on hold and put milk on the shopping list" is no thing to buy.
  if (verb === 'put' && new RegExp(`^${CLOCK}\\b`).test(rest)) return null
  const buys = TO_BUY.test(said)
  // Nothing to do begins with "by", and "to morrow" is how one recognizer writes it.
  const line = joined(said.replace(TO_LIST, '').replace(TO_BUY, '').replace(A_TASK, '').trim().replace(/^by(?= \S)/i, (by) => (by[0] === 'B' ? 'Buy' : 'buy')).replace(/\bto (morrow|night)\b/gi, 'to$1'))
  if (!line) return null
  const plain = foldSearch(line)
  const todo = TO_DO.test(plain)
  if (verb.startsWith('remind')) return /^(?:never|not)\b|\byou\b(?! (?:card|note|letter)s?\b)/.test(plain) ? null : later ? `${line} ${later}` : line
  if (ADD_THAT.test(rest) || (verb === 'new task' && /^(?:force|everyone|everybody|guys|folks|unlocked|complete)$/.test(rest))) return null
  if (buys) return todo ? line : `buy ${line}`
  if (TO_LIST.test(said) || (verb !== 'put' && A_TASK.test(said)) || /^(?:create|make|set|new task$)/.test(verb)) return line
  if (verb !== 'add') return todo ? line : null
  if (ADD_TIME.test(rest) || ON_CALENDAR.test(plain)) return line
  if (plain.search(FOOD) === 0 || ADD_SOME.test(rest)) return null
  if (todo) return line
  // A thing with nothing to do about it: most of what is added is added to something else.
  if (sure !== 'eager' || toSomebody || plain.split(' ').length > 5 || TO_DO.test(`${plain} x`) || FOOD.test(plain) || PIECES.test(plain) || /\b(?:to|in|into|on|onto|over|under|as|by|from)\b/.test(plain)) return null
  return line
}

/** "Add" as it is written when it was half heard: "and call Mom", "at buy milk". */
const ADD_HEARD = /^[\s,.!?]*(?:ad|ab|and|at|had|ed|as|i'?d|out|that|odd)\b[\s,.:-]+/i
/** What follows an "and" or an "at" that was meant: talk, and no line. */
const TALKING = /^(?:then|i|im|ive|id|the|he|she|we|they|you|it|its|that|thats|this|there|so|now|also|a|an|is|was|were|are|if|when|but|not|no|just|maybe|in|on|for|with|what|whats|how|why|who|where|my|your|his|her|our|their|some|all|one|even|like|yeah|yes|because|well|still|again|here|of|to|at|from|first|least|home|work|night|noon|lunch|dinner|school|done|go|stop|pause|switch|cut|repeat)\b/

/**
 * A line to add whose "add" only the lean heard. By itself the lean makes one of any sentence that begins with "and", so
 * it may bend little, the words after it must not go on as talk does, and they are the plain ones.
 */
function lineHeard(said: Said, most: number, sure: VoiceSettings['sure']): string | null {
  if (said.strain > Math.min(0.45, most)) return null
  if (/^\W*remind me\b/i.test(said.plain)) return /^\W*remind me to\b/i.test(said.text) ? lineOf(said.text, tidy(said.text), sure) : null
  const rest = said.plain.replace(ADD_HEARD, '')
  return rest === said.plain || TALKING.test(foldSearch(rest)) ? null : lineOf(`add ${rest}`, tidy(`add ${rest}`), sure)
}

/** Mayorly rings for no line, and whoever says "remind me in ten minutes" with a pan on the stove counts on it. */
const rings = (line: string, heard: string): string => (/\b(?:remind|reminders?|remember|dont forget)\b/.test(foldSearch(heard)) && ADD_TIME.test(foldSearch(line)) ? '. It will not ring' : '')
/** Until it lands, how to take it back is not known (makeVoice). */
const adding = (v: VoiceState, line: string, now: number, heard = ''): Turn => ({ v: { ...v, window: null, last: { at: now, undo: null, says: `Took back: ${line}`, did: `Added ${line}` } }, reply: { kind: 'capture', line, says: `Added: ${line}${rings(line, heard)}` } })

/** Whether a wake phrase can be heard at all: the recognizer writes English, so every word of it needs English letters. */
export const sayable = (phrase: string): boolean => foldSearch(phrase).split(' ').every((w) => /^[a-z0-9]+$/.test(w))

/** What is left after the wake phrase, however it was written; null when these words do not begin with it. */
function called(heard: string, phrase: string): string | null {
  const want = foldSearch(phrase)
  const words = heard.trim().split(/\s+/)
  const n = want.split(' ').length
  // A word or two more, or one fewer, since "tomato" may come as "to mate oh".
  for (const size of [n, n + 1, n - 1, n + 2]) {
    if (size < 1 || size > words.length) continue
    const head = foldSearch(words.slice(0, size).join(' '))
    if (head === want || samePhrase(head, want)) return words.slice(size).join(' ')
  }
  return null
}

/**
 * What these words do. Pure: the next state of the conversation and a reply. What a recognizer wrote without leaning
 * toward what it expected counts as it is; where that says nothing, what it wrote leaning may, if it did not have to
 * bend what it heard too far. A line to add is only ever the plain words: the lean writes "buy" as "by".
 */
export function hear(state: VoiceState, heard: string | Said, there: MayorlyState, now: number, opts: VoiceOptions): Turn {
  const said: Said = typeof heard === 'string' ? { text: heard, plain: heard, strain: 0 } : heard
  // What began while a question was up answers it, however long it took to say.
  const late = state.window && now > state.window.until && now - (said.ago ?? 0) <= state.window.until
  const v0: VoiceState = late ? { ...state, window: { ...state.window!, until: now } } : state
  const { theirs, ...v } = v0
  const s = standing(there, now)
  if (![said.plain, said.text].some((w) => CALLS_US.test(foldSearch(w)) || (opts.phrase && called(w, opts.phrase) !== null))) {
    const asking = !!v.window && now <= v.window.until && v.window.kind !== 'half' && v.window.kind !== 'looking'
    // "Keep going" from across the room may be leant into "Hey Google": what is ours without the lean stays ours.
    if (callsAnother(said.plain, asking) || (callsAnother(said.text, asking) && read(v, said.plain, s, now, opts).reply.kind === 'none')) return { v: { ...v, theirs: now + THEIRS_MS }, reply: NONE }
    if (theirs !== undefined && now <= theirs) return { v: v0, reply: NONE }
  }
  const r: Turn = opts.aiOnly ? { v, reply: NONE } : allowed(v, weighed(v, said, s, now, opts), s, now)
  // "Alexa, stop" with a question on the screen: her name alone may be an answer to it, and this was none.
  if (r.reply.kind === 'none' && callsAnother(said.plain, false)) return { v: { ...v, theirs: now + THEIRS_MS }, reply: NONE }
  // "Switch to" and a name nothing matches is no scrap, but heard that badly it is read, and asked about, not left to the clerk's guess.
  const scrap = said.into === true && r.reply.kind !== 'clerk' && ((said.sure ?? 1) < INTO_READ.sure || tidy(said.plain).split(' ').length < INTO_READ.words)
  return (opts.reads && !scrap && wondered(v, r, said, s, now, opts, opts.reads)) || r
}

// ---- any wording ----

/** Longer than this is talk: nobody asks a timer for something in so many words. */
const LONGEST = 24
/** The most tasks an AI is told of. Past this, the oldest that nobody has worked on lately are left out, unless the words may mean them. */
const MOST_TASKS = 120
const MOST_COUCH = 30
/** The tasks it is told of, the last used first. */
function toldOf(s: MayorlyState, words: string[]): FoundTask[] {
  const all = findTasks(s, '', Infinity)
  if (all.length <= MOST_TASKS) return all
  const lately = recentTasks(s)
  const newest = [...all].sort((a, b) => madeAt(b) - madeAt(a))
  const named = newest.filter((f) => words.some((w) => bears(titleOf(f), foldSearch(w))))
  const couch = newest.filter((f) => f.kind === 'leisure').slice(0, MOST_COUCH)
  return [...new Map([...lately, ...named, ...couch, ...newest].map((f) => [idOf(f), f])).values()].slice(0, MOST_TASKS)
}
const madeAt = (f: FoundTask) => (f.kind === 'entry' ? f.entry : f.item).createdAt
/** What Mayorly did is told for this long: "no, not that one" is said at once. */
const DID_MS = 90_000
/** So soon after it did something, what is said may well be that it was wrong ("I said chess, not chores"), in words nobody would take for a request. */
export const RIGHTED_MS = 15_000

/** The desk in words, for the AI: its task by the number it has in the list. */
function deskWords(s: MayorlyState, now: number, at: (id: Id | null | undefined) => string): string {
  const view = blockView(s, now)
  if (!view || s.desk.status === 'idle') return 'Nothing is on the desk, the timer is off.'
  const { block, remainingMs } = view
  const left = remainingMs === null ? '' : `, ${Math.max(0, Math.ceil(remainingMs / 60_000))} min left`
  const stands = s.desk.status === 'running' ? 'running' : s.desk.status === 'ready' ? 'waiting to be started' : 'paused, the clock is stopped'
  const id = onDeskId(s)
  const task = id ? at(id) : `time in ${s.ledgers.find((l) => l.id === block.ledgerId)?.name ?? 'a ledger'}, no task`
  const chore = askedChore(s)
  const a = quickSwitch(s)
  const before = a && ((x) => x && at(x))(a.type === 'desk/select' ? (a.entryId ?? a.leisureId) : (switchBack(s)?.entryId ?? switchBack(s)?.leisureId))
  return `${block.kind === 'rest' ? `A rest${left}, ${stands}; the work it interrupts is ${task}.${chore?.chore && !chore.done ? ` The chore for this rest: ${chore.chore.title}.` : ''}` : `On the desk: ${task}, ${stands}${left}.`}${before ? ` Before it: ${before}.` : ''}`
}

/** Whatever is said now may be for Mayorly: it has asked something, or did something a moment ago that may have been wrong. */
export const waits = (v: VoiceState, now: number): boolean => (!!v.window && now <= v.window.until) || (!!v.last?.did && now - v.last.at < RIGHTED_MS)

/** Less likely than this to be meant for Mayorly at all, what an AI finds in it is asked about first: two judges that do not agree. */
const UNLIKELY = { eager: 0.05, steady: 0.15, careful: 1 }
/** Words the recognizer is less sure of than this were barely heard: of 392 requests in free wording, five of the half said near it and fifteen of the half from across a kitchen. */
export const BLURRED = { eager: 0.35, steady: 0.5, careful: 1 }
/**
 * Of words barely heard an AI makes the best, whatever they are: on the evening of 2026-12-23 talk in another room put a
 * question on the screen every other minute. So they go to one only when they look this much like a request, and more
 * where they took longer than a request does; and the hearing that leans toward commands says nothing of that where it
 * had to be bent this far for it: anything looks like a request then. Of 420 recorded requests it lets five go, past
 * anybody's reading, and it reads four in ten of the faint talk.
 */
const FAINT = { sure: 0.35, likely: 0.25, ms: 4_000, long: 0.5, bent: 1 }

/**
 * What an AI made of words that were barely heard. It makes the best of whatever they are: "foe work, foe work", from
 * across the room, is a game to one, with Footwork drills on the list. So it is asked about, beside the tasks that do
 * sound like it; but a task the words name, or sound like, is meant.
 */
function guessed(s: MayorlyState, d: Deed, said: Said): Deed {
  if (d.do !== 'go') return CHANGES.has(d.do) || d.do === 'new' || d.do === 'add' || d.do === 'quiet' || d.do === 'talk' ? { ...d, maybe: true } : d
  const words = foldSearch(said.plain)
  if (d.ids.some((id) => ((f) => !!f && bears(titleOf(f), words))(foundById(s, id)))) return d
  const alike = findTasks(s, '', 500).filter((f) => mostOf(soundingLike(words, telling(key(titleOf(f)))), wordsIn(words)))
  return { ...d, ids: [...alike.slice(0, 2).map(idOf), ...d.ids], maybe: true }
}

/**
 * What is no command by the book but may be meant for Mayorly goes to an AI with the desk, the tasks and the open question
 * in view; null for what may not. A switch to a name nothing matched goes there as well.
 */
function wondered(v0: VoiceState, r: Turn, said: Said, s: MayorlyState, now: number, opts: VoiceOptions, reads: NonNullable<VoiceOptions['reads']>): Turn | null {
  const { kind } = r.reply
  if ((kind !== 'none' && kind !== 'clerk') || v0.asleep) return null
  // Half of a switch: it waits here for the name.
  if (kind === 'none' && r.v.window?.kind === 'half' && r.v.window !== v0.window) return null
  const w = v0.window && now <= v0.window.until ? v0.window : null
  let [words, or] = [said.plain, said.text]
  if (opts.phrase) {
    const [a, b] = [called(words, opts.phrase), called(or, opts.phrase)]
    if (a === null && b === null && (!w || w.kind === 'looking')) return null
    ;[words, or] = [a ?? b ?? words, b ?? a ?? or]
  }
  if (w?.kind === 'half') [words, or] = [`switch to ${words}`, `switch to ${or}`]
  const n = foldSearch(words) ? foldSearch(words).split(' ').length : 0
  if (!n || n > LONGEST) return null
  // Told to be quiet with nothing being said: somebody else was, and no AI has to read that.
  if (!opts.direct && (HUSH.test(core(words)) || (!w && ANOTHER_ASKS.test(foldSearch(words))))) return null
  const open = w?.kind === 'choose' || w?.kind === 'confirm' || w?.kind === 'maybe' ? w : null
  const [faint, long] = [(said.sure ?? 1) < FAINT.sure, (said.ms ?? 0) > FAINT.ms]
  // A switch to a name nobody has, in the middle of somebody's talk: no AI is asked, nor the clerk.
  if (kind === 'clerk' && faint && long) return { v: v0, reply: NONE }
  // With a question of its own on the screen the answer may be anything; else most of what a room says goes no further
  // than this computer, also while it looks for a name.
  let unsure = false
  let likely = 1
  if (kind === 'none' && !open) {
    const names = namesOf(s)
    const righting = waits(v0, now) && w?.kind !== 'looking'
    likely = Math.max(...[...new Set(faint && said.strain > FAINT.bent ? [words] : [words, or])].map((x) => reads(x, names, righting) ?? -1))
    if (likely < 0 || (faint && !righting && likely < (long ? FAINT.long : FAINT.likely))) return null
    unsure = !righting && likely < UNLIKELY[opts.sure ?? 'eager']
  }
  const tasks = toldOf(s, [words, or]).map((f) => choiceOf(s, f))
  const options = open?.kind === 'choose' ? open.options.slice(0, MAX_CHOICES) : []
  const at = (id: Id | null | undefined) => ((i) => (i < 0 ? `"${(id && foundById(s, id) && titleOf(foundById(s, id)!)) || 'a task that is gone'}"` : `task ${i + 1}`))(tasks.findIndex((t) => t.id === id))
  const did = v0.last?.did && now - v0.last.at < DID_MS ? `${v0.last.did}, ${Math.max(1, Math.round((now - v0.last.at) / 1000))} seconds ago` : null
  const room: Room = {
    words, or: foldSearch(or) !== foldSearch(words) && said.strain <= STRAIN.eager.act ? or : null,
    now: dayAndTime(now, opts.tz),
    desk: deskWords(s, now, at), did,
    asking: open && { says: open.kind === 'confirm' ? `Clear ${open.clear.title}?` : open.kind === 'maybe' ? open.says : options.length === 1 ? `Did you mean ${options[0].title}?` : 'Which one?', options, yes: open.kind !== 'choose' || options.length === 1, ...(v0.spoke !== undefined && now <= v0.spoke ? { aloud: true as const } : {}) },
    tasks, ...(opts.direct ? { told: true as const } : {}),
  }
  const name = r.reply.kind === 'clerk' ? r.reply.words : null
  // It is looked for while the screen says so, and "never mind" puts an end to that; else what was waited for still is.
  const window: VoiceState['window'] = name === null ? r.v.window : { kind: 'looking', until: now + SEEK_MS }
  return { v: { ...r.v, window }, reply: { kind: 'ask', room, ids: { tasks: tasks.map((t) => t.id), options: options.map((o) => o.id) }, name, unsure, likely, ...(r.reply.kind === 'clerk' ? { clerk: r.reply.options } : {}) } }
}

/** "Wednesday, 12/23/2026, 10:47 AM", as the person's clock has it; an unknown zone is this computer's. */
function dayAndTime(now: number, tz?: string): string {
  const how = { weekday: 'long', month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' } as const
  try {
    return new Date(now).toLocaleString('en-US', { ...how, timeZone: tz })
  } catch {
    return new Date(now).toLocaleString('en-US', how)
  }
}

/** The words that tell the open tasks: what is said of one of them has one, or sounds like it. */
export const namesOf = (s: MayorlyState): string[] => [...new Set(findTasks(s, '', 500).flatMap((f) => telling(key(titleOf(f)))).filter((w) => w.length > 2 && !NOTHING.has(w)))]

/** The AI's steps by the tasks' ids. */
export const deedsOf = (steps: Step[], ids: { tasks: Id[]; options: Id[] }): Deed[] =>
  steps.map(({ ...x }) => ('n' in x ? { do: x.do, ids: x.n.map((n) => (x.do === 'pick' ? ids.options : ids.tasks)[n - 1]).filter(Boolean), ...(x.maybe ? { maybe: true as const } : {}) } : x))

/**
 * "Done" with no number is of the desk as it was when it was said. In a rest that is the chore, unless the words name the
 * task behind it. And once the same breath has gone on to another task, only its name says which of the two is finished.
 */
function finished(s: MayorlyState, d: Deed, before: Deed[], words: string, now: number): Deed {
  if (d.do !== 'done' || d.ids.length) return d
  const task = foundById(s, onDeskId(s) ?? '')
  const named = !!task && bears(titleOf(task), words)
  const c = clearing(s, now)
  if (named && s.desk.block?.kind === 'rest' && !(c?.what === 'chore' && bears(c.title, words))) return { ...d, ids: [idOf(task)] }
  const left = before.some((x) => x.do === 'go' || x.do === 'back' || x.do === 'next')
  return { ...d, was: c, ...(left && !named ? { maybe: true as const } : {}) }
}

/** What answers the question on the screen: a yes, a no, one of its choices, or the very thing it asks about, which is a yes. Null for what does not. */
function answering(w: VoiceState['window'], d: Deed, s: MayorlyState, now: number): Deed | null {
  if (!w) return null
  if (d.do === 'yes' || d.do === 'no' || d.do === 'pick') return d
  if (w.kind === 'choose') return d.do === 'go' && d.ids.length > 0 && d.ids.every((id) => w.options.some((o) => o.id === id)) ? d : null
  const clears = w.kind === 'confirm' && 'id' in w.clear.action ? w.clear.action.id : undefined
  const same = w.kind === 'confirm' ? d.do === 'done' && (!d.ids.length || (!!clears && d.ids.includes(clears))) : w.kind === 'maybe' && doubt(s, d, now) === w.says
  return same ? { do: 'yes' } : null
}

/** One of the things an AI made of something said, done as the command for it would be. `v`: as it was when it was asked. */
export function meant(v: VoiceState, deed: Deed, heard: string, there: MayorlyState, now: number, opts: VoiceOptions): Turn {
  const s = standing(there, now)
  // Told to be careful it asks first, but for the answer to its own question.
  const d: Deed = answering(v.window, deed, s, now) ?? (opts.sure === 'careful' ? { ...deed, maybe: true } : deed)
  return allowed(v, doing(v, d, heard, s, now, opts), s, now)
}

/** What moves the desk or the list. */
const CHANGES = new Set<Deed['do']>(['back', 'next', 'pause', 'resume', 'work', 'rest', 'undo', 'stop', 'go', 'done'])

/** What it is asked about when an AI is not sure it was meant so. */
function doubt(s: MayorlyState, d: Deed, now: number): string | null {
  if (d.do === 'pause') return 'Pause?'
  if (d.do === 'resume') return 'Start the clock?'
  // To the task that is on the desk already, or behind the rest: its clock starts, if it does not run.
  const here = (d.do === 'go' || d.do === 'pick') && d.ids.length === 1 && d.ids[0] === onDeskId(s) ? foundById(s, d.ids[0]) : null
  if (d.do === 'work' || (here && startAction(s, here))) return s.desk.block?.kind === 'rest' ? 'Skip the rest?' : 'Start the clock?'
  if (d.do === 'new') return `Not on your list. Start "${d.text}"?`
  if (d.do === 'rest') return 'Take a rest?'
  if (d.do === 'stop') return 'End the session?'
  if (d.do === 'sleep') return 'Stop listening?'
  if ((d.do === 'quiet' || d.do === 'talk') && s.settings.voice.talk === (d.do === 'quiet')) return d.do === 'quiet' ? 'Ask nothing out loud any more?' : 'Ask things out loud again?'
  if (d.do === 'undo') return 'Undo that?'
  if (d.do === 'add') return `Add ${d.text}?`
  if (d.do === 'next') return ((f) => f && `Switch to ${titleOf(f)}?`)(nextTask(s, now))
  if (d.do === 'back') return ((a) => a && ((x) => (x ? `Switch to ${x}?` : s.desk.block?.kind === 'rest' ? 'Skip the rest?' : 'Switch back?'))(switchTarget(s, a)))(quickSwitch(s))
  return null
}

/** What comes next: what the calendar has now, else the next it has, else the next of the flow. */
function nextTask(s: MayorlyState, now: number): FoundTask | null {
  const desk = onDeskId(s)
  const at = scheduledNow(s, now)
  const planned = [...s.calendar.blocks].filter((b) => b.end > now && !b.pulled).sort((a, b) => a.start - b.start).map((b) => b.entryId)
  const id = [at?.entryId, ...planned, ...openFlow(s).map((e) => e.id)].find((x) => x && x !== desk && foundById(s, x))
  return id ? foundById(s, id) : null
}

function doing(v: VoiceState, d: Deed, heard: string, s: MayorlyState, now: number, opts: VoiceOptions): Turn {
  const w = v.window
  if (d.maybe) {
    const { maybe: _, ...deed } = d
    // In doubt, and it would change nothing, as "I'm back" with the clock on: that was talk.
    if (CHANGES.has(d.do) && doing(v, deed as Deed, heard, s, now, opts).reply.kind === 'say') return { v, reply: NONE }
    const says = doubt(s, d, now)
    if (says) return { v: { ...v, window: { kind: 'maybe', deed: deed as Deed, says, until: now + WINDOW_MS } }, reply: { kind: 'confirm', says } }
  }
  switch (d.do) {
    case 'back': return switching(v, s, heard, now)
    case 'pause': return pausing(v, s, heard, now)
    case 'resume': return resuming(v, s, heard, now)
    case 'work': return s.desk.block?.kind === 'rest' ? working(v, s, heard, now) : resuming(v, s, heard, now)
    case 'undo': return undone(v, s, heard, now)
    case 'what': return saying(v, status(s, now), true)
    case 'today': return saying(v, today(s, now, d.ids[0], opts.tz), true)
    case 'sleep': return sleeping(v, opts)
    case 'quiet':
    case 'talk': return talking(v, s, d.do === 'talk', heard, now, opts)
    case 'hush': return { v, reply: { kind: 'hush', own: true } }
    case 'add': return adding(v, listed(d.text), now, heard)
    case 'next': return ((f) => (f ? goTo(v, s, f, heard, now) : saying(v, 'Nothing else is open')))(nextTask(s, now))
    case 'rest': {
      if (s.desk.status === 'idle') return saying(v, 'Nothing on the desk')
      if (s.desk.block?.kind === 'rest') return saying(v, 'Already resting')
      // A blitz has no rest to go to, and a superset may go on to its next slot: there the clock stops instead.
      return tried(s, [{ type: 'desk/skip' }], now).s.desk.block?.kind === 'rest' ? act(v, s, { type: 'desk/skip' }, 'A rest', 'Back to work', heard, now) : pausing(v, s, heard, now)
    }
    case 'stop': {
      if (s.desk.status === 'idle') return saying(v, 'Nothing on the desk')
      const after = tried(s, [{ type: 'desk/standDown' }], now).s
      const f = foundById(s, onDeskId(s) ?? '')
      const back = f && switchToAction(after, f)
      const last = back ? { at: now, undo: [], says: `Back on ${titleOf(f)}`, desk: { at: deskAt(after), back: [back, ...stood(s)] }, did: 'The session is over' } : null
      return { v: { ...v, window: null, last }, reply: { kind: 'act', actions: [{ type: 'desk/standDown' }], says: 'The session is over', why: why(heard) } }
    }
    case 'done': {
      const desk = onDeskId(s)
      const id = d.ids.find((x) => x === desk) ?? d.ids.find((x) => foundById(s, x))
      if (!d.ids.length) return finishing(v, s, heard, now, opts.askBeforeClear || !!d.maybe, d.was)
      // In a rest what is done there is the chore, and this names the task.
      if (id && id === desk && s.desk.block?.kind !== 'rest') return finishing(v, s, heard, now, opts.askBeforeClear || !!d.maybe)
      const f = id ? foundById(s, id) : null
      if (!f) return saying(v, 'That one is gone')
      const c: Clearing = f.kind === 'entry' ? { what: 'entry', action: { type: 'entry/complete', id: id! }, undo: { type: 'entry/reopen', id: id! }, title: titleOf(f) } : { what: 'couch', action: { type: 'leisure/clear', id: id! }, undo: { type: 'leisure/restore', id: id! }, title: titleOf(f) }
      // Not the one they look at: asked, unless its own name was said, and no other fits it as well.
      return opts.askBeforeClear || (!opts.direct && (d.maybe || d.ids.length > 1 || (id !== desk && told(f, foldSearch(heard)).n === 0))) ? unsureOf(v, c, now) : clear(v, s, c, heard, now)
    }
    case 'new': {
      const says = doubt(s, d, now)!
      if (w?.kind === 'maybe' && w.deed.do === 'new' && w.deed.text === d.text) return { ...adding(v, d.text, now, heard), reply: { kind: 'capture', line: d.text, start: true, says: `New: ${d.text}` } }
      return { v: { ...v, window: { kind: 'maybe', deed: d, says, until: now + WINDOW_MS } }, reply: { kind: 'confirm', says } }
    }
    case 'yes':
      if (w?.kind === 'confirm') return { ...clear(v, s, w.clear, heard, now), clears: false }
      if (w?.kind === 'maybe') return doing(v, w.deed, heard, s, now, { ...opts, askBeforeClear: false })
      if (w?.kind === 'choose' && w.options.length === 1) return doing(v, { do: 'go', ids: [w.options[0].id] }, heard, s, now, opts)
      return { v, reply: NONE }
    case 'no': return w ? saying(v, 'Never mind') : { v, reply: NONE }
    case 'go':
    case 'pick': {
      const desk = onDeskId(s)
      const all = d.ids.map((id) => foundById(s, id)).filter((f): f is FoundTask => !!f)
      const found = all.length > 1 ? all.filter((f) => idOf(f) !== desk) : all
      if (!found.length) return saying(v, 'That one is gone')
      if (d.maybe && found.length === 1) return offer(v, [choiceOf(s, found[0])], now)
      return between(v, s, found, heard, now)
    }
  }
}

function weighed(v: VoiceState, said: Said, s: MayorlyState, now: number, opts: VoiceOptions): Turn {
  // What only the hearing that leans can make out is that much less sure.
  const into = said.into === true ? (said.sure ?? 1) * (said.plain ? 1 : 0.75) : said.into || undefined
  const plain = read(v, said.plain, s, now, opts, into)
  const kind = plain.reply.kind
  const act = kind !== 'none' && kind !== 'clerk' && kind !== 'choose'
  if (said.text === said.plain || (typeof into !== 'number' && act)) return plain
  const leaning = read(v, said.text, s, now, opts, into)
  // Into its voice an answer may be what only the leaning one made out; of two commands the plain one's counts, as ever.
  if (act && !plain.answers && !leaning.answers) return plain
  // "First one" by one of them and "last one" by the other: half of it was lost, and nobody knows which it was. Nor where one of them heard "one" alone, unless the other was sure.
  if (typeof into === 'number' && into < INTO_READ.sure && ONE.test(once(tidy(said.plain)))) return { v, reply: NONE }
  const does = ({ reply: r }: Turn) => `${r.kind} ${'says' in r ? r.says : ''}`
  if (typeof into === 'number' && leaning.answers && (plain.answers ? does(plain) !== does(leaning) : (said.sure ?? 1) < INTO_LEANT)) return { v, reply: NONE }
  const most = STRAIN[opts.sure ?? 'eager']
  if (leaning.reply.kind === 'capture') {
    const line = lineHeard(said, most.act, opts.sure ?? 'eager')
    return line ? adding(leaning.v, line, now, said.plain) : plain
  }
  if (leaning.reply.kind === 'none' || leaning.reply.kind === 'clerk') return plain
  if (typeof into === 'number' && plain.answers) return plain
  if (said.strain > BENT && (said.sure ?? 1) < UNSURE && !leaning.answers) return plain
  // An answer to a question is expected more than anything is, and so is what follows the wake phrase: for as long as it is waited for.
  const awaited = leaning.answers || (v.window?.kind === 'called' && now <= v.window.until)
  return said.strain <= (leaning.clears ? most.clear : awaited ? most.act * 1.7 : Math.min(most.act, leaning.most ?? most.act)) ? leaning : plain
}

/**
 * A window past its time is closed first; while asleep only "wake up" counts; an answer to an open window comes
 * before the commands, and a command closes any window. With a wake phrase set, everything needs it but an answer, what
 * is said right after it, "never mind" while the clerk looks for a name, and the rest of a switch.
 */
function read(v0: VoiceState, raw: string, s: MayorlyState, now: number, opts: VoiceOptions, into?: number | 'after'): Turn {
  const v: VoiceState = v0.window && now > v0.window.until ? { ...v0, window: null } : v0
  let heard = raw
  const rest = opts.phrase ? called(raw, opts.phrase) : null
  const went = v.last?.went !== undefined && now - v.last.went <= GOES_ON_MS && !v.asleep
  const talks = v.spoke !== undefined && now <= v.spoke
  // The wake phrase before it is no more than its name.
  const told = core(rest || raw)
  const forGood = FOR_GOOD.test(told) || (talks && (TO_ITS_FACE.test(told) || LIKE_FOR_GOOD.test(told)))
  if (talks && !forGood && (HUSH.test(told) || STOPS.test(told) || SHUT.test(told) || LIKE_HUSH.test(told))) return { v, reply: { kind: 'hush', own: true }, answers: true, tells: !STOPS.test(told) }
  if (rest !== null) {
    if (tidy(rest)) heard = rest
    else if (v.window?.kind === 'choose' || v.window?.kind === 'confirm') return { v, reply: NONE }
    else return { v: { ...v, window: { kind: 'called', until: now + WINDOW_MS } }, reply: v.asleep ? { kind: 'say', says: 'Asleep: say wake up', own: true } : { kind: 'say', says: 'Listening' } }
  } else if (opts.phrase && (!v.window || (v.window.kind === 'looking' && !NO.test(tidy(raw)))) && !(went && GOES_ON.test(tidy(raw)))) return { v, reply: NONE }
  const t = once(tidy(heard))
  if (!t) return { v, reply: NONE }
  if (v.asleep) return WAKE.test(t) ? { v: { ...v, asleep: false, window: null }, reply: { kind: 'say', says: 'Listening', own: true } } : { v, reply: NONE }

  const answered = answer(v, t, s, heard, now, opts, into)
  if (answered) return { ...answered, answers: true, reply: { ...answered.reply, own: true } }
  const closed: VoiceState = { ...v, window: null }
  // Said to somebody, "can you pause it", only what names something of ours is a command.
  const toSomebody = asked(heard)
  const ours = !toSomebody || OURS.test(t)
  const few = bare(heard)

  if (SLEEP.test(few)) return sleeping(closed, opts)
  if (forGood || TALKS.test(told)) return talking(v, s, TALKS.test(told), heard, now, opts)
  if (WAKE.test(few)) return { v: closed, reply: { kind: 'say', says: 'Listening', own: true } }
  const led = t.replace(LEAD_IN, '')
  if (ours && UNDO.test(led)) return undone(v, s, heard, now)
  if (ours && STATUS.test(t)) return saying(v, status(s, now), true)

  if (HALF_SWITCH.test(t)) return { v: { ...v, window: { kind: 'half', of: v.window?.kind === 'choose' ? v.window.options : v.window?.kind === 'half' ? v.window.of : undefined, until: now + GOES_ON_MS } }, reply: NONE }
  if (v.window?.kind === 'half') {
    const r = switchTo(closed, s, t, heard, now, 'sure')
    if (r.reply.kind !== 'none') return r
  }
  const on = went ? t.match(GOES_ON)?.[1] : undefined
  if (on) {
    // "Switch" has been done, and this is where to: from where the desk was before it, so that undo goes back there.
    const back = v.last?.desk?.at === deskAt(s) ? v.last.desk.back : []
    const r = switchTo({ ...closed, last: null }, tried(s, back, now).s, on, heard, now, 'sure')
    if (r.reply.kind === 'act') return { ...r, reply: { ...r.reply, actions: [...back, ...r.reply.actions] } }
    if (r.reply.kind !== 'none') return switchTo(closed, s, on, heard, now, 'sure')
  }
  if (ours && SWITCH_BACK.test(t)) return { ...switching(closed, s, heard, now), ...(t.split(' ').length < 3 ? { most: SWITCH_STRAIN } : {}) }
  if (ours && PAUSE.test(t)) return pausing(closed, s, heard, now)
  const resting = s.desk.block?.kind === 'rest'
  if (resting && (few === 'back to work' || (ours && SKIP.test(t)))) return working(closed, s, heard, now)
  if (ours && /^(?:skip|end) /.test(t) && SKIP.test(t)) return { v: closed, reply: { kind: 'say', says: 'No rest to skip' } }
  const stopped = s.desk.status === 'paused' || s.desk.status === 'ready'
  if (GO_ON.test(few) && ((opts.sure ?? 'eager') !== 'eager' || !stopped)) return { v, reply: NONE }
  if ((ours && RESUME.test(t)) || GO_ON.test(few)) return resuming(closed, s, heard, now)
  if (DONE.test(few)) return finishing(closed, s, heard, now, opts.askBeforeClear)
  const line = lineOf(heard, t, opts.sure ?? 'eager', toSomebody)
  if (line) return adding(v, line, now, heard)
  const to = led.match(SWITCH_TO)?.[1]
  // "Swap to" is said in every game: it never goes to the clerk.
  if (to) return switchTo(closed, s, to, heard, now, toSomebody || led !== t ? 'sure' : t.startsWith('switch') ? 'clerk' : 'sound')
  // From here on it takes a name that says which task, and nobody was asked to do it.
  if (toSomebody) return { v, reply: NONE }
  const near = t.match(SWITCH_NEAR)
  const r = near ? switchNear(closed, s, near[1], near[2], heard, now) : null
  if (r && r.reply.kind !== 'none') return r
  const what = t.match(START)
  const started = what ? start(closed, s, what[1], what[2], heard, now) : null
  if (started && started.reply.kind !== 'none') return started
  const played = t.match(PLAY_NEAR)?.[1]
  const whole = played ? findTasks(s, played, 5).filter((f) => isTitle(titleOf(f), played)) : []
  if (whole.length === 1) return goTo(closed, s, whole[0], heard, now)
  // Anything else was not said to Mayorly. An open window stays open for its answer.
  return { v, reply: NONE }
}

// ---- listening ----

/** Commands that are whole as they stand. */
const WHOLE = [PAUSE, RESUME, GO_ON, SKIP, DONE, UNDO, STATUS, SLEEP, WAKE, FOR_GOOD, TALKS]
/** The first half of one: its name or its line is still to come, after a breath ("switch to the", "add buy"). */
const HALF = new RegExp(`^(?:(?:(?:switch|swap|go|change|jump)(?: over| back)? to|start|play|open|(?:start )?work(?:ing)? on)(?: (?:the|my|um|uh|like|do|do the))*|add(?: (?:a|an|the|my))?(?: (?:new )?(?:task|entry|note|reminder)(?: to| called)?)?|new task|remind me(?: ${LATER})?(?: to)?)$`)

const after = (heard: string, phrase: string) => tidy(phrase ? (called(heard, phrase) ?? heard) : heard)

/**
 * How long it has to stay quiet after these words before they are all that was said, in ms. A command that is whole
 * acts almost at once; "switch" may go on "to the dishes", a line to add may stop for thought, and talk is
 * waited out, so that "pause" at the end of a sentence stays a part of it.
 */
export function pauseAfter(heard: string, choosing: boolean, phrase = ''): number {
  const t = after(heard, phrase)
  if (choosing && (YES.test(t) || NO.test(t) || ORDINAL.test(t))) return 320
  if (WHOLE.some((r) => r.test(t))) return 320
  const line = t.match(ADD)?.[2]
  if (HALF.test(t) || (line && !TO_DO.test(line) && TO_DO.test(`${line} x`))) return 1_200
  if (line) return 900
  if ([SWITCH_BACK, SWITCH_NEAR, START, GOES_ON].some((r) => r.test(t))) return 480
  return choosing ? 480 : 650
}

/**
 * Whether these words have the shape of a command or of an answer, which is worth a second look: what was heard with
 * no lean toward the expected, and whose voice it was. Nearly all that is said in a room has not. `called`: the wake
 * phrase was said just before, by itself.
 */
export function shaped(heard: string, choosing: boolean, phrase = '', called_ = false): boolean {
  const t = after(heard, phrase).replace(LEAD_IN, '')
  if (choosing && t.split(' ').length <= 8) return true
  if (CALLS_ANOTHER.test(foldSearch(heard))) return true
  if (GOES_ON.test(t)) return true
  if (phrase && !called_ && called(heard, phrase) === null) return false
  return !t || [...WHOLE, ADD, SWITCH_BACK, SWITCH_TO, SWITCH_NEAR, START, PLAY_NEAR].some((r) => r.test(t))
}

/** The commands as people say them. */
const COMMANDS = [
  'switch', 'switch back', 'switch to', 'swap to', 'pause', 'pause the timer', 'resume', 'resume the timer', 'skip the rest', 'skip the break', 'done', 'clear it', 'undo',
  "what's on", 'how much time is left', 'add', 'remind me to', 'go to sleep', 'stop listening', 'wake up', 'start listening',
]
/** What is said into its own voice, and to have that back. */
const INTO_IT = ['shut up', 'shut up forever', 'be quiet', 'stop talking']
const BACK = ['talk again', 'you can talk again']
const ANSWERS = ['the first one', 'the second one', 'the third one', 'the fourth one', 'the fifth one', 'the last one', 'number one', 'number two', 'number three', 'number four', 'number five', 'one', 'two', 'three', 'four', 'five', 'never mind', 'cancel']
/** Names told to the recognizer: past this they pull at everything said. */
const NAMES = 60

/**
 * What the recognizer should expect to hear, the likeliest first: the answers to an open question, the commands, and
 * the tasks used last. It leans toward these and still writes down anything else. Other assistants' names are among
 * them, or from across the room "Hey Claude" is bent into "pause".
 */
export function expected(v: VoiceState, s: MayorlyState, phrase = ''): string[] {
  const own = phrase ? [phrase] : []
  if (v.asleep) return [...own, 'wake up', 'start listening']
  const options = v.window?.kind === 'choose' ? v.window.options : v.window?.kind === 'half' ? v.window.of : undefined
  const answers = options ? [...ANSWERS, ...options.slice(0, 20).map((o) => asSaid(o.title))] : v.window?.kind === 'confirm' ? ['yes', 'no', 'never mind'] : v.window?.kind === 'looking' ? ['never mind'] : []
  const names = findTasks(s, '', NAMES).map((f) => asSaid(titleOf(f)).split(' ').slice(0, 5).join(' '))
  return [...new Set([...answers, ...own, ...(v.spoke === undefined ? [] : INTO_IT), ...COMMANDS, ...(s.settings.voice.talk ? [] : BACK), ...OTHERS, ...names])]
}

// ---- running it ----

export interface VoiceShell {
  state: () => MayorlyState
  now: () => number
  /** Acted, as a person's own pick: voice is someone at this computer. Words back when it was let go instead: why. */
  act: (actions: Action[], why: SwitchWhy) => string | void
  /** A line for the capture box: the clerk files it and says where it went; `start`, and it goes on the desk. `landed` is told how to take it back, once it is in. */
  capture: (line: string, landed: (undo: Action[]) => void, start: boolean) => void
  /** Reads what is no command by the book (meaning.ts); null when nothing answered in time. Asked only where the options have `reads`. */
  understand?: (room: Room) => Promise<Step[] | null>
  /** The clerk's pick among tasks for words that matched none, its index or null; absent without a key. */
  pickTask?: (words: string, options: Choice[]) => Promise<number | null>
  /** The clerk is asked, which takes a second or two. */
  looking?: (words: string) => void
  options: () => VoiceOptions
  /** Every reply but `none`, after it took effect, for the pet and the screen. */
  show: (reply: VoiceReply) => void
}

/** The way back from a new line that went on the desk as it was added: to what was there, when the desk is still on it. */
function started(from: MayorlyState, s: MayorlyState, undo: Action[], now: number): NonNullable<Done['desk']> | null {
  if (!undo.some((a) => (a.type === 'entry/delete' || a.type === 'leisure/delete') && a.id === onDeskId(s))) return null
  const back: Action[] = from.desk.status === 'idle' ? [{ type: 'desk/standDown' }] : [{ type: 'desk/switch' }, ...stood(from)]
  return deskAt(tried(s, back, now).s) === deskAt(from) ? { at: deskAt(s), back, to: onDeskId(from) } : null
}

/** Voice for one platform: hand it each utterance as it ends. `from`: the conversation so far, where it is kept elsewhere (siri.ts). */
export function makeVoice(shell: VoiceShell, from: VoiceState = VOICE_START) {
  let v = from
  /** Lines taken back while they were still with the clerk. */
  const unwanted = new WeakSet<object>()
  /** Everything said has its number: the last, and the last that came to something or was "never mind". What an AI made of anything before that one is let go. */
  let [said, settled] = [0, 0]
  /** How often voice did or asked something, and the desk as it left it last: what is otherwise by now was done by hand. */
  let acts = 0
  let left: MayorlyState | null = null
  /** What takes effect now was read out of something that may not have been meant for Mayorly. */
  let faint = false
  /** What else was asked for in the breath that ended in this question: done once that is answered. */
  let owed: { window: VoiceState['window']; deeds: Deed[] } | null = null
  /** One reply takes effect and is shown. `n`: the number of what was said. */
  function perform(r: Turn, heard: string, before: Done | null, n: number): VoiceReply {
    v = r.v
    let { reply } = r
    if (reply.kind === 'act') {
      if (before && !reply.actions.length) unwanted.add(before)
      const instead = shell.act(reply.actions, reply.why)
      if (typeof instead === 'string') {
        v = { ...v, last: null }
        reply = { kind: 'say', says: instead }
      } else {
        if (reply.says === null) reply = { ...reply, says: `On ${deskTitle(shell.state()) ?? 'nothing'}` }
        if (v.last?.desk && reply.actions.every((a) => a.type === 'desk/pause' || a.type === 'desk/resume')) v = { ...v, last: { ...v.last, desk: { ...v.last.desk, clock: clockOf(shell.state()) } } }
      }
    }
    if (reply.kind === 'capture') {
      const mine = v.last
      const from = reply.start ? shell.state() : null
      const taken = why(heard)
      shell.capture(reply.line, (undo) => {
        if (!mine) return
        const desk = from && started(from, shell.state(), undo, shell.now())
        let its: Done | null | undefined = v.last
        while (its && its !== mine) its = its.first
        if (its && undo.length) Object.assign(mine, { undo, ...(desk ? { desk } : {}) })
        else if (v.last === mine) v = { ...v, last: null }
        else if (unwanted.has(mine)) shell.act([...(desk?.back ?? []), ...undo], taken)
      }, reply.start === true)
    }
    if (reply.kind !== 'none') {
      // A line for the list, or how things stand, takes back nothing that was asked for just before it.
      if (!r.tells && !(reply.kind === 'capture' && !reply.start)) settled = Math.max(settled, n)
      acts++
      left = shell.state()
      // A new answer ends what it was saying, or "stop" would be about that for as long as nothing else is said out loud.
      if (reply.kind !== 'hush' && !(reply.kind === 'act' && reply.keeps)) v = { ...v, spoke: undefined }
      shell.show(faint ? { ...reply, faint } : reply)
    }
    return reply
  }

  /**
   * What an AI made of it, one thing after another; it stops where one asks something. Undone, they go back one at a time.
   * `asked`: the conversation as it was when the AI was asked, whose question it may answer.
   */
  function carry(deeds: Deed[], heard: string, asked: VoiceState['window'], n: number): VoiceReply {
    let reply: VoiceReply = NONE
    let went = false
    for (const [i, deed] of deeds.entries()) {
      // "The laundry and then the kitchen": the laundry now, and the kitchen when they say so.
      if (went && GOES.has(deed.do) && THEN.test(foldSearch(heard))) continue
      const first = reply.kind === 'none' ? null : v.last
      const before = v.last
      const r = meant({ ...v, window: asked }, deed, heard, shell.state(), shell.now(), shell.options())
      if (r.reply.kind === 'none') continue
      if (first && r.v.last !== first) r.v = { ...r.v, last: r.v.last ? { ...r.v.last, first } : first }
      reply = perform(r, heard, before, n)
      went ||= GOES.has(deed.do)
      asked = null
      if (reply.kind === 'choose' || reply.kind === 'confirm') {
        owed = { window: v.window, deeds: deeds.slice(i + 1) }
        break
      }
    }
    return reply
  }
  /** What was settled some other way than by hearing it, carried out. */
  const outright = (r: Turn, heard: string): VoiceReply => perform(r, heard, v.last, ++said)

  return {
    get state() {
      return v
    },
    /** It says something out loud from now on, or is done with it, or somebody spoke into it (`cut`). What it `asks` waits until then, and the time for an answer begins after it. */
    speaks(on: boolean, cut = false, asks = true) {
      v = { ...v, spoke: on ? Infinity : shell.now() + (cut ? HUSH_MS : HUSHED_MS) }
      // The same question, not a new one: what else was asked for in that breath hangs on it (owed).
      if (v.window && asks) v.window.until = on ? Infinity : shell.now() + WINDOW_MS
    },
    /** Put to sleep or woken by hand, as "go to sleep" and "wake up" do it. */
    sleep(on: boolean) {
      v = { ...v, asleep: on, window: null, spoke: undefined }
    },
    /** A question that was up is no longer: it was answered on another computer. */
    close() {
      v = { ...v, window: null, spoke: undefined }
    },
    /** What this would come to, with nothing done. */
    would: (words: string | Said): VoiceReply => hear(v, words, shell.state(), shell.now(), shell.options()).reply,
    /** Switched to one task that somebody else made out of what was said: Siri, which knows the titles. */
    pick: (id: Id, title: string): VoiceReply => outright(picked(v, id, title, `switch to ${title}`, shell.state(), shell.now()), `switch to ${title}`),
    /** A task by a name said on purpose, and by nothing else that was said (tasksCalled). */
    name(words: string): VoiceReply {
      const s = standing(shell.state(), shell.now())
      const { name, tasks } = tasksCalled(s, words)
      const n = meantBy(s, foldSearch(name), tasks)
      return n.kind === 'none' ? NONE : outright(allowed(v, between(v, s, n.kind === 'many' ? n.tasks : [n.task], words, shell.now()), s, shell.now()), words)
    },
    /** A line said to be added, whatever is in it. `heard`: all that was said. */
    add: (line: string, heard = `add ${line}`): VoiceReply => outright(adding(v, line, shell.now(), heard), heard),
    /**
     * What was said takes effect. `how`, for a platform with more to it: `read` asks the AI in place of `understand`,
     * and `before`, once it is known that something is to be done, says whether this computer is the one to do it.
     */
    async hear(words: string | Said, how: { read?: (room: Room, ids: { tasks: Id[]; options: Id[] }, name: string | null) => Promise<Step[] | null>; before?: () => Promise<boolean | 'ask'> } = {}): Promise<VoiceReply> {
      const heard = typeof words === 'string' ? words : words.plain || words.text
      const before = v.last
      const mine = ++said
      const more = owed && owed.window === v.window ? owed.deeds : []
      const r = hear(v, words, shell.state(), shell.now(), shell.options())
      const { reply } = r
      // With no question open it is said of what an AI is still reading.
      if ((reply.kind === 'none' || reply.kind === 'ask') && refuses(heard)) settled = mine
      if (reply.kind !== 'clerk' && reply.kind !== 'ask') {
        const done = perform(r, heard, before, mine)
        if (!more.length || !r.answers || (done.kind !== 'act' && done.kind !== 'capture')) return done
        const next = carry(more, heard, null, mine)
        return next.kind === 'none' ? done : next
      }
      const asked = reply.kind === 'ask' && reply.name === null ? r.v.window : null
      v = r.v
      const looking = v.window
      const [was, since, did] = [shell.state(), shell.now(), acts]
      const name = reply.kind === 'ask' ? reply.name : reply.words
      if (name !== null && (reply.kind === 'ask' || shell.pickTask)) shell.looking?.(name)
      let deeds: Deed[] = []
      let i: number | null = null
      let doubted = false
      if (reply.kind === 'ask') {
        const steps = await (how.read ?? shell.understand ?? (async () => null))(reply.room, reply.ids, reply.name).catch(() => null)
        const { unsure, room } = reply
        const at = standing(was, since)
        deeds = (steps ? deedsOf(steps, reply.ids) : []).map((d, i, all) => finished(at, d, all.slice(0, i), foldSearch(heard), since)).map((d) => ({
          ...d,
          // Nothing of Mayorly's to take back lately: "undo it, undo it" was said of something else. Said to it on purpose, nothing is in doubt.
          maybe: !shell.options().direct && (d.maybe || unsure || (d.do === 'undo' && !room.did)) ? true : undefined,
        }))
        if (deeds.some((d) => d.do === 'yes' || d.do === 'pick')) deeds.push(...more)
        const goes = (deeds.length || name !== null) && how.before ? await how.before() : true
        if (!goes) {
          if (name !== null && v.window === looking) v = { ...v, window: null }
          return NONE
        }
        const level = shell.options().sure ?? 'eager'
        const sure = typeof words === 'string' ? 1 : words.sure ?? 1
        const blurred = typeof words !== 'string' && sure < BLURRED[level]
        // What is only a guess does not go by how much one wants to be asked: Careful asks about all of it, and out loud.
        doubted = (unsure && reply.likely < UNLIKELY.steady) || goes === 'ask' || sure < Math.min(BLURRED[level], BLURRED.steady)
        if (goes === 'ask') deeds = deeds.map((d) => ({ ...d, maybe: true as const }))
        else if (blurred) deeds = deeds.map((d) => guessed(at, d, words))
        // Not asked, as in a call, or no answer: the clerk looks for the name, as without such an AI.
        if (!steps && name !== null && reply.clerk && shell.pickTask) i = await shell.pickTask(name, reply.clerk).catch(() => null)
      } else i = shell.pickTask ? await shell.pickTask(reply.words, reply.options).catch(() => null) : null
      // Never mind, or something else to do was said meanwhile, or it was turned off.
      // What was asked for before it and is done only now closes no search.
      if (settled > mine || (name !== null && v.window !== looking && acts === did) || v.asleep) return NONE
      // Another task was picked by hand, or the clock stopped or started: that is the later word. Not a sync that only
      // now brings what was done before.
      const [is, then] = [shell.state(), acts > did ? left! : was]
      if ((is.desk.device?.at ?? since) >= since && (deskAt(is) !== deskAt(then) || (is.desk.status !== then.desk.status && [is, then].some((s) => s.desk.status === 'paused')))) {
        if (name !== null) v = { ...v, window: null }
        return NONE
      }
      if (reply.kind === 'clerk') return perform(picked(v, i === null ? null : (reply.options[i]?.id ?? null), reply.words, heard, shell.state(), shell.now()), heard, before, mine)
      if (i !== null && reply.clerk?.[i]) return perform(picked(v, reply.clerk[i].id, name!, heard, shell.state(), shell.now()), heard, before, mine)
      faint = doubted
      const done = carry(deeds, heard, asked, mine)
      faint = false
      if (done.kind !== 'none' || name === null) return done
      // Nothing came of the AI: those the name fits by the book, as without one.
      return perform(saying(v, `No task like "${name}"`), heard, null, mine)
    },
  }
}
