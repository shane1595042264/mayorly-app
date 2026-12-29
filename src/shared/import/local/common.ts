import { dateOf, shownIn } from '../dates'
import type { Here, Kind, Read, When } from '../rows'

export type Item = Record<string, unknown>
export type Tables = Record<string, Item[]>
export const obj = (x: unknown): Item => x && typeof x === 'object' && !Array.isArray(x) ? x as Item : {}
export const items = (xs: unknown): Item[] => Array.isArray(xs) ? xs.map(obj) : []
export const str = (x: unknown) => typeof x === 'string' || typeof x === 'number' || typeof x === 'bigint' ? String(x).trim() : ''
export const yes = (x: unknown) => x === true || /^(1|true|yes|completed)$/i.test(str(x))
/** One row per local or server id, for joins between tables. */
export const by = (xs: Item[] = [], field = 'id') => new Map(xs.filter((x) => str(x[field])).map((x) => [str(x[field]), x]))
/** Look up all children of a task without scanning the whole table again. */
export function collect(xs: Item[] = [], field: string) {
  const map = new Map<string, Item[]>()
  for (const x of xs) {
    const key = str(x[field])
    if (!key) continue
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(x)
  }
  return (id: unknown) => map.get(str(id)) ?? []
}
/** A field stored as JSON on disk can arrive already decoded from the server. */
export function parsed(x: unknown): unknown {
  if (typeof x !== 'string') return x
  try { return JSON.parse(x) } catch { return x }
}
export const empty = (kind: Kind, problem?: string): Read => ({ kind, rows: [], unread: [], left: [], ...(problem && { problem }) })
export const unknownLayout = 'This version stores tasks differently. Try a file or paste your list.'

/** Stored times may be calendar text, Unix seconds or milliseconds, or .NET ticks. */
export function moment(x: unknown, here: Here): When | null {
  const text = str(x)
  if (!text || /^0+$/.test(text)) return null
  if (/^\d{1,10}\.\d+$/.test(text)) return shownIn(Math.round(Number(text) * 1000), 'UTC')
  if (!/^\d{10,19}$/.test(text)) return dateOf(text, here)
  const ms = text.length >= 17 ? Number(text) / 10000 - 62135596800000 : Number(text) * (text.length === 10 ? 1000 : 1)
  return Math.abs(ms) < 253402300800000 ? shownIn(Math.round(ms), 'UTC') : null
}

export function unescapeXml(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, k: string) => {
    const n = parseInt(k.slice(k[1] === 'x' ? 2 : 1), k[1] === 'x' ? 16 : 10)
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[k] ?? (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
  })
}
