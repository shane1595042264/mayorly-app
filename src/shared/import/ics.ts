import { dateOf, realZone, ruleOf } from './dates'
import { blankRow, nested, noted, titled, type Here, type Priority, type Read, type Row, type Unread, type When } from './rows'

// Reminders and other to-dos as an iCalendar file (pure): the VTODO of RFC 5545, which Apple's Reminders writes with File,
// Export, one list a file. The fields and their rules are the RFC's; that Apple puts the list's name into X-WR-CALNAME and
// a subtask's parent into RELATED-TO is from memory.

interface Prop {
  name: string
  params: Record<string, string>
  value: string
  line: number
}

/** The lines of a file, those that were folded joined again, each cut into name, parameters and value. */
function propsOf(text: string): Prop[] {
  const lines: { text: string; line: number }[] = []
  text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/).forEach((l, i) => {
    if (/^[ \t]/.test(l) && lines.length) lines.at(-1)!.text += l.slice(1)
    else if (l.trim()) lines.push({ text: l, line: i + 1 })
  })
  return lines.flatMap(({ text: l, line }) => {
    const m = /^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^";:]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):([\s\S]*)$/.exec(l)
    if (!m) return []
    const params = Object.fromEntries([...m[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:]*)/g)].map((p) => [p[1].toUpperCase(), p[2].replace(/^"|"$/g, '')]))
    return [{ name: m[1].toUpperCase(), params, value: m[3], line }]
  })
}

const words = (v: string) => v.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c)).trim()

/** RFC 5545, 3.8.1.9: 1 to 4 is high, 5 is medium, 6 to 9 is low, 0 is none. */
const priority = (v: string): Priority | null => ((n) => (n >= 1 && n <= 4 ? 'high' : n === 5 ? 'medium' : n > 5 && n <= 9 ? 'low' : null))(Number(v))

/** A calendar file's to-dos, or null for a text that is none. */
export function readIcs(text: string, group: string | null, here: Here): Read | null {
  if (!/^\ufeff?\s*BEGIN:VCALENDAR/i.test(text)) return null
  const unread: Unread[] = []
  const left = new Set<string>()
  const put: { row: Row; key: string | null; parent: string | null }[] = []
  let name = group
  let events = 0
  let firstEvent = 0
  /** What is open, the innermost last: an alarm inside a to-do has fields of its own. */
  const open: string[] = []
  let it: Prop[] = []
  for (const p of propsOf(text)) {
    if (p.name === 'BEGIN') {
      open.push(p.value.toUpperCase())
      if (open.at(-1) === 'VTODO') it = [p]
      if (open.at(-1) === 'VEVENT' && ++events === 1) firstEvent = p.line
      if (open.at(-1) === 'VALARM' && open.includes('VTODO')) left.add('Reminders')
      continue
    }
    if (p.name === 'END') {
      if (open.pop() === 'VTODO') {
        const { row, parent } = todoOf(it, here)
        if (row) put.push({ row, key: row.key, parent })
        else unread.push({ line: it[0].line, text: words(it.find((x) => x.name === 'DESCRIPTION')?.value ?? '').slice(0, 120), why: 'It has no name' })
      }
      continue
    }
    if (open.at(-1) === 'VTODO') it.push(p)
    else if (p.name === 'X-WR-CALNAME' && open.length === 1) name = words(p.value) || name
  }
  if (events) unread.push({ line: firstEvent, text: events === 1 ? 'An event' : `${events} events`, why: 'An event belongs on the calendar, not on a list' })
  const rows = nested(put).map((r) => ({ ...r, group: name }))
  return { kind: 'ics', rows, unread, left: [...left], ...(rows.length ? {} : { problem: 'There are no to-dos in this calendar file.' }) }
}

function todoOf(props: Prop[], here: Here): { row: Row | null; parent: string | null } {
  const get = (name: string) => props.find((p) => p.name === name)
  const { title, link } = titled(words(get('SUMMARY')?.value ?? ''))
  // A parent is what RELATED-TO names unless it says otherwise.
  const parent = props.find((p) => p.name === 'RELATED-TO' && (p.params.RELTYPE ?? 'PARENT').toUpperCase() === 'PARENT')?.value ?? null
  if (!title) return { row: null, parent }
  const day = (name: string): When | null => {
    const p = get(name)
    const w = p ? dateOf(p.value, here) : null
    // A zone the file names in words this machine does not know is taken for the person's own.
    return w && w.min !== null && !w.zone ? { ...w, zone: realZone(p!.params.TZID) } : w
  }
  const due = day('DUE')
  const from = day('DTSTART')
  const url = get('URL') ? words(get('URL')!.value) : null
  const row: Row = {
    ...blankRow(title, props[0].line), due,
    // Reminders puts the same moment into both.
    notBefore: from && !(due && from.day === due.day) ? from : null,
    notes: noted(words(get('DESCRIPTION')?.value ?? ''), link && url ? link : null), link: url ?? link,
    tags: props.filter((p) => p.name === 'CATEGORIES').flatMap((p) => p.value.split(/(?<!\\),/).map(words)).filter(Boolean),
    priority: priority(get('PRIORITY')?.value ?? ''),
    done: /^(?:COMPLETED|CANCELLED)$/i.test(get('STATUS')?.value ?? '') || !!get('COMPLETED') || get('PERCENT-COMPLETE')?.value === '100',
    doneAt: day('COMPLETED'), createdAt: day('CREATED'), key: get('UID')?.value.trim() || null,
  }
  const rule = get('RRULE')
  if (rule) row.repeat = ruleOf(rule.value, due?.day ?? from?.day ?? null, here.today)
  return { row, parent }
}
