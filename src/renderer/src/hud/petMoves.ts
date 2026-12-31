import { WAYS } from '../../../shared/pet'

// What the tomato does with the founder's drawings of it (pure): which one shows, and which frame of
// it is on. The states, the moments and the times follow the pets of OpenAI's Codex (their format,
// never their art): an action plays three times and then all but stops, since a pet is up all day.
// What is not drawn gives way to the nearest thing that is. The art desk in mayorly-assets has a
// tomato to try them on that goes by the same rules (desk/alive.js there): keep the two alike.

/** Every drawing of the pet, `pet.tomato.<this>` in mayorly-assets, in the order the bench shows them. */
export const PET_STATES = [
  'idle', 'work', 'work.loop', 'ready', 'hold', 'hold.loop', 'rest', 'rest.loop', 'far', 'couch', 'couch.loop', 'gaming', 'gaming.loop',
  'look', 'held', 'run.right', 'run.left', 'run.up', 'run.down', 'run.up_right', 'run.up_left', 'run.down_right', 'run.down_left',
  'wave', 'cheer', 'think', 'oops',
] as const
export type PetState = (typeof PET_STATES)[number]

/** The desk as the pet's sign colours it (Pet.tsx). */
export type PetTone = 'idle' | 'live' | 'hold' | 'rest' | 'ready' | 'couch'
/** Something it does once and is done with: hello, or the next block is yours to start; a task done; something that did not work. */
export type PetMoment = 'wave' | 'cheer' | 'oops'

/** What a strip does after three rounds: goes on, goes on six times slower, stands on its first frame, or is over. */
export type After = 'loop' | 'slow' | 'still' | 'end'
export interface PetPlay {
  state: PetState
  after: After
  /** Only this frame of it, and nothing turns: the way it looks. */
  frame?: number
}

const TONE: Record<PetTone, PetPlay[]> = {
  idle: [{ state: 'idle', after: 'loop' }],
  live: [{ state: 'work.loop', after: 'slow' }, { state: 'work', after: 'loop' }],
  // A block that waits for you, or a desk on hold: nothing goes on, so nothing keeps moving.
  ready: [{ state: 'ready', after: 'still' }, { state: 'hold.loop', after: 'still' }, { state: 'hold', after: 'still' }],
  hold: [{ state: 'hold.loop', after: 'still' }, { state: 'hold', after: 'still' }],
  rest: [{ state: 'rest.loop', after: 'slow' }, { state: 'rest', after: 'still' }],
  couch: [{ state: 'couch.loop', after: 'slow' }, { state: 'couch', after: 'still' }],
}

export interface PetNow {
  gaming: boolean
  tone: PetTone
  /** Being carried; `run` is which way it goes just now (a place in WAYS), `side` the last sideways one. */
  held: boolean
  run?: number | null
  side?: 'left' | 'right'
  moment?: PetMoment | null
  /** An AI reads what was said to it. */
  thinking?: boolean
  /** The 20 seconds of an eye break that only tells: it looks far away with you. */
  far?: boolean
  /** Where the pointer is, near it (a place in WAYS). */
  look?: number | null
}

/**
 * What it could show now, the most particular first: looking away with you in an eye break, gaming mode, then carried,
 * then a moment, then thinking, then the pointer near it, then what the desk is doing, which such a break is a rest from. The hover hop is none of these: it
 * moves whichever drawing is showing.
 */
export function petPlays(p: PetNow): PetPlay[] {
  const out: PetPlay[] = []
  if (p.far && !p.held) out.push({ state: 'far', after: 'loop' })
  if (p.gaming) out.push({ state: 'gaming.loop', after: 'still' }, { state: 'gaming', after: 'still' })
  if (p.held) {
    if (p.run != null) out.push({ state: `run.${WAYS[p.run]}`, after: 'loop' }, { state: `run.${p.side ?? 'right'}`, after: 'loop' })
    out.push({ state: 'held', after: 'loop' })
    // Carried with none of that drawn, it holds still in what it was doing.
    return [...out, ...TONE[p.tone].map((x): PetPlay => ({ ...x, frame: 0 }))]
  }
  if (p.moment) out.push({ state: p.moment, after: 'end' })
  if (p.thinking) out.push({ state: 'think', after: 'loop' })
  if (p.look != null) out.push({ state: 'look', after: 'still', frame: p.look })
  return [...out, ...TONE[p.far ? 'rest' : p.tone]]
}

/** The first of these that is drawn, or null for the plain tomato. */
export const drawnPlay = (plays: PetPlay[], drawn: (s: PetState) => boolean): PetPlay | null => plays.find((x) => drawn(x.state)) ?? null

const ROUNDS = 3
const SLOW = 6

/** Which frame is on `t` ms into it and for how long yet: `left` null once it stays for good, `frame` null once it is over. */
export function frameAt(ms: number[], after: After, t: number): { frame: number | null; left: number | null } {
  const round = ms.reduce((a, b) => a + b, 0)
  const first = ROUNDS * round
  if (ms.length < 2 && after !== 'end') return { frame: 0, left: null }
  if (t >= first && after === 'end') return { frame: null, left: null }
  if (t >= first && after === 'still') return { frame: 0, left: null }
  const pace = t >= first && after === 'slow' ? SLOW : 1
  let at = ((pace === 1 ? t : (t - first) / SLOW) % round + round) % round
  for (let f = 0; f < ms.length; f++) {
    if (at < ms[f]!) return { frame: f, left: (ms[f]! - at) * pace }
    at -= ms[f]!
  }
  return { frame: ms.length - 1, left: pace }
}
