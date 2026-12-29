import { online } from './online'
import { exported } from './exports'
import { dateOf } from './dates'
import { columnsOf } from './columns'
import { blankRow, joined, nested, noted, titled, type Here, type Read, type Row, type Unread, type When } from './rows'
import { tableRows, type Choice } from './table'

// JSON (pure): what Things takes and gives, Google Tasks as Takeout hands it over, Mayorly's own export and backups, and
// any other list of things with names.
//
// How each is known. Things: from Cultured Code's page on its URL scheme (the "things:///json" command: to-do, project,
// heading and checklist-item, each with its attributes), read in December 2026. Things has no export of its own; what
// people's scripts write mostly has this shape. Google: the fields of a task from the Tasks API's reference (title, notes,
// status, due, completed, parent, links; only the day of `due` counts); that Takeout puts the lists into one Tasks.json,
// each with its tasks as `items`, is from memory.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Mayorly's own data in a file: its export has it under `state`, and so has the save and every backup. */
export function mayorlyIn(v: unknown): unknown {
  const inner = isObj(v) && 'state' in v ? v.state : v
  return isObj(inner) && Array.isArray(inner.ledgers) && Array.isArray(inner.entries) && Array.isArray(inner.segments) ? inner : null
}

// ---- Things ----

const isThings = (v: unknown): boolean => list(v).some((x) => isObj(x) && isObj(x.attributes) && /^(?:to-do|project|heading|area)$/.test(str(x.type)))

function things(all: unknown[], here: Here): Read {
  const rows: Row[] = []
  const unread: Unread[] = []
  /** "today" was the day the file was made, which it does not say; "someday" and "anytime" are no days. */
  const day = (v: unknown): When | null => (/^(?:today|tomorrow|evening|anytime|someday)$/i.test(str(v)) ? null : dateOf(str(v), here))
  const todo = (x: Obj, group: string | null, section: string | null) => {
    const a = x.attributes as Obj
    const { title, link } = titled(str(a.title))
    if (!title) return void unread.push({ line: 0, text: str(a.notes).slice(0, 120), why: 'It has no name' })
    if (str(x.operation) === 'update') return void unread.push({ line: 0, text: title, why: 'A change to a task Things has, not a task' })
    const tags = list(a.tags).map(str).filter(Boolean)
    rows.push({
      ...blankRow(title), link, notes: str(a.notes).trim(), due: day(a.deadline), notBefore: day(a.when), group: group ?? (str(a.list) || null), section: section ?? (str(a.heading) || null),
      tags: /^someday$/i.test(str(a.when)) ? [...tags, 'someday'] : tags,
      checklist: list(a['checklist-items']).flatMap((c) => (isObj(c) && isObj(c.attributes) && str(c.attributes.title) ? [{ text: str(c.attributes.title), done: !!(c.attributes.completed || c.attributes.canceled), depth: 0 }] : [])),
      done: !!(a.completed || a.canceled), doneAt: day(a['completion-date']), createdAt: day(a['creation-date']), key: str(x.id) || null,
    })
  }
  const walk = (items: unknown[], group: string | null) => {
    let section: string | null = null
    for (const x of items) {
      if (!isObj(x) || !isObj(x.attributes)) continue
      const type = str(x.type)
      if (type === 'heading') section = str(x.attributes.title) || null
      else if (type === 'project' || type === 'area') {
        const name = str(x.attributes.title) || group
        // What a project says of itself would be lost with it.
        const says = noted(str(x.attributes.notes), day(x.attributes.deadline) ? `Due ${day(x.attributes.deadline)!.day}` : '')
        if (says && name) unread.push({ line: 0, text: `${name}: ${says}`.replace(/\s+/g, ' ').slice(0, 300), why: 'Written on the project itself' })
        walk(list(x.attributes.items), name)
      } else if (type === 'to-do') todo(x, group, section)
    }
  }
  walk(all, null)
  return { kind: 'things', rows, unread, left: [] }
}

// ---- Google Tasks ----

