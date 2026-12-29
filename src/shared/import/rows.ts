import type { ChoreRepeat, TaskPlace } from '../../core/index'
import type { Step } from '../lines'

// What every reader of a file from another app gives back (pure): its tasks in one shape, what kind of file it was, and
// what could not be read. What becomes of them in Mayorly is `plan.ts`.

/** A day somebody's clock showed, with or without a time of it. `zone` is where, when the file says: null is where the person is. */
export interface When {
  /** YYYY-MM-DD */
  day: string
  /** Minutes from midnight; null for the whole day. */
  min: number | null
  zone: string | null
}

export type Priority = 'high' | 'medium' | 'low'

export interface Repeating {
  /** How the file says it, or its rule in words. */
  words: string
  /** The same as a chore repeats; null where a chore cannot. */
  as: ChoreRepeat | null
}

export interface Row {
  title: string
  notes: string
  due: When | null
  notBefore: When | null
  checklist: Step[]
  /** The project or the list it is in. */
  group: string | null
  /** Parent shared by projects that can fit together in one ledger when the shelf is full. */
  area?: string | null
  /** The section, heading, column or folder between the two: a section of the ledger it goes into. */
  section: string | null
  tags: string[]
  priority: Priority | null
  /** Ahead of everything else, which only Mayorly's own files say. */
  rush?: boolean
  estimateMin: number | null
  /** Set aside without a date, distinct from an ordinary unscheduled task. */
  someday?: boolean
  done: boolean
  doneAt: When | null
  createdAt: When | null
  repeat: Repeating | null
  /** When it rings by itself, and where: only Reminders says either. */
  remindAt?: When | null
  place?: TaskPlace | null
  link: string | null
  /** What the file itself knows it by, where it does: the same task in tomorrow's copy of the file has it too. */
  key: string | null
  /** Its line in the file, from 1; 0 where a file has none worth naming. */
  line: number
}

export const blankRow = (title: string, line = 0): Row => ({
  title, notes: '', due: null, notBefore: null, checklist: [], group: null, section: null, tags: [], priority: null, estimateMin: null, done: false, doneAt: null, createdAt: null, repeat: null, link: null, key: null, line,
})

/** Something in the file that did not become a task, and why. */
export interface Unread {
  line: number
  text: string
  why: string
}

export type Kind = 'enex' | 'todoist' | 'ticktick' | 'outlook' | 'things' | 'google' | 'ics' | 'csv' | 'json' | 'markdown' | 'text' | 'taskpaper' | 'reminders' | 'mayorly' | 'none'

/** What each is called on the screen. */
export const KIND_NAMES: Record<Kind, string> = {
  enex: 'Evernote', todoist: 'Todoist', ticktick: 'TickTick', outlook: 'Outlook or Microsoft To Do', things: 'Things', google: 'Google Tasks', ics: 'Reminders (ICS)', csv: 'A table (CSV)', json: 'JSON', markdown: 'Markdown', text: 'A list', taskpaper: 'TaskPaper', reminders: 'Apple Reminders', mayorly: 'Mayorly', none: 'Nothing to read',
}

/** What a column of a table can be. */
export const FIELDS = ['title', 'notes', 'group', 'section', 'due', 'dueTime', 'notBefore', 'estimate', 'priority', 'upNext', 'tags', 'checklist', 'repeat', 'status', 'doneAt', 'createdAt', 'link', 'key', 'parent'] as const
export type Field = (typeof FIELDS)[number]
/** Which column each is in, from 0. */
export type Columns = Partial<Record<Field, number>>

/** A table whose columns had to be guessed, for the person to put right. */
export interface Table {
  header: string[]
  /** The first few rows, as they are. */
  sample: string[][]
  columns: Columns
  /** The dates can be read both ways round, and this is the way they were: 30/12 (true) or 12/30. Null when only one way fits. */
  dayFirst: boolean | null
}

/** What `read` makes of a file or a pasted text. */
export interface Read {
  kind: Kind
  rows: Row[]
  unread: Unread[]
  /** What the file has and Mayorly has no place for, in a word or two each: "Reminders". */
  left: string[]
  table?: Table
  /** Mayorly's own data, as it is in the file: the shell takes it in whole (sync/merge or sync/replace), no row of it is made here. */
  state?: unknown
  /** Why there is nothing to read, in a sentence. */
  problem?: string
}

