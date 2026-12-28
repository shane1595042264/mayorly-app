import { blockElapsed, clearing, cut, findTasks, foldSearch, lastAt, onDeskId, prefixClerk, titleSaid, ringSaid, type Action, type Id, type MayorlyState } from '../core/index'
import type { Step } from './meaning'
import { asSaid, digitsOf } from './numbers'
import { deskEnd } from './switchlog'
import { butFor, covers, makeVoice, nothingOf, offered, saidAgain, soOf, ONLY_WHEN, tasksCalled, tidy, TO_DO, unthanked, VOICE_START, type Choice, type Done, type VoiceReply, type VoiceShell, type VoiceState } from './voice'

/**
 * Siri on the iPhone (MAYOR-83, docs/voice.md): one command at a time, said to Mayorly on purpose. So unlike what a
 * computer hears in a room, all of it is meant: a bare name switches, and somebody waits for an answer.
 *
 * The same step runs in two places. With the app in front, the app takes it (src/phone/siri.ts). Behind a locked
 * screen no page runs, so there the server does, as this phone (server/src/siri.ts), and nothing has to open.
 */
export interface SiriCommand {
  /** Its own: one that is handed over twice is done once. */
  id: string
  /** A task Siri knows by name, words for the command layer, a line to add as it stands, or an alarm that was answered (`text`: the moment it is to ring again, in ms, else it was only heard). */
  kind: 'switch' | 'say' | 'add' | 'ring'
  taskId?: Id
  /** The task's title, the words or the line. */
  text: string
  /** Of `switch`: it was picked from the tasks she had just asked about; false, it was named by itself. An app from before this does not say. */
  picked?: boolean
  /** Of Done on the lock screen: what the button stood beside, by its id. Nothing else is cleared by it. */
  of?: Id
}

/** The conversation as it is kept between two commands. */
export interface SiriTalk extends VoiceState {
  /** What takes a line out of the lists again that is in as it was said while she asks about it: nobody may answer. */
  placed?: Action[]
}

export interface SiriAnswer {
  /** What Siri says back: always something. */
  says: string
  /** The conversation, kept on the phone for the next command: what "undo" takes back. */
  talk: SiriTalk
  /** Several tasks fit, and Siri asks which. */
  options?: Choice[]
  /** What she says is a question, to be answered in any words: the next thing said to her is that. */
  asks?: true
}

/** A line that was added: how to take it back, and where it went, where that is known by now. */
export interface Landed {
  undo: Action[]
  where: string | null
}

export interface SiriShell extends Pick<VoiceShell, 'state' | 'now' | 'pickTask' | 'understand' | 'more' | 'tellMakers' | 'newId'> {
  /** Done as the person on this phone. */
  act: (actions: Action[]) => void
  /** The same for an answer to an alarm, which takes the desk from nobody, where that is another way to do it. */
  aside?: (actions: Action[]) => void
  add: (line: string) => Promise<Landed>
  /** The zone this phone is in, where the command is carried out somewhere else. */
  tz?: string
}

/** The most tasks Siri reads out to choose from. */
const CHOICES = 10
const HELP = 'Not sure what to do with that. Try "switch to" and a task, "pause", or "what\'s on".'
const NO_LINE = 'Nothing was added. Say "add" and the task'
const NOTHING = 'Nothing done'
/** Part of what they asked for was done before she asked about the rest. */
const REST_LEFT = 'The rest is left out'
const notThere = (name = 'that') => `No task like ${name}. To add it, say "add" and the task`
/** Asked of Mayorly, or of the phone, and nothing to add. */
const NOT_TO_DO = /^(?:cancel|change|clear|complete|do|drop|file|finish|go|look|move|play|run|set|start|talk|tell|thank|turn)\b/