const googleLists = (v: unknown): Obj[] | null => {
  if (!isObj(v) || !Array.isArray(v.items)) return null
  const items = v.items.filter(isObj)
  if (v.kind === 'tasks#taskLists') return items
  if (v.kind === 'tasks#tasks') return [v]
  return null
}

function google(lists: Obj[], here: Here): Read {
  const unread: Unread[] = []
  const rows = lists.flatMap((l) => {
    const put = list(l.items).filter(isObj).flatMap((t) => {
      if (t.deleted) return []
      const { title, link } = titled(str(t.title))
      const notes = str(t.notes).trim()
      if (!title && !notes) return []
      const links = list(t.links).filter(isObj).map((x) => str(x.link)).filter(Boolean)
      const due = dateOf(str(t.due), here)
      const row: Row = {
        ...blankRow(title || notes.split('\n')[0].slice(0, 120)), notes: title ? noted(notes, links.slice(link ? 0 : 1).join('\n')) : '', link: link ?? links[0] ?? null,
        // Midnight in UTC, whatever the day was meant in: only the day counts.
        due: due && { day: due.day, min: null, zone: null }, group: str(l.title) || null,
        done: t.status === 'completed', doneAt: dateOf(str(t.completed), here), createdAt: dateOf(str(t.created), here), key: str(t.id) || null,
      }
      return [{ row, key: row.key, parent: str(t.parent) || null }]
    })
    return nested(put)
  })
  return { kind: 'google', rows, unread, left: [] }
}

// ---- Any other ----

/** The things in a file nobody told us of: the first list in it whose things have names, one step down at most. */
function named(v: unknown, group: string | null = null): { group: string | null; items: Obj[] }[] {
  const good = (x: unknown[]) => x.length > 0 && x.every(isObj) && columnsOf([...new Set((x as Obj[]).slice(0, 50).flatMap(Object.keys))]).title !== undefined
  if (Array.isArray(v)) return good(v) ? [{ group, items: v as Obj[] }] : []
  if (!isObj(v)) return []
  return Object.entries(v).flatMap(([name, x]) => (Array.isArray(x) && good(x) ? [{ group: /^(?:tasks|items|data|todos|entries|results|list)$/i.test(name) ? null : name, items: x as Obj[] }] : []))
}

function other(found: { group: string | null; items: Obj[] }[], here: Here, choice: Choice): Read {
  const cell = (v: unknown): string => {
    if (Array.isArray(v)) return v.every(isObj) ? v.map((x) => `[${x.done || x.completed || x.checked ? 'x' : ' '}] ${str(x.title ?? x.name ?? x.text ?? x.content).replace(/\s+/g, ' ')}`).join('\n') : v.map(str).join(', ')
    if (isObj(v)) return str(v.name ?? v.title ?? v.date ?? v.dateTime)
    return typeof v === 'boolean' ? String(v) : str(v)
  }
  const reads = found.map(({ group, items }): Read => {
    const header = [...new Set(items.flatMap(Object.keys))]
    const records = items.map((x, i) => ({ cells: header.map((h) => cell(x[h])), line: i + 1 }))
    const columns = choice.columns ?? columnsOf(header.map((h) => h.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')))
    return { kind: 'json', ...tableRows(header, records, columns, { ...here, dayFirst: choice.dayFirst ?? false }, group), table: { header, sample: records.slice(0, 3).map((r) => r.cells), columns, dayFirst: null } }
  })
  return reads.length === 1 ? reads[0] : joined(reads)
}

/** A JSON file, or null for a text that is none. */
export function readJson(text: string, here: Here, choice: Choice = {}): Read | null {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  const state = mayorlyIn(v)
  if (state) return { kind: 'mayorly', rows: [], unread: [], left: [], state }
  if (isThings(v)) return things(v as unknown[], here)
  const specific = isObj(v) ? online(v, here, google) ?? exported(v, here) : Array.isArray(v) ? exported({ data: v }, here) : null
  if (specific) return specific
  const lists = googleLists(v)
  if (lists) return google(lists, here)
  const found = named(v)
  if (found.length) return other(found, here, choice)
  return isObj(v) || Array.isArray(v) ? { kind: 'json', rows: [], unread: [], left: [], problem: 'No tasks were found in this JSON file.' } : null
}

