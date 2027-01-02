import { findTasks, isDeviceOnly, type Action, type Ear, type Id, type VoiceTrigger } from '@core/index'
import type { VoiceBoard, VoiceLight, VoicePhase, VoiceStatus } from '../../shared/bridge'
import { soundsApart } from '../../shared/sounds'
import type { Room, Step } from '../../shared/meaning'
import { MORE_MS, opNames } from '../../shared/more'
import { asSaid } from '../../shared/numbers'
import { expected, fragment, isQuestion, makeVoice, namesOf, nodded, plainly, waits, waitsFor, wakeWords, type Choice, type VoiceReply, type VoiceState } from '../../shared/voice'
import { CROWDED, forUs, LIKELY, LINE } from '../../shared/gate'
import { boardOf, showing } from '../../shared/voiceboard'
import type { BusyWatch } from '../busywatch'
import type { Engine } from '../engine'
import { helpers } from '../helpers'
import type { Speaker } from '../speak'
import { type During, makeAloud, spokenBy, withoutOwn } from './aloud'
import { isMine, learned, likeness, voiceprint, type Voiceprint } from './speaker'
import { ASK_MS, makeTurns, PLAYING_MS, TURN_MS } from './turns'
import type { Learned } from './floor'
import type { FromEar, FromMic, Heard, MicWant, Soon, ToEar, ToMic } from './wire'

// Voice on a computer (MAYOR-82, docs/voice.md): when it listens and why not, whose voice counts, and what is shown
// for what was heard. What the words mean is shared/voice.ts; the sound never comes here, only words and measures do
// (wire.ts). Nothing heard is written down: the log gets scores and times of commands, and a count of the rest.
//
// The process and the page behind it are ears.ts, the system's part index.ts, so this runs in a test as it is.

export interface Ears {
  /** The voice process, with its models. */
  start(on: (m: FromEar | { type: 'gone'; why: string }) => void): void
  post(m: ToEar): void
  /** The microphone's page, joined to the process; again, for another microphone. */
  open(want: MicWant, on: (m: FromMic) => void): void
  /** What that page is to say out loud. */
  talk(m: ToMic): void
  /** Both of them. */
  stop(): void
}

export interface VoiceDeps {
  linux?: boolean
  engine: Engine
  ears: Ears
  /** Why it cannot listen on this computer at all; null when it can. */
  unable(): string | null
  /** What the system says of the microphone. */
  access: { now(): 'granted' | 'unasked' | 'refused'; ask(): Promise<boolean>; open(): void }
  models: { have(): boolean; /** Some of them at least. */ some(): boolean; fetch(progress: (part: number) => void, signal: AbortSignal): Promise<void>; /** Takes away those damaged since they came; how many. */ check(): Promise<number>; drop(): void }
  /** This person's voice, kept sealed on this computer. */
  print: { load(): Voiceprint | null; save(p: Voiceprint | null): void }
  /** How the room gives its voice back, by microphone. */
  rooms: { load(mic: string, out: string): Learned | null; save(mic: string, out: string, l: Learned): void }
  /** That it was put to sleep, for the next launch: an update in the middle of a call is no "wake up". */
  asleep: { load(): boolean; save(on: boolean): void }
  /** Since the last key or mouse move, in ms. */
  idle(): number
  battery(): boolean
  calls: BusyWatch
  /** Keep the screen on, so that the computer does not lock itself and stop hearing. */
  awake(on: boolean): void
  capture(line: string, landed: (undo: Action[]) => void, start: boolean): void
  pickTask(words: string, options: Choice[]): Promise<number | null>
  /** Who may read what is no command by the book: a key of the person's, else a plan, else Mayorly's own AI; `limited`: there are keys, all at their limit, and nobody else. */
  readers(): { names: string[]; limited: boolean }
  /** What it makes of something said, which model it was and how long it took; null when none answered in time. */
  understand(room: Room): Promise<{ steps: Step[]; model: string; ms: number } | null>
  /** What it makes of a longer request, given all there is in Mayorly (shared/more.ts): the same, with its answer as `read` makes it out. */
  more<T>(q: { system: string; prompt: string }, read: (text: string) => T | null): Promise<{ answer: T; model: string; ms: number } | null>
  /** Sends words to the people who make Mayorly; why not, or null when they went. */
  tellMakers(text: string): Promise<string | null>
  /** Ask AI (shared/ask.ts): its window, and what is asked and done in it by voice. */
  answers: {
    /** `to`: the one it was put to by name (shared/ai/round.ts). */
    ask(words: string, or: string | null, to?: string): void
    /** When it was asked for last, or came, or was read; null while it is not on the screen. */
    at(): number | null
    /** What there is to say of it, which the window does not show: that it is copied, or why it is not read. */
    does(what: 'close' | 'read' | 'copy'): string | null
    /** Its answer is being read out loud, or no more. */
    said(on: boolean): void
  }
  /** The person's own words with those that ask one of their AIs by its name. */
  words(own: readonly VoiceTrigger[]): VoiceTrigger[]
  /** Presses the shortcut of words of the person's own, and types and sends what was said after them; why not, or null when it did. */
  press(t: VoiceTrigger, words: string): Promise<string | null>
  /** Whether Mayorly may press keys here (press.ts). */
  presses(): boolean | null
  /** A switch of your own right after a rule switched for you: words when it is let go. */
  grace(a: Action): string | null
  /** The account is in reach, so what another computer does is heard of. */
  online(): boolean
  flush(): void
  /** Ask the server for what is new, now. */
  poke(): void
  /** Taking out what this computer plays asks the person nothing. */
  ownSoundFree: boolean
  say(text: string): void
  board(b: VoiceBoard | null): void
  light(l: VoiceLight): void
  /** Somebody put it to sleep or woke it, by a word or its key. Never for what it does by itself: rests while something plays, or comes back asleep at a launch. True when the middle of the screen says so in big words now, so that nothing else has to be there. */
  moment(m: 'asleep' | 'awake'): boolean
  /** The computer's own voice, for what is asked out loud. */
  speaker: Speaker
  status(s: VoiceStatus): void
  log: { info(...a: unknown[]): void; warn(...a: unknown[]): void }
}

export interface VoiceService {
  start(): void
  stop(): void
  /** Something it goes by changed: the lock, the battery, a setting. */
  look(): void
  status(): VoiceStatus
  light(): VoiceLight
  watch(on: boolean): void
  retry(): void
  teach(on: boolean): void
  skip(): void
  forget(what: 'voice' | 'models'): void
  /** By its key or the tray: asleep, or awake. */
  toggle(): void
  /** A look at what other apps play into the room, once a second; null where nobody can tell. */
  room(plays: string[] | null): void
  /** By its key: whether it asks its questions out loud. */
  talks(): void
  /** The window to ask an AI in was opened by hand: what is said next is asked there; or they write it. */
  asked(on: boolean): void
  /** Reads an AI's answer out loud, or no more of it (null); whether it does. */
  read(pieces: string[] | null): string | null
}

const SEC = 1000
const MIN = 60 * SEC
const DAY = 24 * 60 * MIN
const LOOK_MS = 5 * SEC
/** What another app played is over once so long nothing was heard of it. A film is quiet for longer, but what is said then is looked at by itself. */
const QUIET_MS = 3 * SEC
/** Woken while it played, it listens on until it has been quiet for so long. */
const WOKEN_MS = MIN
/** The microphone's page says it is open within this, or something holds the sound system up. */
const OPEN_MS = 15 * SEC
/** The models load in under a second on a fast computer, and never in more than this. */
const LOAD_MS = 2 * MIN
/** The screen is kept on for this long after anybody was here. */
const AWAKE_MS = 60 * MIN
const RECENT = 8
/** So many things said in so long that were talk, and there is talk in the room. */
const CROWD = 4
const CROWD_MS = 30 * SEC
/** So much of what most likely is talk is read in an hour, and in a day, and no more. */
const DOUBTFUL_HOUR = 150
const DOUBTFUL_DAY = 400
/** What says whether there is a call takes this long to be there at the most: a PowerShell on Windows. */
const CALLS_START_MS = 15 * SEC
/** The word that it heard something waits so long for what it asks about it: one push then, and the others know that it talks before the first sound of it. */
const WITH_MS = 60
/** Sayings of somebody's that are this unlike the rest are somebody else's. */
const STRANGE = 0.25
/** Fewer than this many say too little about a voice. */
const ENOUGH = 4
/**
 * So much like the voice it speaks with, and with the very words it was saying, something said is its own. Back from a
 * room its voice is 0.5 to 0.85 like itself, and half of what a canceller leaves of it over 0.5; of ten other voices
 * nine never came over 0.37, and the one most like it not over 0.49.
 */