const IT = '(?:it|this|that|(?:(?:the|my|this) )?task)'
/** As good as a command when it is said to Mayorly on purpose. In a room these are said for other reasons (voice.ts), so there they are none. */
const PLAIN: [RegExp, string][] = [
  [new RegExp(`^(?:(?:pause|stop|hold)(?: (?:everything|${IT}))?|paws|stop (?:working|playing)|halt|quit)$`), 'pause'],
  [/^(?:start|start it|begin|go|play|play it|lets go|im back|(?:start|continue|resume) work(?:ing)?|start again|keep going|go on|continue|carry on|(?:(?:get|go) )?back to work|start (?:a |the |my )?(?:focus|focus session|session|pomodoro|block))$/, 'resume'],
  [new RegExp(`^(?:(?:im|i am|its|it is|thats|that is|were) )?(?:all )?(?:done|finished|complete)(?: with ${IT})?$|^(?:finish|complete|clear|check off|tick off)(?: ${IT})?$|^(?:mark|check|tick|cross)(?: ${IT})?(?: as)? (?:done|off|complete|completed|finished)$`), 'done'],
  [/^(?:go )?back$|^(?:change|(?:the |my )?(?:last|previous|other)) (?:tasks?|one)$/, 'switch'],
  [/^(?:skip(?: (?:it|this))?|next|(?:finish|stop) (?:the |my )?(?:rest|break))$/, 'skip the rest'],
  [/^undo(?: the)? last(?: \S+)?$/, 'undo'],
  [/^(?:status|(?:the )?timer|where am i|how longs? (?:do i have|have i got|(?:is )?left)|when (?:does|is) (?:it|this|the (?:timer|block)) (?:end|over|done|up)|when is (?:my|the)(?: next)? (?:rest|break)|whats (?:left|the timer at|(?:my|the) current task)|which task is (?:it|on)|is (?:it|the (?:timer|clock)) (?:on|running|paused|going)|am i on (?:a |my )?(?:break|rest))$/, "what's on"],
]
/** A rest now, which the computers have an AI find out (voice.ts, `rest`): in a room these are said to each other. Where none can come, a pause. */
const A_REST = /^(?:take five|(?:(?:take|have|start|go on|give me|(?:i )?need|time for) )?(?:(?:a|my|the) )?(?:(?:quick|short|little) )?(?:break|rest|breather)(?: time)?)$/
/** "Which task?" answered with the way back. */
const BACK = /^(?:switch|change|go) to (?:the )?(back|last|previous|other)(?: (?:one|task))?$/
/** Said of a task by its name: only the one on the desk is stopped or cleared by it. */
const OF_ONE: [RegExp, string][] = [
  [/^(?:(?:im|i am) )?(?:pause|pausing|stop|stopping|hold|holding|quit|quitting)(?: (?:working on|doing|playing|watching|with))? (.+)$/, 'pause'],
  [/^(?:(?:im|i am|were) )?(?:done|finished)(?: (?:with|doing|working on|playing|watching))? (.+)$/, 'done'],
  [/^(?:i|ive|i have)(?: just)? (?:finished|completed|cleared|did|done)(?: (?:with|doing))? (.+)$/, 'done'],
  [/^(?:finish|complete|clear|check off|tick off|cross off) (.+)$/, 'done'],
  [/^(?:mark|check|tick|cross) (.+?) (?:as )?(?:done|off|complete|completed|finished)$/, 'done'],
  [/^(.+?)(?: (?:is|are))?(?: all)? (?:done|finished|complete)$/, 'done'],
]
/** A name begins with none of these: what follows a "done" or a "pause" is where to go next. "I'm done, switch to the dishes." */
const MOVES = /^(?:and|back|begin|continue|for|go|going|i|id|ill|im|its|let|lets|next|now|on ?to|open|play|resume|so|start|swap|switch|take|then|time|to|work|working)\b/
/** To be finished yet: "let me finish this", "I need to finish the lease". */
const YET = /^(?:.* )?(?:lets|let me|i (?:want|need|have|would like) to|id like to|time to|(?:can|could|may) (?:we|i)|try(?:ing)? to|going to|gonna) (?:finish|complete)\b|^(?:(?:im|i am|just|almost|nearly|not|still) )*(?:almost|nearly|not|never|get|getting|need|want|have|having)\b.*\b(?:done|finished|complete|completed)$/
/** And done with for now is not done: "I'm done with the lease for today". (Of "for now" `tidy` leaves the "for".) */
const FOR_TODAY = / for(?: (?:now|today|tonight|the (?:day|night|evening|week|moment)|a (?:bit|while|sec|second|minute|moment)))?$/
/** A command after a line to add, or a line after a command: two things, which only an AI takes apart. */
const AND_THEN = /\S+ (?:(?:and|then)(?: then)? (?:switch|swap|pause|stop|resume|skip|undo|start|go (?:back )?to|get back to|clear|finish|take (?:a|five)|put|mark|add|remind me)\b|(?:and )?(?:then|after that) (?!(?:instead|again)\b)\S)/
const NEVER = /^(?:switch to )?(?:no|nothing|never ?mind|cancel|forget it|(?:hold|hang) on|wait|(?:just )?(?:a|one) (?:second|sec|moment|minute))$/
/** Said to a question, these ask for a moment. */
const A_MOMENT = /^(?:(?:hold|hang) on|wait|(?:just )?(?:a|one) (?:second|sec|moment|minute))$/
/** Said on the way to a command: "just pause", "I want to pause", "ask Mayorly to pause", "can we pause". */
const ON_THE_WAY = /^(?:(?:just|now|and|then|actually|quickly|yes|yeah|so|to|lets|let me|i (?:want|need|have|would like) to|id like to|time to|(?:can|could|may) (?:we|i)|(?:tell|ask) (?:mayorly|merely|mayor ?lee|tomato|it|them)(?: to| that)?) )+(?=\S)/
/** A pause for a while, which nothing ends by itself. */
const FOR_NOW = /^(?:pause|stop|hold)(?: it)? for (?:a |an |\d|one|two|three|five|ten|fifteen|twenty|thirty|now)/

