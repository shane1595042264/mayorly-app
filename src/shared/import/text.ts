import { listOf, type Listed } from '../lines'
import { dateOf, everyOf, minutesOf } from './dates'
import { blankRow, titled, type Here, type Kind, type Read, type Row, type Unread } from './rows'

// Lists as text (pure): Markdown, TaskPaper, and whatever was copied out of a note, a mail or another app. The list itself
// is read by `shared/lines.ts`; here it is what a line says of itself beside its words.
//
// How each is known. TaskPaper: its user's guide as it is remembered ("Home:" a project, "- " a task, "@done(2026-12-28)" a
// tag with a value). The marks of the Obsidian Tasks plugin, one small picture before a day, are from memory too; so is
// what Things puts on the clipboard, a line a task with "- [ ]" before it and its notes right behind.

const TAG = /(^|\s)@([\p{L}][\p{L}\p{N}_-]*)(?:\(([^)]*)\))?(?=\s|$|[,.;])/gu
/** What the plugin writes before a day: due, scheduled, start, done, created, and what repeats. */
const PICTURES: [RegExp, string][] = [
  [/[\u{1F4C5}\u{1F4C6}\u{1F5D3}]\ufe0f?\s*(\d{4}-\d\d-\d\d)/u, 'due'], [/[\u23f3\u231b]\ufe0f?\s*(\d{4}-\d\d-\d\d)/u, 'start'], [/\u{1F6EB}\ufe0f?\s*(\d{4}-\d\d-\d\d)/u, 'start'], [/\u2705\ufe0f?\s*(\d{4}-\d\d-\d\d)/u, 'done'], [/\u274c\ufe0f?\s*(\d{4}-\d\d-\d\d)/u, 'done'], [/\u2795\ufe0f?\s*(\d{4}-\d\d-\d\d)/u, 'created'],
  [/\u{1F501}\ufe0f?\s*(every[a-z0-9 ,!]*)/iu, 'repeat'], [/([\u{1F53A}\u23eb])\ufe0f?/u, 'high'], [/(\u{1F53C})\ufe0f?/u, 'medium'], [/([\u{1F53D}\u23ec])\ufe0f?/u, 'low'],
]

/** A row out of a line and what stands under it; what it says of itself is taken out of its words. */
function rowOf(x: Listed, here: Here, unread: Unread[]): Row {
  const row: Row = { ...blankRow(x.title, x.line), done: x.done, checklist: x.steps, notes: x.notes, group: x.group, section: x.section }
  const said = (name: string, value: string): boolean => {
    const day = () => {
      const w = dateOf(value, here)
      if (!w && value) unread.push({ line: x.line, text: `${x.title}`, why: `The day of @${name} could not be read` })
      return w
    }
    if (/^(?:due|deadline)$/.test(name) && value) row.due = day() ?? row.due
    else if (/^(?:start|defer|scheduled|not_?before)$/.test(name) && value) row.notBefore = day() ?? row.notBefore
    else if (/^(?:done|completed|cancelled|canceled)$/.test(name)) {
      row.done = true
      row.doneAt = value ? day() : null
    } else if (name === 'created' && value) row.createdAt = day()
    else if (/^(?:repeat|every)$/.test(name) && value) row.repeat = everyOf(/^every/i.test(value) ? value : name === 'every' ? `every ${value}` : value, here).repeat
    else if (/^(?:estimate|est|duration)$/.test(name) && value) row.estimateMin = minutesOf(value)
    else if (/^(?:rush|upnext)$/.test(name) && !value) row.rush = true
    else if (/^(?:flagged|high)$/.test(name) && !value) row.priority = 'high'
    else if (/^(?:medium|low)$/.test(name) && !value) row.priority = name as 'medium' | 'low'
    else if (name === 'priority' && /^(?:[1-3]|high|medium|low)$/i.test(value)) row.priority = ({ 1: 'high', 2: 'medium', 3: 'low' } as const)[value] ?? (value.toLowerCase() as 'high')
    else return false
    return true
  }
  let title = x.title
  for (const [re, name] of PICTURES) {
    const m = re.exec(title)
    if (m && said(name, /^(?:high|medium|low)$/.test(name) ? '' : m[1].trim())) title = title.replace(m[0], ' ')
  }
  title = title.replace(TAG, (all, space: string, name: string, value: string | undefined) => {
    if (said(name.toLowerCase(), (value ?? '').trim())) return space
    // "@home" is a tag of theirs; "@home(2)" and a name in the middle of a sentence stay as they are.
    if (value !== undefined || !tagged(title, all)) return all
    row.tags.push(name)
    return space
  })
  // "#errand" at the end of a line, never in the middle, where it may be a word of it.
  for (let m; (m = /\s#([\p{L}][\p{L}\p{N}_/-]*)\s*$/u.exec(title)); title = title.slice(0, m.index)) row.tags.unshift(m[1])
  // One of those signs with a stroke before it was meant as it stands: so does Markdown, and Mayorly's own export.
  const t = titled(title.replace(/\\([@#])/g, '$1'))
  return { ...row, title: t.title || x.title, link: t.link }
}
/** Whether a tag stands where tags do: behind the words, with nothing after it but others of its kind. */
const tagged = (title: string, tag: string) => /^(?:\s*[@#][\p{L}\p{N}_/-]+(?:\([^)]*\))?)*\s*$/u.test(title.slice(title.lastIndexOf(tag) + tag.length))

const isPaper = (text: string) => /^\t*- .*\s@\p{L}+/mu.test(text) && /^\t*[^\s-].*:(?:\s+@.*)?$/m.test(text)

/** A text with one thing a line. Any text is one: how much of it are tasks is for the person to see. */
export function readText(text: string, fileName: string, here: Here): Read {
  const paper = /\.taskpaper$/i.test(fileName) || (!/\.(?:md|markdown)$/i.test(fileName) && isPaper(text))
  const kind: Kind = paper ? 'taskpaper' : /\.(?:md|markdown)$/i.test(fileName) || /^#{1,6}\s|^\s*[-*+]\s+\[[ xX]\]\s/m.test(text) ? 'markdown' : 'text'
  const unread: Unread[] = []
  // What stands between --- at the top of a Markdown file is about the file.
  const front = kind === 'markdown' ? /^\ufeff?---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text) : null
  const body = front ? front[0].replace(/[^\n]/g, '') + text.slice(front[0].length) : text
  const rows = listOf(paper ? projects(body) : body).map((x) => rowOf(x, here, unread))
  for (const r of rows) if (paper && r.group === 'Archive') r.done = true
  return rows.length ? { kind, rows, unread, left: [] } : { kind: 'none', rows, unread, left: [], problem: 'There is nothing in it.' }
}

/** TaskPaper's projects as headings: "Home:" with nothing before it, and one further in inside it. */
const projects = (text: string) =>
  text.split(/\r\n|\n|\r/).map((l) => {
    const m = /^(\t*)([^\s-].*?):(?:\s+@.*)?\s*$/.exec(l)
    return m ? `${'#'.repeat(Math.min(6, m[1].length + 1))} ${m[2]}` : l
  }).join('\n')
