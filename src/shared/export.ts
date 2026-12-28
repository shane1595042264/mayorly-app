import { segmentMs } from '../core/accounting'
import { bySection, entryTomatoes, levelText, oftenSaid, wallClock, type Entry, type Epoch, type Id, type MayorlyState } from '../core/index'
import { csvOf } from './import/csv'
import { realZone } from './import/dates'
import { machineZone } from './windows'

// Moving out (pure): the tasks as a table and as a list anybody can read, and the time log, so that what was put into
// Mayorly can be opened without it. The whole of it, settings and all, is the JSON beside these (`exportState`). Times are
// the account's own (`settings.calendar.tz`), and what is written here is read back by `shared/import`, which its test holds.

const two = (n: number) => String(n).padStart(2, '0')
const zoneFor = (s: MayorlyState) => realZone(s.settings.calendar.tz) ?? machineZone()

/** A moment as every spreadsheet reads it: 2026-12-28 14:05. */
function stamp(t: Epoch, tz: string): string {
  const w = wallClock(t, tz)
  return `${w.y}-${two(w.m)}-${two(w.d)} ${two(Math.floor(w.minutes / 60))}:${two(w.minutes % 60)}`
}
/** One that only means its day, due by the last minute of it or beginning with the first, is said as the day. */
function dayOr(t: Epoch | null | undefined, tz: string, edge: '23:59' | '00:00'): string {
  if (t === null || t === undefined) return ''
  const [day, time] = stamp(t, tz).split(' ')
  return time === edge ? day : `${day} ${time}`
}

/** A checklist one step a line. A step that stands under another one is kept with a dash before it, and stands further in here. */
const stepLines = (e: Entry): string[] =>
  (e.subtasks ?? []).map((x) => {
    const under = /^(?:- )*/.exec(x.text)![0]
    return `${' '.repeat(under.length)}[${x.done ? 'x' : ' '}] ${x.text.slice(under.length)}`
  })

/** The open tasks as the flow has them, then the cleared ones, the last first. */
function inOrder(s: MayorlyState, only?: readonly Id[]): Entry[] {
  const all = only ? s.entries.filter((e) => only.includes(e.id)) : s.entries
  return [...all.filter((e) => e.doneAt === null).sort((a, b) => a.order - b.order), ...all.filter((e) => e.doneAt !== null).sort((a, b) => b.doneAt! - a.doneAt!)]
}

/** Every task as a table. The mark in front is for Excel, which takes a file without it for a western one and makes a mess of the rest. */
export function tasksCsv(s: MayorlyState, now: Epoch): string {
  const tz = zoneFor(s)
  const ledgers = new Map(s.ledgers.map((l) => [l.id, l.name]))
  const sections = new Map(s.ledgers.flatMap((l) => (l.sections ?? []).map((x) => [x.id, x.name] as const)))
  const worked = new Map<Id, number>()
  for (const seg of s.segments) if (seg.kind === 'focus' && seg.entryId) worked.set(seg.entryId, (worked.get(seg.entryId) ?? 0) + segmentMs(seg, now))
  return `\ufeff${csvOf([
    ['Title', 'Ledger', 'Due', 'Not before', 'Estimate (min)', 'Notes', 'Checklist', 'Cleared on', 'Minutes', 'Tomatoes', 'Priority', 'Repeats', 'Added', 'Tags', 'Section', 'Up next'],
    ...inOrder(s).map((e) => [
      e.title, (e.ledgerId && ledgers.get(e.ledgerId)) || '', dayOr(e.due, tz, '23:59'), dayOr(e.notBefore, tz, '00:00'), e.estimateMin, e.notes ?? '', stepLines(e).join('\n'), e.doneAt === null ? '' : stamp(e.doneAt, tz),
      Math.round((worked.get(e.id) ?? 0) / 60_000), worked.has(e.id) ? Math.floor(entryTomatoes(s, e.id, now) * 10 + 1e-9) / 10 : 0, levelText(e.level), oftenSaid(e.repeat), stamp(e.createdAt, tz), (e.tags ?? []).join(', '),
      (e.sectionId && sections.get(e.sectionId)) || '', e.rush ? 'yes' : '',
    ]),
  ])}`
}

export interface AsText {
  /** These tasks alone, one ledger's list or the flow's. */
  only?: readonly Id[]
  /** The cleared ones too. */
  done?: boolean
  /** The days and the estimate behind each title, as @due(2026-12-30). Off for a list that goes into a message. */
  days?: boolean
}

