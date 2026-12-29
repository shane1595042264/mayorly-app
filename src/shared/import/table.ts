import { stepsOf } from '../lines'
import { columnsOf, isDone, plainName, priorityOf, unitOf } from './columns'
import { parseCsv, plainCell, type Record_ } from './csv'
import { bothWays, comesAgain, dateOf, dayFirstOf, everyOf, minutesOf, realZone, ruleOf, shownIn } from './dates'
import { blankRow, nested, noted, titled, type Columns, type Field, type Here, type Kind, type Priority, type Read, type Row, type Unread, type When } from './rows'

// Tables (pure): Todoist's project as CSV, TickTick's backup, the tasks out of Outlook, and any other whose first line
// says what is in it.
//
// How each is known. Todoist: from its help page "Import or export a project as a CSV file" (TYPE task, section or note;
// PRIORITY 1 the highest to 4; INDENT 1 to 4; DATE in the words of DATE_LANG; DURATION in minutes; DEADLINE), read in
// December 2026. The name of its file being the project's, with the project's number behind it in a backup, "* " for a
// line that cannot be ticked off, and files named in [[file {...}]] are from memory. TickTick: it documents nothing; the
// header, the lines before it, its moments in UTC and the marks of a checklist are from two scripts people published that
// read and write its backup. That -1 stands for "won't do" and Kind NOTE for a note is from memory. Outlook: the English
// names of its columns are from memory, its numbers for a status too. Every other table goes by the names of its columns.

const at = (r: Record_, i: number | undefined): string => (i === undefined ? '' : plainCell(r.cells[i] ?? '').trim())
const brief = (r: Record_) => r.cells.filter((c) => c.trim()).join(', ').replace(/\s+/g, ' ').slice(0, 120)

/** A file's name as the name of what is in it: "Home [2203306141].csv" is Home. */
export const fileTitle = (name: string): string | null => name.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{1,9}$/, '').replace(/\s*\[\d+\]$/, '').replace(/\s*\(\d+\)$/, '').trim() || null

/** The same as a group for what is in it, unless it is what everybody calls such a file. */
const fileGroup = (name: string): string | null => ((t) => (t && !/^(?:my )?(?:tasks?|to-?dos?|to do(?: list)?|export(?:ed)?.*|data|lists?|untitled.*|book ?\d*|sheet ?\d*|reminders?|mayorly.*|import|pasted?.*)$/i.test(t) ? t : null))(fileTitle(name))

// ---- Todoist ----

const TODOIST_PRIORITY: Record<string, Priority | null> = { 1: 'high', 2: 'medium', 3: 'low' }
/** Labels stand in the task's own words, as "@errand". */
const LABEL = /(?:^|\s)@([\p{L}\p{N}_/-]+)(?=\s|$)/gu