/** A line begun with "add" that a room would not be believed: "add salt". "Remind me where I'm at" is a question. */
const ADDS = /^(?:add|new task|remind me(?: (?:to|about|of))?(?! (?:how|if|what|whats|where|which|whether|who|whos|why)\b)|capture|(?:write|note|jot) down|note to self|(?:don['\u2019]?t forget|remember) to)\b[\s,.:]*(?=\S)(.+?)[\s.]*$/i
/** Asked for a line, and none was said. */
const ADD_WHAT = /^(?:add|remind me|(?:(?:make|create|add|set)(?: me)? )?(?:a |an )?(?:new )?(?:task|entry|note|reminder))$/
/** What is no line by itself: "add a task", "add that". */
const NO_LINES = /^(?:(?:it|that|this|them) (?:to|on|in) (?:my|the|our) .+|(?:(?:a|an|another) )?(?:(?:quick|short|little) )?(?:break|rest)|it|that|this|them|something|anything|nothing|one|(?:(?:a|an|another|new|a new) )?(?:task|entry|one|thing|note)|another|never ?mind|cancel|no|stop|(?:in|to) (?:mayorly|merely|mayor ?lee|tomato))$/
/** Time for the clock, and no task: "an hour", "ten more minutes to the timer", "extend it by five". */
const HOW_LONG = '(?:(?:an?|another|half|some|more|extra|few|couple(?: of)?|\\d+) )*(?:time|mins?|minutes?|hrs?|hours?|seconds?)(?: and a half)?(?: (?:more|extra|longer))?'
const ON_IT = '(?:(?:the|my|this) )?(?:timer|clock|block|rest|break|focus|task|it|this)'
const TIME = new RegExp(`^${HOW_LONG}(?: (?:to|on|for) ${ON_IT})?$`)
const LONGER = new RegExp(`^(?:(?:give me|i need|(?:let me )?(?:have|get)|make it|extend ${ON_IT}(?: by| for)?) )?${HOW_LONG}(?: (?:to|on|for) ${ON_IT})?$|^(?:extend|lengthen) ${ON_IT}$|^make ${ON_IT} longer$`)
const KEEPS = 'A block keeps its length'
/** Some time for oneself, or for the clock: "give me five minutes". Only words like these say that it is for the clock. */
const FOR_CLOCK = /^(?:extend|lengthen|make)\b|\b(?:more|extra|another|longer|timer|clock|block)\b/
const GIVE = /^(?:give me|i need|(?:let me )?(?:have|get)) /
/** Where to, before the line: "add to my list buy milk". */
const TO_MY_LIST = /^(?:to|on) (?:my|the|our) (?:(to-?do|to do|shopping|grocery|groceries|task) )?list[\s,:]+(?=\S)/i
/** Whether there is a task in a line: "5 minutes" is a length, in words too, "tomorrow" a day, and "legal:" a ledger. */
const says = (line: string, s: MayorlyState) => !NO_LINES.test(tidy(line)) && !ONLY_WHEN.test(tidy(line)) && [line, digitsOf(tidy(line))].every((x) => prefixClerk.file(x, s.ledgers).title !== '')

/** A question of a longer request waits this long for the next thing said to her. */
const ASKED_MS = 2 * 60_000
type Asking = NonNullable<VoiceState['window']>
/** What a longer request still has to be told: more of it, which one, or yes. */
const isOpen = (w: VoiceState['window'] | undefined): w is Asking => w?.kind === 'more' || (w?.kind === 'maybe' && w.deed?.do === 'ops') || (w?.kind === 'choose' && !!w.ops)
/** It is answered in words, and not by picking one. */
const inWords = (w: VoiceState['window'] | undefined): boolean => isOpen(w) && w.kind !== 'choose'

/** What of it is done by the time she asks. */
const doneOf = (w: VoiceState['window'] | undefined): string => (isOpen(w) && 'done' in w && w.done) || ''

/** What an act was, written down so that this version can take it back. */
function whole(d: Done | undefined | null): boolean {
  const both = (x: Done['settings']) => x === undefined || (!!x && typeof x.was === 'object' && typeof x.is === 'object')
  return !!d && typeof d.at === 'number' && typeof d.says === 'string' && (Array.isArray(d.undo) || (d.undo === null && !!d.changed)) && (d.desk === undefined || Array.isArray(d.desk.back))
    && both(d.settings) && (d.changed === undefined || (Array.isArray(d.changed?.things) && both(d.changed.settings))) && (d.first === undefined || whole(d.first))
}

/** The conversation as it was kept, or a new one when that says nothing: from another version, or none yet. */
export function talkOf(raw: unknown): SiriTalk {
  const { last, window, placed, answered } = (raw ?? {}) as Partial<SiriTalk>
  const open = isOpen(window) && typeof window.until === 'number' && (window.kind === 'more' ? typeof window.says === 'string' && typeof window.so === 'string'
    : window.kind === 'maybe' ? typeof window.says === 'string' && window.deed.do === 'ops' && Array.isArray(window.deed.ops)
    : window.kind === 'choose' && Array.isArray(window.options) && Array.isArray(window.ops?.list) && Array.isArray(window.ops.refs))
  const told = typeof answered?.at === 'number' && typeof answered.so === 'string' && typeof answered.says === 'string'
  return { ...VOICE_START, ...(whole(last) ? { last } : {}), ...(told ? { answered } : {}), ...(open ? { window, ...(Array.isArray(placed) ? { placed } : {}) } : {}) }
}

/** The most of a title that is read out. */
const LONG = 60
/** Words written for a screen, as they are said: minutes whole, and of a title as long as a paragraph only how it begins. */
function spoken(words: string, s: MayorlyState): string {
  for (const { title } of [...s.entries, ...s.leisure]) if (title.length > LONG && words.includes(title)) words = words.replace(title, () => cut(title, LONG).replace(/[\s,;:-]+\S*$/, ''))
  return words.replace(/\b(\d+) (h|min)\b/g, (_, n: string, of: string) => `${n} ${of === 'h' ? 'hour' : 'minute'}${n === '1' ? '' : 's'}`)
}

/** One act, however often what is kept of it was written down since. */
const isDone = (a: Done | null, b: Done) => a?.at === b.at && a.says === b.says && a.did === b.did

/** A line that is on the list as it was said, since nobody answered what she asked about it, and the way back from it; null when it is gone. */
function asItWasSaid(s: MayorlyState, undo: Action[], at: number): Done | null {
  const title = undo.map((a) => titleOf(s, [a], at)).filter(Boolean).join('. ')
  return title ? { at, undo, says: `Took back: ${title}`, did: `Added ${title}` } : null
}

/** So long an alarm waits when it is asked to come again: as the other reminders' button has it (src/phone/rings.ts). */
export const LATER_MS = 10 * 60_000
/** When an alarm that was put off is to ring again; null for one that was only heard, or that has rung again by now. */
export function againAt(text: string, now: number): number | null {
  const at = /^\d{12,15}$/.test(text) ? Number(text) : 0
  return at > now && at <= now + 2 * LATER_MS ? at : null
}

/** One command, carried out, and what Siri says. */
export async function askSiri(shell: SiriShell, { placed: put, ...talk }: SiriTalk, c: SiriCommand): Promise<SiriAnswer> {
  // An alarm was answered (AlarmPlugin.swift). It is no part of the conversation, and what "undo" takes back stays what it was.
  if (c.kind === 'ring') {
    const kept: SiriTalk = { ...talk, ...(put ? { placed: put } : {}) }
    const e = shell.state().entries.find((x) => x.id === c.taskId && x.doneAt === null)
    if (!e) return { says: 'That one is over', talk: kept }
    const now = shell.now()
    const again = againAt(c.text, now)
    ;(shell.aside ?? shell.act)([{ type: 'entry/update', id: e.id, patch: again ? { remindAt: again } : { heard: now } }])
    return { says: again ? 'It rings again' : 'Heard', talk: kept }
  }
  // Nobody answered in time.
  if (put && talk.window && shell.now() > talk.window.until) talk.last = asItWasSaid(shell.state(), put, talk.window.until) ?? talk.last
  const landing: Promise<Landed>[] = []
  /** What came of it so far, one thing after another, and what the desk was on then. Two things may be said in one breath. */
  let told: { reply: VoiceReply; on: ReturnType<typeof deskEnd>; runs: boolean }[] = []
  /** No command has it, so an AI is asked what is meant. A name nothing matches is asked about without this. */
  let reading: boolean | 'only' = false
  const voice = makeVoice({
    state: shell.state,
    now: shell.now,
    act: (actions) => shell.act(actions),
    capture: (line, landed) => {
      landing.push(shell.add(line).then((l) => {
        landed(l.undo)
        return l
      }))
    },
    pickTask: shell.pickTask,
    understand: shell.understand,
    // "Add Task" adds it: what an AI has a question about, or only something to say of, is a line as it is.
    more: shell.more && (async (q, read) => {
      const a = await shell.more!(q, read)
      return c.kind === 'add' && a && typeof a === 'object' && 'ops' in a && ((a as { ask?: unknown }).ask || !(a as { ops: unknown[] }).ops.length) ? null : a
    }),
    tellMakers: shell.tellMakers,
    newId: shell.newId,
    // Nothing is asked twice: "undo" is there for a slip.
    options: () => ({ askBeforeClear: false, sure: 'eager', direct: true, tz: shell.tz, aiOnly: reading === 'only', ...(shell.understand || reading ? { reads: () => (reading ? 1 : null) } : {}) }),
    show: (reply) => void told.push({ reply, on: deskEnd(shell.state()), runs: shell.state().desk.status === 'running' }),
  }, { ...talk, asleep: false, window: talk.window && shell.now() <= talk.window.until ? talk.window : null })
  /** The line that is in as it was said, of the question that is still up; and what was said for that. */
  let placed = voice.state.window && put ? put : null
  const so = soOf(voice.state.window)
  /** What "never mind" comes to: a part may be done. */
  const refused = doneOf(voice.state.window) ? REST_LEFT : NOTHING
  /** Something else was made of it, or nothing is to be. */
  const unplaced = () => {
    if (placed) shell.act(placed)
    placed = null
  }
  const before = deskEnd(shell.state())?.key
  const stopped = shell.state().desk.status === 'paused'
  const resting = () => shell.state().desk.block?.kind === 'rest'
  const rested = resting()
  /** The words for one thing that was done, answered or asked. `nth`: of the lines added. */
  const worded = async ({ reply: r, on, runs }: (typeof told)[number], nth: number, after: boolean): Promise<string> => {
    if (r.kind === 'none' || r.kind === 'clerk' || r.kind === 'ask' || r.kind === 'hush' || r.kind === 'own' || r.kind === 'window') return ''
    const { window } = voice.state
    // What was done, or that nothing could be made of the answer, comes before the question.
    if (r.kind === 'asks') return [r.shown, r.says].filter(Boolean).join('. ')
    if (r.kind === 'confirm' && inWords(window)) return r.says
    // "Start a task for the taxes", and there is none: one she would have to ask about again.
    if (r.kind === 'confirm') return notThere(window?.kind === 'maybe' && window.deed.do === 'new' ? window.deed.text : undefined)
    // Of one alone: "Did you mean 1:1 with Mike?"
    if (r.kind === 'choose') return r.options.length > 1 ? 'Which one?' : r.says
    if (r.kind === 'capture') {
      const landed = await landing[nth]
      // As it was filed, and with whatever else was to be said of it. What is on the couch or a chore already is not put there twice.
      const plain = prefixClerk.file(r.line, shell.state().ledgers)
      return landed && !landed.undo.length ? `Already ${plain.chore ? 'a chore' : 'on the couch'}: ${plain.title || r.line}` : `Added${landed?.where ? ` to ${landed.where}` : ''}: ${titleOf(shell.state(), landed?.undo ?? [], shell.now()) ?? r.line}${/^Added: .*?(\. (?!It will ring$).*)$/s.exec(r.says)?.[1] ?? ''}`
    }
    // Sleep, and an answer to nothing: for a computer, which listens by itself.
    if (r.kind === 'say') return r.says === 'Never mind' ? refused : r.own ? 'That is for a computer that listens' : after ? r.says.replace(/^Already on /, 'On ') : r.says
    return r.says === 'Back' && runs && on && on.key !== before ? `Back on ${on.title}` : (r.says ?? 'Done')
  }
  /** What a reply comes to, with what was done before it in the same breath; null when it is none. */
  const said = async (r: VoiceReply): Promise<SiriAnswer | null> => {
    if (r.kind === 'none' || r.kind === 'clerk' || r.kind === 'ask' || r.kind === 'hush' || r.kind === 'own' || r.kind === 'window') return null
    // A question is open for as long as she asks it, and an "okay" said later is none to it. What was done or answered
    // beside it leaves it where it was, and nobody sees that: she asks it again.
    const again = 'keeps' in r && !!r.keeps && isOpen(voice.state.window)
    const window = again || r.kind === 'asks' || r.kind === 'confirm' || r.kind === 'choose' ? voice.state.window : null
    const options = window?.kind === 'choose' ? window.options.slice(0, CHOICES) : undefined
    const each: string[] = []
    let lines = 0
    for (const x of told) each.push(await worded(x, x.reply.kind === 'capture' ? lines++ : 0, each.length > 0))
    // Two undos of one breath are one to them.
    let words = [...new Set(each.filter(Boolean))].join('. ')
    const { desk } = shell.state()
    const now = deskEnd(shell.state())
    if (r.kind === 'act') {
      // A rest that is on again says so, and one that begins or goes on, for how long.
      if (!rested && resting()) words = `${/\brest\b/i.test(words) ? words : words.replace(/Back(?: on .*)?$/, 'Back to the rest')}, ${Math.max(1, Math.round(((desk.block?.durationMs ?? 0) - blockElapsed(shell.state(), shell.now())) / 60_000))} min`
      // Behind a lock these words are all there is: a clock that runs on with something else says with what.
      else if (desk.status === 'running' && now && now.key !== before && !words.includes(now.title)) words += `. Now on ${now.title}`
    }
    if (again) words = [words.replace(/[.\s]+$/, ''), window?.kind === 'choose' ? 'Which one?' : (window as { says: string }).says].filter(Boolean).join('. ')
    /** What it is to be answered with next, without the line: that is in by then. */
    const { line, ...asked } = isOpen(window) ? { line: undefined, ...window, until: shell.now() + ASKED_MS } : { line: undefined, kind: null }
    const goesOn = (words: string) => so !== '' && words.startsWith(so)
    const at = shell.state()
    const did = goesOn(soOf(window)) ? doneOf(window) : ''
    const made = told.flatMap(({ reply }) => (reply.kind === 'act' && reply.ops && goesOn(reply.ops.so) ? reply.ops.list : []))
    const not = told.flatMap(({ reply }) => (reply.kind === 'act' && reply.ops?.not) || [])
    const title = (undo: Action[]) => undo.map((a) => titleOf(at, [a], shell.now())).filter(Boolean).join('. ')
    /** She asks about it still, or that part could not be done: it stays as it was said. */
    const waits = (a: Action) => (made.length ? !nothingOf(not, title([a]), at) && nothingOf(made, title([a]), at) : window?.kind === 'more' && goesOn(window.so) && !covers([did], title([a])))
    // The question is over, and nothing came of it: said, and "undo" is of that.
    const given = placed && !window && r.kind === 'say' ? r.says.match(/^(.*)\. Say it (?:again|another way)$/)?.[1] : undefined
    const last = given === undefined ? voice.state.last : asItWasSaid(at, placed!, shell.now())
    if (given !== undefined && last) words = `Added: ${title(placed!)}. ${given}`
    const undid = !!talk.last && (voice.state.last?.at ?? 0) < talk.last.at
    // The same again, or whole this time, is one line.
    const adds = [line, ...told.map(({ reply }) => (reply.kind === 'capture' ? reply.line : undefined))].flatMap((x) => x?.split('\n') ?? [])
    if (placed && placed.every((a) => adds.some((x) => saidAgain(title([a]), x)))) unplaced()
    if (line !== undefined) {
      placed = []
      for (const x of (line as string).split('\n')) placed.push(...(await shell.add(x)).undo)
    } else if (placed && (made.length || did || (undid && !window) || (r.kind === 'say' && r.says === 'Never mind'))) {
      // Changed itself, it is what they wanted.
      const its = placed.map((a) => ('id' in a ? a.id : null))
      if (made.some((o) => o.of?.some((x) => its.includes(x.id)))) placed = null
      else {
        const stay: Action[] = placed.filter(waits)
        placed = placed.filter((a) => !stay.includes(a))
        unplaced()
        if (stay.length) placed = stay
      }
    } else if (!goesOn(soOf(window))) placed = null
    return { says: spoken(words, shell.state()), talk: { ...VOICE_START, last, ...(voice.state.answered ? { answered: voice.state.answered } : {}), ...(asked.kind ? { window: asked, ...(placed ? { placed } : {}) } : {}) }, ...(options ? { options } : {}), ...(inWords(window) ? { asks: true } : {}) }
  }
  const only = (words: string): SiriAnswer => ({ says: spoken(words, shell.state()), talk: { ...talk, window: null } })
  /** One thing said to the command layer, and what comes of it. */
  const take = async (go: () => VoiceReply | Promise<VoiceReply>): Promise<SiriAnswer | null> => {
    told = []
    let first = voice.state.last?.first
    let r = await go()
    // What was done in one breath goes back in one: here nobody sees that there was more. Nor does a part that was
    // changed by hand since keep the rest from going back.
    const undoing = told.length === 1 && (r.kind === 'act' || r.kind === 'say') && !!first && isDone(voice.state.last, first)
    for (; undoing && first && isDone(voice.state.last, first); first = first.first) {
      const next = await voice.hear('undo')
      if (next.kind === 'act' || r.kind !== 'act') r = next
    }
    // All of it in one sentence, with what stays as it is.
    const stays = told.flatMap(({ reply }) => ('stays' in reply && reply.stays) || [])
    if (undoing && stays.length && r.kind === 'act') told = [{ ...told.at(-1)!, reply: { ...r, says: `Back, but for ${butFor(stays)}` } }]
    // In a rest "I'm back" can only mean the work.
    if (told.length === 1 && r.kind === 'say' && r.says === 'Already going' && resting()) {
      told = []
      r = await voice.hear('skip the rest')
    }
    return said(r)
  }
  const hear = async (words: string) => (await take(() => voice.hear(words))) ?? only(HELP)
  /** Words an AI is to read: this phone's own or the account's, unless what they come to is known (`steps`). */
  const as = async (words: string, steps?: Step[], only?: boolean): Promise<SiriAnswer | null> => {
    reading = only ? 'only' : true
    return take(() => voice.hear(words, steps && { read: async () => steps })).finally(() => { reading = false })
  }
  /** `asks`: an AI may have a question about it. "Add Task" adds it, whatever that would be. */
  const add = async (text: string, heard?: string, asks = true) => {
    const [to, which] = text.trim().match(TO_MY_LIST) ?? ['']
    const rest = unthanked(text.trim().slice(to.length))
    const line = /^(?:shopping|grocer)/i.test(which ?? '') && !TO_DO.test(foldSearch(rest)) ? `buy ${rest}` : rest
    const t = digitsOf(tidy(line))
    if (TIME.test(t)) return only(`Nothing was added. ${KEEPS}`)
    // "Remind me in five minutes", and not of what.
    if (TIME.test(t.replace(/^in /, ''))) return only(NO_LINE)
    if (!line || !says(line, shell.state())) return only(NO_LINE)
    const r = await take(async () => {
      const r = await voice.add(line, heard)
      if (asks || !voice.state.window) return r
      told = []
      voice.late(true)
      return told.at(-1)?.reply ?? r
    })
    return r ?? only(HELP)
  }
  if (c.kind === 'switch') {
    // Which of them the change was meant for that she has just asked about. Named by itself it is where to go, whatever
    // she asked: "Which one?" to be deleted, and "switch to the sink" deletes no sink.
    // An app from before she had such questions does not say which of the two it was.
    const one = c.picked === false || (c.picked === undefined && isOpen(voice.state.window)) ? null : await take(() => voice.choose(c.taskId ?? ''))
    if (one) return one
    voice.close()
    return (await take(() => voice.pick(c.taskId ?? '', c.text))) ?? only(HELP)
  }
  if (c.kind === 'add') {
    voice.close()
    // "What should I add?" "Add buy milk to groceries."
    const would = voice.would(c.text)
    const line = would.kind === 'capture' || would.kind === 'ask' ? would.line : undefined
    return add(line ?? c.text, line === undefined ? undefined : c.text, false)
  }
  // A button beside one task, pressed after the desk has gone on to another.
  if (c.of !== undefined) {
    const on = clearing(shell.state(), shell.now())
    if (!on || !('id' in on.action) || on.action.id !== c.of) return only('That one is over')
  }
  // "Can you pause it" is said to Mayorly here, and to nobody else.
  const text = c.text.trim().replace(/^(?:hey[\s,]+)?siri[\s,]+(?=\S)/i, '').replace(/^(?:(?:hey|ok|okay|please)[\s,]+)*(?:can|could|would|will) you (?:please )?/i, '')
  const short = tidy(text).replace(ON_THE_WAY, '')
  if (voice.state.window) {
    // The answer to what she asked, in any words. A command is still one, and whatever else is said ends the question.
    // "Never mind" is an answer to nothing, and "no" one to what an AI asked back: should it repeat?
    // "Hang on" asks for a moment, and is asked again; "one minute" may be the answer.
    const moment = A_MOMENT.test(tidy(text))
    if (NEVER.test(tidy(text)) && !moment && !(voice.state.window.kind === 'more' && /^(?:no|nothing)$/.test(tidy(text)))) {
      unplaced()
      return only(refused)
    }
    const answered = moment && !/minute$/.test(tidy(text)) ? null : await as(text)
    if (answered) return answered
    if (moment && isOpen(voice.state.window)) return (await said({ kind: 'say', says: '', keeps: true })) ?? only(HELP)
    voice.close()
  }
  /** Not done yet, or only for now. */
  const yet = YET.test(foldSearch(text)) || FOR_TODAY.test(foldSearch(text))
  /** What these words are as a command, or null. */
  const command = async (words: string): Promise<SiriAnswer | null> => {
    const t = tidy(words)
    const back = t.match(BACK)?.[1]
    if (back && !tasksCalled(shell.state(), back).tasks.length) return hear('switch')
    if (NEVER.test(t)) {
      unplaced()
      return only(refused)
    }
    if (ADD_WHAT.test(t)) return only(NO_LINE)
    const line = voice.would(words)
    if (line.kind === 'capture' && (!says(line.line, shell.state()) || TIME.test(digitsOf(tidy(line.line))))) return /remind/.test(t) ? only(NO_LINE) : add(line.line)
    const heard = await take(() => voice.hear(words))
    if (heard) return heard
    // Another task was picked by hand while the clerk looked for this one, or the clock stopped or started.
    if (deskEnd(shell.state())?.key !== before || (shell.state().desk.status === 'paused') !== stopped) return hear("what's on")
    // A game called Go, or Capture the Flag.
    if (findTasks(shell.state(), '', 500).some((f) => foldSearch(f.kind === 'entry' ? f.entry.title : f.item.title) === foldSearch(words))) return take(() => voice.name(words))
    if (A_REST.test(t)) return as(words, [{ do: 'rest' }])
    const plain = PLAIN.find(([way]) => way.test(t))
    if (plain && !(plain[1] === 'done' && yet)) return hear(plain[1])
    if (FOR_NOW.test(t)) {
      const r = await hear('pause')
      return { ...r, says: `${r.says}. Say resume to go on` }
    }
    const adds = words.match(ADDS)?.[1]
    return adds ? add(adds, words) : null
  }
  /** Asked first, and not twice. */
  const two = !!shell.understand && AND_THEN.test(tidy(text))
  if (two) {
    const read = await as(text, undefined, true)
    if (read) return read
  }
  const done = (await command(text)) ?? (short === tidy(text) ? null : await command(short)) ?? (await take(() => voice.name(text)))
  if (done) return done
  /** Of a task that is not on the desk: said where no AI makes more of it. */
  let elsewhere: string | null = null
  for (const [way, is] of OF_ONE) {
    const said = short.match(way)?.[1]
    const name = said?.replace(FOR_TODAY, '')
    const act = is === 'done' && name !== said ? 'pause' : is
    if (!name || (act === 'done' && yet)) continue
    const tasks = tasksCalled(shell.state(), name).tasks.map((f) => offered(shell.state(), f))
    if (!tasks.length || (MOVES.test(name) && !tasks.some((x) => foldSearch(x.title) === foldSearch(name)))) continue
    if (tasks.some((x) => x.id === onDeskId(shell.state()))) return hear(act)
    elsewhere = tasks.length > 1 ? 'That is not on the desk' : `${tasks[0].title} is not on the desk`
    // "I finished the laundry", with something else on the desk: an AI clears it. To pause it there is nothing to do.
    if (act === 'pause') return only(elsewhere)
    break
  }
  const longer = LONGER.test(digitsOf(short))
  if (longer && (FOR_CLOCK.test(short) || !GIVE.test(short))) return only(KEEPS)
  if (shell.understand && !two) {
    const read = await as(text)
    if (read) return read
  }
  if (elsewhere) return only(elsewhere)
  if (longer) return only(KEEPS)
  // "Buy milk", "call the bank": a thing to do, and none that is there.
  if (TO_DO.test(short) && !NOT_TO_DO.test(short)) return only(notThere())
  return only(HELP)
}

/**
 * How many tasks Siri knows by name, the ones used last first. Apple gives an app 1,000 phrases, and iOS makes each one
 * anew for every name of the app (Info.plist gives it three more) and two of them for every task. siri.test.ts counts.
 * Any other task she asks for, "Which task?", and finds.
 */
export const SIRI_TASKS = 108
/** Ways to say a title besides the title itself. */
const WAYS = 2

/** One task as Siri knows it. */
export interface SiriTask {
  id: Id
  title: string
  /** Its ledger's name, the tray or the couch. */
  place: string
  /** What else it is called: as its numbers are said ("IEM twelve twenty two"), and without the verb it begins with ("the dishes"). */
  also?: string[]
}

/** What a title often begins with and people leave out: "do the dishes", "finish writing the report". */
const VERB = /^(?:(?:do|finish|start|work on|continue|write|read|review|make|fix|clean|wash|watch|water|play|practi[cs]e|study|learn|prepare|prep|buy|get|order|return|pay|send|call|email|text|book|schedule|check|update|edit|draft|file|submit|plan|organi[sz]e)\s+)+(?=\S)/i
const SMALL = /^(?:the|a|an|my|some)\s+/i

/**
 * The tasks used last first, then the rest in the order of the flow and the couch. What else a task is called is left out
 * where two could be meant; of two with one title she knows the one used last, and asked for "Which task?" finds both.
 */
export function siriTasks(s: MayorlyState): SiriTask[] {
  const titles = new Set<string>()
  const tasks = findTasks(s, '', 500).map((f) => offered(s, f)).filter(({ title }) => !titles.has(title.toLowerCase()) && !!titles.add(title.toLowerCase())).slice(0, SIRI_TASKS)
  const ways = tasks.map(({ title }) => {
    const short = title.replace(VERB, '')
    // A letter or two is no name, nor is a number alone.
    const worth = short !== title && /\p{L}{3}|\p{Lo}{2}/u.test(short.replace(SMALL, ''))
    // Nobody says a paragraph.
    return title.length > LONG ? [] : [...new Set([asSaid(title), ...(worth ? [asSaid(short)] : [])])].filter((w) => w !== title).slice(0, WAYS)
  })
  const key = (name: string) => name.toLowerCase().replace(SMALL, '')
  const whose = new Map<string, Set<Id>>()
  tasks.forEach(({ id, title }, i) => [title, ...ways[i]].forEach((name) => whose.set(key(name), (whose.get(key(name)) ?? new Set()).add(id))))
  return tasks.map(({ id, title, where }, i) => {
    const also = ways[i].filter((name) => whose.get(key(name))!.size === 1)
    return { id, title, place: where, ...(also.length ? { also } : {}) }
  })
}

/** What a line just added is called now, by what would take it back. */
function titleOf(s: MayorlyState, undo: Action[], now: number): string | null {
  const a = undo[0]
  if (a?.type === 'leisure/delete') return s.leisure.find((l) => l.id === a.id)?.title ?? null
  if (a?.type === 'calendar/event-delete') return s.calendar.events.find((e) => e.id === a.id)?.title ?? null
  if (a?.type === 'chore/remove') return s.chores.find((c) => c.id === a.id)?.title ?? null
  const e = a?.type === 'entry/delete' ? s.entries.find((x) => x.id === a.id) : undefined
  // Its day is said with it: that was read out of the words.
  return e ? (e.remindAt && e.remindAt > now ? `${e.title}${ringSaid(e.remindAt, now, s.settings.calendar.tz, e.alarm)}` : titleSaid(e, now, s.settings.calendar.tz)) : null
}

/** Where a line just added is now, by what would take it back: its ledger's name, the tray, the couch, the chores or the calendar. */
export function whereIs(s: MayorlyState, undo: Action[]): string | null {
  const a = undo[0]
  if (a?.type === 'leisure/delete') return 'the couch'
  if (a?.type === 'calendar/event-delete') return 'the calendar'
  if (a?.type === 'chore/remove') return 'the chores'
  if (a?.type !== 'entry/delete') return null
  const ledgerId = s.entries.find((e) => e.id === a.id)?.ledgerId
  return s.ledgers.find((l) => l.id === ledgerId)?.name ?? 'the tray'
}

/** What the phone keeps for Siri while no page runs: where to send a command, this phone as the server needs it (sent as it is), and the tasks. */
export interface SiriFile {
  v: 1
  url: string
  phone: string
  tasks: SiriTask[]
}

export const siriFile = (s: MayorlyState, id: string, name: string, url: string, prefer: string | null = null, force: number | null = null, can: { loud?: boolean; places?: boolean } = {}): SiriFile =>
  ({ v: 1, url, phone: JSON.stringify({ id, name, settings: s.settings, here: s.here, orders: s.deviceOrders.map((o) => o.id), told: lastAt(s, id), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(prefer ? { prefer } : {}), ...(force === null ? {} : { force }), ...can }), tasks: siriTasks(s) })
