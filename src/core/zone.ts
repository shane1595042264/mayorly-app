// The wall clock of a moment in a named zone, with Intl: given both, it says the same wherever it is
// worked out. A missing or unknown zone falls back to this machine's.

// Building a formatter is slow and a calendar's render asks for hundreds of wall clocks, so each
// zone is resolved once and its clock built once. The machine's own zone (none named, or one this
// machine does not know) is keyed by its offsets in winter and summer, so a machine that moves to
// another zone resolves it afresh.
const zones = new Map<string, string>()
const clocks = new Map<string, Intl.DateTimeFormat>()
const JAN = Date.UTC(2026, 0, 15)
const JUL = Date.UTC(2026, 6, 15)

function zoneOf(tz: string): string {
  const key = `${tz}|${new Date(JAN).getTimezoneOffset()}|${new Date(JUL).getTimezoneOffset()}`
  let zone = zones.get(key)
  if (zone === undefined) {
    try {
      zone = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined }).resolvedOptions().timeZone
    } catch {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    }
    zones.set(key, zone)
  }
  return zone
}

function clockOf(zone: string): Intl.DateTimeFormat {
  let f = clocks.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    clocks.set(zone, f)
  }
  return f
}

/** Year, month, day, weekday and minutes since midnight of an epoch, in a zone. */
/** The last minute of a day: what a due with no time is written as. */
export const DAY_LAST = 24 * 60 - 1

export function wallClock(t: number, tz: string): { y: number; m: number; d: number; weekday: number; minutes: number } {
  const f = clockOf(zoneOf(tz))
  const parts = Object.fromEntries(f.formatToParts(t).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]))
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), weekday, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

const DAY = 86_400_000
/** Wall time to epoch: use the earlier occurrence of a repeated time, and move gaps forward. */
export function zonedEpoch(tz: string, y: number, m: number, d: number, minutes: number): number {
  const want = Date.UTC(y, m - 1, d) + minutes * 60_000
  const wallEpoch = (t: number) => {
    const w = wallClock(t, tz)
    return Date.UTC(w.y, w.m - 1, w.d) + w.minutes * 60_000
  }
  // Offsets on both sides of a transition give both candidates. A missing midnight must
  // resolve to the first instant of the new day, not the previous evening.
  const offsets = new Set([-DAY, 0, DAY].map((delta) => wallEpoch(want + delta) - (want + delta)))
  const candidates = [...offsets].map((offset) => want - offset).sort((a, b) => a - b)
  return candidates.find((t) => wallEpoch(t) === want)
    ?? candidates.find((t) => wallEpoch(t) > want)
    ?? candidates[candidates.length - 1]
}

/** Midnight of the day `t` falls in, in the zone. */
export function startOfDayIn(t: number, tz: string): number {
  const w = wallClock(t, tz)
  return zonedEpoch(tz, w.y, w.m, w.d, 0)
}
