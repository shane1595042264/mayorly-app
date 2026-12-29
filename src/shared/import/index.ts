import { LOG_COLUMNS } from '../export'
import { evernote } from './exports'
import { readIcs } from './ics'
import { readJson } from './json'
import { readReminders } from './reminders'
import { fileTitle, readTable, type Choice } from './table'
import { readText } from './text'
import { MOST_ROWS, type Here, type Read } from './rows'

// Moving in (pure): a file or a pasted text from another app, read as tasks. `read` finds out what it is by what is in it,
// and by its name where that says more; `plan.ts` works out what the rows come to here, and `deck/ImportCard.tsx` shows it
// before anything is made.

export * from './rows'
export * from './plan'
export * from './paste'
export { remindersOf, remindersWord, type RemindersRead } from './reminders'
export type { Choice } from './table'

/** What the picker offers. archive.ts opens ZIP and XLSX before the text reaches read. */
export const IMPORT_TYPES = ['csv', 'tsv', 'txt', 'md', 'markdown', 'taskpaper', 'json', 'ics', 'xlsx', 'xls', 'zip', 'enex']
/** A list of tasks is never this big: 32 MB. */
export const IMPORT_BYTES = 32 * 1024 * 1024

/** A file as the shell hands it over, or what was pasted, with no name. */
export interface ImportFile {
  name: string
  text: string
}

/** What Windows-1252 has where Latin-1 has nothing, 0x80 to 0x9f. By hand: some versions of Node give bytes back for it. */
const WESTERN = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'

/** A file's bytes as text: UTF-8, UTF-16 where it begins as such, and what Excel and Outlook write on a computer set to Chinese or to a western language. */
export function textOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Not UTF-8. Chinese comes in pairs of bytes above 127, so its runs of them are even; an umlaut mostly stands alone.
    const runs: number[] = []
    bytes.forEach((b, i) => {
      if (b < 0x80) return
      if (i > 0 && bytes[i - 1] >= 0x80) runs[runs.length - 1]++
      else runs.push(1)
    })
    if (runs.filter((n) => n % 2 === 0).length > runs.length * 0.8) return new TextDecoder('gb18030').decode(bytes)
    return Array.from(bytes, (b) => (b >= 0x80 && b < 0xa0 ? WESTERN[b - 0x80] : String.fromCharCode(b))).join('')
  }
}

const none = (problem: string): Read => ({ kind: 'none', rows: [], unread: [], left: [], problem })

/** What a file or a pasted text is, and the tasks in it. `choice`: what the person said of a table's columns after seeing them. */
export function read(text: string, fileName: string, here: Here, choice: Choice = {}): Read {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1].toLowerCase() ?? ''
  const start = text.replace(/^\ufeff/, '').trimStart()
  if (ext === 'zip' || (start.startsWith('PK\u0003\u0004') && !/^xls|^ods|^numbers/.test(ext))) return none('This is a zip file. Open it first, then choose the files inside it.')
  if (/^(?:xlsx?|ods|numbers)$/.test(ext) || start.startsWith('PK')) return none('This is a spreadsheet. Save it as CSV first, then choose that.')
  if (!start) return none('There is nothing in it.')
  if (start.slice(0, 4000).includes('\u0000')) return none('This is not a file with text in it.')
  const enex = ext === 'enex' || /<en-export\b/i.test(start.slice(0, 2000))
  if (!enex && /^<(?:\?xml|!doctype|html|opml)/i.test(start)) return none('This is a web page or an XML file. Mayorly reads CSV, JSON, ICS, Markdown and plain text.')
  if (start.startsWith(`${LOG_COLUMNS.join(',')}\r`) || start.startsWith(`${LOG_COLUMNS.join(',')}\n`)) return none('This is Mayorly\'s time log. It says when you worked on what, and has no tasks in it to bring in.')

  const got = enex ? evernote(start, here) : /^[{[]/.test(start) && !/^\[[ xX]?\]\s/.test(start) ? readReminders(start, here) ?? readJson(start, here, choice) : null
  if (!got && ext === 'json') return none('This JSON file is broken: it ends or begins in the wrong place.')
  const all = got ?? readIcs(text, fileTitle(fileName), here) ?? (/^(?:md|markdown|taskpaper)$/.test(ext) ? null : readTable(text, fileName, here, /^(?:csv|tsv|tab)$/.test(ext), choice)) ?? readText(text, fileName, here)
  if (all.rows.length > MOST_ROWS) {
    const over = all.rows.length - MOST_ROWS
    return { ...all, rows: all.rows.slice(0, MOST_ROWS), unread: [...all.unread, { line: 0, text: `${over} more`, why: `One import takes ${MOST_ROWS} tasks at most` }] }
  }
  return all
}
