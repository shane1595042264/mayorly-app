import { describe, expect, it } from 'vitest'
import { csvOf, parseCsv } from './csv'
import { joined, read, textOf, type Row } from './index'

/** A Monday. */
const here = { today: '2026-12-28', tz: 'America/Chicago' }
const from = (text: string, name = '') => read(text, name, here)
/** A row without what is empty in it. */
const says = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== 'line' && v !== null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)))
const day = (d: string, min: number | null = null, zone: string | null = null) => ({ day: d, min, zone })
const step = (text: string, done = false, depth = 0) => ({ text, done, depth })

describe('CSV', () => {
  const cells = (text: string) => parseCsv(text).map((r) => r.cells)
  it('has commas, quotes and line breaks inside its cells', () => {
    expect(cells('a,b\r\n"x, y","he said ""no"""\r\n"one\r\ntwo",z\r\n')).toEqual([['a', 'b'], ['x, y', 'he said "no"'], ['one\ntwo', 'z']])
    expect(parseCsv('a,b\n"one\ntwo",z\nc,d').map((r) => r.line)).toEqual([1, 2, 4])
  })
  it('is cut at semicolons, tabs and what it says itself', () => {
    expect(cells('a;b\n1,5;c')).toEqual([['a', 'b'], ['1,5', 'c']])
    expect(cells('a\tb\nx, y\tc')).toEqual([['a', 'b'], ['x, y', 'c']])
    expect(parseCsv('sep=;\r\na;b')).toEqual([{ cells: ['a', 'b'], line: 2 }])
  })
  it('does not mind a mark before it, empty lines, or any end of line', () => {
    expect(cells('\ufeffa,b\r\rc,d\r')).toEqual([['a', 'b'], ['c', 'd']])
    expect(cells('')).toEqual([])
  })
  it('loses nothing to a quote that nothing closes', () => {
    expect(cells('a,b\n"5 inch pot,c\nd,e')).toEqual([['a', 'b'], ['"5 inch pot', 'c'], ['d', 'e']])
    expect(cells('a,b\npot 5" wide,c')).toEqual([['a', 'b'], ['pot 5" wide', 'c']])
  })
  it('is written so that it reads the same, and so that no title is a formula', () => {
    const rows = [['a, b', 'c "d"', 'e\nf'], ['=1+1', '-5 degrees', ''], ['+1', '@home', ' x ']]
    expect(csvOf(rows)).toContain("'=1+1,'-5 degrees,\r\n")
    expect(csvOf([['x', 5, null]])).toBe('x,5,\r\n')
    expect(cells(csvOf(rows))[0]).toEqual(rows[0])
  })
})

describe('Todoist', () => {
  const file = [
    'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG',
    'meta,view_style=list,,,,,,,,,,,,',
    'task,Water the ferns @garden,"Not too much,\nthey rot",1,1,Sam (1),,every Sunday at 9am,en,America/Chicago,,None,,',
    'task,Plan the picnic,,4,1,Sam (1),,Dec 30 2026 14:00,en,Europe/Berlin,45,minute,2027-01-02,en',
    'task,Bread,,4,2,Sam (1),,,en,,,,,',
    'task,Rye,sliced,4,3,Sam (1),,Dec 29 2026,en,,,,,',
    'note,"Somebody brings [[file {""file_name"": ""map.pdf"", ""file_url"": ""https://example.com/map.pdf""}]]",,,,Sam (1),,,,,,,,',
    ',,,,,,,,,,,,,',
    'section,Kitchen,,,,,,,,,,,,',
    'task,* [Oven](https://example.com/oven) @home @deep_clean,,2,1,Sam (1),Kim (2),30 Dez,de,,,,,',
    'task,Fix the tap,,3,1,Sam (1),,some day soon,en,,,,,',
  ].join('\r\n')
  const got = from(file, 'Home [2203306141].csv')
  it('gives its tasks with everything on them', () => {
    expect(got.kind).toBe('todoist')
    expect(got.rows.map(says)).toEqual([
      { title: 'Water the ferns', notes: 'Not too much,\nthey rot', group: 'Home', tags: ['garden'], priority: 'high', repeat: { words: 'every Sunday at 9am', as: { every: 'week', n: 1, days: [0] } } },
      { title: 'Plan the picnic', group: 'Home', due: day('2027-01-02'), notBefore: day('2026-12-30', 840, 'Europe/Berlin'), estimateMin: 45, checklist: [step('Bread'), step('Rye (due 2026-12-29)', false, 1)], notes: 'Rye: sliced\n\nSomebody brings\n\nmap.pdf: https://example.com/map.pdf' },
      { title: 'Oven', group: 'Home', section: 'Kitchen', link: 'https://example.com/oven', tags: ['home', 'deep_clean'], priority: 'medium', due: day('2026-12-30') },
      { title: 'Fix the tap', group: 'Home', section: 'Kitchen', priority: 'low' },
    ])
  })
  it('says what it could not read, and what stays behind', () => {
    expect(got.unread).toEqual([{ line: 12, text: 'Fix the tap: some day soon', why: 'Its date could not be read. The task comes without one' }])
    expect(got.left).toEqual(['Attached files', 'Who it is assigned to'])
  })
})

