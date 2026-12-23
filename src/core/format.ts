const pad = (n: number) => String(n).padStart(2, '0')

/** 1499000 -> "24:59", 3720000 -> "1:02:00". Rounds up so a countdown never shows 00:00 early. */
/** Tomatoes to the tenth, never rounded up: "2", "2.7", "0.1". */
export function tomatoLabel(n: number): string {
  const tenths = Math.max(0, Math.floor(n * 10 + 1e-6))
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1)
}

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