/** What would be read as a tag of its own: "call @home", "fix #4". */
const plain = (title: string) => title.replace(/(^|\s)([@#])(?=[\p{L}])/gu, '$1\\$2')

/** The tasks as Markdown: a heading a ledger, a smaller one a section of it, a box a task, its checklist further in and its notes as a quote under it. */
export function tasksMarkdown(s: MayorlyState, { only, done = false, days = true }: AsText = {}): string {
  const tz = zoneFor(s)
  const all = inOrder(s, only).filter((e) => done || e.doneAt === null)
  const lines = (e: Entry): string[] => {
    const tags = [
      e.due != null && `@due(${dayOr(e.due, tz, '23:59')})`, e.notBefore != null && `@start(${dayOr(e.notBefore, tz, '00:00')})`, e.estimateMin && `@estimate(${e.estimateMin}m)`, e.rush && '@upnext', e.level && `@priority(${e.level})`, e.repeat && `@repeat(${oftenSaid(e.repeat)})`, e.doneAt !== null && `@done(${stamp(e.doneAt, tz)})`,
    ].filter(Boolean)
    return [
      `- [${e.doneAt === null ? ' ' : 'x'}] ${[days ? plain(e.title) : e.title, ...(days ? tags : []), ...(e.tags ?? []).map((t) => `#${t}`)].join(' ')}`,
      ...stepLines(e).map((x) => x.replace(/^( *)/, '  $1- ')),
      ...(e.notes?.trim() ? e.notes.trim().split(/\r\n|\n|\r/).map((l) => `  >${l ? ` ${l}` : ''}`) : []),
    ]
  }
  const of = (id: Id | null) => all.filter((e) => (id === null ? !e.ledgerId || !s.ledgers.some((l) => l.id === e.ledgerId) : e.ledgerId === id))
  const parts = [...s.ledgers.map((l) => ({ name: l.name, of: bySection(s, l.id, of(l.id)) })), { name: 'Tray', of: [{ section: null, tasks: of(null) }] }].filter((p) => p.of.some((g) => g.tasks.length))
  // One ledger's list needs no heading over it, where only that was asked for.
  return parts.map((p) => [
    ...(only && parts.length === 1 ? [] : [`## ${p.name}`, '']),
    ...p.of.flatMap((g) => (g.tasks.length ? [...(g.section ? [`### ${g.section.name}`, ''] : []), ...g.tasks.flatMap(lines), ''] : [])),
  ].join('\n')).join('\n')
}

/** What stands over the time log, by which the import knows it for one: there is no task to do in it. */
export const LOG_COLUMNS = ['Start', 'End', 'Minutes', 'Task', 'Ledger', 'Kind']

/** Each run of the timer, the first one first. The one that is going has no end yet, and its minutes up to now. */
export function timeCsv(s: MayorlyState, now: Epoch): string {
  const tz = zoneFor(s)
  const ledgers = new Map(s.ledgers.map((l) => [l.id, l.name]))
  const titles = new Map([...s.trash, ...s.entries, ...s.leisure].map((x) => [x.id, x.title]))
  return `\ufeff${csvOf([
    LOG_COLUMNS,
    ...s.segments.filter((x) => segmentMs(x, now) > 0).sort((a, b) => a.start - b.start).map((x) => {
      const id = x.kind === 'leisure' ? x.leisureId : x.kind === 'focus' ? x.entryId : null
      return [stamp(x.start, tz), x.end === null ? '' : stamp(x.end, tz), Math.round(segmentMs(x, now) / 6_000) / 10, id ? titles.get(id) ?? '(deleted)' : '', (x.kind === 'focus' && x.ledgerId && ledgers.get(x.ledgerId)) || '', x.kind === 'leisure' ? 'couch' : x.kind]
    }),
  ])}`
}

export type ExportKind = 'tasks' | 'markdown' | 'time'
/** One of them with a name for its file, the day in it. */
export function exported(s: MayorlyState, kind: ExportKind, now: Epoch): { name: string; text: string } {
  const day = stamp(now, zoneFor(s)).slice(0, 10)
  if (kind === 'markdown') return { name: `mayorly-tasks-${day}.md`, text: tasksMarkdown(s, { done: true }) }
  return kind === 'tasks' ? { name: `mayorly-tasks-${day}.csv`, text: tasksCsv(s, now) } : { name: `mayorly-time-${day}.csv`, text: timeCsv(s, now) }
}
