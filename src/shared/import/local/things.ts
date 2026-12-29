import { blankRow, type Here, type Repeating, type When } from '../rows'
import { dateOf, ruleOf } from '../dates'
import { by, collect, empty, items, moment, str, unknownLayout, yes, type Item, type Tables } from './common'
import { plist } from './plist'

const order = (a: Item, b: Item) => Number(a.index) - Number(b.index)
function packed(v: unknown, here: Here): When | null {
  const n = Number(v)
  return n ? dateOf(`${n >>> 16}-${(n >>> 12) & 15}-${(n >>> 7) & 31}`, here) : null
}

function repeats(value: unknown, start: When | null, here: Here): Repeating | null {
  if (!value) return null
  const r = plist(value)
  const freq = ({ 16: 'DAILY', 256: 'WEEKLY', 8: 'MONTHLY', 4: 'YEARLY' })[Number(r.fu)]
  if (!freq) return { words: 'Things repeat rule', as: null }
  const parts = [`FREQ=${freq}`, `INTERVAL=${Number(r.fa) || 1}`]
  const on = items(r.of)
  const days = on.filter((x) => x.wd != null).map((x) => str(x.wdo) + ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][Number(x.wd)])
  const dates = on.filter((x) => x.dy != null).map((x) => Number(x.dy) < 0 ? -1 : Number(x.dy) + 1)
  const months = on.filter((x) => x.mo != null).map((x) => Number(x.mo) + 1)
  if (days.length) parts.push('BYDAY=' + days.join(','))
  if (dates.length) parts.push('BYMONTHDAY=' + dates.join(','))
  if (months.length) parts.push('BYMONTH=' + months.join(','))
  const end = str(r.ed).includes('-') ? str(r.ed).slice(0, 10) : packed(r.ed, here)?.day
  if (end && !end.startsWith('4001')) parts.push('UNTIL=' + end)
  const rule = ruleOf(parts.join(';'), start?.day ?? null, here.today)!
  if (months.length) {
    rule.words += ' in month ' + months.join(', ')
    if (months.length > 1 || months[0] !== Number(start?.day.slice(5, 7))) rule.as = null
  }
  if (Number(r.tp) === 1) return { words: rule.words + ' after completion', as: null }
  return rule
}

/** Resolve Things headings, projects and repeat templates before making rows. */
export function things(db: Tables, here: Here) {
  const got = empty('things')
  if (!db.TMTask) return empty('things', unknownLayout)
  const tasks = db.TMTask.filter((t) => !yes(t.trashed) && Number(t.status) !== 2)
  const all = by(tasks, 'uuid'), areas = by(db.TMArea, 'uuid'), tags = by(db.TMTag, 'uuid')
  const labelled = collect(db.TMTaskTag, 'tasks'), steps = collect(db.TMChecklistItem, 'task')
  const open = new Set(tasks.filter((t) => !Number(t.status)).map((t) => str(t.rt1_repeatingTemplate)).filter(Boolean))
  for (const t of tasks.sort(order)) {
    const id = str(t.uuid)
    if (Number(t.type) || !str(t.title) || (t.rt1_recurrenceRule && open.has(id))) continue
    const template = all.get(str(t.rt1_repeatingTemplate))
    const heading = all.get(str(t.heading))
    const project = all.get(str(t.project) || str(heading?.project))
    const area = areas.get(str(project?.area) || str(t.area))
    const row = blankRow(str(t.title))
    row.key = id || null
    row.group = str(project?.title) || str(area?.title) || null
    if (project && area) row.area = str(area.title)
    row.section = str(heading?.title) || null
    row.notes = str(t.notes)
    row.notBefore = packed(t.rt1_recurrenceRule ? t.rt1_nextInstanceStartDate : t.startDate, here)
    row.due = packed(t.deadline, here)
    row.done = Number(t.status) === 3
    row.doneAt = moment(t.stopDate, here)
    row.createdAt = moment(t.creationDate, here)
    const time = t.reminderTime ?? template?.reminderTime
    if (time != null && row.notBefore) {
      const min = (Number(time) >>> 26) * 60 + ((Number(time) >>> 20) & 63)
      if (min < 1440) row.remindAt = { ...row.notBefore, min }
    }
    row.tags = labelled(id).map((x) => str(tags.get(str(x.tags))?.title)).filter(Boolean)
    if (Number(t.start) === 2) row.someday = true
    row.checklist = steps(id).sort(order).filter((x) => Number(x.status) !== 2).map((x) => ({ text: str(x.title), done: Number(x.status) === 3, depth: 0 }))
    if (!row.done) row.repeat = repeats(template?.rt1_recurrenceRule ?? t.rt1_recurrenceRule, row.notBefore, here)
    got.rows.push(row)
  }
  return got
}
