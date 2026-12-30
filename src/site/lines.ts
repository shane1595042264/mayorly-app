import { partsOf } from '../core/lineparts'
import type { Ledger } from '../core/model'
import { readLine } from '../core/when'

export const ledgers: Ledger[] = ([
  { name: 'Work', code: 'WRK', glyph: 'briefcase', theme: 'blue', criterion: 'Meetings, reports, invoices, mail to answer.' },
  { name: 'Home', code: 'HOM', glyph: 'house', theme: 'rose', criterion: 'Repairs, cleaning, groceries, anything about the house.' },
  { name: 'Study', code: 'STU', glyph: 'graduation-cap', theme: 'teal', criterion: 'Courses, reading, essays, practice.' },
] as const).map((l): Ledger => ({ ...l, id: l.code, createdAt: 0, handWritten: true }))

export const lines = [
  'book the dentist by friday ~15',
  'send the hours every friday at 5pm',
  'remind me at 3 to call the garage',
  'renew the passport p1 #phone',
  'work: write up the notes from the meeting ~30',
  'chore: water the ferns every saturday',
]

export function reading(line: string, now: number, zone: string) {
  const parts = partsOf(line, ledgers, now, zone)
  const filed = readLine(line, ledgers, now, zone)
  const code = ledgers.find((l) => l.id === filed.ledgerId)?.code ?? 'TRAY'
  return { line, title: filed.title || line.trim(), code, parts }
}

export type Reading = ReturnType<typeof reading>
