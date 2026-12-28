import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { onDeskId, type HudEvent, type MayorlyState } from '@core/index'
import { setSoundEnabled, sfx } from '../renderer/src/lib/sfx'

// How the phone answers: a sound, a tap in the hand, and a word to the screens. What the person
// did is read off the desk before and after (a start is a desk that began running, or moved to
// another task while running), and what the desk did on its own arrives as the reducer's events.
// The screens listen: a start takes them to the timer and the clock lands with a pop.

export type Feel = 'start' | 'pause' | 'resume' | 'stop' | 'skip' | 'clear' | 'tomato' | 'harvest' | 'block' | 'capture' | 'restore'

const listeners = new Set<(f: Feel) => void>()
export function onFeel(fn: (f: Feel) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const tell = (f: Feel) => listeners.forEach((fn) => fn(f))
/** Say a feel without the sound: a pick of what is already on the desk still takes you to it. */
export const announce = (f: Feel) => tell(f)

// In a browser Capacitor's Haptics falls back to navigator.vibrate, which is how the review tour
// counts them; on the phone they are the Taptic Engine.
const impact = (style: ImpactStyle) => void Haptics.impact({ style }).catch(() => {})
const notify = (type: NotificationType) => void Haptics.notification({ type }).catch(() => {})
/** A soft sound for a pick that changes nothing: the task already on the desk. */
export const softConfirm = () => sfx.open()
/** An eye break is over: heard and felt, since the person is looking away. */
export const eyesBack = (sound: boolean) => {
  if (sound) sfx.eyes()
  notify(NotificationType.Success)
}
/** A light tap for anything pressed: a tab, a toggle, a row. */
export const tap = () => impact(ImpactStyle.Light)
/** A row held long enough comes up into the hand, and passes another with a clack. */
export const lift = () => impact(ImpactStyle.Medium)
export const clack = () => {
  sfx.swap()
  impact(ImpactStyle.Light)
}
let refusedAt = -Infinity
/** Something asked for that cannot be done as it stands: the sound of no and a warning in the hand. */
export const refuse = () => {
  refusedAt = performance.now()
  sfx.nope()
  notify(NotificationType.Warning)
}
/** Whether a refusal came since a moment (a tap's): that tap's answer was the refusal, never a cheer. */
export const refusedSince = (t: number) => refusedAt >= t
let waitedAt = -Infinity
/** A button still waits for its second tap: this one came too soon after the first to be it. */
export const waiting = () => {
  waitedAt = performance.now()
}
/** Whether a tap since a moment was one a button still waiting for its second tap let pass. */
export const waitedSince = (t: number) => waitedAt >= t

let lastStart = 0
const STARTS = new Set(['desk/select', 'desk/deploy', 'desk/switch', 'desk/resume', 'entry/capture', 'superset/run', 'recipe/run'])

/** A person is acting: the events this step makes are theirs, already answered by afterAct. */
export function beginAct() {
  lastStart = Date.now()
}

/** After something the person did here: what changed on the desk, felt and heard. */
export function afterAct(before: MayorlyState, after: MayorlyState, kind?: string) {
  setSoundEnabled(after.settings.sound)
  // A stand down with a session parked brings it back paused: a stop, and a word that it is back.
  if (kind === 'desk/standDown' && after.desk.status !== 'idle') {
    sfx.swap()
    impact(ImpactStyle.Heavy)
    tell('restore')
    return
  }
  if (kind?.startsWith('chore/')) {
    // One done has its own cue, as something the desk did (below); the rest are light.
    if (kind === 'chore/remove' || kind === 'chore/later') sfx.close()
    else if (kind === 'chore/another') sfx.swap()
    else if (kind !== 'chore/done') sfx.tick()
    if (kind !== 'chore/done') impact(kind === 'chore/remove' ? ImpactStyle.Medium : ImpactStyle.Light)
    return
  }
  if (kind === 'entry/delete' || kind === 'leisure/delete' || kind === 'ledger/delete') {
    sfx.close()
    impact(ImpactStyle.Medium)
    return
  }
  if (kind === 'desk/skip' || kind === 'desk/skipRest') {
    sfx.swap()
    impact(ImpactStyle.Light)
    tell('skip')
    return
  }
  const b = before.desk
  const a = after.desk
  const wasRunning = b.status === 'running'
  const running = a.status === 'running'
  const moved = onDeskId(before) !== onDeskId(after) || b.plan?.mode !== a.plan?.mode
  // Only acts that pick what the desk is on count as a start; a delete or a move that changes the
  // task under a running block is not one, and does not pull the person to the timer.
  const picks = !kind || STARTS.has(kind)
  const otherTask = !!onDeskId(before) && !!onDeskId(after) && onDeskId(before) !== onDeskId(after)
  if (picks && ((running && !wasRunning && (b.status === 'idle' || !b.block)) || (running && moved))) {
    lastStart = Date.now()
    // From one task to another, the swap thud; a start from nothing, the start's rise.
    if (otherTask) sfx.switch()
    else sfx.block()
    impact(ImpactStyle.Medium)
    tell('start')
  } else if (running && !wasRunning) {
    lastStart = Date.now()
    sfx.open()
    impact(ImpactStyle.Light)
    tell('resume')
  } else if (wasRunning && a.status === 'paused') {
    sfx.close()
    impact(ImpactStyle.Light)
    tell('pause')
  } else if (b.status !== 'idle' && a.status === 'idle') {
    sfx.swap()
    impact(ImpactStyle.Heavy)
    tell('stop')
  } else if (picks && moved) {
    // A switch or a pick that leaves the clock where it was (a paused desk) is still felt.
    if (otherTask) sfx.switch()
    else sfx.swap()
    impact(ImpactStyle.Light)
  }
}

/** What the desk did: a tomato ripened, an entry was cleared and paid, a block turned over. */
export function afterEvents(events: HudEvent[]) {
  for (const e of events) {
    if (e.type === 'harvest') {
      sfx.cashIn()
      notify(NotificationType.Success)
      tell('harvest')
    } else if (e.type === 'cleared') {
      sfx.clear()
      notify(NotificationType.Success)
      tell('clear')
    } else if (e.type === 'chore') {
      sfx.clear()
      notify(NotificationType.Success)
    } else if (e.type === 'tomato') {
      sfx.tomato()
      impact(ImpactStyle.Light)
      tell('tomato')
    } else if (e.type === 'block' && Date.now() - lastStart > 600) {
      // A block that turned over on its own (focus to rest and back), not one the person just started.
      sfx.block()
      notify(NotificationType.Warning)
      tell('block')
    }
  }
}

export function captured() {
  sfx.tick()
  impact(ImpactStyle.Light)
  tell('capture')
}
