const pad = (n: number) => String(n).padStart(2, '0')

/**
 * How a time of day, and a day in digits, are said on this device: 5 PM or 17:00, 12/26 or 26/12. Core asks no system.
 * Whoever starts it (a shell, a page) says so once, and again when the setting changes (shared/clock.ts), and one that
 * says nothing, as the server, says them as Mayorly always has. It is for what a person reads, and for reading a day
 * they typed in digits. What is written down in a task's words, told to an AI or sent elsewhere never goes by it.
 */
export interface Ways {
  /** 17:00 for 5 PM. */
  h24: boolean
  /** The day before the month where a date is digits. */
  dayFirst: boolean
  /** The weekday a week begins on, 0 for Sunday; null where nobody has said. */
  firstDay: number | null
}
let ways: Ways = { h24: false, dayFirst: false, firstDay: null }
export const sayLike = (w: Partial<Ways>): void => void (ways = { ...ways, ...w })
export const saidLike = (): Readonly<Ways> => ways

/** A time of day in minutes since midnight: "5 PM", "5:30 PM", or 17:00, 17:30. `full`: 5:00 PM, where a column of them stands. */
export function dayTime(minutes: number, full = false, h24 = ways.h24): string {
  const [h, m] = [Math.floor(minutes / 60) % 24, Math.floor(minutes) % 60]
  return h24 ? `${pad(h)}:${pad(m)}` : `${h % 12 || 12}${full || m ? `:${pad(m)}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

/** The same for a time that Intl writes, in the person's own language. */
export const hourCycle = (): 'h23' | 'h12' => (ways.h24 ? 'h23' : 'h12')

/** Tomatoes to the tenth, never rounded up: "2", "2.7", "0.1". */
export function tomatoLabel(n: number): string {
  const tenths = Math.max(0, Math.floor(n * 10 + 1e-6))
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1)
}

/** 1499000 -> "24:59", 3720000 -> "1:02:00". Rounds up so a countdown never shows 00:00 early. */
export function clock(ms: number, roundUp = true): string {
  const total = Math.max(0, roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

/** 5400000 -> "1h 30m", 300000 -> "5m", 20000 -> "0m". */
export function span(ms: number): string {
  const min = Math.floor(ms / 60_000)
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

/** Text cut to a length, and never through the middle of an emoji: the server's database refuses a document with half of one. */
export const cut = <T extends string | undefined>(text: T, max: number): T => text?.slice(0, max).replace(/[\ud800-\udbff]$/, '') as T

/** A title as a log line names it: "Call the bank about the car lo…". */
export const brief = (title: string, max = 40): string => (title.length > max ? `${cut(title, max - 1)}…` : title)