describe('TickTick', () => {
  const head = '"Folder Name","List Name","Title","Kind","Tags","Content","Is Check list","Start Date","Due Date","Reminder","Repeat","Priority","Status","Created Time","Completed Time","Order","Timezone","Is All Day","Is Floating","Column Name","Column Order","View Mode","taskId","parentId"'
  const row = (o: Record<string, string>) => head.split(',').map((h) => `"${(o[h.slice(1, -1)] ?? '').replace(/"/g, '""')}"`).join(',')
  const file = [
    '"Date: 2026-12-28+0000"', '"Version: 7.1"', '"Status: \n0 Normal\n1 Completed\n2 Archived"', head,
    row({ 'List Name': 'Home', Title: 'Dentist', Kind: 'TEXT', Tags: 'health, #teeth', Content: 'Second floor', 'Is Check list': 'N', 'Start Date': '2026-12-30T20:00:00+0000', 'Due Date': '2026-12-30T21:00:00+0000', Reminder: 'PT0S', Priority: '5', Status: '0', Timezone: 'America/Chicago', 'Is All Day': 'false', taskId: 't1' }),
    row({ 'List Name': 'Home', Title: 'Ferns', Kind: 'CHECKLIST', Content: 'The big ones\n\u25abWater\n\u25aaFeed', 'Is Check list': 'Y', 'Start Date': '2026-12-30T06:00:00+0000', 'Due Date': '2026-12-30T06:00:00+0000', Repeat: 'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=WE', Priority: '0', Status: '0', Timezone: 'America/Chicago', 'Is All Day': 'true', taskId: 't2', 'Column Name': 'Plants' }),
    row({ 'List Name': 'Home', Title: 'Call them', Priority: '1', Status: '0', taskId: 't3', parentId: 't1', Content: 'After ten' }),
    row({ 'List Name': 'Home', Title: 'Bins', Priority: '3', Status: '2', 'Completed Time': '2026-12-20T03:00:00+0000', Timezone: 'America/Chicago', taskId: 't4' }),
    row({ 'List Name': 'Home', Title: 'Recipes', Kind: 'NOTE', Status: '0', taskId: 't5' }),
  ].join('\n')
  it('gives its tasks in the clock they were meant in', () => {
    const got = from(file, 'backup.csv')
    expect(got.kind).toBe('ticktick')
    expect(got.rows.map(says)).toEqual([
      { title: 'Dentist', notes: 'Second floor\n\nCall them: After ten', group: 'Home', tags: ['health', 'teeth'], priority: 'high', due: day('2026-12-30', 900, 'America/Chicago'), notBefore: day('2026-12-30', 840, 'America/Chicago'), checklist: [step('Call them')], key: 't1' },
      { title: 'Ferns', notes: 'The big ones', group: 'Home', section: 'Plants', due: day('2026-12-30'), checklist: [step('Water'), step('Feed', true)], repeat: { words: 'every Wednesday', as: { every: 'week', n: 1, days: [3] } }, key: 't2' },
      { title: 'Bins', group: 'Home', priority: 'medium', done: true, doneAt: day('2026-12-19', 1260, 'America/Chicago'), key: 't4' },
    ])
    expect(got.unread).toEqual([{ line: 14, text: 'Recipes', why: 'A note, not a task' }])
    expect(got.left).toEqual(['Reminders'])
  })
})

