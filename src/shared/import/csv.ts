// CSV as people's files have it (pure): RFC 4180, and what Excel, Outlook and hand-made ones do beside it. Written by one
// of ours too (`shared/export.ts`).

export interface Record_ {
  cells: string[]
  /** The line it begins on, from 1. */
  line: number
}

const MARKS = [',', ';', '\t', '|']

/** The records of a text cut at one mark; `loose` are quotes known to open nothing. */
function cutAt(text: string, mark: string, loose: Set<number>): { records: Record_[]; open: number | null } {
  const records: Record_[] = []
  let [cells, cell, line, begun] = [[] as string[], '', 1, 1]
  let quoted: number | null = null
  let fresh = true
  const endCell = () => {
    cells.push(cell)
    cell = ''
    fresh = true
  }
  const endRecord = () => {
    endCell()
    // An empty line is no record of one empty cell.
    if (cells.length > 1 || cells[0].trim()) records.push({ cells, line: begun })
    cells = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const brk = c === '\n' || (c === '\r' && text[i + 1] !== '\n')
    if (brk) line++
    if (quoted !== null) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = null
      else if (c !== '\r') cell += c
      else if (brk) cell += '\n'
    } else if (c === '"' && fresh && !loose.has(i)) {
      quoted = i
      cell = ''
      fresh = false
    } else if (c === mark) endCell()
    else if (brk) {
      endRecord()
      begun = line
    } else if (c !== '\r') {
      cell += c
      // Some write a space behind the mark and the quote after that.
      if (c !== ' ') fresh = false
    }
  }
  if (quoted !== null) return { records, open: quoted }
  if (cell || cells.length) endRecord()
  return { records, open: null }
}

/** A quote that nothing closes would take the rest of the file for one cell: it is a mark like any other then. */
function records(text: string, mark: string): Record_[] {
  const loose = new Set<number>()
  for (;;) {
    const { records: got, open } = cutAt(text, mark, loose)
    if (open === null || loose.size > 200) return got
    loose.add(open)
  }
}

/** Which mark a table is cut at: the one that cuts the most of its first rows into the same number of cells. */
export function markOf(text: string): string {
  const said = /^sep=(.)\r?\n/i.exec(text)
  if (said) return said[1]
  const head = text.slice(0, 20_000)
  const scored = MARKS.map((mark) => {
    const counts = cutAt(head, mark, new Set()).records.slice(0, 30).map((r) => r.cells.length)
    const most = counts.length ? Math.max(...counts) : 1
    const alike = counts.filter((n) => n === most).length
    return { mark, score: most < 2 ? 0 : alike / counts.length + most / 100 }
  })
  return scored.reduce((a, b) => (b.score > a.score ? b : a)).score > 0 ? scored.reduce((a, b) => (b.score > a.score ? b : a)).mark : ','
}

/** A text as a table: commas, semicolons or tabs, line breaks and marks inside quotes, whatever ends its lines. */
export function parseCsv(text: string, mark?: string): Record_[] {
  const plain = text.replace(/^\ufeff/, '')
  const by = mark ?? markOf(plain)
  const said = /^sep=.\r?\n/i.exec(plain)
  return records(said ? plain.slice(said[0].length) : plain, by).map((r) => (said ? { ...r, line: r.line + 1 } : r))
}

/**
 * Rows as CSV: every cell that needs it in quotes, lines ending as RFC 4180 has them. What begins with =, +, - or @ is a
 * formula to Excel, whoever wrote it, and a title came from anywhere: such a cell gets the apostrophe that makes it text.
 */
export function csvOf(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return ''
    if (typeof v === 'number') return String(v)
    const safe = /^[=+\-@\t]/.test(v) ? `'${v}` : v
    return /[",\r\n]|^\s|\s$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return rows.map((r) => r.map(cell).join(',') + '\r\n').join('')
}
/** The same apostrophe taken off again as a cell is read. */
export const plainCell = (v: string): string => (/^'[=+\-@\t]/.test(v) ? v.slice(1) : v)
