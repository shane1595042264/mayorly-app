/**
 * Voice: what was heard becomes an act (MAYOR-80, docs/voice.md). There is no wake word, so
 * everything said in the room may arrive here, and almost all of it must do nothing: a command
 * acts only when it is the whole of what was said ("switch", "switch to Baldur's Gate 3",
 * "pause"), and nothing else is ever sent to the clerk.
 *
 * `hear` is pure: the state of the conversation (asleep, a window of choices or of a yes, what
 * undo would take back), the words, the state and the time in; the next state and a reply out.
 * `makeVoice` at the foot runs it for a platform: it acts, captures, asks the clerk to pick a
 * task it could not settle, and shows the reply.
 */
import { blockView, findTasks, foldSearch, onDeskId, quickSwitch, restSession, switchBack, switchSession, switchToAction, type Action, type FoundTask, type Id, type MayorlyState } from '../core/index'
import { deskTitle } from './impact'
import type { SwitchWhy } from './switchlog'

/** How long a list of choices, or a "Clear it?", waits for its answer. */
export const WINDOW_MS = 8_000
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
  /** A question waiting for an answer with no command word, until `until`. */
  window: { kind: 'choose'; options: Choice[]; until: number } | { kind: 'confirm'; actions: Action[]; undo: Action[] | null; says: string; until: number } | null
  /** What "undo" takes back: the last act's opposite, when it has one. */
  last: { undo: Action[]; says: string } | null
}

export const VOICE_START: VoiceState = { asleep: false, window: null, last: null }

/** The person's own choices (Settings, Voice). */
export interface VoiceOptions {
  /** "Done" asks "Clear X?" and waits for a yes, instead of clearing at once. */
  askBeforeClear: boolean
}

export type VoiceReply =
  /** Not a command: nothing at all, not even a sign that it was heard. */
  | { kind: 'none' }
  /** Do these. `says` is null when only the state after can say it (where a plain switch landed). */
  | { kind: 'act'; actions: Action[]; says: string | null; why: SwitchWhy }
  /** Show these numbered and wait for "the second one". */
  | { kind: 'choose'; options: Choice[]; says: string }
  /** Ask, and wait for a yes. */
  | { kind: 'confirm'; says: string }
  /** The capture box takes this line, as typed into Capture. */
  | { kind: 'capture'; line: string; says: string }
  /** No task matched these words: the clerk may pick one of these (`picked` takes its answer). */
  | { kind: 'clerk'; words: string; options: Choice[] }
  /** Only words for the person: where things stand, or why nothing happened. */
  | { kind: 'say'; says: string }

const NONE: VoiceReply = { kind: 'none' }

// ---- the words ----

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const TENS: Record<string, number> = { thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 }
const numberOf = (w: string): number | null => {
  const i = NUMBER_WORDS.indexOf(w)
  return i >= 0 ? i : TENS[w] ?? null
}

/** Number words as digits, "Baldur's Gate three" as "baldurs gate 3", so a title written either way is found. */
export function digitsOf(folded: string): string {
  return folded.split(' ').map((w) => {
    const n = numberOf(w)
    return n === null ? w : String(n)
  }).join(' ')
}

/** Digits as number words, for a title that spells out what the recognizer wrote as a digit. */
function wordsOf(folded: string): string {
  return folded.split(' ').map((w) => (/^\d+$/.test(w) && +w <= 20 ? NUMBER_WORDS[+w] : w)).join(' ')
}

// The app's name as recognizers write it: "Mayorly" is hard to say, and is heard as "merely".
const NAME = '(?:mayorly|merely|mayor ?lee|mayor ?ly|marley)'
const LEADING = new RegExp(`^(?:(?:um|uh|er|erm|hmm|okay|ok|so|hey|alright|yo|well|oh|please|can you|could you|would you|will you|${NAME}) )+`)
const TRAILING = new RegExp(`(?: (?:please|now|thanks|thank you|for me|(?:in |on )?${NAME}))+$`)