describe('Outlook and Microsoft To Do', () => {
  it('gives its tasks, the ones done as done', () => {
    const got = from('"Subject","Start Date","Due Date","Reminder On/Off","Reminder Date","Reminder Time","Date Completed","% Complete","Total Work","Actual Work","Categories","Notes","Priority","Status"\r\n"Dentist","12/28/2026","12/30/2026","True","12/30/2026","8:00:00 AM","","0","60","0","Health;Home","Bring the card\r\nand a pen","High","Not Started"\r\n"Bins","0/0/00","0/0/00","False","0/0/00","12:00:00 AM","12/20/2026","1","0","0","","","Normal","Completed"\r\n"Ferns","","","False","","","","0","0","0","","","Low","2"\r\n', 'tasks.csv')
    expect(got.kind).toBe('outlook')
    expect(got.rows.map(says)).toEqual([
      { title: 'Dentist', notes: 'Bring the card\nand a pen', due: day('2026-12-30'), notBefore: day('2026-12-28'), estimateMin: 60, group: 'Health;Home', priority: 'high' },
      { title: 'Bins', done: true, doneAt: day('2026-12-20') },
      { title: 'Ferns', priority: 'low', done: true },
    ])
    expect(got.unread).toEqual([])
    expect(got.left).toEqual(['Reminders'])
  })
})

describe('any other table', () => {
  it('goes by the names of its columns, in whatever language', () => {
    const got = from('Aufgabe;Beschreibung;F\u00e4lligkeitsdatum;Projekt;Priorit\u00e4t;Erledigt\nZahnarzt;Karte mitbringen;30.12.2026;Haus;hoch;nein\nFarne;;;Garten;;ja', 'aufgaben.csv')
    expect(got.kind).toBe('csv')
    expect(got.rows.map(says)).toEqual([{ title: 'Zahnarzt', notes: 'Karte mitbringen', due: day('2026-12-30'), group: 'Haus', priority: 'high' }, { title: 'Farne', group: 'Garten', done: true }])
    expect(from('\u4efb\u52a1\u540d\u79f0,\u6e05\u5355,\u622a\u6b62\u65e5\u671f,\u4f18\u5148\u7ea7,\u72b6\u6001\n\u6d17\u7897,\u5bb6,2026-12-30,\u9ad8,\u5df2\u5b8c\u6210', 'x.csv').rows.map(says)).toEqual([{ title: '\u6d17\u7897', group: '\u5bb6', due: day('2026-12-30'), priority: 'high', done: true }])
  })
  it('takes the parts of one a project tool wrote', () => {
    const got = from('Task ID,Created At,Completed At,Name,Section/Column,Assignee,Due Date,Tags,Notes,Projects,Parent task\n1,2026-12-01,,Plan the picnic,Soon,Sam,2026-12-30,"food,fun",,Home,\n2,2026-12-02,2026-12-03,Bread,,,,,,,Plan the picnic\n', 'x.csv')
    expect(got.rows.map(says)).toEqual([{ title: 'Plan the picnic', group: 'Home', section: 'Soon', due: day('2026-12-30'), createdAt: day('2026-12-01'), tags: ['food', 'fun'], checklist: [step('Bread', true)], key: '1' }])
    expect(got.left).toEqual(['Who it is assigned to'])
  })
  it('can be put right by whoever knows it', () => {
    const file = 'Alpha,Beta,Gamma\nDishes,Home,1/2/2027\nFerns,Garden,3/4/2027'
    const got = from(file, 'plants.csv')
    // The names say nothing, but they stand over a column of days: they are names.
    expect(got.table).toMatchObject({ header: ['Alpha', 'Beta', 'Gamma'], columns: { title: 0 }, dayFirst: null })
    const again = read(file, 'plants.csv', here, { columns: { title: 0, group: 1, due: 2 }, dayFirst: true })
    expect(again.rows.map(says)).toEqual([{ title: 'Dishes', group: 'Home', due: day('2027-02-01') }, { title: 'Ferns', group: 'Garden', due: day('2027-04-03') }])
    expect(again.table?.dayFirst).toBe(true)
  })
  it('without names over it loses no row', () => {
    expect(from('Dishes,Home,2026-12-30\nFerns,Garden,', 'plants.csv').rows.map((r) => [r.title, r.group])).toEqual([['Dishes', 'plants'], ['Ferns', 'plants']])
    expect(from('Task\nDishes\n"Ferns, the big ones"', 'plants.csv').rows.map((r) => r.title)).toEqual(['Dishes', 'Ferns, the big ones'])
  })
  it('is known out of a paste too, but only by its names', () => {
    expect(from('Task\tDue\nDishes\t2026-12-30').rows.map(says)).toEqual([{ title: 'Dishes', due: day('2026-12-30') }])
    expect(from('Dishes, pans and pots\nFerns, the big ones').rows.map((r) => r.title)).toEqual(['Dishes, pans and pots', 'Ferns, the big ones'])
  })
  it('says which rows were no use', () => {
    expect(from('Task,Due\nDishes,whenever\n,2026-12-30', 'x.csv').unread).toEqual([{ line: 2, text: 'Dishes: whenever', why: 'The day it is due could not be read. The task comes without it' }, { line: 3, text: '2026-12-30', why: 'It has no name' }])
  })
})

