import { dateOf, ruleOf } from './dates'
import { blankRow, nested, type Here } from './rows'
import { by, empty, items, moment, obj, str, unescapeXml, yes, type Item } from './local/common'

// Trello board JSON, Habitica user data and Asana project export. Fields follow their card and task API models.
export function exported(data: Item, here: Here) {
  const got = empty('json')
  if (Array.isArray(data.cards) && Array.isArray(data.lists)) {
    const lists = by(items(data.lists)), checklists = by(items(data.checklists))
    for (const card of items(data.cards)) {
      const list = lists.get(str(card.idList))
      if (yes(card.closed) || yes(list?.closed) || !str(card.name)) continue
      const row = blankRow(str(card.name))
      row.group = str(data.name) || null
      row.section = str(list?.name) || null
      row.key = str(card.id) || null
      row.due = moment(card.due, here)
      row.notBefore = moment(card.start, here)
      row.done = yes(card.dueComplete)
      row.notes = str(card.desc)
      row.link = str(card.url) || null
      row.tags = items(card.labels).map((l) => str(l.name) || str(l.color)).filter(Boolean)
      if (Array.isArray(card.idChecklists)) row.checklist = card.idChecklists.flatMap((id) => items(checklists.get(str(id))?.checkItems))
        .map((x) => ({ text: str(x.name), done: x.state === 'complete', depth: 0 }))
      got.rows.push(row)
    }
    return got
  }
  const tasks = obj(data.tasks)
  if (Array.isArray(tasks.todos) || Array.isArray(tasks.dailys) || Array.isArray(tasks.habits)) {
    const tags = by(items(data.tags))
    for (const [key, group] of [['todos', 'To-dos'], ['dailys', 'Dailies'], ['habits', 'Habits']]) {
      for (const t of items(tasks[key])) {
        if (!str(t.text)) continue
        const row = blankRow(str(t.text))
        row.key = str(t.id ?? t._id) || null
        row.group = group
        row.done = yes(t.completed)
        row.due = moment(t.date, here)
        row.notes = str(t.notes)
        if (Array.isArray(t.tags)) row.tags = t.tags.map((id) => str(tags.get(str(id))?.name)).filter(Boolean)
        row.checklist = items(t.checklist).map((x) => ({ text: str(x.text), done: yes(x.completed), depth: 0 }))
        if (key === 'dailys') {
          const days = ['su', 'm', 't', 'w', 'th', 'f', 's'].flatMap((k, i) => yes(obj(t.repeat)[k]) ? ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][i] : [])
          row.repeat = ruleOf(`FREQ=${str(t.frequency) || (days.length ? 'weekly' : 'daily')};INTERVAL=${Number(t.everyX) || 1};BYDAY=${days}`, null, here.today)
        }
        got.rows.push(row)
      }
    }
    got.left.push('Difficulty and scores')
    return got
  }
  const asana = items(data.data ?? data.tasks)
  if (asana.some((t) => t.resource_type === 'task' || 'memberships' in t || 'gid' in t && 'completed' in t)) {
    const put = asana.filter((t) => str(t.name)).map((t) => {
      const row = blankRow(str(t.name))
      const m = items(t.memberships)[0]
      row.key = str(t.gid ?? t.id) || null
      row.group = str(obj(m?.project).name ?? items(t.projects)[0]?.name ?? data.name) || null
      row.section = str(obj(m?.section).name) || null
      row.notes = str(t.notes)
      row.due = moment(t.due_at ?? t.due_on, here)
      row.notBefore = moment(t.start_on, here)
      row.done = yes(t.completed)
      row.doneAt = moment(t.completed_at, here)
      row.createdAt = moment(t.created_at, here)
      row.tags = items(t.tags).map((x) => str(x.name)).filter(Boolean)
      row.link = str(t.permalink_url) || null
      return { row, key: row.key, parent: str(obj(t.parent).gid ?? obj(t.parent).id) || null }
    })
    got.rows = nested(put)
    return got
  }
  return null
}

// Evernote ENEX task elements, as in the desktop export. Leave note bodies and resources alone.
export function evernote(text: string, here: Here) {
  const got = empty('enex')
  for (const [, task] of text.matchAll(/<task\b[^>]*>([\s\S]*?)<\/task>/gi)) {
    const field = (key: string) => unescapeXml(new RegExp(`<${key}>([\\s\\S]*?)</${key}>`, 'i').exec(task)?.[1]?.replace(/^<!\[CDATA\[|\]\]>$/g, '').trim() ?? '')
    const row = blankRow(field('title'))
    row.due = dateOf(field('dueDate'), here)
    row.done = /^(completed?|done|true|1)$/i.test(field('taskStatus'))
    if (row.title) got.rows.push(row)
  }
  return got
}