function todoist(records: Record_[], fileName: string, here: Here): Read {
  const header = records[0].cells.map((c) => c.trim().toUpperCase())
  const col = (name: string) => ((i) => (i < 0 ? undefined : i))(header.indexOf(name))
  const rows: Row[] = []
  const unread: Unread[] = []
  const left = new Set<string>()
  const group = fileTitle(fileName)
  let section: string | null = null
  /** The tasks still open to have one under them, by how far in they stand, and where the next note goes. */
  let above: { indent: number; row: Row }[] = []
  let last: Row | null = null
  const put: { row: Row; key: string; parent: string | null }[] = []
  for (const r of records.slice(1)) {
    const type = at(r, col('TYPE')).toLowerCase()
    const content = at(r, col('CONTENT'))
    if (type === 'meta' || (!type && !content)) continue
    if (type === 'section') {
      section = content || null
      above = []
      last = null
      continue
    }
    if (type === 'note') {
      const file = /\[\[file (\{.*\})\]\]/.exec(content)
      let says = content.replace(/\[\[file \{.*\}\]\]/, '').trim()
      if (file) {
        left.add('Attached files')
        try {
          const f = JSON.parse(file[1]) as { file_name?: string; file_url?: string }
          says = noted(says, [f.file_name, f.file_url].filter(Boolean).join(': '))
        } catch {
          // What was attached is not named: the rest of the comment stands.
        }
      }
      if (last && says) last.notes = noted(last.notes, says)
      else if (says) unread.push({ line: r.line, text: brief(r), why: 'A comment on the whole project' })
      continue
    }
    if (type !== 'task' || !content) {
      unread.push({ line: r.line, text: brief(r), why: type === 'task' ? 'It has no name' : `Todoist has no "${type}"` })
      continue
    }
    const tags: string[] = []
    const { title, link } = titled(content.replace(/^\* /, '').replace(LABEL, (_, tag: string) => (tags.push(tag), ' ')))
    const row: Row = { ...blankRow(title || content, r.line), link, tags, group, section, notes: at(r, col('DESCRIPTION')) }
    const how = { ...here, lang: at(r, col('DATE_LANG')) || null }
    const zone = realZone(at(r, col('TIMEZONE')))
    const timed = (w: When | null): When | null => w && (w.min === null || w.zone ? w : { ...w, zone })
    const date = at(r, col('DATE'))
    let day = date && !comesAgain(date) ? timed(dateOf(date, how)) : null
    if (date && comesAgain(date)) {
      const { repeat, due } = everyOf(date, how)
      row.repeat = repeat
      day = timed(due)
    } else if (date && !day) unread.push({ line: r.line, text: `${row.title}: ${date}`, why: 'Its date could not be read. The task comes without one' })
    const deadline = dateOf(at(r, col('DEADLINE')), { ...here, lang: at(r, col('DEADLINE_LANG')) || null })
    // The day it is planned for and the day it has to be done by are two things there.
    row.due = deadline ?? day
    if (deadline && day && !row.repeat && day.day <= deadline.day) row.notBefore = day
    row.priority = TODOIST_PRIORITY[at(r, col('PRIORITY'))] ?? null
    if (/^min/i.test(at(r, col('DURATION_UNIT')) || 'minute')) row.estimateMin = minutesOf(at(r, col('DURATION')))
    if (at(r, col('RESPONSIBLE'))) left.add('Who it is assigned to')
    const indent = Math.max(1, Number(at(r, col('INDENT'))) || 1)
    above = above.filter((x) => x.indent < indent)
    put.push({ row, key: String(r.line), parent: above.length ? String(above.at(-1)!.row.line) : null })
    above.push({ indent, row })
    last = row
  }
  rows.push(...nested(put))
  return { kind: 'todoist', rows, unread, left: [...left] }
}

// ---- TickTick ----

const TICK_PRIORITY: Record<string, Priority | null> = { 5: 'high', 3: 'medium', 1: 'low' }