describe('JSON', () => {
  it('of Things has its projects, headings and checklists', () => {
    const got = from(JSON.stringify([
      { type: 'project', attributes: { title: 'Garden', notes: 'All of it', items: [
        { type: 'to-do', attributes: { title: 'Ferns', when: '2026-12-30', deadline: '2027-01-02', tags: ['wet'], 'checklist-items': [{ type: 'checklist-item', attributes: { title: 'Water' } }, { type: 'checklist-item', attributes: { title: 'Feed', completed: true } }] } },
        { type: 'heading', attributes: { title: 'Beds' } },
        { type: 'to-do', attributes: { title: 'Dig', when: 'someday' } },
      ] } },
      { type: 'to-do', attributes: { title: 'Dentist', list: 'Home', completed: true, 'completion-date': '2026-12-20T10:00:00Z' } },
    ]))
    expect(got.kind).toBe('things')
    expect(got.rows.map(says)).toEqual([
      { title: 'Ferns', group: 'Garden', notBefore: day('2026-12-30'), due: day('2027-01-02'), tags: ['wet'], checklist: [step('Water'), step('Feed', true)] },
      { title: 'Dig', group: 'Garden', section: 'Beds', tags: ['someday'] },
      { title: 'Dentist', group: 'Home', done: true, doneAt: day('2026-12-20', 600, 'UTC') },
    ])
    expect(got.unread).toEqual([{ line: 0, text: 'Garden: All of it', why: 'Written on the project itself' }])
  })
  it('of Google Tasks has its lists, and tasks under tasks', () => {
    const got = from(JSON.stringify({ kind: 'tasks#taskLists', items: [{ kind: 'tasks#tasks', id: 'l', title: 'My Tasks', items: [
      { kind: 'tasks#task', id: 'a', title: 'Dentist', notes: 'Second floor', due: '2026-12-30T00:00:00Z', status: 'needsAction' },
      { kind: 'tasks#task', id: 'c', title: 'Card', parent: 'b', status: 'completed' },
      { kind: 'tasks#task', id: 'b', title: 'Pack', parent: 'a', status: 'needsAction' },
      { kind: 'tasks#task', id: 'd', title: 'Bins', status: 'completed', completed: '2026-12-20T10:00:00.000Z', links: [{ type: 'email', link: 'https://example.com/mail' }] },
      { kind: 'tasks#task', id: 'e', title: '', status: 'needsAction' },
    ] }] }), 'Tasks.json')
    expect(got.kind).toBe('google')
    expect(got.rows.map(says)).toEqual([
      { title: 'Dentist', notes: 'Second floor', group: 'My Tasks', due: day('2026-12-30'), checklist: [step('Pack'), step('Card', true, 1)], key: 'a' },
      { title: 'Bins', group: 'My Tasks', done: true, doneAt: day('2026-12-20', 600, 'UTC'), link: 'https://example.com/mail', key: 'd' },
    ])
  })
  it('of Mayorly is handed back whole', () => {
    const state = { schema: 1, ledgers: [], entries: [], segments: [] }
    expect(from(JSON.stringify({ app: 'mayorly', state }), 'Mayorly.json')).toMatchObject({ kind: 'mayorly', rows: [], state })
    expect(from(JSON.stringify(state)).kind).toBe('mayorly')
  })
  it('of anybody else is read by the names in it', () => {
    expect(from(JSON.stringify({ tasks: [{ title: 'Dishes', dueDate: '2026-12-30', subtasks: [{ title: 'Pans', done: true }, { title: 'Pots' }], tags: ['wet'] }] })).rows.map(says)).toEqual([{ title: 'Dishes', due: day('2026-12-30'), tags: ['wet'], checklist: [step('Pans', true), step('Pots')] }])
    expect(from('{"a": 1}').problem).toBe('No tasks were found in this JSON file.')
    expect(from('{"tasks": [', 'x.json').problem).toMatch(/broken/)
  })
})

