import { afterEach, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { things } from '../shared/import/local/things'
import { found, readHere, snapshot, vaults } from './otherapps'

const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
const here = { today: '2026-12-28', tz: 'UTC' }
const dirs: string[] = []
function device(platform: string) {
  const home = mkdtempSync(join(tmpdir(), 'move-test-'))
  dirs.push(home)
  return { platform, home, temp: home, local: home, roaming: home }
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

it('only looks at installation parents and always includes Reminders on Mac', () => {
  const seen: string[] = []
  const mac = device('darwin')
  expect(found(mac, (path) => { seen.push(path); return ['Things3.app', 'OmniFocus 4.app', 'Notion.app'] })).toEqual(['things', 'reminders', 'notion', 'omnifocus'])
  expect(found(mac, () => ['TickTick.app'])).toEqual(['ticktick', 'reminders'])
  expect(readHere('ticktick', mac, here).kind).toBe('none')
  expect(seen).toEqual(['/Applications', join(mac.home, 'Applications')])
  expect(found(device('win32'), () => ['Microsoft.Todos_8wekyb3d8bbwe', 'Tick_Tick'])).toEqual(['ticktick', 'microsoft'])
  expect(found(device('linux'), () => ['md.obsidian.Obsidian.desktop'])).toEqual(['obsidian'])
})

it.skipIf(!sqlite)('reads uncheckpointed rows from a copy and removes it even when broken', () => {
  const d = device('linux')
  const dir = join(d.home, '.local/share/Tick_Tick')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'TickTick.db')
  const db = new sqlite!.DatabaseSync(path)
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE TaskModel(ID text, Title text, dueDate integer); INSERT INTO TaskModel VALUES('1','Water the plants',639025632000000000)")
    expect(readHere('ticktick', d, here).rows[0]).toMatchObject({ title: 'Water the plants', key: '1', due: { day: '2025-12-29' } })
    expect(db.prepare('SELECT Title FROM TaskModel').get()?.Title).toBe('Water the plants')
  } finally { db.close() }
  writeFileSync(path, 'broken')
  expect(() => snapshot(path, d.temp, 'ticktick')).toThrow()
  expect(readdirSync(d.temp)).toEqual(['.local'])
})

it.skipIf(!sqlite)('takes both Windows accounts even with the same local id', () => {
  const d = device('win32')
  for (const name of ['one', 'two']) {
    const dir = join(d.home, 'Packages/Microsoft.Todos_8wekyb3d8bbwe/LocalState/AccountsRoot', name)
    mkdirSync(dir, { recursive: true })
    const db = new sqlite!.DatabaseSync(join(dir, 'todosqlite.db'))
    try { db.exec("CREATE TABLE tasks(local_id int, subject text); INSERT INTO tasks VALUES(1, 'Send the invoice')") }
    finally { db.close() }
  }
  const got = readHere('microsoft', d, here)
  expect(new Set(got.rows.map((x) => x.key)).size).toBe(2)
})

it('only takes markdown notes outside vault internals', () => {
  const d = device('linux'), root = join(d.home, 'Garden')
  const config = join(d.home, '.config/obsidian')
  mkdirSync(config, { recursive: true })
  writeFileSync(join(config, 'obsidian.json'), JSON.stringify({ vaults: { one: { path: root } } }))
  for (const dir of ['Beds', '.trash', '.obsidian', 'node_modules']) {
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, 'Ferns.md'), '- [ ] Water')
  }
  expect(vaults(config, here, 0).unread[0].text).toBe('Garden/Beds/Ferns.md')
  expect(vaults(config, here, 1, 1).unread[0].why).toContain('200 MB')
  expect(readHere('obsidian', d, here).rows).toMatchObject([{ group: 'Beds', section: 'Ferns' }])
})

it.skipIf(!sqlite)('keeps the Things index and binary rule while ignoring unknown fields', () => {
  const d = device('darwin')
  const path = join(d.home, 'main.sqlite')
  const db = new sqlite!.DatabaseSync(path)
  try {
    db.exec(`CREATE TABLE TMTask (uuid text, title text, "index" integer, rt1_recurrenceRule blob, other text, creationDate real, stopDate real, status integer);
      INSERT INTO TMTask VALUES('a', 'Water', 7, x'0102', 'unused', 1703862349.8231, 1703948749.8231, 3);`)
  } finally { db.close() }
  const [task] = snapshot(path, d.temp, 'things').TMTask
  expect(task).toMatchObject({ title: 'Water', index: '7', rt1_recurrenceRule: new Uint8Array([1, 2]) })
  expect(task.other).toBeUndefined()
  expect(things({ TMTask: [task] }, here).rows[0]).toMatchObject({
    createdAt: { day: '2023-12-29', min: 905 }, doneAt: { day: '2023-12-30', min: 905 }, done: true,
  })
  expect(readdirSync(d.home)).toEqual(['main.sqlite'])
})

it('reports the note and first line beyond the import limit', () => {
  const d = device('linux')
  const root = join(d.home, 'Plants')
  mkdirSync(root)
  writeFileSync(join(d.home, 'obsidian.json'), JSON.stringify({ vaults: { one: { path: root } } }))
  writeFileSync(join(root, 'Ferns.md'), '- [ ] Water\n'.repeat(5001))
  const got = vaults(d.home, here)
  expect(got.rows).toHaveLength(5000)
  expect(got.unread[0]).toMatchObject({ text: 'Plants/Ferns.md', line: 5001 })
})