/** The words as one folded line, filler and the app's name off both ends. What is left is never empty when something was said. */
export function tidy(heard: string): string {
  const folded = foldSearch(heard)
  const t = ` ${folded}`.replace(TRAILING, '').trim()
  const u = `${t} `.replace(LEADING, '').trim()
  return u || folded
}

// ---- the grammar: each must be the whole utterance ----

const SWITCH_BACK = /^(?:switch|swap|switch back|swap back|go back|switch tasks?|swap tasks?|other task|last task|previous task)$/
/** Said only to switch: a name nothing matches goes to the clerk. */
const SWITCH_TO = /^(?:switch|swap)(?: over| back)? to (.+)$/
/** Said to people too ("go to the store", "play the next song"): a name nothing matches does nothing. */
const START = /^(?:go to|go back to|change to|jump to|start working on|start|play|open|work on|resume) (.+)$/
const PAUSE = /^(?:pause|pause it|pause (?:the )?(?:timer|clock)|stop (?:the )?(?:timer|clock)|hold|hold (?:the )?(?:timer|clock))$/
const RESUME = /^(?:resume|resume it|go|go on|keep going|continue|unpause|start|start again|start (?:the )?(?:timer|clock)|play|carry on)$/
const SKIP = /^(?:skip|skip (?:the )?(?:rest|break)|end (?:the )?(?:rest|break)|back to work|no (?:rest|break))$/
const DONE = /^(?:done|clear|clear it|clear this|clear (?:the )?task|finished|task done|im done|i am done|all done|mark (?:it )?(?:as )?done|complete|completed|done with (?:it|this))$/
const UNDO = /^(?:undo|undo (?:it|that)|take (?:it|that) back)$/
const STATUS = /^(?:whats on|what am i on|what am i doing|whats running|status|time left|how much time(?: is)? left|how long left)$/
const SLEEP = /^(?:go to sleep|stop listening|sleep)$/
const WAKE = /^(?:wake up|start listening|wake)$/
const ADD = /^(?:add|capture|remind me to|note|new task|todo|to do) \S/
/** The line after "add", taken from what was heard so its capitals and marks stay. */
const ADD_LINE = new RegExp(`^[\\s,.!?]*(?:(?:um|uh|okay|ok|so|hey|please|${NAME})\\b[\\s,.!?]*)*(?:add|capture|remind me to|note|new task|to-?do|to do)\\b[\\s,:.-]*(.+?)[\\s.!?]*$`, 'i')

const YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|do it|yes please|confirm|go ahead|clear it|done)$/
const NO = /^(?:no|nope|never mind|nevermind|cancel|none|neither|none of them|stop|forget it|not that)$/
const ORDINAL = /^(?:(?:the|number|option|choice|pick|take|go with) )*(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|one|two|three|four|five|1|2|3|4|5|last|top|bottom)(?: one)?$/
const ORDINALS: Record<string, number> = { first: 0, '1st': 0, one: 0, '1': 0, top: 0, second: 1, '2nd': 1, two: 1, '2': 1, third: 2, '3rd': 2, three: 2, '3': 2, fourth: 3, '4th': 3, four: 3, '4': 3, fifth: 4, '5th': 4, five: 4, '5': 4 }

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

