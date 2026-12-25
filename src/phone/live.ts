import { Capacitor, registerPlugin } from '@capacitor/core'
import type { MayorlyState } from '@core/index'
import { forced } from './force'
import { glanceOf, type Glance } from './glance'
import { lastEyes } from './notify'
import { native } from './platform'

// The desk on the lock screen and in the Dynamic Island: a Live Activity (LiveActivity.swift,
// drawn by the DeskWidget extension). It is shown while a block runs or is paused on this phone,
// updated only when what it says changes (the clock counts down on its own), and ended when the
// desk stands down or moves to another device.

interface LiveActivityPlugin {
  show(o: Glance): Promise<{ shown: boolean }>
  end(): Promise<void>
}
const LiveActivity = registerPlugin<LiveActivityPlugin>('LiveActivity')

let lastKey = ''

export async function showDesk(s: MayorlyState, device: string): Promise<void> {
  if (!native || !Capacitor.isPluginAvailable('LiveActivity')) return
  const now = Date.now()
  const g = glanceOf(s, now, device, lastEyes(now), forced(now))
  // With Siri's last command: her native part put up what is shown then (siri.ts), also where the desk is what it was.
  const key = `${g?.key ?? 'off'} ${s.pushes?.siri ?? ''}`
  if (key === lastKey) return
  lastKey = key
  if (!g) {
    await LiveActivity.end().catch(() => {})
    return
  }
  try {
    await LiveActivity.show(g.show)
  } catch (err) {
    lastKey = ''
    console.warn('[live]', err instanceof Error ? err.message : String(err))
  }
}