function ticktick(records: Record_[], head: number, here: Here): Read {
  const header = records[head].cells.map((c) => c.trim().toLowerCase())
  const col = (name: string) => ((i) => (i < 0 ? undefined : i))(header.indexOf(name))
  const unread: Unread[] = []
  const left = new Set<string>()
  const put: { row: Row; key: string | null; parent: string | null }[] = []
  for (const r of records.slice(head + 1)) {
    const get = (name: string) => at(r, col(name))
    if (get('kind').toUpperCase() === 'NOTE') {
      unread.push({ line: r.line, text: get('title') || brief(r), why: 'A note, not a task' })
      continue
    }
    const { title, link } = titled(get('title'))
    const content = get('content')
    if (!title && !content) {
      unread.push({ line: r.line, text: brief(r), why: 'It has no name' })
      continue
    }
    const row: Row = { ...blankRow(title || content.split('\n')[0].slice(0, 120), r.line), link, group: get('list name') || null, section: /^(?:|list|not sectioned)$/i.test(get('column name')) ? null : get('column name'), key: get('taskid') || null }
    if (/^y/i.test(get('is check list'))) {
      const other: string[] = []
      for (const line of content.split('\n')) {
        const step = /^\s*([\u25ab\u25aa])\ufe0f?\s*(.*)$/.exec(line)
        if (step?.[2]) row.checklist.push({ text: step[2].trim(), done: step[1] === '\u25aa', depth: 0 })
        else if (line.trim()) other.push(line)
      }
      row.notes = other.join('\n').trim()
    } else row.notes = title ? content : ''
    // A moment in UTC, and the zone it was meant in. A whole day is its midnight there.
    const zone = realZone(get('timezone'))
    const whole = /^true$/i.test(get('is all day'))
    const day = (name: string): When | null => {
      const w = dateOf(get(name), here)
      if (!w || w.zone !== 'UTC') return w && (whole ? { ...w, min: null } : w)
      const shown = shownIn(Date.parse(`${w.day}T00:00Z`) + (w.min ?? 0) * 60_000, zone ?? here.tz)
      return whole ? { ...shown, min: null, zone: null } : { ...shown, zone }
    }
    const [start, due] = [day('start date'), day('due date')]
    row.due = due ?? start
    if (due && start && (start.day < due.day || (start.day === due.day && (start.min ?? 0) < (due.min ?? 0)))) row.notBefore = start
    row.repeat = get('repeat') ? ruleOf(get('repeat'), row.due?.day ?? null, here.today) : null
    row.tags = get('tags').split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean)
    row.priority = TICK_PRIORITY[get('priority')] ?? null
    row.done = !!get('status') && get('status') !== '0'
    row.doneAt = day('completed time')
    row.createdAt = day('created time')
    if (get('reminder')) left.add('Reminders')
    put.push({ row, key: row.key, parent: get('parentid') || null })
  }
  return { kind: 'ticktick', rows: nested(put), unread, left: [...left] }
}

// ---- Any other ----

const OUTLOOK = ['subject', 'due date', '% complete', 'date completed']
/** What a table may have and Mayorly has no place for. */
const LEFT: [RegExp, string][] = [[/^reminder|^erinnerung|^rappel|^recordatorio/, 'Reminders'], [/^(?:assignee|assigned to|responsible|owner|zugewiesen an)/, 'Who it is assigned to'], [/^attachments?$/, 'Attached files']]