describe('Reminders as a calendar file', () => {
  const file = (...todo: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Home', ...todo, 'END:VCALENDAR'].join('\r\n')
  it('gives its to-dos', () => {
    const got = from(file(
      'BEGIN:VTIMEZONE', 'TZID:America/Chicago', 'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE',
      'BEGIN:VTODO', 'UID:a', 'SUMMARY:Dentist\\, the new one', 'DESCRIPTION:Second floor\\nBring the', '  card', 'DUE;TZID=America/Chicago:20261230T140000', 'DTSTART;TZID=America/Chicago:20261230T140000', 'PRIORITY:1', 'URL:https://example.com', 'CREATED:20261201T100000Z', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER;VALUE=DATE-TIME:20261230T190000Z', 'END:VALARM', 'END:VTODO',
      'BEGIN:VTODO', 'UID:b', 'RELATED-TO:a', 'SUMMARY:Card', 'STATUS:COMPLETED', 'COMPLETED:20261220T100000Z', 'END:VTODO',
      'BEGIN:VTODO', 'UID:c', 'SUMMARY:Ferns', 'DUE;VALUE=DATE:20261230', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE', 'END:VTODO',
      'BEGIN:VEVENT', 'SUMMARY:Picnic', 'END:VEVENT',
    ), 'whatever.ics')
    expect(got.kind).toBe('ics')
    expect(got.rows.map(says)).toEqual([
      { title: 'Dentist, the new one', notes: 'Second floor\nBring the card', group: 'Home', due: day('2026-12-30', 840, 'America/Chicago'), priority: 'high', link: 'https://example.com', createdAt: day('2026-12-01', 600, 'UTC'), checklist: [step('Card', true)], key: 'a' },
      { title: 'Ferns', group: 'Home', due: day('2026-12-30'), repeat: { words: 'every other Wednesday', as: { every: 'week', n: 2, days: [3] } }, key: 'c' },
    ])
    expect(got.unread).toEqual([{ line: 40, text: 'An event', why: 'An event belongs on the calendar, not on a list' }])
    expect(got.left).toEqual(['Reminders'])
  })
  it('is named by its file where it says no name', () => {
    expect(from('BEGIN:VCALENDAR\nBEGIN:VTODO\nSUMMARY:Bins\nEND:VTODO\nEND:VCALENDAR', 'Garden.ics').rows[0].group).toBe('Garden')
    expect(from('BEGIN:VCALENDAR\nEND:VCALENDAR').problem).toMatch(/no to-dos/)
  })
})

describe('text', () => {
  it('in Markdown has headings, boxes and what a line says of itself', () => {
    const got = from('---\ntitle: x\n---\n# Home\n- [ ] Dentist @due(2026-12-30 14:00) @estimate(45m) #health\n  > Second floor\n  - [x] Card\n- [x] Bins @done(2026-12-20)\n## Garden\n- [ ] [Ferns](https://example.com/ferns) \u{1F4C5} 2026-12-30 \u{1F501} every week\n- [ ] Mail sam@example.com about the @ sign\n', 'x.md')
    expect(got.kind).toBe('markdown')
    expect(got.rows.map(says)).toEqual([
      { title: 'Dentist', group: 'Home', due: day('2026-12-30', 840), estimateMin: 45, tags: ['health'], notes: 'Second floor', checklist: [step('Card', true)] },
      { title: 'Bins', group: 'Home', done: true, doneAt: day('2026-12-20') },
      { title: 'Ferns', group: 'Home', section: 'Garden', link: 'https://example.com/ferns', due: day('2026-12-30'), repeat: { words: 'every week', as: { every: 'week', n: 1, days: [1] } } },
      { title: 'Mail sam@example.com about the @ sign', group: 'Home', section: 'Garden' },
    ])
    expect(got.rows[0].line).toBe(5)
  })
  it('in TaskPaper has projects, tasks, notes and tags', () => {
    const got = from('Home:\n\t- Dentist @due(2026-12-30) @health\n\t\tSecond floor\n\t\t- Card\n\tGarden:\n\t\t- Ferns @flagged @start(2026-12-29)\nArchive:\n\t- Bins @done(2026-12-20)\n')
    expect(got.kind).toBe('taskpaper')
    expect(got.rows.map(says)).toEqual([
      { title: 'Dentist', group: 'Home', due: day('2026-12-30'), tags: ['health'], notes: 'Second floor', checklist: [step('Card')] },
      { title: 'Ferns', group: 'Home', section: 'Garden', priority: 'high', notBefore: day('2026-12-29') },
      { title: 'Bins', group: 'Archive', done: true, doneAt: day('2026-12-20') },
    ])
  })
  it('of any kind is one thing a line', () => {
    expect(from('\u5bb6\u52a1\uff1a\n1\u3001\u6d17\u7897\n2\u3001\u6d47\u82b1').rows.map((r) => [r.group, r.title])).toEqual([['\u5bb6\u52a1', '\u6d17\u7897'], ['\u5bb6\u52a1', '\u6d47\u82b1']])
    expect(from('[ ] Dishes\n[x] Bins').rows.map((r) => [r.title, r.done])).toEqual([['Dishes', false], ['Bins', true]])
  })
})

describe('a file that is none of these', () => {
  it('says what to do about it', () => {
    expect(from('PK\u0003\u0004', 'x.zip').problem).toMatch(/zip file/)
    expect(from('PK\u0003\u0004', 'x.xlsx').problem).toMatch(/Save it as CSV/)
    expect(from('<html></html>').problem).toMatch(/web page/)
    expect(from('  ').problem).toBe('There is nothing in it.')
    expect(from('a\u0000b').problem).toMatch(/not a file with text/)
  })
  it('is cut at what one import takes', () => {
    const got = from(Array.from({ length: 5003 }, (_, i) => `- Fern ${i}`).join('\n'))
    expect(got.rows.length).toBe(5000)
    expect(got.unread.at(-1)).toMatchObject({ text: '3 more' })
  })
})

describe('several files, and their letters', () => {
  it('are read as one', () => {
    const all = joined([from('TYPE,CONTENT\ntask,Dishes', 'Home.csv'), from('TYPE,CONTENT\ntask,Ferns', 'Garden.csv')])
    expect([all.kind, all.rows.map((r) => r.group)]).toEqual(['todoist', ['Home', 'Garden']])
    expect(joined([]).problem).toBeDefined()
  })
  it('are found out, whatever wrote them', () => {
    expect(textOf(new TextEncoder().encode('F\u00fcr \u5bb6'))).toBe('F\u00fcr \u5bb6')
    expect(textOf(new Uint8Array([0xff, 0xfe, 0x46, 0, 0xb6, 0x5b]))).toBe('F\u5bb6')
    expect(textOf(new Uint8Array([0x46, 0xfc, 0x72]))).toBe('F\u00fcr')
    // "\u6d17\u7897" in GBK.
    expect(textOf(new Uint8Array([0xcf, 0xb4, 0xcd, 0xeb]))).toBe('\u6d17\u7897')
  })
})