/** The tasks these words could mean, best first: as heard, with number words as digits, with digits as words. */
function matchesFor(s: MayorlyState, words: string): FoundTask[] {
  const seen = new Set<Id>()
  const out: FoundTask[] = []
  for (const q of [digitsOf(words), words, wordsOf(words)]) {
    for (const f of findTasks(s, q, 20)) {
      if (seen.has(idOf(f))) continue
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
  const q = key(words)
  const exact = matches.filter((f) => key(titleOf(f)) === q)
  if (exact.length === 1) return exact[0]
  const starts = matches.filter((f) => key(titleOf(f)).startsWith(q))
  return starts.length === 1 ? starts[0] : null
}

// ---- acting ----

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

/** Going to one task: nothing if the desk is on it, else the switcher's own way there, and undo goes back. */
function goTo(v: VoiceState, s: MayorlyState, f: FoundTask, heard: string): { v: VoiceState; reply: VoiceReply } {
  const a = switchToAction(s, f)
  if (!a) return { v: { ...v, window: null }, reply: { kind: 'say', says: `Already on ${titleOf(f)}` } }
  const last = onDeskId(s) ? { undo: [{ type: 'desk/switch' } as Action], says: 'Back' } : v.last
  return { v: { ...v, window: null, last }, reply: { kind: 'act', actions: [a], says: `On ${titleOf(f)}`, why: why(heard) } }
}

/** "Switch to X": settled, a list to choose from, or the clerk's turn when nothing matched. */
function switchTo(v: VoiceState, s: MayorlyState, words: string, heard: string, now: number, strong: boolean): { v: VoiceState; reply: VoiceReply } {
  const desk = onDeskId(s)
  const all = matchesFor(s, words)
  const matches = all.filter((f) => idOf(f) !== desk)
  if (matches.length === 0) {
    const on = all.find((f) => idOf(f) === desk)
    if (on) return { v: { ...v, window: null }, reply: { kind: 'say', says: `Already on ${titleOf(on)}` } }
    // A name of more than a few words is not a task's name said to Mayorly.
    if (!strong || words.split(' ').length > 6) return { v, reply: NONE }
    // Nothing found by the words: the clerk, which hears "BG three" as Baldur's Gate 3, may pick
    // among the tasks there are, most recent first.
    const options = findTasks(s, '', 20).filter((f) => idOf(f) !== desk).map((f) => choiceOf(s, f))
    if (options.length === 0) return { v: { ...v, window: null }, reply: { kind: 'say', says: 'No tasks to switch to' } }
    return { v: { ...v, window: null }, reply: { kind: 'clerk', words, options } }
  }
  const one = settle(words, matches)
  if (one) return goTo(v, s, one, heard)
  const options = matches.slice(0, MAX_CHOICES).map((f) => choiceOf(s, f))
  const says = matches.length > MAX_CHOICES ? 'More than five: say more of the name, or pick one' : 'Which one?'
  return { v: { ...v, window: { kind: 'choose', options, until: now + WINDOW_MS } }, reply: { kind: 'choose', options, says } }
}

/** The clerk's answer to a `clerk` reply: the task it picked, or why nothing happened. */
export function picked(v: VoiceState, id: Id | null, words: string, heard: string, s: MayorlyState): { v: VoiceState; reply: VoiceReply } {
  const f = id ? foundById(s, id) : null
  if (!f) return { v, reply: { kind: 'say', says: `No task like "${words}"` } }
  return goTo(v, s, f, heard)
}

/** "Done": what the clear key does, the couch item or the entry on the desk. */
function clearing(s: MayorlyState): { actions: Action[]; undo: Action[] | null; title: string } | null {
  const block = s.desk.block
  const couch = block?.kind === 'leisure' ? block.leisureId : block?.kind === 'rest' ? restSession(s)?.block.leisureId : null
  if (couch) return { actions: [{ type: 'leisure/clear', id: couch }], undo: null, title: s.leisure.find((l) => l.id === couch)?.title ?? 'it' }
  const entryId = block?.entryId
  if (!entryId) return null
  return { actions: [{ type: 'entry/complete', id: entryId }], undo: [{ type: 'entry/reopen', id: entryId }], title: s.entries.find((e) => e.id === entryId)?.title ?? 'it' }
}

/** "What's on?" in a line: the task, how it stands and the time left. */
function status(s: MayorlyState, now: number): string {
  const view = blockView(s, now)
  if (!view || s.desk.status === 'idle') return 'Nothing on the desk'
  const left = view.remainingMs === null ? '' : `, ${Math.max(0, Math.ceil(view.remainingMs / 60_000))} min left`
  if (view.block.kind === 'rest') return `Rest${left}`
  const paused = s.desk.status === 'running' ? '' : ', paused'
  return `${deskTitle(s) ?? 'Ledger time'}${paused}${left}`
}

/** An answer to the open window, or null when these words are not one (they may still be a command). */
function answer(v: VoiceState, t: string, s: MayorlyState, heard: string): { v: VoiceState; reply: VoiceReply } | null {
  const w = v.window
  if (!w) return null
  if (NO.test(t)) return { v: { ...v, window: null }, reply: { kind: 'say', says: 'Never mind' } }
  if (w.kind === 'confirm') {
    if (!YES.test(t)) return null
    const last = w.undo ? { undo: w.undo, says: 'Undone' } : v.last
    return { v: { ...v, window: null, last }, reply: { kind: 'act', actions: w.actions, says: w.says, why: why(heard) } }
  }
  const pick = (c: Choice | undefined) => {
    const f = c ? foundById(s, c.id) : null
    return f ? goTo(v, s, f, heard) : { v: { ...v, window: null }, reply: { kind: 'say', says: 'That one is gone' } as VoiceReply }
  }
  const ord = t.match(ORDINAL)
  if (ord) {
    const word = ord[1]
    if (word === 'last' || word === 'bottom') return pick(w.options.at(-1))
    const i = ORDINALS[word]
    return i < w.options.length ? pick(w.options[i]) : null
  }
  // A name, or a word only one choice has: "Baldur's Gate stream", "the stream one".
  // "one" here is the choice, not a number: taken off before number words become digits.
  const words = digitsOf(foldSearch(t).replace(/^the /, '').replace(/ one$/, '')).split(' ').filter((x) => x && x !== 'the')
  if (words.length === 0) return null
  const hits = w.options.filter((c) => {
    const title = key(c.title)
    return words.every((x) => title.split(' ').some((y) => y.startsWith(x)))
  })
  return hits.length === 1 ? pick(hits[0]) : null
}

/**
 * What these words do. Pure: the next state of the conversation and a reply. A window past its
 * time is closed first; while asleep only "wake up" counts; an answer to an open window comes
 * before the commands, and a command closes any window.
 */
export function hear(v0: VoiceState, heard: string, s: MayorlyState, now: number, opts: VoiceOptions): { v: VoiceState; reply: VoiceReply } {
  const v: VoiceState = v0.window && now > v0.window.until ? { ...v0, window: null } : v0
  const t = tidy(heard)
  if (!t) return { v, reply: NONE }
  if (v.asleep) return WAKE.test(t) ? { v: { ...v, asleep: false }, reply: { kind: 'say', says: 'Listening' } } : { v, reply: NONE }

  const answered = answer(v, t, s, heard)
  if (answered) return answered
  const closed: VoiceState = { ...v, window: null }

  if (SLEEP.test(t)) return { v: { ...closed, asleep: true }, reply: { kind: 'say', says: 'Asleep: say wake up' } }
  if (WAKE.test(t)) return { v: closed, reply: { kind: 'say', says: 'Listening' } }
  if (UNDO.test(t)) {
    if (!v.last) return { v: closed, reply: { kind: 'say', says: 'Nothing to undo' } }
    return { v: { ...closed, last: null }, reply: { kind: 'act', actions: v.last.undo, says: v.last.says, why: why(heard) } }
  }
  if (STATUS.test(t)) return { v: closed, reply: { kind: 'say', says: status(s, now) } }

  if (SWITCH_BACK.test(t)) {
    const a = quickSwitch(s)
    if (!a) return { v: closed, reply: { kind: 'say', says: 'Nowhere to switch to' } }
    const target = switchTarget(s, a)
    return { v: { ...closed, last: { undo: [{ type: 'desk/switch' }], says: 'Back' } }, reply: { kind: 'act', actions: [a], says: target ? `On ${target}` : null, why: why(heard) } }
  }
  if (PAUSE.test(t)) {
    if (s.desk.status === 'running') return { v: { ...closed, last: { undo: [{ type: 'desk/resume' }], says: 'Going again' } }, reply: { kind: 'act', actions: [{ type: 'desk/pause' }], says: 'Paused', why: why(heard) } }
    return { v: closed, reply: { kind: 'say', says: s.desk.status === 'idle' ? 'Nothing on the desk' : 'Already paused' } }
  }
  if (RESUME.test(t)) {
    if (s.desk.status === 'paused' || s.desk.status === 'ready') return { v: { ...closed, last: { undo: [{ type: 'desk/pause' }], says: 'Paused' } }, reply: { kind: 'act', actions: [{ type: 'desk/resume' }], says: 'Going again', why: why(heard) } }
    return { v: closed, reply: { kind: 'say', says: s.desk.status === 'idle' ? 'Nothing on the desk' : 'Already going' } }
  }
  if (SKIP.test(t)) {
    if (s.desk.block?.kind !== 'rest') return { v: closed, reply: { kind: 'say', says: 'No rest to skip' } }
    return { v: { ...closed, last: null }, reply: { kind: 'act', actions: [{ type: 'desk/skipRest' }], says: null, why: why(heard) } }
  }
  if (DONE.test(t)) {
    const c = clearing(s)
    if (!c) return { v: closed, reply: { kind: 'say', says: 'Nothing on the desk to clear' } }
    const says = `Cleared ${c.title}`
    if (opts.askBeforeClear) return { v: { ...closed, window: { kind: 'confirm', actions: c.actions, undo: c.undo, says, until: now + WINDOW_MS } }, reply: { kind: 'confirm', says: `Clear ${c.title}?` } }
    return { v: { ...closed, last: c.undo ? { undo: c.undo, says: `Reopened ${c.title}` } : null }, reply: { kind: 'act', actions: c.actions, says, why: why(heard) } }
  }
  if (ADD.test(t)) {
    const line = heard.match(ADD_LINE)?.[1]?.trim() || t.replace(/^\S+(?: me to)? /, '')
    return { v: closed, reply: { kind: 'capture', line, says: `Added: ${line}` } }
  }
  const to = t.match(SWITCH_TO) ?? t.match(START)
  if (to) {
    const words = (to[1] ?? '').replace(/^(?:the )?task /, '').replace(/ task$/, '').trim()
    if (words) {
      const r = switchTo(closed, s, words, heard, now, SWITCH_TO.test(t))
      if (r.reply.kind !== 'none') return r
    }
  }
  // Anything else was not said to Mayorly. An open window stays open for its answer.
  return { v, reply: NONE }
}

// ---- running it ----

export interface VoiceShell {
  state: () => MayorlyState
  now: () => number
  /** Acted, as a person's own pick: voice is someone at this computer. */
  act: (actions: Action[], why: SwitchWhy) => void
  /** A line for the capture box: the clerk files it and says where it went. */
  capture: (line: string) => void
  /** The clerk's pick among tasks for words that matched none, its index or null; absent without a key. */
  pickTask?: (words: string, options: Choice[]) => Promise<number | null>
  options: () => VoiceOptions
  /** Every reply but `none`, after it took effect, for the pet and the screen. */
  show: (reply: VoiceReply) => void
}

/** Voice for one platform: hand it each utterance as it ends. */
export function makeVoice(shell: VoiceShell) {
  let v = VOICE_START
  return {
    get state() {
      return v
    },
    async hear(heard: string): Promise<VoiceReply> {
      const r = hear(v, heard, shell.state(), shell.now(), shell.options())
      v = r.v
      let reply = r.reply
      if (reply.kind === 'clerk') {
        const { words, options } = reply
        const i = shell.pickTask ? await shell.pickTask(words, options).catch(() => null) : null
        const p = picked(v, i === null ? null : (options[i]?.id ?? null), words, heard, shell.state())
        v = p.v
        reply = p.reply
      }
      if (reply.kind === 'act') {
        shell.act(reply.actions, reply.why)
        if (reply.says === null) reply = { ...reply, says: `On ${deskTitle(shell.state()) ?? 'nothing'}` }
      }
      if (reply.kind === 'capture') shell.capture(reply.line)
      if (reply.kind !== 'none') shell.show(reply)
      return reply
    },
  }
}
