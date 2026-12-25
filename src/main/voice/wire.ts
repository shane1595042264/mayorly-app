// What the shell and the voice process say to each other (index.ts and ear.ts). The sound itself never comes this way:
// it goes from the microphone's page to the voice process over a port of their own, and stays there.
import type { Learned, Returned } from './floor'

/** The sound as the microphone's page sends it (mic-tap.js): some windows of it, or a whole second in which nothing was louder than the room. */
export interface Sound {
  sound: Float32Array
  quiet: boolean
  /** For so many windows nothing has been louder than the room: two seconds at the most. For the page itself. */
  still?: number
  /** How much louder the detector is to be given it, so that a voice across a quiet room is loud enough for it. */
  lift: number
  /** While Mayorly says something, and until the room has let go of it: what was played meanwhile, sample by sample; and whether Chromium has taken it out of the sound. */
  own?: Float32Array
  clean?: boolean
  /** Which of the things it says that is. */
  of?: number
}
/** What the voice process says back on the same port: somebody may be speaking into what is being said, or after all nobody is, and it is to be said softer meanwhile; or somebody is, and it is to stop at once. */
export type ToPage = { softer: boolean } | { hush: true }

export type ToEar =
  | { type: 'start'; root: string; models: string }
  /** A port the sound comes in on goes with this. */
  | { type: 'sound' }
  /** What is likely to be said next (shared/voice.ts, expected), whether a question is open, and one that is answered in any words; the wake phrase, if there is one, and whether it was said just now. */
  | { type: 'expect'; phrases: string[]; choosing: boolean; open?: boolean; phrase: string; called: boolean; /** The words that tell its tasks, while what is no command by the book may count too; and whether anything said now may. */ names: string[] | null; waits: boolean; /** It sleeps, or rests while something plays: only "wake up" counts. */ asleep?: boolean }
  /** People are talking, or a film is on, until then as far as is known: what is no command by the book has to look more like one. */
  | { type: 'crowd'; until: number }
  /** Teaching it a voice: every utterance comes with its voice print, and the level is told. */
  | { type: 'teach'; on: boolean }
  /** Mayorly is about to say something out loud: it is told when nobody is speaking (`turn`). */
  | { type: 'turn' }
  /** How the speakers in use give its voice back to this microphone, as far as that is known from before. */
  | { type: 'room'; known: Learned | null }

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
  /** Said into something Mayorly was saying, or right after it: how alike its voice is to the one Mayorly speaks with. */
  own?: number
  /** Said into it and over before that could be told from what was left of its own voice: only a plain short answer counts then. */
  perhaps?: boolean
}

/** The same while the pause after the words still goes on: what may take an AI is begun on, and thrown away if more is said. */
export type Soon = Pick<Heard, 'text' | 'plain' | 'sure' | 'strain' | 'who' | 'ms'> & { type: 'soon' }

export type FromEar =
  | { type: 'ready'; ms: number } | { type: 'broken'; why: string } | Heard | Soon | { type: 'level'; loud: number } | { type: 'trouble'; why: string }
  /** Nobody is speaking, or somebody does not stop: Mayorly may begin. */
  | { type: 'turn' }
  /** Somebody spoke into what Mayorly was saying, after so many ms of it; and it is quiet again, with nothing left that they said. */
  | { type: 'over'; ms: number }
  | { type: 'after' }
  /** What it said is over: how that came back in the microphone (floor.ts), for the log. */
  | ({ type: 'returned' } & Returned)
  /** And what is known of the room by now, to be kept. */
  | ({ type: 'room' } & Learned)

/** What the microphone's page tells the shell. */
export type FromMic =
  /** `out`: what this computer plays through, by the system's name for it; empty where it has none. */
  | { type: 'open'; mic: string; out: string } | { type: 'out'; out: string } | { type: 'mics'; mics: string[] } | { type: 'failed'; name: string; why: string } | { type: 'lost' }
  /** Everything came so many ms late by now, and so many had been lost since it began: it has caught up with the microphone. */
  | { type: 'behind'; late: number; lost: number }
  /** Of something said out loud: its next piece has begun; and it is over, or was cut off. */
  | { type: 'says'; id: number; i: number }
  | { type: 'said'; id: number; cut: boolean }
/** What it is asked to open: the microphone by name, empty for the system's own, and whether to take out what the computer plays. */
export interface MicWant { mic: string; ownSound: boolean }

/**
 * What the page is given to say out loud (MAYOR-88): that something is coming, its pieces one after another as they are
 * made, and to stop. It is played there, beside the microphone, so that it is known what to take out of what is heard.
 */
export type ToMic =
  | { type: 'talk'; id: number }
  /** `gap`: so long after the one before, in ms. */
  | { type: 'piece'; id: number; i: number; rate: number; sound: Int16Array; gap: number }
  /** Those were all of them. */
  | { type: 'last'; id: number }
  | { type: 'hush'; id: number }

export const MIC_TALK = 'mayorly:mic-talk'
export const MIC_PORT = 'mayorly:mic-port'
export const MIC_SAYS = 'mayorly:mic-says'