/** Where and when the person is: a file says "tomorrow", or 14:00 with no zone. */
export interface Here {
  /** YYYY-MM-DD */
  today: string
  tz: string
}

/** The most tasks one import takes: every device of the account keeps them all. */
export const MOST_ROWS = 5000

/** Several files read together: one Todoist project is one file. */
export function joined(reads: Read[]): Read {
  const some = reads.filter((r) => r.rows.length || r.unread.length)
  if (some.length < 2) return some[0] ?? reads.find((r) => r.state) ?? reads[0] ?? { kind: 'none', rows: [], unread: [], left: [], problem: 'There is nothing in it.' }
  const kinds = new Set(some.map((r) => r.kind))
  const rows = some.flatMap((r) => r.rows)
  const unread = some.flatMap((r) => r.unread)
  if (rows.length > MOST_ROWS) unread.push({ line: 0, text: `${rows.length - MOST_ROWS} more`, why: `One import takes ${MOST_ROWS} tasks at most` })
  return {
    kind: kinds.size === 1 ? some[0].kind : 'text',
    rows: rows.slice(0, MOST_ROWS), unread,
    left: [...new Set(some.flatMap((r) => r.left))],
  }
}

const squeezed = (x: string) => x.replace(/\s+/g, ' ').trim()

/** A title in one line; a Markdown link in it gives its words, and the link by itself. */
export function titled(text: string): { title: string; link: string | null } {
  let link: string | null = null
  const title = squeezed(text.replace(/!?\[([^\]]+)\]\((\w[\w+.-]*:[^\s)]+)[^)]*\)/g, (_, words: string, to: string) => {
    link ??= to
    return words
  }).replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2'))
  return title ? { title, link } : { title: squeezed(text), link }
}

/** Parts of notes under one another, the empty ones left out. */
export const noted = (...parts: (string | null | undefined)[]): string => parts.map((p) => p?.replace(/\r\n?/g, '\n').trim()).filter(Boolean).join('\n\n')

/** A task that stands under another one goes on that one's checklist, its own steps under it, and nothing it says is lost: its day in the line, its notes with the other's. */
export function under(parent: Row, child: Row, depth = 0): void {
  const day = child.due && !child.done ? ` (due ${child.due.day})` : ''
  parent.checklist.push({ text: `${child.title}${day}`, done: child.done, depth }, ...child.checklist.map((s) => ({ ...s, depth: depth + 1 + s.depth })))
  const says = noted(child.notes, child.link)
  if (says) parent.notes = noted(parent.notes, `${child.title}: ${says}`)
}

/** Tasks that name the one they are under, each under it, however deep; one whose parent is not in the file stands by itself. */
export function nested(all: { row: Row; key: string | null; parent: string | null }[]): Row[] {
  const byKey = new Map(all.filter((x) => x.key).map((x) => [x.key!, x]))
  const above = (x: (typeof all)[number]) => (x.parent && x.parent !== x.key ? byKey.get(x.parent) : undefined)
  /** The one it is under in the end, and how far; itself when it is under none, or under itself by way of others. */
  const top = (x: (typeof all)[number]) => {
    let [at, depth] = [x, 0]
    for (let up = above(at); up; up = above(at)) {
      if (up === x || depth > 20) return { at: x, depth: 0 }
      at = up
      depth++
    }
    return { at, depth }
  }
  const kids = new Map<(typeof all)[number], (typeof all)[number][]>()
  for (const x of all) {
    const up = above(x)
    if (up && top(x).at !== x) kids.set(up, [...(kids.get(up) ?? []), x])
  }
  const put = (parent: Row, x: (typeof all)[number], depth: number) => {
    under(parent, x.row, depth)
    for (const k of kids.get(x) ?? []) put(parent, k, depth + 1)
  }
  return all.filter((x) => top(x).at === x).map((x) => {
    for (const k of kids.get(x) ?? []) put(x.row, k, 0)
    return x.row
  })
}
