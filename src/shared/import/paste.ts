import { choreLine, choreToday, prefixClerk, readLine, type Action, type Epoch, type Filing, type Id, type MayorlyState } from '../../core/index'
import { listOf } from '../lines'
import { planOf, type ImportItem, type PlanAction } from './plan'
import { blankRow, type Row } from './rows'
import { readText } from './text'

// A list pasted into the box a task is typed in (pure): each line a task of its own, or one task with the lines as its
// checklist. Nobody looks at a card first here, so nothing is left out, no ledger is started, and one Undo takes it back
// (`takenBack` in plan.ts). What a line says of its day, how often, how long and how much it matters is read as in a line
// typed by itself. A file, or hundreds of lines, is the import's.

export interface Pasted {
  /** How many things are on it. */
  count: number
  /** Each a task: where its line or its heading names a ledger, in that one, else in the tray. */
  many: PlanAction[]
  /** One task with the rest of them under it. */
  one: PlanAction[]
  /** What that one task is called. */
  title: string
}

/**
 * What a pasted list comes to; null when there are fewer than two things on it. `typed`: what stands in the box already,
 * the name of the one task. `newId`: a list may be pasted every week, so its tasks are new ones each time.
 */
export function pasted(s: MayorlyState, text: string, typed: string, now: Epoch, newId: () => Id): Pasted | null {
  const today = choreToday(s, now)
  const { rows } = readText(text, '', { today, tz: s.settings.calendar.tz })
  if (rows.length < 2) return null

  // "home/garden: mend the fence ~20" is read here as the box reads it.
  const apart: Action[] = []
  const tasks: Row[] = []
  for (const row of rows) {
    const f = prefixClerk.file(row.title, s.ledgers)
    if (f.leisure) apart.push({ type: 'leisure/add', title: f.title })
    else if (f.chore) {
      const c = choreLine(f.title, today)
      apart.push({ type: 'chore/add', title: c.title, repeat: c.when?.repeat ?? null, ...(c.when?.due ? { due: c.when.due } : {}) })
    } else tasks.push({ ...row, title: f.title, estimateMin: row.estimateMin ?? f.estimateMin, ...placed(s, f, row) })
  }
  // A ledger and a section are made by whoever imports a file and sees it, never by a paste.
  const known = (group: string | null) => !!group && s.ledgers.some((l) => [l.name, l.code].some((x) => x.toLowerCase() === group.trim().toLowerCase()))
  const to = Object.fromEntries(tasks.filter((r) => r.group && !known(r.group)).map((r) => [r.group!.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim(), { kind: 'tray' as const }]))
  /** "Call the vet Friday": its day out of its words, unless the list has a place for days and one stood there. */
  const said = (x: ImportItem): { item: ImportItem; rings: Action[] } => {
    // Where it goes is known by now, so no ledger is looked for in it.
    const l = readLine(x.title, [], now, s.settings.calendar.tz, s.settings.reminders.morningMin)
    const item = { ...x, id: newId() }
    if (x.due || x.notBefore || x.doneAt || !l.title || l.leisure || l.chore) return { item, rings: [] }
    return {
      item: { ...item, ...(l.level && !x.level ? { level: l.level } : {}), title: l.title, estimateMin: x.estimateMin ?? l.estimateMin, due: l.due ?? null, notBefore: l.notBefore ?? null, repeat: x.repeat ?? l.repeat ?? null },
      rings: l.remindAt ? [{ type: 'entry/update', id: item.id, patch: { remindAt: l.remindAt } }] : [],
    }
  }
  const own = (actions: PlanAction[]): PlanAction[] => actions.flatMap((a): PlanAction[] => {
    if (a.type !== 'entry/import') return [a]
    const all = a.items.map(said)
    return [{ ...a, items: all.map((x) => x.item) }, ...all.flatMap((x) => x.rings)]
  })
  const come = (r: Row[]) => own(planOf(s, { kind: 'text', rows: r }, { to, again: true, done: true, repeats: 'once', sections: false }, now).actions)

  const list = listOf(text)
  const over = new Set(list.map((x) => x.group))
  const group = over.size === 1 ? list[0].group : null
  // With no name over it, the first of some plain lines is one: "Trip", "passport", "towels".
  const first = !typed.trim() && !group && list.length > 2 && !list.some((x) => x.steps.length) && !/^\s*(?:[-*+\u2022\d(\u2610]|\[)/.test(text.trim()) ? list[0].title : null
  const title = typed.trim() || group || first || `${rows[0].title} and ${rows.length - 1} more`
  const filed = prefixClerk.file(title, s.ledgers)
  const steps = list.slice(first ? 1 : 0).flatMap((x) => [{ text: x.title, done: x.done, depth: 0 }, ...x.steps.map((y) => ({ ...y, depth: y.depth + 1 }))])
  const one = come([{ ...blankRow(filed.title || title), estimateMin: filed.estimateMin, ...placed(s, filed, { group: null, section: null }), checklist: steps }])
  return { count: rows.length, many: [...apart, ...come(tasks)], one, title: tasksIn(one)[0]?.title ?? (filed.title || title) }
}

/** Where a line says it goes, by the names of the ledger and its section; else where it stood on the list. */
function placed(s: MayorlyState, f: Filing, row: Pick<Row, 'group' | 'section'>): Pick<Row, 'group' | 'section'> {
  const l = s.ledgers.find((x) => x.id === f.ledgerId)
  return { group: l?.name ?? row.group, section: l?.sections?.find((x) => x.id === f.sectionId)?.name ?? row.section }
}

/** The tasks among them, for whoever puts the first one on the desk. */
export const tasksIn = (actions: PlanAction[]): ImportItem[] => actions.flatMap((a) => (a.type === 'entry/import' ? a.items : []))