/** Rows given with the names of their columns, by a file or by whoever picked them. */
export function tableRows(header: string[], records: Record_[], columns: Columns, how: Here & { dayFirst: boolean }, group: string | null): Pick<Read, 'rows' | 'unread' | 'left'> {
  const unread: Unread[] = []
  const unit = columns.estimate === undefined ? 'm' : unitOf(header[columns.estimate] ?? '')
  const percent = columns.status !== undefined && plainName(header[columns.status] ?? '').startsWith('%')
  // Numbers in a column of states: Outlook writes 2 where others write Completed.
  const numbered = header.some((h) => plainName(h) === '% complete')
  const put = records.flatMap((r) => {
    const get = (f: Field) => at(r, columns[f])
    const { title, link } = titled(get('title').replace(/\s*\r?\n\s*/g, ' '))
    if (!title) {
      unread.push({ line: r.line, text: brief(r), why: 'It has no name' })
      return []
    }
    const row: Row = { ...blankRow(title, r.line), notes: get('notes'), group: get('group') || group, section: get('section') || null, link: get('link') || link, key: get('key') || null }
    const repeat = get('repeat')
    if (repeat && !/^(?:no|none|never|false|0|once|nein|non|-|\u5426|\u65e0|\u4e0d\u91cd\u590d)$/i.test(repeat)) row.repeat = /FREQ=|^[RE]RULE/i.test(repeat) ? ruleOf(repeat, null, how.today) : /^(?:yes|true|ja|oui|1|\u662f)$/i.test(repeat) ? { words: 'yes', as: null } : everyOf(repeat, how).repeat
    const day = (f: Field, say: string): When | null => {
      const said = get(f)
      // An empty day in Outlook is 0/0/00.
      if (!said || /^[0/.: -]+$/.test(said)) return null
      if (f === 'due' && comesAgain(said)) {
        const e = everyOf(said, how)
        row.repeat ??= e.repeat
        return e.due
      }
      const w = dateOf(said, how)
      if (!w) unread.push({ line: r.line, text: `${title}: ${said}`, why: `${say} could not be read. The task comes without it` })
      return w
    }
    row.due = day('due', 'The day it is due')
    const time = get('dueTime')
    if (row.due && row.due.min === null && time) row.due.min = dateOf(`${row.due.day} ${time}`, how)?.min ?? null
    row.notBefore = day('notBefore', 'The day it begins')
    if (row.notBefore && row.due && row.notBefore.day === row.due.day && (row.notBefore.min ?? 0) >= (row.due.min ?? 1440)) row.notBefore = null
    row.createdAt = dateOf(get('createdAt'), how)
    const status = get('status')
    const doneAt = get('doneAt')
    row.doneAt = /^[0/.: -]*$/.test(doneAt) ? null : dateOf(doneAt, how)
    const dayDone = status ? dateOf(status, how) : null
    if (dayDone) row.doneAt ??= dayDone
    row.done = row.doneAt !== null || dayDone !== null || (percent ? parseFloat(status) >= 100 || /^1(?:\.0+)?$/.test(status) : numbered && /^\d$/.test(status) ? status === '2' : isDone(status) || (!!doneAt && isDone(doneAt)))
    row.tags = get('tags').split(/[,;|]/).map((t) => t.trim().replace(/^[#@]/, '')).filter(Boolean)
    row.priority = priorityOf(get('priority'))
    if (isDone(get('upNext'))) row.rush = true
    row.estimateMin = minutesOf(get('estimate'), unit)
    const steps = get('checklist')
    if (steps && !/^\d+(?:\/\d+)?$/.test(steps)) row.checklist = stepsOf(/\n/.test(steps) ? steps : steps.replace(/\s*[;|]\s*/g, '\n'))
    return [{ row, key: row.key ?? title, parent: get('parent') || null }]
  })
  // Some name the one above by its number, some by its title.
  const keys = new Set(put.map((x) => x.key))
  const byTitle = new Map(put.map((x) => [x.row.title, x.key]))
  for (const x of put) if (x.parent && !keys.has(x.parent)) x.parent = byTitle.get(x.parent) ?? null
  const left = [...new Set(header.flatMap((h, i) => (records.some((r) => at(r, i) && !/^(?:false|0|off|no)$/i.test(at(r, i))) ? LEFT.filter(([re]) => re.test(plainName(h))).map(([, say]) => say) : [])))]
  return { rows: columns.parent === undefined ? put.map((x) => x.row) : nested(put), unread, left }
}

const isFigure = (cell: string, here: Here) => /^[\d.,%:]+$/.test(cell.trim()) || dateOf(cell, here) !== null
/** Whether a first line is one of names, in whatever language, or a task already: names are words, all of them, over a column of days or numbers. */
function isHeader(first: string[], rest: Record_[], columns: Columns, here: Here): boolean {
  if (columns.title !== undefined) return true
  if (!first.every((c) => c.trim() && !isFigure(c, here))) return false
  return Object.keys(columns).length > 0 || first.some((_, i) => ((cells) => cells.length > 0 && cells.every((c) => isFigure(c, here)))(rest.slice(0, 30).map((r) => r.cells[i] ?? '').filter((c) => c.trim())))
}

/** Which column has the titles in a table that does not say: the one with the most different words. */
function wordiest(records: Record_[], n: number): number {
  const score = (i: number) => {
    const cells = records.slice(0, 200).map((r) => (r.cells[i] ?? '').trim())
    const words = cells.filter((c) => /\p{L}{2}/u.test(c) && !/^\w+:\/\//.test(c))
    return new Set(words).size + Math.min(40, words.join('').length / Math.max(1, words.length)) / 100
  }
  return [...Array(n).keys()].reduce((a, b) => (score(b) > score(a) ? b : a), 0)
}

/** What the person says of a table read before: which column is which, and which way round its dates are. */
export interface Choice {
  columns?: Columns
  dayFirst?: boolean
}

/** A table, or null for a text that is none. `sure`: the file's name says that it is one. */
export function readTable(text: string, fileName: string, here: Here, sure: boolean, choice: Choice = {}): Read | null {
  const records = parseCsv(text)
  if (!records.length) return sure ? { kind: 'csv', rows: [], unread: [], left: [], problem: 'There is nothing in it.' } : null
  const upper = records[0].cells.map((c) => c.trim().toUpperCase())
  if (upper.includes('TYPE') && upper.includes('CONTENT') && !choice.columns) return todoist(records, fileName, here)
  // TickTick's own words stand before its table, and its own names in it.
  const tick = records.slice(0, 15).findIndex((r) => ((h) => h.includes('list name') && h.includes('title') && h.includes('status'))(r.cells.map((c) => c.trim().toLowerCase())))
  if (tick >= 0 && !choice.columns) return ticktick(records, tick, here)

  // Some write a line or two of their own before the names.
  let head = records.slice(0, 15).findIndex((r) => r.cells.length > 1 && ((c) => c.title !== undefined && Object.keys(c).length > 1)(columnsOf(r.cells)))
  const named = head >= 0
  if (!named) head = 0
  const first = records[head]
  const cols = columnsOf(first.cells)
  if (!named && !sure) return null
  const width = Math.max(...records.slice(head).map((r) => r.cells.length))
  // One column is a list, with or without a name over it.
  if (width < 2) return { kind: 'csv', unread: [], left: [], rows: records.slice(cols.title === undefined ? 0 : head + 1).map((r) => ({ ...blankRow(titled(at(r, 0)).title, r.line), group: fileGroup(fileName) })).filter((r) => r.title) }
  const headed = isHeader(first.cells, records.slice(head + 1), cols, here)
  const header = Array.from({ length: width }, (_, i) => (headed && plainCell(first.cells[i] ?? '').trim()) || `Column ${i + 1}`)
  // OmniFocus CSV includes the projects themselves. Asana and ClickUp label a few columns of their own.
  const omni = upper.includes('TASK ID') && upper.includes('TYPE') && upper.includes('FLAGGED')
  const body = records.slice(headed ? head + 1 : head).filter((r) => !omni || !/^(project|folder|context|group)$/i.test(at(r, upper.indexOf('TYPE'))))
  const columns: Columns = choice.columns ?? { ...cols, title: cols.title ?? wordiest(body, width) }
  if (!choice.columns && upper.includes('TASK ID')) {
    for (const [field, name] of Object.entries({ section: 'SECTION/COLUMN', link: 'TASK LINK', notes: 'TASK CONTENT', doneAt: 'DATE CLOSED', parent: 'PARENT TASK ID', estimate: 'TIME ESTIMATED' })) {
      if (upper.includes(name)) columns[field as Field] = upper.indexOf(name)
    }
  }
  const days = body.flatMap((r) => (['due', 'notBefore', 'doneAt', 'createdAt'] as const).map((f) => at(r, columns[f])))
  const dayFirst = choice.dayFirst ?? dayFirstOf(days) ?? false
  const names = header.map(plainName)
  const kind: Kind = OUTLOOK.every((n) => names.includes(n)) ? 'outlook' : 'csv'
  const got = tableRows(header, body, columns, { ...here, dayFirst }, kind === 'outlook' || columns.group !== undefined ? null : fileGroup(fileName))
  if (omni) {
    const lines = new Map(body.map((r) => [r.line, r]))
    for (const row of got.rows) {
      const r = lines.get(row.line)!
      if (isDone(at(r, upper.indexOf('FLAGGED')))) row.priority = 'high'
      const context = at(r, upper.indexOf('CONTEXT'))
      if (context && !row.tags.includes(context)) row.tags.push(context)
    }
  }
  return { kind, ...got, table: { header, sample: body.slice(0, 3).map((r) => header.map((_, i) => plainCell(r.cells[i] ?? '').trim())), columns, dayFirst: bothWays(days) ? dayFirst : null } }
}