const LIKE_ITS_OWN = 0.42
/** Said into its question and no answer: from so many words on, heard this surely, it was talk between people and not an answer nobody could make out. */
const UNDERSTOOD = { sure: 0.5, words: 5 }

/** What an AI made of something said; `call`: it was not asked, as that was said in one; null: nobody answered in time. */
type Reading = { steps: Step[]; model: string; ms: number } | 'call' | null

/** A longer request takes a few seconds: past this the screen says that it is at it. */
const AT_IT_MS = 700
const AT_IT = 'Working on it'
/** An answer that was begun as the time for it ended is here by then. */
const LATE_MS = 5 * SEC

/** What a reply does, for the log: never a word of what was said. */
const deed = (r: VoiceReply) => (r.kind === 'own' ? `words of their own, ${r.trigger.does}` : r.kind === 'window' ? `the answer: ${r.do}` : r.kind === 'act' ? [...r.actions.map((a) => a.type), ...(r.ops ? [opNames(r.ops.list)] : [])].join(', ') || 'act' : r.kind)
const words = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function voiceService(o: VoiceDeps): VoiceService {
  const { engine, ears, log } = o
  const v = () => {
    const settings = engine.state.settings.voice
    return o.linux ? { ...settings, talk: false, speak: false, offInCalls: false, playing: 'listen' as const } : settings
  }

  let timer: NodeJS.Timeout | null = null
  let phase: VoicePhase = 'off'
  let why: string | null = null
  let part = 0
  let fetching: AbortController | null = null
  /** How often a model came through damaged. */
  let damaged = 0
  /** How often in a row the models did not all come down. */
  let drops = 0
  let asking = false
  /** The process and the microphone's page are up, whatever the phase: they stay while a microphone is waited for. */
  let running = false
  /** What is waited for now, the models or the microphone, is given up after this. */
  let opening: NodeJS.Timeout | null = null
  /** After a failure: not before then, unless somebody asks for it. */
  let retryAt = 0
  let falls: number[] = []
  // It tries again by itself, and Settings, Voice says why it does not listen: here it stands with the others.
  const ear = helpers.known('ear', () => {
    retryAt = 0
    falls = []
    look()
  })
  let misses = 0
  /** Turned on a moment ago: it says so once it listens, which may be minutes later. */
  let greets = false
  let mic: string | null = null
  /** What this computer plays through. */
  let out = ''
  let mics: string[] = []
  /** What the microphone's page was asked to open. */
  let opened = ''
  let told = ''
  let print: Voiceprint | null = null
  let printSaved = 0
  let printNew = false
  let heardAt = 0
  let commandAt = 0
  let watching = false
  let recent: VoiceStatus['recent'] = []
  let talk = { n: 0, read: 0, since: Date.now() }
  /** What an AI was asked while the pause after the words still went on: when they are all that was said, its answer is on the way. */
  let early: { of: string; state: VoiceState; answer: Promise<Reading> } | null = null
  /** How much of what was heard still waits for what was heard before it. */
  let queued = 0
  /** Whether this computer could tell, when it was asked last, if somebody is in a call; null before that. */
  let tellsCalls: boolean | null = null
  /** That is being asked for the first time. */
  let starting = false
  /** How many readings are waited for that were most likely meant for Mayorly. */
  let thinking = 0
  let atIt: ReturnType<typeof setTimeout> | undefined
  /** When what most likely was talk was read all the same, in the last day. */
  let doubtful: number[] = []
  /** When something was said that was talk, lately. */
  let passing: number[] = []
  let lit = ''
  let said = ''
  let slept = false
  let teaching: { at: number; tries: number; phrases: { text: string; far: boolean }[]; sayings: number[][]; heard: string | null; loud: number } | null = null
  /** How the last lesson ended, for the page it was given on. */
  let taught: string | null = null
  /** How many things said wait for an AI, or for the clerk, to say what they were. */
  let deciding = 0
  /** What was heard has its number, and those of what is still being made out. */
  let nth = 0
  const unsettled = new Set<number>()
  let board: VoiceBoard | null = null
  let closing: NodeJS.Timeout | null = null
  let unanswered: NodeJS.Timeout | undefined
  /** An AI is at a longer request. */
  let working = false
  /** What it says out loud just now is an AI's answer. */
  let saysAnswer = false
  let line: Promise<unknown> = Promise.resolve()
  /** Turned off and on again meanwhile: what was heard before counts for nothing. */
  let turn = 0
  /** Other computers in the room, which hear the same. */
  const turns = makeTurns({ id: engine.deviceId, state: () => engine.state, online: o.online, ask: o.poke })

  // ---- what it shows ----

  const status = (): VoiceStatus => ({
    phase, why, part, mic, mics, asleep: voice.state.asleep, rests: dozes ? plays ?? '' : null, speaks: o.speaker.voice(), knows: print?.n ?? 0, models: o.models.have() ? 'all' : o.models.some() ? 'some' : 'none', recent, taught,
    readers: o.readers().names, presses: o.presses(), limited: o.readers().limited, blindToCalls: tellsCalls === false,
    teaching: teaching && { step: teaching.at, of: teaching.phrases.length, phrase: teaching.phrases[teaching.at].text, far: teaching.phrases[teaching.at].far, heard: teaching.heard, loud: teaching.loud },
  })
  const deaf = (): string | null => {
    if (phase === 'on') return voice.state.asleep ? `Voice ${dozes ? `rests${plays ? ` while ${plays} plays` : ''}` : 'is asleep'}: say ${wakeWords(v().phrase)}` : null
    if (phase === 'resting' && !engine.away) return `Voice is not listening: ${why}`
    if (phase === 'failed' || phase === 'refused') return `Voice is not listening: ${why}`
    // Found on at a launch and never answered: its question comes only when somebody asks for it.
    if (phase === 'unasked' && !asking) return 'Voice is not listening: macOS has not been asked for the microphone'
    if (phase === 'unable') return `Voice cannot listen here: ${why}`
    return phase === 'fetching' ? 'Voice is not listening yet: its models are coming down' : null
  }
  const light = (): VoiceLight => ({ deaf: deaf(), heardAt, thinking: thinking > 0 })
  const hears = () => phase === 'on' && !voice.state.asleep
  /** Said to the other computers in the room: that this one listens, is being taught, or heard a command. */
  const sayEar = (as?: Ear['as']) => engine.dispatch({ type: 'voice/ear', on: hears(), as: teaching ? 'learning' : fills() ? 'playing' : as })
  /** Sent at once, or with what comes in the next moment: a question it begins to ask goes along with the word that it heard something. */
  let sends: ReturnType<typeof setTimeout> | undefined
  function send(soon = 0) {
    clearTimeout(sends)
    if (soon) sends = setTimeout(o.flush, soon)
    else o.flush()
  }
  /** Somebody has put it to sleep or woken it since it was last asked: true when that is said big on the screen. */
  function turned(): boolean {
    const big = roused()
    // What it rests for by itself is over by the next launch, most likely.
    const sleeps = voice.state.asleep && !dozes
    if (sleeps === slept) return big
    o.asleep.save((slept = sleeps))
    return o.moment(sleeps ? 'asleep' : 'awake')
  }
  function tell() {
    turned()
    const ear = engine.state.ears?.[engine.deviceId]
    // That it rests only another computer would want to know, or every film would write to the account.
    const alone = dozes && !Object.keys(engine.state.ears ?? {}).some((id) => id !== engine.deviceId)
    if (!alone && (!!ear?.on !== hears() || (ear?.as === 'learning') !== !!teaching || (ear?.as === 'playing') !== fills() || (fills() && Date.now() - ear!.at > PLAYING_MS / 2))) {
      sayEar()
      // At once: until they know, a command said a moment later is done here and there.
      o.flush()
    }
    const l = light()
    if (JSON.stringify(l) !== lit) {
      lit = JSON.stringify(l)
      o.light(l)
    }
    const s = status()
    if (JSON.stringify(s) !== said) {
      said = JSON.stringify(s)
      o.status(s)
    }
  }
  function set(p: VoicePhase, because: string | null = null) {
    if (p !== phase || because !== why) {
      if (p !== phase || p !== 'resting') log[p === 'failed' ? 'warn' : 'info']('[voice]', `${p}${because ? `: ${because}` : ''}`)
      phase = p
      why = because
    }
    tell()
  }

  function put(b: VoiceBoard | null) {
    if (closing) clearTimeout(closing)
    closing = null
    if (!b && !board) return
    board = b
    o.board(b)
    // Its question is over with it, so what is expected to be said next is something else.
    if (b) closing = setTimeout(() => {
      board = null
      expect()
      clearTimeout(unanswered)
      unanswered = setTimeout(nobody, LATE_MS)
    }, Math.max(0, b.until - Date.now()))
  }
  /** Nobody answered, and no answer that was begun in time is still to come: a line to add that an AI had asked about is added as it was said. */
  function nobody() {
    const { window: w } = voice.state
    if (queued || deciding || (isQuestion(w) && Date.now() < w.until - 50)) return void (unanswered = setTimeout(nobody, SEC))
    voice.late()
    expect()
  }

  // ---- while something plays ----

  /** What fills the room, but Mayorly itself, by the last look or a few seconds ago; when that was last so, and for how many looks in a row. */
  let plays: string | null = null
  let playedAt = -Infinity
  let looks = 0
  /** It comes out of this computer, and the others in the room hear it as well. */
  let ourSpeakers = false
  /** It rests for that, by itself: asleep to all but "wake up". Or it was woken from that, and listens on while it plays. */
  let dozes = false
  let woken = false
  const fills = () => dozes && ourSpeakers && plays !== null
  /** "Wake up", or its key. */
  function roused(): boolean {
    if (!dozes || voice.state.asleep) return false
    dozes = false
    woken = plays !== null
    return o.moment('awake')
  }
  /**
   * Nobody can tell a stream's words from the person's, so it rests while another app plays something into the room
   * (MAYOR-94): from the second look on, or at once where something was said meanwhile (`said`). Not in the middle of a
   * question of its own, whose answer is waited for.
   */
  function room(names: string[] | null, said = false) {
    const now = Date.now()
    const what = names?.[0] ?? (turns.playing() ? 'your other computer' : null)
    if (what) {
      plays = what
      playedAt = now
      ourSpeakers = !!names?.length
      if (!said) looks++
    } else {
      if (!said) looks = 0
      if (now - playedAt >= QUIET_MS) plays = null
      if (now - playedAt >= WOKEN_MS) woken = false
    }
    roused()
    const rule = v().playing
    if (dozes && (rule === 'listen' || (rule === 'rest' && !plays))) {
      dozes = false
      voice.sleep(false)
      log.info('[voice]', 'nothing plays any more: it listens')
    } else if (rule !== 'listen' && phase === 'on' && what && !woken && !teaching && !voice.state.asleep && !isQuestion(voice.state.window) && (said || looks > 1)) {
      dozes = true
      voice.sleep(true)
      log.info('[voice]', `rests while ${ourSpeakers ? plays : 'another computer'} plays`)
    } else return void (dozes && tell())
    expect()
    tell()
  }

  // ---- what it does with words ----

  const reads = () => v().any && o.readers().names.length > 0
  /** People are talking, or a film is on: then a line is one more of theirs sooner than something for Mayorly. */
  const crowded = () => (passing = passing.filter((t) => Date.now() - t < CROWD_MS)).length >= CROWD
  /** One more line that was talk. The voice process hears of it when there are many: it looks twice at less of it then. */
  function passed() {
    passing.push(Date.now())
    if (crowded()) ears.post({ type: 'crowd', until: passing[passing.length - CROWD] + CROWD_MS })
  }
  const voice = makeVoice({
    state: () => engine.state,
    now: () => Date.now(),
    act: (actions, because) => {
      const instead = actions.length ? o.grace(actions[0]) : null
      if (instead) return instead
      for (const a of actions) {
        if (isDeviceOnly(a, engine.state)) engine.dispatch(a, because)
        else engine.act(a, because)
      }
    },
    capture: o.capture,
    // The clerk is an AI as well: a name is looked for by one only where one may be asked at all.
    pickTask: async (text, options) => (v().any && !(await calling()) ? o.pickTask(text, options) : null),
    // Only the one whose turn it is says so: another that finds nothing has nothing to say.
    looking: (text) => {
      if (turns.before().length) return
      silent()
      put(boardOf(engine.state, Date.now(), 'line', `Looking for ${text}`, [], 12 * SEC))
    },
    working: (on, answer) => {
      clearTimeout(atIt)
      if (on !== working) thinking += on ? 1 : -1
      working = on
      // What came of it is on the screen by then, and has taken this one's place.
      atIt = setTimeout(() => {
        const asks = !!board && board.kind !== 'line'
        // A question that something was said to says so itself, once it has been asked; another that waits for its answer is left alone.
        if (voice.reads && asks) return void (aloud.now() !== 'asks' && put({ ...board!, busy: true, until: voice.state.window!.until }))
        else if (board?.busy) stillAsks()
        // Read before anybody was told: the question's time waited for that all the same.
        else if (asks && aloud.now() !== 'asks' && answers() && board!.until < voice.state.window!.until) put({ ...board!, until: voice.state.window!.until })
        else if (!on) return void (board?.says === AT_IT && put(null))
        else if (asks) return
        else if (engine.state.settings.gaming) o.say(AT_IT)
        else put(boardOf(engine.state, Date.now(), 'line', AT_IT, [], MORE_MS))
      }, answer || (on && !board?.busy) ? Math.max(0, Math.min(AT_IT_MS, answer && board ? board.until - Date.now() - 50 : AT_IT_MS)) : 0)
      tell()
    },
    tellMakers: o.tellMakers,
    options: () => ({ askBeforeClear: v().askBeforeClear, sure: v().sure, phrase: v().phrase, own: o.words(v().triggers), answer: o.answers.at(), mac: process.platform === 'darwin', ...(reads() ? { reads: (text, names, righting) => ((p) => (p >= (crowded() ? CROWDED : righting ? 0 : LINE) ? p : null))(forUs(text, names)) } : {}) }),
    own: ({ trigger, words, or }) => {
      outside = { says: trigger.does === 'ask' ? 'Asked your AI' : 'Pressed its shortcut' }
      if (trigger.does === 'ask') return o.answers.ask(words, or, trigger.to)
      const mine = outside
      void o.press(trigger, words).then((not) => {
        if (!not) return
        log.info('[voice]', `a shortcut of their own was not pressed: ${not}`)
        o.say(not)
        mine.says = not
        mine.now?.(not)
      }, trouble)
    },
    window: (does) => {
      const says = o.answers.does(does)
      outside = { says: says ?? (does === 'close' ? 'Closed the answer' : 'Reads the answer out loud') }
      if (says) o.say(says)
    },
    show: (r) => show(r),
  })

  /** Nothing came of what was said to its question, which waits on for the rest of its time, or goes on being asked. */
  function stillAsks() {
    if (!answers()) {
      put(null)
      clearTimeout(unanswered)
      unanswered = setTimeout(nobody, LATE_MS)
      return expect()
    }
    put({ ...board!, busy: undefined, until: voice.state.window!.until })
    goOn()
  }
  /** It says no more, whatever that was. */
  function silent() {
    const was = aloud.now()
    aloud.stop()
    // After a new answer that is over and done with.
    if (was && voice.state.spoke !== undefined) voice.speaks(false, true, false)
    saidAnswer()
    return was
  }
  /** An AI's answer is read no more. */
  function saidAnswer() {
    if (!saysAnswer) return
    o.answers.said((saysAnswer = false))
    if (running) o.speaker.ready(speaks())
  }
  /** Something may have to be said out loud any moment: its questions, or an AI's answer that is on the screen. */
  const speaks = () => !o.linux && (v().talk || o.answers.at() !== null)
  function show(r: VoiceReply) {
    // In the window with an AI's answer, or in another app: what shows it is there.
    if (r.kind === 'own' || r.kind === 'window') {
      if (r.kind === 'own') silent()
      heardAt = commandAt = Date.now()
      put(null)
      expect()
      return tell()
    }
    const was = silent()
    // Told to be quiet, for now or for good: what it asked stays up, and its time runs from now, also where not a word of it had been said yet.
    const keeps = 'keeps' in r && !!r.keeps
    if (was === 'asks' && (r.kind === 'hush' || keeps)) answerable(true)
    if (r.kind === 'hush') return
    const shown = showing(r, engine.state, Date.now(), engine.state.settings.gaming)
    if (!shown) return
    heardAt = commandAt = Date.now()
    const asks = !!shown.board && shown.board.kind !== 'line'
    // Not what it only guesses at: nobody may have been speaking to it.
    const pieces = phase === 'on' && !r.faint && v().talk && (asks || v().speak) ? [...(shown.before && v().speak ? [shown.before] : []), ...shown.aloud] : []
    if (pieces.length) voice.speaks(true, false, asks)
    // "Silence" stands in the middle of the screen already: what is said here goes beside the pet.
    const line = !asks && turned() ? shown.board?.says : undefined
    if (!keeps) put(line ? null : asks && pieces.length ? held(shown.board!) : shown.board)
    if (line ?? shown.caption) o.say((line ?? shown.caption)!)
    const upTo = nth
    aloud.say(pieces, asks, () => [...unsettled].some((n) => n > upTo))
    expect()
    tell()
  }

  // ---- what it says out loud ----

  /** A question that is being asked out loud waits, and its time to be answered begins when that is done. */
  const held = (b: VoiceBoard, saying = -1): VoiceBoard => ({ ...b, until: Date.now() + 10 * MIN, ms: 10 * MIN, saying })
  function answerable(cut: boolean) {
    voice.speaks(false, cut)
    const { window: w } = voice.state
    const ms = waitsFor(w)
    if (board && board.kind !== 'line') put({ kind: board.kind, says: board.says, options: board.options, until: w ? w.until : Date.now() + ms, ms, ...(voice.reads ? { busy: true } : {}) })
    expect()
  }
  const aloud = makeAloud({
    speaker: o.speaker,
    page: (m) => ears.talk(m),
    ear: (m) => ears.post(m),
    inCall: () => inCall(),
    // Before the first sound of it, and when it is done: the others hear it as well.
    speaking(on) {
      // That it is done is said whoever is there to hear it, or a computer whose network came back would go on saying that it talks.
      if (on ? !turns.others() : engine.state.ears?.[engine.deviceId]?.as !== 'talking') return
      sayEar(on ? 'talking' : undefined)
      send()
    },
    // An answer may be said with a question on the screen, which it is no part of.
    says: (i) => void (aloud.now() === 'asks' && board && board.kind !== 'line' && put(held(board, i - 1))),
    over: (asks, cut) => {
      if (asks) return answerable(cut)
      voice.speaks(false, cut, false)
      saidAnswer()
    },
    log: (...a) => log.info('[voice]', ...a),
  })
  /** Whether an answer to its question is waited for now: not after "Hey Siri", who answers herself, nor after "switch to the", whose name is still to come. */
  function answers() {
    const { window: w, theirs } = voice.state
    return isQuestion(w) && Date.now() <= w.until && (theirs === undefined || Date.now() > theirs)
  }
  /** Somebody spoke into its question, and nobody knows what they said: it may well have been the answer. */
  let unclear = false
  /** Somebody spoke into it, and no words of theirs have come yet. */
  let wordless = false
  /** What was said into its question was nothing for it, and the room is quiet again: it goes on asking. */
  function goOn() {
    if (queued || deciding || voice.reads || !aloud.waits()) return
    if (!board || board.kind === 'line' || !answers() || phase !== 'on' || !v().talk) return void aloud.stop()
    voice.speaks(true)
    put(held({ ...board, busy: undefined }))
    aloud.goOn(unclear)
    unclear = false
  }
  /** Its own voice after all, past the canceller and the floor (floor.ts): somewhat alike, and with the very words it was saying then. By its voice alone nobody can tell: somebody may sound like it. */
  const itself = (h: Heard, its: During) => h.own !== undefined && h.own >= LIKE_ITS_OWN && (alike(h) ?? -1) <= h.own && spokenBy(its, h.plain || h.text)

  /** What is likely to be said next, told to the recognizer when it has changed. */
  function expect() {
    if (phase !== 'on' && phase !== 'starting') return
    const phrases = teaching ? teaching.phrases.map((p) => p.text) : expected(voice.state, engine.state, v().phrase, o.words(v().triggers), o.answers.at() !== null)
    const w = voice.state.window
    const m: ToEar = { type: 'expect', phrases, choosing: !teaching && !!w && w.kind !== 'called' && Date.now() <= w.until, open: !teaching && (w?.kind === 'more' || w?.kind === 'own') && Date.now() <= w.until, ...(teaching || voice.state.asleep ? {} : { own: o.words(v().triggers) }), phrase: v().phrase, called: w?.kind === 'called' && Date.now() <= w.until, answer: !teaching && o.answers.at() !== null, names: !teaching && reads() && !voice.state.asleep ? namesOf(engine.state) : null, waits: !teaching && waits(voice.state, Date.now()), asleep: !teaching && voice.state.asleep }
    if (JSON.stringify(m) === told) return
    told = JSON.stringify(m)
    ears.post(m)
  }

  /** What became of the last thing that was for another app or the answer's window; `now` takes what is only known later. */
  let outside: { says: string; now?: (says: string) => void } | null = null
  function remember(h: Heard, did: string) {
    if (!watching) return
    const row = { at: Date.now(), heard: h.plain || h.text, did }
    recent = [row, ...recent].slice(0, RECENT)
    tell()
    return (says: string) => {
      recent = recent.map((r) => (r === row ? { ...r, did: says } : r))
      tell()
    }
  }

  const alike = (h: Heard | Soon) => (print && h.who ? likeness(print, h.who) : null)
  const isTheirs = (like: number | null, h: Heard | Soon, answers = false) => like !== null && isMine(like, h.ms, v().sure, answers)
  /** How likely the filter finds a line to be meant for Mayorly; surely is a switch to a name it does not know, or an answer. */
  const chance = (room: Room, name: string | null) => (name !== null || room.asking !== null ? 1 : forUs(room.words, namesOf(engine.state)))
  /** A TV that is on all evening is not worth an AI's time, nor the limit of a key the clerk needs as well. */
  const enough = () => {
    doubtful = doubtful.filter((t) => Date.now() - t < DAY)
    return doubtful.length >= DOUBTFUL_DAY || doubtful.filter((t) => Date.now() - t < 60 * MIN).length >= DOUBTFUL_HOUR
  }
  /** Whether what is said now is part of a call that nobody else may read. */
  const calling = async (within?: number) => !v().anyInCalls && inCall(within)
  /** Whether there may be a call, by a look taken for this: where the computer cannot tell, there may. */
  async function inCall(within?: number) {
    const is = o.linux ? null : await o.calls.ask(within)
    const told = is !== null
    if (told !== tellsCalls) {
      tellsCalls = told
      tell()
    }
    return is?.length !== 0
  }
  /** What an AI makes of something said; nothing that is said in a call is sent to one. */
  async function reading(room: Room, name: string | null): Promise<Reading> {
    if (await calling()) return 'call'
    talk.read++
    const surely = chance(room, name) >= LIKELY
    if (surely) {
      thinking++
      tell()
    } else doubtful.push(Date.now())
    const answer = await o.understand(room).catch((err) => (trouble(err), null))
    if (surely) {
      thinking--
      tell()
    }
    return answer
  }
  /** What an AI is asked, to tell whether an answer still fits: the numbers in it are those of a list, which may have changed. */
  const question = (x: { room: Room; ids: { tasks: Id[]; options: Id[] } }) => JSON.stringify([x.room.words, x.room.or, x.room.asking, x.ids])
  /** The words so far, while it waits whether more comes: an AI begins on them. Not while something said before them waits, which may change whose they are. */
  function begin(h: Soon) {
    if (phase !== 'on' || teaching || queued || (plays && !woken && v().playing !== 'listen')) return
    const { would } = weighed(h, aloud.during(Date.now() - h.ms, Date.now()), h.ms)
    if (would.kind !== 'ask' || would.goesOn || would.line || (print && v().mine && !isTheirs(alike(h), h)) || turns.alone(Date.now()) || (chance(would.room, would.name) < LIKELY && enough())) return
    early = { of: question(would), state: voice.state, answer: reading(would.room, would.name) }
  }

  /**
   * What was said, as it is taken, and what comes of it. Said into what Mayorly was saying, the whole of it counts first:
   * "IEM twelve five" into "One, IEM twelve eight" is a name. Only where that says nothing are its own words of that
   * moment no part of it. `nothing`: there is nothing else in it.
   */
  function weighed(h: Soon | Heard, its: During, ago: number) {
    const short = 'perhaps' in h && !!h.perhaps
    const whole = { text: h.text, plain: h.plain, strain: h.strain, bent: h.bent, sure: h.sure, ago, ms: h.ms, into: short || its.into || ('own' in h && h.own !== undefined ? ('after' as const) : false), again: its.again }
    const is = voice.would(whole)
    if (!short && (!its.words.length || !['none', 'ask', 'clerk'].includes(is.kind))) return { said: whole, would: is, nothing: false }
    const [text, plain] = [withoutOwn(h.text, its.words), withoutOwn(h.plain, its.words)]
    const said = { ...whole, text: text ?? h.text, plain: plain ?? h.plain }
    return { said, would: said.text === h.text && said.plain === h.plain ? is : voice.would(said), nothing: !text || !plain }
  }

  /** `at`: when the words came in here, which may be a while ago where what was said before took its time. */
  async function take(h: Heard, mine: number, at: number, nr: number): Promise<void | 'reads'> {
    if (mine !== turn || phase !== 'on') return
    // Out of the speakers, as likely as not, if they played something while it was said. It is asked now, since the look before may be a second old.
    if (v().playing !== 'listen' && !woken && !dozes && !voice.state.asleep && !isQuestion(voice.state.window) && !aloud.now()) {
      room(await o.calls.hears(), true)
      if (mine !== turn || phase !== 'on') return
      if (!dozes && plays && playedAt > at - h.lag - h.ms) return void remember(h, `Said while ${plays} played`)
    }
    const rested = dozes
    const its = aloud.during(at - h.lag - h.ms, at - h.lag)
    const { said, would, nothing } = weighed(h, its, Date.now() - at + h.lag + h.ms)
    const { window: open } = voice.state
    // With several choices up a yes is said to somebody else, and a no may be. "Stop" and "never mind" are plain enough.
    const several = open?.kind === 'choose' && open.options.length > 1
    const nod = h.perhaps && !plainly(said.plain) ? nodded(said.plain) : null
    const nods = several ? nod === 'no' : nod !== null
    // Into an answer that it reads out, "stop" and "never mind" are all there is to say so shortly.
    const ends = aloud.now() === 'answers' && (would.kind === 'hush' || would.kind === 'window')
    if (h.perhaps && !ends && (nothing || aloud.now() !== 'asks' || !answers() || !(plainly(said.plain) || nods))) return
    if (h.perhaps) log.info('[voice]', 'somebody spoke into it, as the words tell')
    const { kind } = would
    if (h.perhaps && !ends && (!would.own || kind === 'ask' || kind === 'none' || ((nods || fragment(said.plain)) && !its.again))) {
      // "One" is how "the second one" ends, too, and "yes" and "first" how much else begins. So somebody did speak: it stops, and asks once more. Said again, they are the answer.
      unclear = true
      aloud.cut()
      setTimeout(() => {
        aloud.fromEar({ type: 'after' })
        goOn()
      }, SEC)
      return
    }
    // Talk between people, which was plain enough: it goes on asking where it was.
    if (h.sure >= UNDERSTOOD.sure && said.plain.split(' ').length >= UNDERSTOOD.words) unclear = false
    // What answers a question of this computer's own is no other's to do.
    const own = would.own || kind === 'window' || ((kind === 'own' || kind === 'asks') && voice.state.window?.kind === 'own') || (would.kind === 'ask' && would.room.asking !== null)
    const like = alike(h)
    const yours = isTheirs(like, h, h.own !== undefined && !!would.own)
    const stranger = !!print && v().mine && !yours
    const measures = `${h.ms} ms said at ${h.loud} dB, ${h.lag} ms ago, sure ${h.sure.toFixed(2)}, strain ${h.strain.toFixed(2)}${h.over ? ', over other talk' : ''}`
    if (kind === 'none') {
      // Counted, with nothing of what it was; one that nearly was a command says which and how nearly, or nobody could
      // tell from the log whether what is let go is a room's talk or the person not being heard.
      talk.n++
      passed()
      if (h.strain > 0 && h.text !== h.plain) {
        const nearly = voice.would(h.text)
        log.info('[voice]', `let go${nearly.kind === 'none' ? '' : `, nearly ${deed(nearly)}`}: ${measures}`)
      }
      // Half of one, "switch to the", waits for the rest; after "Hey Siri" what follows is hers. In another voice it is neither.
      if (!stranger) void voice.hear(said)
      // In place of an answer, that is the end of a yes or no: it goes from the screen as well.
      const half = voice.state.window
      if (half?.kind === 'half' && !half.of && board && board.kind !== 'line') put(null)
      // "Hold on", said to "What do you want to ask?".
      else if (half?.kind === 'own' && board?.kind === 'ask' && board.until < half.until && aloud.now() !== 'asks') put({ ...board, until: half.until, ms: half.ms })
      // Said a moment before its first word, or not noticed as somebody who speaks into it.
      if (aloud.now() === 'asks' && !answers()) {
        aloud.stop()
        answerable(true)
      }
      remember(h, rested ? `Said while ${plays ?? 'something'} ${plays ? 'plays' : 'played'}` : voice.state.theirs === undefined ? 'No command' : 'Said to another assistant')
      expect()
      return
    }
    const whose = like === null ? '' : `, like you ${like.toFixed(2)}`
    const left = (why: string, did: string) => {
      log.info('[voice]', `${kind} ${why}: ${measures}${whose}`)
      remember(h, did)
    }
    const ended = at - h.lag
    const alone = turns.alone(ended)
    if (alone === 'learning') return left('let go, another computer is learning a voice', 'For the computer that learns your voice')
    if (alone) return left('let go, another computer is asking something out loud', 'For the computer that asked')
    if (itself(h, its)) return left(`let go, its own voice (${h.own!.toFixed(2)})`, 'Its own voice')
    const chances = would.kind === 'ask' && !would.line ? chance(would.room, would.name) : 1
    const surely = chances >= LIKELY
    const begun = would.kind === 'ask' && early?.of === question(would) && early.state === voice.state ? early.answer : null
    early = null
    // Nothing yet says that it was a command, so what another voice says is nobody's to read.
    const no = kind !== 'ask' ? null : stranger ? 'Not your voice' : !surely && !begun && enough() ? 'Talk, by the look of it' : null
    if (stranger) {
      // The others are told, or one that knows no voice would do for anybody what this one does not.
      if (surely && turns.others()) {
        sayEar('stranger')
        o.flush()
      }
      if (!no) return left('let go, not your voice', 'Not your voice')
    }
    if (no) {
      talk.n++
      remember(h, no)
      return
    }
    /** Whether it is this computer that does it, when several in the room heard it. */
    const ours = async () => {
      const first = own ? [] : turns.before()
      // After an AI that took longer than that, the server is asked outright, and has a moment to say.
      const theirs = first.length ? await turns.heard(first, ended, Math.max(at + first.length * TURN_MS, Date.now() + TURN_MS - ASK_MS), kind !== 'ask') : null
      // Not a voice that one knows, or too far from it to tell; this one knows it.
      if (theirs === 'took' || (theirs === 'stranger' && !(print && yours))) {
        voice.close()
        put(null)
        silent()
        expect()
        left('left to the other computer', 'Left to the other computer')
        return false
      }
      // The one before it heard this too and let it go without a word: talk to it, or in a voice it does not know. Asked about first.
      return mine === turn && (first.length && theirs === null && kind === 'ask' && !surely ? 'ask' : true)
    }
    /** The others hear that this one does it: with what comes of it, and before what the clerk takes seconds over, or what is only a question. */
    let read: Reading = null
    let then: { model: string; ms: number } | null = null
    let away = false
    if (kind !== 'ask' && !(await ours())) return
    const others = turns.others()
    // An AI may take longer than the others wait: whose turn it is says that it is at it, at once where it surely was a request.
    const mineFirst = own || !turns.before().length
    const says = others && (kind !== 'ask' || (surely && mineFirst))
    if (says) sayEar()
    const slow = others && !says && mineFirst ? setTimeout(() => (sayEar(), o.flush()), Math.max(0, at + TURN_MS - SEC - Date.now())) : null
    const doing = voice.hear(said, {
      read: async (room, _ids, name) => {
        read = await (begun ?? reading(room, name))
        if (slow) clearTimeout(slow)
        return read && read !== 'call' ? read.steps : null
      },
      // That it was a longer request is known by now, or it answers what one of those asked back.
      more: async (q, as) => {
        // Not asked at all, which is no lack of an answer: its question is not asked again for that.
        if (await calling()) {
          read = 'call'
          return undefined
        }
        talk.read++
        const r = await o.more(q, as).catch((err) => (trouble(err), null))
        then = r && { model: r.model, ms: r.ms }
        return r && r.answer
      },
      before: async () => {
        const goes = await ours()
        if (!goes) return !(away = true)
        if (!says && turns.others()) {
          sayEar()
          send(WITH_MS)
        }
        return goes
      },
    }).then((r) => {
      const by = `${would.kind === 'ask' && chances < 1 ? `, likely ${chances.toFixed(2)}${would.likely - chances > 0.005 ? `, ${would.likely.toFixed(2)} as it leans` : ''}` : ''}${read && read !== 'call' ? `, read by ${read.model} in ${read.ms} ms` : ''}${then ? `, then in ${then.ms} ms${read && read !== 'call' && read.model === then.model ? '' : ` by ${then.model}`}` : ''}`
      if (kind === 'ask' && r.kind === 'none') {
        // Talk after all, as most of what is read is.
        talk.n++
        if (away) return
        if (read === 'call') remember(h, 'Said in a call')
        else {
          if (read && !surely) passed()
          const none = !read && !then
          const what = none ? 'the AI did not answer' : read?.steps.length ? 'let go' : 'nothing for Mayorly'
          log.info('[voice]', `${what}: ${measures}${whose}${by}`)
          remember(h, none ? 'The AI did not answer' : read?.steps.length ? 'Let go' : 'Not for Mayorly')
        }
        expect()
        return
      }
      log.info('[voice]', `${r.kind === 'none' ? 'let go, something else was said meanwhile' : deed(r)}: ${measures}${whose}${by}`)
      const now = remember(h, r.kind === 'none' ? 'Let go' : r.kind === 'hush' ? 'Quiet for now' : 'says' in r && r.says ? r.says : (r.kind === 'own' || r.kind === 'window') && outside ? outside.says : 'Done')
      if (outside) outside.now = now
      outside = null
      // What surely was theirs teaches it the room, and how they sound from across it.
      if (print && h.who && (r.kind === 'act' || r.kind === 'choose')) {
        const next = learned(print, h.who)
        printNew ||= next !== print
        print = next
        if (printNew && Date.now() - printSaved > 10 * MIN) keepPrint()
      }
    })
    if (says) send(WITH_MS)
    // An AI takes a second, or more over a name: what is said meanwhile is heard, and puts an end to it. So does a message to somebody.
    const sends = kind === 'act' && !!would.ops?.list.some((x) => x.op === 'feedback')
    if (kind !== 'clerk' && kind !== 'ask' && !sends) await doing
    else {
      deciding++
      void doing.catch(trouble).then(() => {
        deciding--
        unsettled.delete(nr)
        goOn()
      })
      return 'reads'
    }
  }
  const trouble = (err: unknown) => log.warn('[voice]', err instanceof Error ? err.message : String(err))
  function keepPrint() {
    if (!printNew) return
    printNew = false
    printSaved = Date.now()
    o.print.save(print)
  }

  // ---- learning a voice ----

  function lesson() {
    const task = findTasks(engine.state, '', 1)[0]
    const name = task ? asSaid(task.kind === 'entry' ? task.entry.title : task.item.title).split(' ').slice(0, 4).join(' ') : 'the dishes'
    const near = [`Switch to ${name}`, 'Pause the timer', 'What am I on', 'Take the second one', 'Go back to the last task', 'Skip the rest'].map((text) => ({ text, far: false }))
    return [...near, { text: `Switch to ${name}`, far: true }, { text: 'Pause the timer', far: true }]
  }
  function learn(h: Heard) {
    const t = teaching!
    const { text } = t.phrases[t.at]
    const alike = h.who && t.sayings.length > 1 ? likeness(voiceprint(t.sayings), h.who) : 1
    // The words only show that it is the person reading, not a TV; the third time anything they say will do.
    const fits = Math.min(soundsApart(h.text, text), soundsApart(h.plain, text)) <= 0.4
    if (!h.who || h.ms < 350 || alike < STRANGE || (!fits && t.tries < 2)) {
      t.tries++
      t.heard = h.plain || h.text
      return tell()
    }
    t.sayings.push(h.who)
    next()
  }
  function next() {
    const t = teaching!
    t.heard = null
    t.tries = 0
    if (++t.at < t.phrases.length) return tell()
    teach(false)
  }
  function teach(on: boolean) {
    if (on ? phase !== 'on' || teaching : !teaching) return
    // What was said before it is none of its phrases.
    turn++
    if (on) {
      teaching = { at: 0, tries: 0, phrases: lesson(), sayings: [], heard: null, loud: 0 }
      taught = null
    } else learnedNow()
    voice.drop()
    put(null)
    silent()
    ears.post({ type: 'teach', on })
    expect()
    tell()
  }
  /** The lesson is over, to its end or broken off. What was said is kept when it is enough to know a voice by, but not over a voice it knows already unless all of it was said. */
  function learnedNow() {
    if (!teaching) return
    const { at, phrases, sayings: all } = teaching
    teaching = null
    const whole = at >= phrases.length
    const sayings = all.length < ENOUGH ? [] : all.filter((x, i) => likeness(voiceprint(all.filter((_, j) => j !== i)), x) >= STRANGE)
    if (sayings.length >= ENOUGH && (whole || !print)) {
      print = voiceprint(sayings)
      printNew = true
      keepPrint()
      log.info('[voice]', `knows a voice from ${words(sayings.length, 'saying')}`)
      taught = 'Voice knows you now'
    } else taught = whole ? 'Too little to know your voice by: once more, a bit louder' : print ? 'The lesson was broken off: voice knows you as before' : 'The lesson was broken off before voice knew you'
    o.say(taught)
  }

  // ---- when it listens ----

  function resting(): string | null {
    if (engine.away) return 'the screen is locked'
    if (v().offOnBattery && o.battery()) return 'this computer runs on its battery'
    if (!v().gaming && engine.state.settings.gaming) return 'gaming mode'
    // What is said in a call is nobody else's to read either, and nothing is said out loud into one: that is asked just before.
    const asks = (reads() && !v().anyInCalls) || speaks()
    if (!o.linux) o.calls.want(v().playing !== 'listen' ? 'closely' : v().offInCalls || (asks && 'asked'))
    if (!asks) tellsCalls = null
    else if (tellsCalls === null && phase === 'on' && !starting) {
      starting = true
      void inCall(CALLS_START_MS).finally(() => (starting = false))
    }
    if (v().offInCalls && o.calls.calls()?.length) return 'you are in a call'
    return null
  }
  const want = (): MicWant => ({ mic: v().mic, ownSound: v().ownSound ?? o.ownSoundFree })

  /** Whatever was going on is over: a question, a lesson, an answer being said out loud. */
  function hush() {
    turn++
    if (opening) clearTimeout(opening)
    opening = null
    if (teaching) ears.post({ type: 'teach', on: false })
    learnedNow()
    keepPrint()
    if (dozes) voice.sleep((dozes = false))
    voice.drop()
    put(null)
    aloud.stop()
    saidAnswer()
    mic = null
  }
  function halt(p: VoicePhase, because: string | null = null) {
    if (running) {
      hush()
      ears.stop()
      o.speaker.ready(false)
      running = false
      opened = told = ''
    }
    if (p !== 'fetching') {
      fetching?.abort(new Error('not wanted any more'))
      fetching = null
    }
    if (p === 'off' || p === 'refused' || p === 'unable') o.calls.want(false)
    if (p !== 'failed') ear.rests()
    set(p, because)
  }

  function fail(because: string, waits: number) {
    retryAt = Date.now() + waits
    halt('failed', because)
  }

  function fromEar(m: FromEar | { type: 'gone'; why: string }) {
    if (m.type === 'ready') {
      log.info('[voice]', `its models are in after ${m.ms} ms`)
      join()
    } else if (m.type === 'broken') {
      log.warn('[voice]', `its models did not load: ${m.why.replace(/\s+/g, ' ').slice(0, 300)}`)
      fail('its models did not load', 30 * MIN)
      ear.over('its models did not load')
      void o.models.check().then((wrong) => {
        if (!wrong || phase !== 'failed') return
        log.warn('[voice]', `${words(wrong, 'model')} damaged on the disk, fetched again`)
        retryAt = 0
        look()
      }, trouble)
    }
    else if (m.type === 'gone') {
      const now = Date.now()
      falls = [...falls.filter((t) => now - t < 10 * MIN), now]
      fail(`it stopped (${m.why})`, falls.length > 3 ? 30 * MIN : 2 * SEC)
      ear[falls.length > 3 ? 'over' : 'falls'](`it stopped (${m.why})`)
    } else if (m.type === 'trouble') log.warn('[voice]', `something heard was lost: ${m.why}`)
    else if (m.type === 'level') {
      if (!teaching) return
      teaching.loud = m.loud
      tell()
    } else if (m.type === 'soon') begin(m)
    else if (m.type === 'heard') {
      if (teaching) return learn(m)
      wordless = false
      const [mine, at, nr] = [turn, Date.now(), ++nth]
      queued++
      unsettled.add(nr)
      line = line.then(() => take(m, mine, at, nr)).catch(trouble).then((is) => {
        queued--
        if (is !== 'reads') unsettled.delete(nr)
        goOn()
      })
    } else if (m.type === 'returned') {
      const db = (x: number) => `${Math.round(x)} dB`
      const how = m.clean ? ', taken out by the browser' : m.late === null ? ', not found in the microphone' : `, ${Math.round(m.late)} ms late${m.slips ? `, which changed ${words(m.slips, 'time')}` : ''}${m.fits === null ? '' : `, as in the room it knew by ${m.fits.toFixed(3)}`}${m.least === null ? '' : `, with ${db(m.least)} of it left at best`}`
      log.info('[voice]', `its own voice came back at ${db(m.back)} in a room of ${db(m.room)}${how}; ${words(m.doubts, 'doubt')}, ${m.most} at the most${m.near ? ', somebody spoke' : ''}`)
    } else if (m.type === 'room') {
      if (mic) o.rooms.save(mic, out, m)
    } else {
      if (m.type === 'over') unclear = wordless = true
      aloud.fromEar(m)
      if (m.type !== 'after') return
      // A cough, or an answer that was lost: from the log alone nobody could tell that somebody had spoken at all.
      if (wordless) log.info('[voice]', 'no words in what was said into it')
      wordless = false
      goOn()
    }
  }

  function giveUpAfter(ms: number, because: string, waits: number) {
    if (opening) clearTimeout(opening)
    opening = setTimeout(() => fail(because, waits), ms)
  }
  /** The microphone, opened and joined to the process that listens. */
  function join() {
    opened = JSON.stringify(want())
    // A question of the system's that is up holds every sound on a Mac, Mayorly's own too: given up rather than waited for.
    giveUpAfter(OPEN_MS, 'the microphone did not open', MIN)
    ears.open(want(), fromMic)
  }
  function fromMic(m: FromMic) {
    if (!running) return
    if (m.type === 'mics') {
      mics = m.mics
      return tell()
    }
    if (m.type === 'says' || m.type === 'said') return aloud.fromPage(m)
    if (m.type === 'behind') return log.info('[voice]', `everything came ${m.late} ms late by now${m.lost >= 30 ? `, and ${m.lost} ms of it were lost` : ''}: caught up with the microphone`)
    // Headphones, or other speakers: its voice comes back in another way, which may be known as well.
    const room = () => ears.post({ type: 'room', known: o.rooms.load(mic!, out) })
    if (m.type === 'out') {
      out = m.out
      if (mic) room()
      return
    }
    if (opening) clearTimeout(opening)
    opening = null
    if (m.type === 'open') {
      mic = m.mic
      out = m.out
      misses = 0
      room()
      if (phase !== 'on') log.info('[voice]', `listening on ${words(mics.length || 1, 'microphone')} here, the ${want().mic ? 'one picked' : "system's own"}`)
      set('on')
      expect()
      // The one before went in the middle of a question: it goes on asking.
      aloud.fromEar({ type: 'after' })
      goOn()
      if (greets) o.say(`Voice listens: say ${v().phrase ? `${v().phrase}, then ` : ''}${reads() ? 'what you want, in your own words' : v().phrase ? 'switch' : 'switch, or switch to a task'}`)
      greets = false
      return
    }
    mic = null
    // Unplugged: its page opens the next one by itself, and says so.
    if (m.type === 'lost') {
      giveUpAfter(OPEN_MS, 'the microphone did not open', MIN)
      return tell()
    }
    // Its page stays, and opens the next one plugged in at once; nothing is loaded again for it.
    const because = m.name === 'NotFoundError' ? 'there is no microphone' : m.name === 'NotAllowedError' ? 'the system does not let it use the microphone' : m.name === 'NotReadableError' ? 'the microphone did not open: another program may hold it' : `the microphone did not open (${m.name}: ${m.why})`
    hush()
    retryAt = Date.now() + (misses++ < 5 ? 30 * SEC : 5 * MIN)
    set('failed', because)
  }

  function getModels() {
    if (fetching) return
    const mine = (fetching = new AbortController())
    part = 0
    set('fetching')
    let shown = 0
    o.models.fetch((p) => {
      part = p
      if (p - shown < 0.01 && p < 1) return
      shown = p
      tell()
    }, mine.signal).then(
      () => {
        if (fetching !== mine) return
        fetching = null
        drops = 0
        log.info('[voice]', 'its models are here')
        look()
      },
      (err: unknown) => {
        if (fetching !== mine) return
        fetching = null
        const because = err instanceof Error ? err.message : String(err)
        // Damaged twice, it is another file than this Mayorly was made for: 163 MB every five minutes would not change it.
        // Else the line only dropped for a moment, most likely: what came before that is kept.
        fail(`its models did not come down (${because})`, /damaged/.test(because) && damaged++ ? DAY : [15 * SEC, MIN][drops++] ?? 5 * MIN)
      },
    )
  }

  /** Whether it said things out loud when that was last looked at. */
  let talked = false
  /** Mayorly goes down: whatever still has it look, the pause of the desk among it, does not start it again. */
  let over = false
  function look() {
    if (over) return
    const s = v()
    if (!s.on) return halt('off')
    const unable = o.unable()
    if (unable) return halt('unable', unable)
    const access = o.access.now()
    if (access !== 'granted') return asking ? undefined : access === 'refused' ? halt('refused', 'the system does not let it use the microphone') : halt('unasked')
    // One that listens has them loaded, whatever became of the files.
    if (!running && !o.models.have()) return Date.now() < retryAt ? undefined : getModels()
    const rest = resting()
    if (rest) return halt('resting', rest)
    // Another microphone was picked, or taking out the computer's own sound turned on or off.
    const other = !!opened && opened !== JSON.stringify(want())
    if (running) {
      o.speaker.ready(speaks())
      // Told to be quiet in the middle of it, by its key or in Settings. An AI's answer it reads whenever it is asked to, but not on after that.
      const saying = aloud.now()
      const quieted = talked && !v().talk
      talked = v().talk
      if (saying && (saysAnswer ? quieted : !(v().talk && (saying === 'asks' || v().speak)))) {
        if (saying === 'asks') {
          aloud.stop()
          answerable(true)
        } else silent()
      }
      if (other || (phase === 'failed' && !opening && Date.now() >= retryAt)) join()
      expect()
      // A key was added, or the last one stopped working.
      tell()
    } else if (phase === 'resting' || Date.now() >= retryAt) {
      // After a rest at once, whatever failed before it: a new failure says its own why.
      running = true
      ear.runs()
      set('starting')
      giveUpAfter(LOAD_MS, 'its models did not load in two minutes', 5 * MIN)
      ears.start(fromEar)
      o.speaker.ready(speaks())
    }
  }

  function keepAwake() {
    const here = Math.min(o.idle(), Date.now() - commandAt)
    o.awake(phase === 'on' && v().awake && !o.battery() && here < AWAKE_MS)
  }

  /** Somebody turned it on, here: only then is the system's question asked, so that it never comes out of nothing. */
  async function ask() {
    if (asking || o.unable() || o.access.now() !== 'unasked') return look()
    asking = true
    set('unasked')
    const yes = await o.access.ask().catch(() => false)
    asking = false
    log.info('[voice]', `the microphone: ${yes ? 'allowed' : 'refused'}`)
    look()
  }

  let on = false
  let runs: Id | null = null
  let voiceWas = ''
  let soon: NodeJS.Timeout | null = null
  const offs: (() => void)[] = []

  return {
    start() {
      print = o.print.load()
      on = v().on
      voice.sleep((slept = on && o.asleep.load()))
      turns.look()
      runs = engine.state.desk.device?.id ?? null
      offs.push(
        engine.onAction((action) => {
          const now = JSON.stringify([v(), engine.state.settings.gaming, engine.away])
          if (now === voiceWas) return
          voiceWas = now
          const was = on
          on = v().on
          if (on && !was) {
            retryAt = damaged = drops = 0
            falls = []
            greets = true
            voice.sleep(false)
            // Turned on: that is no waking up.
            if (slept) o.asleep.save((slept = false))
            // The setting is this computer's own, so only somebody here turns it on, but a save put back may.
            if (!action.type.startsWith('sync/')) return void ask()
          }
          look()
        }),
        // The names it knows follow the lists, a moment behind: a sync changes them many times in a row.
        engine.on(() => {
          turns.look()
          // Taken over from one that listens: it is told at once, or a command said this second is done by both.
          const at = engine.state.desk.device?.id ?? null
          if (at !== runs && at === engine.deviceId && runs && engine.state.ears?.[runs]?.on) o.flush()
          runs = at
          if (phase === 'on') soon ??= setTimeout(() => (soon = null, expect()), SEC)
        }),
      )
      timer = setInterval(() => {
        look()
        keepAwake()
        if (Date.now() - talk.since < 60 * MIN) return
        if (talk.n) log.info('[voice]', `${talk.n} other things said in an hour${talk.read ? `, ${talk.read} read by the AI` : ''}`)
        talk = { n: 0, read: 0, since: Date.now() }
      }, LOOK_MS)
      look()
    },
    stop() {
      over = true
      if (timer) clearInterval(timer)
      if (soon) clearTimeout(soon)
      clearTimeout(sends)
      clearTimeout(unanswered)
      timer = soon = null
      for (const off of offs.splice(0)) off()
      halt('off')
      o.awake(false)
      o.calls.stop()
    },
    look,
    room,
    status,
    light,
    watch(want) {
      watching = want
      recent = []
      if (!want) {
        taught = null
        teach(false)
      }
      // Allowed in System Settings meanwhile, or taken back.
      look()
      if (want && phase === 'on' && tellsCalls !== null) void inCall()
      tell()
    },
    retry() {
      retryAt = damaged = drops = 0
      falls = []
      if (phase === 'refused') o.access.open()
      else void ask()
    },
    teach,
    skip() {
      if (teaching) next()
    },
    forget(what) {
      if (what === 'voice') {
        print = null
        printNew = false
        taught = null
        o.print.save(null)
      } else if (!v().on) o.models.drop()
      tell()
    },
    read(pieces) {
      if (saysAnswer) silent()
      if (!pieces) return null
      const not = !pieces.length ? 'Nothing in it to read out loud' : phase !== 'on' ? 'Voice does not listen, and nothing is read out loud then' : teaching ? 'Not while it learns your voice' : !o.speaker.voice() ? 'No voice is ready to read it with' : null
      if (not) return not
      // A question that was being asked waits for its answer in its own time.
      if (silent() === 'asks') answerable(true)
      voice.speaks(true, false, false)
      saysAnswer = true
      aloud.say(pieces, false)
      o.answers.said(true)
      return null
    },
    asked(on) {
      if (phase !== 'on' || teaching) return
      const t = on ? v().triggers.find((x) => x.does === 'ask' && x.words) : null
      if (on && !t) return
      if (voice.asked(t?.id ?? null)) {
        // What was on the board gives way, and its window is where the question is up.
        put(null)
        silent()
      }
      expect()
    },
    talks() {
      if (!v().on) return o.say('Voice is off: turn it on in Settings')
      const talk = !v().talk
      engine.dispatch({ type: 'settings/update', patch: { voice: { ...v(), talk } } })
      o.say(talk ? 'Narration on: voice asks out loud' : 'Narration off: voice asks without a sound')
    },
    toggle() {
      // Its key is somebody here who wants it, so the system may be asked.
      if (phase === 'unasked') return void ask()
      if (phase !== 'on') return o.say(phase === 'off' ? 'Voice is off: turn it on in Settings' : (deaf() ?? 'Voice is getting ready'))
      voice.sleep(!voice.state.asleep)
      put(null)
      silent()
      o.say(voice.state.asleep ? 'Voice is asleep' : 'Voice listens')
      expect()
      tell()
    },
  }
}
