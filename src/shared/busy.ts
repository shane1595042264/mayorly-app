/**
 * Whether you are in a call or behind something full screen, so that an eye break (eyes.ts) never lands
 * on it. Pure: a small reader in the shell says what it sees once a second (main/busy.swift on a Mac,
 * main/busy-watch.ps1 on Windows), as a line of JSON, and this makes a reason of it. The reader opens no
 * microphone, takes no picture and reads no window's name.
 */
export interface BusyReading {
  /** The apps listening to a microphone (or, on Windows, using a camera) now, by bundle id or program; null where the system does not say whose. */
  mic: string[] | null
  /** Some microphone is on; what older systems say. */
  on: boolean
  /** The app in front covers a whole screen, its menu bar or taskbar too. */
  full: boolean
  /** That app keeps the screen awake, as a film and a game do and an editor does not, or a display shows the same as another (a projector, a TV), as for slides; null where the system does not say. */
  awake: boolean | null
  /**
   * The apps something of which can be heard now, but Mayorly itself, and where it comes out: `room`, `ears` for
   * headphones, or `blue:` and the name of something on Bluetooth, which does not say what it is. Null where the system
   * does not say, or nobody asked.
   */
  plays: { app: string; to: string }[] | null
}

/** A line from the reader; null for anything else, and for a reading that failed (`err`): it says nothing of a call. */
export function busyLine(line: string): BusyReading | null {
  try {
    const x = JSON.parse(line) as (Partial<BusyReading> & { err?: unknown }) | null
    if (!x || typeof x !== 'object' || typeof x.full !== 'boolean' || x.err !== undefined) return null
    return {
      mic: Array.isArray(x.mic) ? x.mic.filter((m): m is string => typeof m === 'string') : null,
      on: x.on === true,
      full: x.full,
      awake: typeof x.awake === 'boolean' ? x.awake : null,
      plays: Array.isArray(x.plays) ? x.plays.filter((p) => typeof p?.app === 'string' && typeof p.to === 'string').map(({ app, to }) => ({ app, to })) : null,
    }
  } catch {
    return null
  }
}

/**
 * Apps that listen without a call: Mayorly's own voice, the system waiting for its name, dictation and
 * talking to an AI. One that listens all day would hold every break off for good, and a screen that goes
 * black while you dictate to an AI interrupts nobody.
 */
const NOT_A_CALL = ['app.mayorly', 'mayorly', 'com.github.electron', 'electron', 'com.apple.corespeech', 'com.apple.speech', 'com.apple.siri', 'com.apple.assistant', 'com.apple.voicebankingd', 'com.anthropic.', 'claude', 'com.openai.', 'openai.', 'chatgpt', 'com.google.gemini', 'com.superduper.', 'superwhisper', 'com.electron.wispr', 'wispr']

/** The apps that listen as in a call; none where the system does not say whose microphone it is. */
export const callers = (r: BusyReading): string[] => (r.mic ?? []).filter((id) => !NOT_A_CALL.some((x) => id.toLowerCase().startsWith(x)))

/** Of what is on Bluetooth only the name tells a speaker from headphones, which are what most of it is. */
const SPEAKER = /speaker|sound ?(?:bar|link|core motion|boks)|boom|homepod|sonos|echo\b|nest|google home|megablast|wonderboom|\b(?:flip|charge|xtreme|clip|pulse|go) ?\d|partybox|stereo|\btv\b|receiver|\bcar\b|marshall (?:acton|stanmore|woburn|emberton|willen|kilburn)/i
/** Whose sound fills the room, where a microphone hears it: what goes into headphones does not. Null where nobody can tell. */
export function heardInRoom(r: BusyReading): string[] | null {
  if (!r.plays) return null
  return [...new Set(r.plays.filter(({ to }) => to === 'room' || (to.startsWith('blue:') && SPEAKER.test(to))).map(({ app }) => app))]
}

/**
 * Why a break waits, in a few words for Settings, with the app that listens so a wrong one can be found; null when
 * nothing is in the way. `ours`: Mayorly's own voice has the microphone.
 */
export function busyWhy(r: BusyReading, ours = false): string | null {
  // Before macOS 14.2 only the device says that it is on, and one that plays and records is on while it plays.
  if (r.mic === null && r.on && !ours) return 'a microphone, or a headset that has one, is in use'
  const calls = callers(r)
  if (calls.length > 0) return `a call (${calls.join(', ')} is listening)`
  if (r.full && r.awake !== false) return 'a full screen app'
  return null
}
