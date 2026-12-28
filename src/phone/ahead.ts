import type { Alarm } from './alarms'

// What will ring, by who worked it out: the desk's (notify.ts) and the reminders (rings.ts). An iPhone is given it as
// notifications of its own; in a browser the page rings it itself (web.ts), which hears here what there is.

export type Who = 'desk' | 'rings'
const last: Record<Who, Alarm[]> = { desk: [], rings: [] }
let hears: (who: Who, alarms: Alarm[]) => void = () => {}

export function setAhead(who: Who, alarms: Alarm[]): void {
  last[who] = alarms
  hears(who, alarms)
}

/** Told what there is by now, and each time it is something else. */
export function onAhead(fn: typeof hears): void {
  hears = fn
  fn('desk', last.desk)
  fn('rings', last.rings)
}
