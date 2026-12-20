import { powerMonitor } from 'electron'
import { deskEntry, type Action } from '@core/index'
import { machineZone, replanAction } from '../../shared/windows'
import type { Engine } from '../engine'

// The planner's trigger, in one place. After anything that can change the plan (entries,
// events, outside calendars, calendar settings, a merge from the server), once a minute,
// and on waking, main expands the work hours in the calendar's zone and asks the reducer
// to replan. The reducer returns the same state when nothing moved, so a quiet tick costs
// nothing downstream. Coalesced so a burst of edits plans once.

const SETTLE_MS = 250
const EVERY_MS = 60_000
const TRIGGERS = ['entry/', 'calendar/', 'schedule/apply', 'settings/update', 'sync/', 'ledger/delete', 'desk/']

export function installReplanner(engine: Engine) {
  let timer: NodeJS.Timeout | null = null
  const replan = () => {
    timer = null
    const cal = engine.state.settings.calendar
    if (!cal.tz) {
      // First run on this machine: the hours are written in its zone from now on.
      engine.dispatch({ type: 'settings/update', patch: { calendar: { ...cal, tz: machineZone() } } })
      return
    }
    const now = Date.now()
    engine.dispatch(replanAction(engine.state, now))
  }
  const soon = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(replan, SETTLE_MS)
  }
  // A tick that moves the desk onto another entry (a superset's next slot, a rest's end) plans
  // again too, so the calendar shows the entry the desk went on to from that moment.
  let onDesk = deskEntry(engine.state)
  engine.onAction((action: Action) => {
    const was = onDesk
    onDesk = deskEntry(engine.state)
    if (action.type === 'schedule/replan') return
    if (action.type === 'desk/tick') {
      if (onDesk !== was) soon()
      return
    }
    if (TRIGGERS.some((t) => action.type.startsWith(t))) soon()
  })
  setInterval(replan, EVERY_MS)
  powerMonitor.on('resume', soon)
  soon()
  return { replan }
}
