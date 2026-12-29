import { blankRow, nested, noted, type Here, type When } from '../rows'
import { realZone, ruleOf, shownIn } from '../dates'
import { by, collect, empty, items, moment, obj, parsed, str, unknownLayout, yes, type Tables } from './common'

function alarm(trigger: string, start: When | null): When | null {
  const m = /(?:TRIGGER:)?(-?)P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(trigger)
  if (!m || !start) return null
  const delta = ((+m[2] || 0) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0)) * (m[1] ? -1 : 1)
  if (Math.abs(delta) > 525600) return null
  return { ...shownIn(Date.parse(start.day + 'T00:00Z') + ((start.min ?? 0) + delta) * 60000, 'UTC'), zone: start.zone }
}

// The desktop cache and Open API have the same task fields, with the steps and alarms separate on disk.
export function ticktick(db: Tables, here: Here) {
  if (!db.TaskModel) return empty('ticktick', unknownLayout)
  const got = empty('ticktick')
  const projects = by(db.ProjectModel), columns = by(db.ColumnModel)
  const steps = collect(db.TaskDetailItemModel, 'TaskServerId'), alarms = collect(db.TaskReminderModel, 'taskserverid')
  const put = db.TaskModel.flatMap((t) => {
    const p = projects.get(str(t.projectId)), column = columns.get(str(t.columnId))
    if (yes(t.deleted) || Number(t.status) < 0 || yes(p?.closed) || Number(p?.delete_status) > 0) return []
    if (t.kind === 'NOTE') {
      if (!got.left.length) got.left.push('Notes without tasks')
      return []
    }
    const row = blankRow(str(t.title) || str(t.content).split('\n')[0])
    if (!row.title) return []
    row.key = str(t.id) || str(t._Id) || null
    row.notes = noted(str(t.desc), str(t.content))
    row.group = yes(p?.Isinbox) ? null : str(p?.name) || null
    row.section = yes(column?.deleted) ? null : str(column?.name) || null
    row.area = str(projects.get(str(p?.groupId))?.name) || null
    const zone = realZone(str(t.timeZone))
    const day = (x: unknown) => {
      let w = moment(x, here)
      if (!w || w.min === null) return w
      if (w.zone === 'UTC') w = shownIn(Date.parse(w.day + 'T00:00Z') + w.min * 60000, zone ?? here.tz)
      return yes(t.isAllDay) ? { ...w, min: null, zone: null } : { ...w, zone }
    }
    const start = day(t.startDate)
    row.due = day(t.dueDate) ?? start
    if (start && row.due && (start.day < row.due.day || (start.day === row.due.day && Number(start.min) < Number(row.due.min)))) row.notBefore = start
    row.done = Number(t.status) === 2
    row.doneAt = moment(t.completedTime, here)
    row.createdAt = moment(t.createdTime, here)
    row.priority = ({ 5: 'high', 3: 'medium', 1: 'low' } as const)[Number(t.priority)] ?? null
    row.repeat = ruleOf(str(t.repeatFlag), row.due?.day ?? null, here.today)
    const tags = parsed(t.tag ?? t.tags)
    if (Array.isArray(tags)) row.tags = tags.map(str).filter(Boolean)
    const reminders = parsed(t.reminders ?? t.reminder)
    const first = Array.isArray(reminders) ? reminders[0] : reminders
    const trigger = alarms(row.key)[0]?.trigger ?? obj(first).trigger ?? first
    row.remindAt = alarm(str(trigger), start ?? row.due)
    row.checklist = [...steps(row.key), ...items(t.items)].sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
      .map((x) => ({ text: str(x.title), done: Number(x.status) > 0, depth: 0 }))
    return [{ row, key: row.key, parent: str(t.parentId) || null }]
  })
  got.rows = nested(put)
  return got
}
