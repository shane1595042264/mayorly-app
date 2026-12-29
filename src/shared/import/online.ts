import { dateOf, everyOf, realZone } from './dates'
import { blankRow, joined, nested, noted, titled, type Here, type Read } from './rows'
import { by, collect, empty, items, obj, str, yes, type Item } from './local/common'
import { microsoft } from './local/microsoft'
import { ticktick } from './local/ticktick'

// Todoist Sync v1. A section belongs to its immediate project, which can itself be several levels down.
function todoist(data: Item, here: Here) {
  const got = empty('todoist')
  const projects = by(items(data.projects)), sections = by(items(data.sections)), labels = by(items(data.labels))
  const comments = collect(items(data.notes).filter((x) => !yes(x.is_deleted)), 'item_id')
  const put = items(data.items).flatMap((t) => {
    if (yes(t.is_deleted) || !str(t.content)) return []
    const row = { ...blankRow(''), ...titled(str(t.content)) }
    row.key = str(t.id) || null
    const project = projects.get(str(t.project_id))
    let top = project
    const seen = new Set<Item>()
    while (top && !seen.has(top) && projects.has(str(top.parent_id))) {
      seen.add(top)
      top = projects.get(str(top.parent_id))
    }
    row.group = yes(top?.inbox_project) ? null : str(top?.name) || null
    row.section = [top !== project && str(project?.name), str(sections.get(str(t.section_id))?.name)].filter(Boolean).join(' / ') || null
    row.notes = noted(str(t.description), comments(t.id).map((n) => str(n.content)).join('\n\n'))
    row.tags = Array.isArray(t.labels) ? t.labels.map((l) => str(labels.get(str(l))?.name) || str(l)).filter(Boolean) : []
    row.priority = ({ 4: 'high', 3: 'medium', 2: 'low' } as const)[Number(t.priority)] ?? null
    const due = obj(t.due)
    const day = dateOf(str(due.date), here)
    if (day && day.min !== null) day.zone ??= realZone(str(due.timezone))
    const deadline = dateOf(str(obj(t.deadline).date), here)
    row.due = deadline ?? day
    if (deadline) row.notBefore = day
    if (yes(due.is_recurring)) row.repeat = everyOf(str(due.string), { ...here, lang: str(due.lang) }).repeat
    const duration = obj(t.duration)
    row.estimateMin = Number(duration.amount) * (duration.unit === 'day' ? 480 : 1) || null
    row.createdAt = dateOf(str(t.added_at), here)
    row.doneAt = dateOf(str(t.completed_at), here)
    row.done = yes(t.checked) || !!row.doneAt
    return [{ row, key: row.key, parent: str(t.parent_id) || null }]
  })
  got.rows = nested(put)
  return got
}

/** Recognize a provider reply by its source and lists. Leave ordinary JSON to the file readers. */
export function online(data: Item, here: Here, google: (lists: Item[], here: Here) => Read): Read | null {
  if (data.from === 'todoist' && Array.isArray(data.items)) return todoist(data, here)
  if (data.from === 'google' && Array.isArray(data.lists)) return google(items(data.lists), here)
  if (data.from === 'microsoft' && Array.isArray(data.lists)) return joined(items(data.lists).map((list) =>
    microsoft({ task_folders: [{ name: list.displayName, local_id: list.id }], tasks: items(list.tasks).map((t) => ({ ...t, task_folder_local_id: list.id })) }, here)))
  if (data.from === 'ticktick' && Array.isArray(data.projects)) {
    const projects = items(data.projects)
    return ticktick({ ProjectModel: projects.map((p) => obj(p.project)), ColumnModel: projects.flatMap((p) => items(p.columns)),
      TaskModel: projects.flatMap((p) => items(p.tasks).map((t) => ({ ...t, projectId: t.projectId ?? obj(p.project).id }))) }, here)
  }
  return null
}
