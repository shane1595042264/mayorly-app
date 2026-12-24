// How the speakers and the room give Mayorly's own voice back (echo.ts, near.ts), kept by microphone and speakers over a
// restart: or the first question after every update could hardly be spoken into. Numbers only, and no sound can be made of them.
import { readFileSync, writeFileSync } from 'node:fs'
import { ROOM } from './echo'
import { EDGES } from './near'
import type { Learned } from './floor'

/** So many of them, those of the longest ago given up first. */
const MOST = 8
interface Kept { at: number; room: string; same: number[]; all: number[]; windows: number }

export function rooms(file: string, trouble: (err: unknown) => void) {
  let all: Record<string, Kept> | null = null
  const read = (): Record<string, Kept> => {
    try {
      return (all ??= JSON.parse(readFileSync(file, 'utf8')) as Record<string, Kept>)
    } catch {
      return (all = {})
    }
  }
  const both = (mic: string, out: string) => (out ? `${mic} > ${out}` : mic)
  const numbers = (x: unknown): x is number[] => Array.isArray(x) && x.length === EDGES.length - 1 && x.every(Number.isFinite)
  return {
    load(mic: string, out: string): Learned | null {
      // By the microphone alone, as it was kept at first: whether it fits is seen before it is gone by (echo.ts).
      const k = read()[both(mic, out)] ?? read()[mic]
      if (!k || typeof k.room !== 'string' || !numbers(k.same) || !numbers(k.all) || !Number.isFinite(k.windows)) return null
      const bytes = Uint8Array.from(Buffer.from(k.room, 'base64'))
      if (bytes.length !== ROOM * 4) return null
      const room = new Float32Array(bytes.buffer)
      return room.every(Number.isFinite) ? { room, left: { same: Float64Array.from(k.same), all: Float64Array.from(k.all), windows: k.windows } } : null
    },
    save(mic: string, out: string, { room, left }: Learned): void {
      const tidy = (x: Float64Array) => [...x].map((v) => Math.round(v * 100) / 100)
      const next = { ...read(), [both(mic, out)]: { at: Date.now(), room: Buffer.from(room.buffer, room.byteOffset, room.byteLength).toString('base64'), same: tidy(left.same), all: tidy(left.all), windows: left.windows } }
      all = Object.fromEntries(Object.entries(next).sort(([, a], [, b]) => b.at - a.at).slice(0, MOST))
      try {
        writeFileSync(file, JSON.stringify(all), { mode: 0o600 })
      } catch (err) {
        trouble(err)
      }
    },
  }
}
