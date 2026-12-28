import type { Entry, MayorlyState, Segment, Sitting, TokenTx } from './model'
import { emptyState } from './seed'

// A made-up account of some years, the same every time, for what has to stay quick when there is a lot of it.

/** Numbers that look random and are the same every time (mulberry32). */
export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MIN = 60_000

/** As long as a real id, which is most of what an interval is on disk. */
export const longId = (kind: string, n: number) => `${kind}${n.toString(16).padStart(7, '0')}-1111-4222-8333-444455556666`

/** So many entries, the last `open` of them still to do, and so many intervals over them, the couch and rests, in sittings of a dozen; the desk idle at `now`. */
export function years(entries = 5000, intervals = 50_000, open = 300): { s: MayorlyState; now: number } {
  const r = seeded(7)
  const pick = (n: number) => Math.floor(r() * n)
  const s = emptyState()
  let t = new Date('2024-01-02T08:00:00').getTime()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers = Array.from({ length: 8 }, (_, i) => ({ id: longId('b', i), name: `Ledger ${i}`, code: `L${i}X`, criterion: 'Things to do.', glyph: 'book', handWritten: true, createdAt: t }))
  s.leisure = Array.from({ length: 12 }, (_, i) => ({ id: longId('c', i), title: `Show ${i}`, createdAt: t, archivedAt: i < 8 ? null : t, cues: [] }))
  const list = Array.from({ length: entries }, (_, i): Entry => ({ id: longId('e', i), title: `Water the ferns ${i}`, ledgerId: s.ledgers[i % 8].id, estimateMin: 25 + (i % 4) * 25, order: i, createdAt: t, doneAt: null, tomatoes: 0 }))
  const [segments, sittings, tokens]: [Segment[], Sitting[], TokenTx[]] = [[], [], []]
  let cleared = 0
  while (segments.length < intervals) {
    const sittingId = longId('5', sittings.length)
    const [began, had] = [t, segments.length]
    for (let k = 4 + pick(9); k > 0 && segments.length < intervals; k--) {
      const kind = r() < 0.65 ? 'focus' : r() < 0.7 ? 'rest' : 'leisure'
      const on = list[Math.min(entries - 1, cleared + pick(open))]
      const end = t + (kind === 'rest' ? 5 : 5 + pick(25)) * MIN
      segments.push({ id: longId('a', segments.length), sittingId, kind, ledgerId: kind === 'focus' ? on.ledgerId : null, entryId: kind === 'focus' ? on.id : null, ...(kind === 'leisure' ? { leisureId: s.leisure[pick(8)].id } : {}), start: t, end })
      t = end
      for (const due = Math.floor((segments.length / intervals) * (entries - open)); cleared < due;) {
        const e = list[cleared++]
        Object.assign(e, { doneAt: t, harvestedAt: t, history: [{ id: longId('d', cleared), at: t, kind: 'cleared', snapshot: { title: e.title, ledgerId: e.ledgerId, subtasks: [] } }] })
        tokens.push({ id: `${e.id}:harvest:0`, at: t, amount: 3, reason: 'harvest', tomatoes: 3, sittingId, entryId: e.id })
      }
    }
    const focusMs = segments.slice(had).reduce((n, x) => (x.kind === 'focus' ? n + x.end! - x.start : n), 0)
    sittings.push({ id: sittingId, startedAt: began, endedAt: t, tomatoMs: 25 * MIN, focusMs, tomatoes: Math.floor(focusMs / (25 * MIN)), ledgerTomatoes: {}, tokens: 0 })
    t += (20 + pick(120)) * MIN
  }
  return { s: { ...s, entries: list, segments, sittings, tokens }, now: t }
}
