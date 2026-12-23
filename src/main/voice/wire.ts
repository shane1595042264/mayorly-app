// What the shell and the voice process say to each other (index.ts and ear.ts). The sound itself never comes this way:
// it goes from the microphone's page to the voice process over a port of their own, and stays there.

/** The sound as the microphone's page sends it (mic-tap.js): some windows of it, or a whole second in which nothing was louder than the room. */
export interface Sound {
  sound: Float32Array
  quiet: boolean
  /** How much louder the detector is to be given it, so that a voice across a quiet room is loud enough for it. */
  lift: number
}

export type ToEar =
  | { type: 'start'; root: string; models: string }
  /** A port the sound comes in on goes with this. */
  | { type: 'sound' }
  /** What is likely to be said next (shared/voice.ts, expected), whether a question is open, the wake phrase, if there is one, and whether it was said just now. */
  | { type: 'expect'; phrases: string[]; choosing: boolean; phrase: string; called: boolean; /** The words that tell its tasks, while what is no command by the book may count too; and whether anything said now may. */ names: string[] | null; waits: boolean }
  /** People are talking, or a film is on, until then as far as is known: what is no command by the book has to look more like one. */
  | { type: 'crowd'; until: number }
  /** Teaching it a voice: every utterance comes with its voice print, and the level is told. */
  | { type: 'teach'; on: boolean }
  /** Mayorly is saying an answer out loud: nothing is heard meanwhile, its own words least of all. */
  | { type: 'deaf'; on: boolean }

/** Something said, as words and measures. The sound it came from is dropped with it. */
export interface Heard {
  type: 'heard'
  /** The words leaning toward what was expected, and with no lean; the same for what has not the shape of a command. */
  text: string
  plain: string
  /** How sure the recognizer is of the words, 0 to 1. */
  sure: number
  /** How far the lean bent what was heard: 0, not at all. */
  strain: number
  /** How loud it came in, in dB under full: about -30 close by, -50 from across a kitchen. */
  loud: number
  /** How long it took to say, and the quiet before it, in ms. */
  ms: number
  quiet: number
  /** Whose voice, as numbers to compare (speaker.ts); null for what has not the shape of a command. */
  who: number[] | null
  /** From the end of the last word to this message, in ms. */
  lag: number
  /** It stood over somebody else's talk by its loudness, with no pause around it (listener.ts). */
  over?: boolean
}

/** The same while the pause after the words still goes on: what may take an AI is begun on, and thrown away if more is said. */
export type Soon = Pick<Heard, 'text' | 'plain' | 'sure' | 'strain' | 'who' | 'ms'> & { type: 'soon' }

export type FromEar = { type: 'ready'; ms: number } | { type: 'broken'; why: string } | Heard | Soon | { type: 'level'; loud: number } | { type: 'trouble'; why: string }

/** What the microphone's page tells the shell. */
export type FromMic = { type: 'open'; mic: string } | { type: 'mics'; mics: string[] } | { type: 'failed'; name: string; why: string } | { type: 'lost' }
/** What it is asked to open: the microphone by name, empty for the system's own, and whether to take out what the computer plays. */
export interface MicWant { mic: string; ownSound: boolean }

export const MIC_PORT = 'mayorly:mic-port'
export const MIC_SAYS = 'mayorly:mic-says'
