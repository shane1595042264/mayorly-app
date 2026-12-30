import { plan } from '../core/schedule'

// These are two ordinary work days. Use elapsed hours from midnight so no time zone can change the example.
const hour = 3_600_000
const tasks = [
  { title: 'Draft the report', code: 'WRK', hours: 2, due: 11 },
  { title: 'Send the invoices', code: 'WRK', hours: 1, due: 12 },
  { title: 'Fix the kitchen tap', code: 'HOM', hours: 1, due: 15 },
  { title: 'Read chapter seven', code: 'STU', hours: 1, due: 16 },
  { title: 'Sort the photos', code: 'HOM', hours: 1, due: 17 },
  { title: 'Outline the essay', code: 'STU', hours: 1, due: 36 },
]

export const timeOf = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? 'AM' : 'PM'}`

export function day(extra: boolean) {
  const busy = [{ start: 12, end: 13, title: 'Lunch meeting', code: '' }]
  if (extra) busy.push({ start: 13, end: 14, title: 'New meeting', code: '' })
  const { placements } = plan({
    now: 9 * hour, horizonEnd: 41 * hour, previous: [], minChunkMin: 5, gridMin: 5, breakMin: 0, spill: true,
    windows: [9, 33].map((h) => ({ start: h * hour, end: (h + 8) * hour })),
    busy: busy.map(({ start, end }) => ({ start: start * hour, end: end * hour })),
    tasks: tasks.map(({ title, hours, code, due }, order) => ({
      id: title, group: code, needMin: hours * 60, due: due * hour, order, notBefore: null,
      rush: false, splittable: false, minChunkMin: null, maxChunkMin: null,
    })),
  })
  return busy.concat(placements.map(({ taskId, start, end }) => ({
    title: taskId, start: start / hour, end: end / hour, code: tasks.find((t) => t.title === taskId)!.code,
  }))).sort((a, b) => a.start - b.start)
}
