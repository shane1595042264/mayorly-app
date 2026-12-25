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
export function wallClock(t: number, tz: string): { y: number; m: number; d: number; weekday: number; minutes: number } {
  const f = clockOf(zoneOf(tz))
  const parts = Object.fromEntries(f.formatToParts(t).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]))
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), weekday, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}
