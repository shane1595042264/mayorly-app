import { deflateRawSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { read } from './index'
import { openFiles } from './archive'

const here = { today: '2026-12-28', tz: 'UTC' }
const json = (data: unknown) => read(JSON.stringify(data), 'tasks.json', here).rows
const csv = (text: string) => read(text, 'tasks.csv', here).rows

// Export layouts from the board, user and project models and the desktop CSV and ENEX headers.
it('Trello boards keep lists and checklist ticks, skipping archived cards', () => {
  expect(json({ name: 'Home', lists: [{ id: 1, name: 'Garden' }], cards: [{ name: 'Water', idList: 1, labels: [{ name: 'green' }], idChecklists: [2] }, { name: 'Skipped', closed: true }],
    checklists: [{ id: 2, checkItems: [{ name: 'Ferns', state: 'complete' }] }] })).toMatchObject([{ group: 'Home', section: 'Garden', tags: ['green'], checklist: [{ text: 'Ferns', done: true }] }])
})

it('Habitica difficulty never sets importance', () => {
  const rows = json({ tasks: { todos: [{ text: 'Water', priority: 4 }], dailys: [{ text: 'Stretch' }], habits: [{ text: 'Read' }] } })
  expect(rows).toMatchObject([{ priority: null }, { repeat: { as: { every: 'day' } } }, { group: 'Habits' }])
})

it('Asana JSON and CSV use the project and section', () => {
  const row = { title: 'Water', group: 'Home', section: 'Garden' }
  expect(json({ data: [{ name: 'Water', memberships: [{ project: { name: 'Home' }, section: { name: 'Garden' } }] }] })[0]).toMatchObject(row)
  expect(csv('Task ID,Name,Section/Column,Projects,Completed At\n1,Water,Garden,Home,2026-12-25')[0]).toMatchObject({ ...row, done: true })
})

it('ClickUp CSV keeps list, link and task content', () => {
  expect(csv('Task ID,Task Name,Task Content,Task Link,List Name,Status\n1,Water,Ferns,https://example.org,Home,open')[0]).toMatchObject({ title: 'Water', group: 'Home', link: 'https://example.org', notes: 'Ferns' })
})

it('OmniFocus CSV ignores project rows, keeps flags and contexts', () => {
  expect(csv('Task ID,Type,Name,Status,Project,Context,Start Date,Due Date,Completion Date,Duration,Flagged,Notes,Tags\n1,Project,Home\n2,Action,Water,Active,Home,Garden,,2026-12-30,,20,true,Ferns,green'))
    .toMatchObject([{ title: 'Water', tags: ['green', 'Garden'], priority: 'high', estimateMin: 20, due: { day: '2026-12-30' } }])
})

it('Evernote ENEX takes tasks alone', () => {
  expect(read('<?xml version="1.0"?><en-export><note><title>Plants</title><task><title>Water &amp; feed</title><taskStatus>completed</taskStatus><dueDate>20261230T090000Z</dueDate></task></note></en-export>', 'notes.enex', here).rows)
    .toMatchObject([{ title: 'Water & feed', done: true, due: { day: '2026-12-30' } }])
})

// Small ZIP fixtures with local headers and central directory, alternating stored and raw deflate.
function zip(files: Record<string, string | Buffer>) {
  const contents: Buffer[] = [], index: Buffer[] = []
  let offset = 0
  for (const [path, value] of Object.entries(files)) {
    const name = Buffer.from(path), data = Buffer.from(value)
    const packed = index.length % 2 ? deflateRawSync(data) : data
    const local = Buffer.alloc(30), entry = Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(packed === data ? 0 : 8, 8)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    entry.writeUInt32LE(0x02014b50)
    local.copy(entry, 6, 4)
    entry.writeUInt32LE(offset, 42)
    contents.push(local, name, packed)
    offset += local.length + name.length + packed.length
    index.push(Buffer.concat([entry, name]))
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(index.length, 8)
  end.writeUInt16LE(index.length, 10)
  end.writeUInt32LE(Buffer.concat(index).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...contents, ...index, end])
}
const open = (data: Buffer, name = 'backup.zip') => openFiles([{ name, size: data.length, arrayBuffer: async () => Uint8Array.from(data).buffer }])

it('reads a Todoist backup, Takeout and a nested Notion ZIP together', async () => {
  const inside = zip({ 'Home.md': '- [ ] Water', 'work.csv': 'Name,Status\nSend the invoice,open' })
  const data = zip({ 'Office.csv': 'TYPE,CONTENT\ntask,Send', 'export.zip': inside, 'Takeout/Tasks/Tasks.json': '{"kind":"tasks#tasks","items":[{"title":"Read"}]}', 'image.png': 'no' })
  const files = await open(data)
  expect(files.flatMap((f) => read(f.text, f.name, here).rows.map((r) => r.title))).toEqual(['Send', 'Water', 'Send the invoice', 'Read'])
  await expect(open(zip({ 'more.zip': data }))).rejects.toThrow(/inner ZIP/)
  const large = zip({ 'a.md': 'Water' })
  large.writeUInt32LE(0x5000000, large.length - 22 - 46 - 4 + 24)
  await expect(open(large)).rejects.toThrow(/64 MB/)
})

it('XLSX uses shared strings, inline text and a custom date format in the first nonempty sheet', async () => {
  const data = zip({
    'xl/sharedStrings.xml': '<sst><si><t>Title</t></si><si><t>Water</t></si></sst>',
    'xl/styles.xml': '<numFmt numFmtId="166" formatCode="yyyy-mm-dd"/><cellXfs><xf numFmtId="0"/><xf numFmtId="166"/></cellXfs>',
    'xl/worksheets/sheet1.xml': '<sheetData/>',
    'xl/worksheets/sheet2.xml': '<row><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Due</t></is></c></row><row><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"><v>46386</v></c></row>',
  })
  const [f] = await open(data, 'Tasks.xlsx')
  expect(read(f.text, f.name, here).rows[0]).toMatchObject({ title: 'Water', due: { day: '2026-12-30' } })
})
