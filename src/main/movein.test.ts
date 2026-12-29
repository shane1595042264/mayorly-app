import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'

// The worker that reads another app's database, as it runs in Mayorly (scripts/e2e-movein.cjs). After `npm run build`, with
// E2E_MOVEIN=1, or with the path of a packaged app's app.asar. The databases are made up, in a home folder of their own.
const { E2E_MOVEIN } = process.env

it.runIf(!!E2E_MOVEIN)('reads a database in Electron, with what is still in its log, and leaves nothing behind', { timeout: 120_000 }, () => {
  const base = mkdtempSync(join(tmpdir(), 'movein-real-'))
  try {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
    const mac = process.platform === 'darwin'
    const [id, dir, file, sql] = mac
      ? ['things', 'home/Library/Group Containers/JLMPQHK86H.com.culturedcode.ThingsMac/ThingsData-AB12C/Things Database.thingsdatabase', 'main.sqlite', "CREATE TABLE TMTask (uuid text, title text, type int, status int, trashed int, area text); CREATE TABLE TMArea (uuid text, title text); INSERT INTO TMArea VALUES('a', 'Garden'); INSERT INTO TMTask VALUES('t', 'Water the ferns', 0, 0, 0, 'a');"]
      : ['microsoft', 'local/Packages/Microsoft.Todos_8wekyb3d8bbwe/LocalState/AccountsRoot/one', 'todosqlite.db', "CREATE TABLE tasks (local_id int, subject text, task_folder_local_id int); CREATE TABLE task_folders (local_id int, name text); INSERT INTO task_folders VALUES(1, 'Garden'); INSERT INTO tasks VALUES(1, 'Water the ferns', 1);"]
    mkdirSync(join(base, dir), { recursive: true })
    mkdirSync(join(base, 'temp'))
    // The other app has it open, and what it wrote last is still in the log beside it.
    const db = new DatabaseSync(join(base, dir, file))
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; ${sql}`)
    try {
      const worker = /\.asar$/.test(E2E_MOVEIN!) ? join(E2E_MOVEIN!, 'out/main/movein.js') : resolve('out/main/movein.js')
      const [given, out] = [join(base, 'given.json'), join(base, 'out.json')]
      writeFileSync(given, JSON.stringify({ id, device: { home: join(base, 'home'), local: join(base, 'local'), roaming: join(base, 'roaming'), temp: join(base, 'temp'), platform: mac ? 'darwin' : 'win32' }, here: { today: '2026-12-29', tz: 'UTC' } }))
      const electron = execFileSync(process.execPath, ['-p', "require('electron')"], { encoding: 'utf8' }).trim().split(/\r?\n/).at(-1)!
      const run = spawnSync(electron, [resolve('scripts/e2e-movein.cjs'), worker, given, out], { encoding: 'utf8', timeout: 60_000 })
      const got = JSON.parse(readFileSync(out, 'utf8'))
      expect(got.error ?? got.problem, run.stderr?.slice(-400)).toBeUndefined()
      expect(got.rows).toMatchObject([{ title: 'Water the ferns', group: 'Garden', done: false }])
      expect(readdirSync(join(base, 'temp'))).toEqual([])
      if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Moving in::${id}: ${got.rows.length} task read by the app's own worker`)
    } finally {
      db.close()
    }
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
