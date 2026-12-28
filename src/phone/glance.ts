import { askedChore, blockView, objectives, type MayorlyState } from '../core/index'
import { deskTitle, REST_COLOR } from '../shared/impact'
import { eyeCourse, eyeRunNow, forceCourse, type EyeCourse } from '../shared/eyes'
import { pulseColor } from '../shared/pulse'
import { endings } from './endings'

// The desk at a glance: what the timer calls its block, and what the lock screen and the Dynamic Island show of it
// (live.ts puts it there). Pure: the server works it out too, for what Siri was asked with the phone locked.

/** The kind of block, as the timer says it: Focus, round 2; Rest; Couch, paused. */
export function phaseOf(s: MayorlyState): string {
  const d = s.desk
  const b = d.block
  if (!b || d.status === 'idle') return 'Ready'
  const obj = objectives(s)
  let kind: string
  if (b.kind === 'rest') kind = b.label || 'Rest'
  else if (b.kind === 'leisure') kind = 'Couch'
  else if (d.plan?.mode === 'blitz') kind = `Flow, round ${Math.max(1, b.round)}`
  else if (obj) kind = `${obj.name || 'Superset'}, round ${obj.round}${obj.rounds ? ` of ${obj.rounds}` : ''}`
  else kind = `Focus, round ${Math.max(1, b.round)}`
  // Held from another device the desk only looks paused here; the line under the clock says where it runs.
  if (d.status === 'paused' && d.heldAt === null) return `${kind}, paused`
  if (d.status === 'ready') return `${kind}, waiting to start`
  return kind
}

/** What the Live Activity shows (DeskAttributes.swift), in ms. */
export interface Glance {
  title: string
  kind: string
  start: number
  end?: number
  paused: boolean
  left: number
  color: string
  next: string
  /** How rested the eyes are (MAYOR-84), for their stat beside the tomato, while the eye break is on here. */
  eye?: EyeCourse
}

/** The desk on the lock screen: while a block runs or is paused on this phone, else null. `key`: the same, and what is shown still stands. `last`: the eye break before. `force`: a break of force mode's clock, while that has them (force.ts). */
export function glanceOf(s: MayorlyState, now: number, device: string, last: number | null = null, force: number | null = null): { key: string; show: Glance } | null {
  const d = s.desk
  const here = !d.device || d.device.id === device
  const v = blockView(s, now)
  if (!here || d.heldAt !== null || v === null || d.status === 'idle') return null
  const paused = d.status !== 'running'
  const kind = phaseOf(s)
  const chore = askedChore(s)
  const title = v.block.kind === 'rest' ? (chore?.chore && !chore.done ? chore.chore.title : v.block.label || 'Rest') : deskTitle(s) ?? 'The desk'
  const color = v.block.kind === 'rest' ? REST_COLOR : pulseColor(s)
  const dur = v.block.durationMs
  // The block's own start, so the bar and a clock counting up stand where the timer does.
  const start = Math.round(now - v.elapsedMs)
  const end = dur === null ? undefined : start + dur
  const next = paused ? '' : endings(s, now, device, 1)[0]?.body ?? ''
  const eye = !s.settings.eyes.on ? null : force !== null ? forceCourse(force, now) : eyeCourse(eyeRunNow(s), last, now)
  return {
    // The block's clock moves only when its run starts or stops, so that is what is compared; the eye's by its last break, since those before it are drawn already.
    key: JSON.stringify([title, kind, color, next, paused, dur, d.runStartedAt, d.bankMs, eye && [eye.still, eye.fills, eye.drains.at(-1)]]),
    show: { title, kind, start, end, paused, left: dur === null ? v.elapsedMs : Math.max(0, dur - v.elapsedMs), color, next, ...(eye ? { eye } : {}) },
  }
}
