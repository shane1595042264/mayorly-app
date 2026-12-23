import { Capacitor, registerPlugin } from '@capacitor/core'
import { askedChore, blockView, type MayorlyState } from '@core/index'
import { deskTitle, REST_COLOR } from '../shared/impact'
import { pulseColor } from '../shared/pulse'
import { endings } from './endings'
import { native } from './platform'
import { phaseOf } from './ui/Timer'

// The desk on the lock screen and in the Dynamic Island: a Live Activity (LiveActivity.swift,
// drawn by the DeskWidget extension). It is shown while a block runs or is paused on this phone,
// updated only when what it says changes (the clock counts down on its own), and ended when the
// desk stands down or moves to another device.

interface LiveActivityPlugin {
  show(o: { title: string; kind: string; start: number; end?: number; paused: boolean; left: number; color: string; next: string }): Promise<{ shown: boolean }>
  end(): Promise<void>
}
const LiveActivity = registerPlugin<LiveActivityPlugin>('LiveActivity')

let lastKey = ''

export async function showDesk(s: MayorlyState, device: string): Promise<void> {
  if (!native || !Capacitor.isPluginAvailable('LiveActivity')) return
  const d = s.desk
  const here = !d.device || d.device.id === device
  const now = Date.now()
  const v = blockView(s, now)
  const on = here && d.heldAt === null && v !== null && d.status !== 'idle'
  if (!on || !v) {
    if (lastKey === 'off') return
    lastKey = 'off'
    await LiveActivity.end().catch(() => {})
    return
  }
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
  // The block's clock moves only when its run starts or stops, so that is what is compared.
  const key = JSON.stringify([title, kind, color, next, paused, dur, d.runStartedAt, d.bankMs])
  if (key === lastKey) return
  lastKey = key
  try {
    await LiveActivity.show({ title, kind, start, end, paused, left: dur === null ? v.elapsedMs : Math.max(0, dur - v.elapsedMs), color, next })
  } catch (err) {
    lastKey = ''
    console.warn('[live]', err instanceof Error ? err.message : String(err))
  }
}
