import { blankRow, type Here } from '../rows'
import { realZone, ruleOf } from '../dates'
import { by, collect, empty, items, moment, obj, parsed, str, unescapeXml, unknownLayout, yes, type Item, type Tables } from './common'

function recurrence(t: Item, due: string | null, here: Here) {
  const r = parsed(t.recurrence ?? t.recurrence_pattern ?? t.recurrence_rule)
  if (typeof r === 'string' && r.includes('FREQ=')) return ruleOf(r, due, here.today)
  const p = obj(obj(r).pattern ?? r)
  const type = str(p.type ?? t.recurrence_type ?? (typeof r === 'string' ? r : null))
  if (!type || type === 'none') return null
  const freq = type.replace(/^(absolute|relative)/i, '').toUpperCase()
  const parts = [`FREQ=${freq}`, `INTERVAL=${Number(p.interval ?? t.recurrence_interval) || 1}`]
  const days = parsed(p.daysOfWeek ?? t.recurrence_days_of_week)
  const week = Array.isArray(days) ? days : str(days).split(',').filter(Boolean)
  const ordinal: Record<string, string> = { first: '1', second: '2', third: '3', fourth: '4', last: '-1' }
  const index = /^relative/i.test(type) ? ordinal[str(p.index).toLowerCase()] ?? '' : ''
  if (week.length) parts.push('BYDAY=' + week.map((d) => index + str(d).slice(0, 2).toUpperCase()).join(','))
  if (p.dayOfMonth ?? t.recurrence_day_of_month) parts.push('BYMONTHDAY=' + str(p.dayOfMonth ?? t.recurrence_day_of_month))
  const range = obj(obj(r).range)
  if (t.recurrence_end_date) parts.push('UNTIL=' + str(t.recurrence_end_date).slice(0, 10))
  if (range.type === 'endDate') parts.push('UNTIL=' + str(range.endDate))
  if (range.type === 'numbered') parts.push('COUNT=' + str(range.numberOfOccurrences))
  return ruleOf(parts.join(';'), due, here.today)
}

/** The local tables and Graph tasks share one set of list, step and recurrence rules. */
export function microsoft(db: Tables, here: Here) {
  if (!db.tasks) return empty('outlook', unknownLayout)
  const got = empty('outlook')
  const folders = by(db.task_folders, 'local_id'), steps = collect(db.steps, 'task_local_id')
  const when = (v: unknown) => {
    const w = moment(obj(v).dateTime ?? v, here)
    return w && { ...w, zone: w.zone ?? realZone(str(obj(v).timeZone)) }
  }
  for (const t of db.tasks) {
    const folder = folders.get(str(t.task_folder_local_id))
    if (yes(folder?.deleted) || yes(t.deleted) || !str(t.subject ?? t.title)) continue
    const row = blankRow(str(t.subject ?? t.title))
    row.key = str(t.local_id ?? t.id) || null
    row.group = str(folder?.name) || null
    const body = str(t.body_content ?? obj(t.body).content)
    row.notes = /<(?:html|div|p|br|span|body|a|b|li)\b/i.test(body)
      ? unescapeXml(body.replace(/<(br\b[^>]*|\/p|\/div|\/li)>/gi, '\n').replace(/<[^>]+>/g, '')).trim() : body
    const due = when(t.due_date ?? t.dueDateTime)
    row.due = due && { day: due.day, min: null, zone: null }
    row.notBefore = when(t.startDateTime)
    row.createdAt = when(t.createdDateTime)
    row.doneAt = when(t.completed_datetime ?? t.completedDateTime)
    row.done = !!row.doneAt || yes(t.completed) || str(t.status).toLowerCase() === 'completed' || Number(t.status) === 2
    row.priority = /^(high|2)$/i.test(str(t.importance)) ? 'high' : /^(low|0)$/i.test(str(t.importance)) ? 'low' : null
    if (yes(t.is_reminder_on ?? t.isReminderOn ?? true)) row.remindAt = when(t.reminder_datetime ?? t.reminderDateTime)
    row.repeat = recurrence(t, row.due?.day ?? null, here)
    row.checklist = [...steps(row.key), ...items(t.checklistItems)].filter((x) => !yes(x.deleted))
      .map((x) => ({ text: str(x.subject ?? x.displayName), done: yes(x.completed ?? x.isChecked), depth: 0 }))
    got.rows.push(row)
  }
  return got
}
