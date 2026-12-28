import type { Action, MayorlyState } from '@core/index'
import type { Bridge } from '../../../shared/bridge'
import { pretendDates } from '../../../shared/datesdemo'
import { datesReader, soonFor, type DatesView } from '../../../shared/datesread'

/** The calendars and reminders of a Mac in the browser build's ?demo (deck/OwnCalendars.tsx): made up, read by the same rules. ?demo&dates=denied or =authorized for the other two. */
export function demoDates(engine: { state: () => MayorlyState; dispatch: (a: Action) => void; newId: () => string; on: (fn: (s: MayorlyState) => void) => void }): NonNullable<Bridge['dates']> {
  const how = new URLSearchParams(location.search).get('dates')
  const reader = pretendDates(how === 'denied' || how === 'authorized' ? how : 'notDetermined', engine.state().settings.calendar.tz)
  const subs = new Set<(v: DatesView) => void>()
  const dates = datesReader({
    reader, name: "Dana's Mac", newId: engine.newId, there: () => true,
    engine: { get state() { return engine.state() }, deviceId: 'web', dispatch: engine.dispatch },
    load: async () => null, save: async () => {}, show: (v) => subs.forEach((f) => f(v)), log: () => {},
  })
  let feeds = engine.state().calendar.feeds
  engine.on((s) => {
    const ms = soonFor(feeds, s.calendar.feeds)
    feeds = s.calendar.feeds
    if (ms !== null) dates.soon('the outside calendars changed', ms)
  })
  return {
    get: () => dates.status(), onView: (fn) => (subs.add(fn), () => void subs.delete(fn)),
    ask: () => dates.ask('Allow in Settings'), tick: dates.tick, turn: dates.turn, openSettings: async () => {}, reminders: reader.reminders,
  }
}
