import type { MayorlyState } from '../core/index'
import type { VoiceBoard } from './bridge'
import { taskColor } from './pulse'
import { asSaid, WINDOW_MS, type Choice, type VoiceReply } from './voice'

// What the answer to something said looks like (MAYOR-82): choices, a question and a line big enough to read from
// across the room, what was done in a few words beside the pet, and the same out loud for who wants it. Pure.

/** An answer in a line stays this long, and longer the more there is to read. */
const LINE_MS = 3_500

export function boardOf(s: MayorlyState, now: number, kind: VoiceBoard['kind'], says: string, options: Choice[] = [], ms = WINDOW_MS): VoiceBoard {
  return { kind, says, options: options.map((c) => ({ title: c.title, where: c.where, color: taskColor(s, c.id) })), until: now + ms, ms }
}

/**
 * What one reply shows. `small`: only the pet says it, since a game is on the screen or the computer that runs the
 * desk has shown it already; choices come up big all the same, or nobody could choose.
 */
export function showing(r: VoiceReply, s: MayorlyState, now: number, small: boolean): { board: VoiceBoard | null; caption: string | null; aloud: string } | null {
  if (r.kind === 'none' || r.kind === 'clerk' || r.kind === 'ask') return null
  // Of one alone: Did you mean 1:1 with Mike?
  if (r.kind === 'choose' && r.options.length === 1) return { board: boardOf(s, now, 'confirm', r.says), caption: null, aloud: r.says.replace(r.options[0].title, () => asSaid(r.options[0].title)) }
  if (r.kind === 'choose') return { board: boardOf(s, now, 'choose', r.says, r.options), caption: null, aloud: `${r.says} ${r.options.map((c, i) => `${i + 1}, ${asSaid(c.title)}.`).join(' ')}` }
  const says = r.says ?? ''
  if (r.kind === 'confirm') return { board: boardOf(s, now, 'confirm', says), caption: null, aloud: says }
  // What was done hits the screen by itself (impact.ts).
  if (r.kind === 'act' || small) return { board: null, caption: says || null, aloud: says }
  return { board: boardOf(s, now, 'line', says, [], LINE_MS + 40 * says.length), caption: null, aloud: says }
}
