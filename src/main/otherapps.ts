import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { installed, type Platform } from '../shared/import/apps'
import { joined, MOST_ROWS, type Here, type Read } from '../shared/import/rows'
import { empty, obj, str, unknownLayout, type Tables } from '../shared/import/local/common'
import { things } from '../shared/import/local/things'
import { microsoft } from '../shared/import/local/microsoft'
import { ticktick } from '../shared/import/local/ticktick'
import { obsidian } from '../shared/import/local/obsidian'

export interface Device {
  home: string
  temp: string
  platform: string
  roaming?: string
  local?: string
  programs?: string
}
const missing = (error: unknown) => obj(error).code === 'ENOENT'

// Discovery sees names only, in the parents of installations. Even asking about a file inside can prompt on macOS.
export function found(d: Device, list = (path: string) => readdirSync(path)) {
  const dirs = d.platform === 'darwin' ? ['/Applications', join(d.home, 'Applications')]
    : d.platform === 'win32' ? [d.programs, d.roaming, d.local, d.local && join(d.local, 'Packages'), d.local && join(d.local, 'Programs')]
    : d.platform === 'linux' ? [join(d.home, '.local/share'), join(d.home, '.local/share/applications'), '/usr/share/applications', '/usr/local/share/applications']
    : []
  if (!dirs.length) return []
  const entries = dirs.flatMap((dir) => {
    try { return dir ? list(dir) : [] } catch { return [] }
  })
  return installed(d.platform as Platform, entries).map((a) => a.id)
}

const layouts: Record<string, Record<string, string>> = {
  things: {
    TMTask: 'uuid title type status trashed notes start startDate deadline reminderTime project area heading creationDate stopDate index rt1_recurrenceRule rt1_repeatingTemplate rt1_nextInstanceStartDate',
    TMArea: 'uuid title', TMTag: 'uuid title', TMTaskTag: 'tasks tags', TMChecklistItem: 'uuid title status task index',
  },
  microsoft: {
    tasks: 'local_id subject task_folder_local_id body_content due_date reminder_datetime deleted completed status importance completed_datetime is_reminder_on recurrence recurrence_pattern recurrence_type recurrence_rule recurrence_interval recurrence_days_of_week recurrence_day_of_month recurrence_end_date',
    task_folders: 'local_id name deleted', steps: 'task_local_id subject completed deleted',
  },
  ticktick: {
    TaskModel: 'id title _Id projectId parentId content desc isAllDay repeatFlag reminder priority status startDate dueDate createdTime completedTime timeZone tag kind columnId deleted',
    ProjectModel: 'id name Isinbox closed groupId delete_status', ColumnModel: 'id name projectId deleted',
    TaskDetailItemModel: 'TaskServerId title status sortOrder', TaskReminderModel: 'taskserverid trigger',
  },
}

/** Read just the columns this layout understands, from a disposable copy including uncheckpointed writes. */
export function snapshot(path: string, temp: string, id: string): Tables {
  const dir = mkdtempSync(join(temp, 'movein-'))
  try {
    const copy = join(dir, 'tasks.db')
    for (const suffix of ['', '-wal', '-shm']) {
      try { copyFileSync(path + suffix, copy + suffix) } catch (e) { if (!suffix || !missing(e)) throw e }
    }
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      db.exec('PRAGMA trusted_schema=OFF')
      const tables: Tables = {}
      const names = db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map((r) => String(r.name).toLowerCase())
      for (const [table, fields] of Object.entries(layouts[id])) {
        if (!names.includes(table.toLowerCase())) continue
        const available = db.prepare(`PRAGMA table_info("${table}")`).all().map((r) => String(r.name).toLowerCase())
        // The first two are the id and value used to join a table. Older versions can lack the rest.
        const wanted = fields.split(' ')
        const cols = wanted.filter((c) => available.includes(c.toLowerCase()))
        if (!cols.includes(wanted[1]) || (!cols.includes(wanted[0]) && !(table === 'TaskModel' && cols.includes('_Id')))) continue
        const sql = cols.map((c) => `"${c}" AS "${c}"`).join(',')
        const statement = db.prepare(`SELECT ${sql} FROM "${table}"`)
        statement.setReadBigInts(true)
        tables[table] = statement.all().map((row) => Object.fromEntries(Object.entries(row).map(([k, x]) => [k, typeof x === 'bigint' ? String(x) : x])))
      }
      return tables
    } finally { db.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** Read Markdown from all configured vaults under one shared file and byte limit. */
export function vaults(dir: string, here: Here, files = 20000, bytes = 200 * 1024 * 1024) {
  const got = empty('markdown')
  const config = JSON.parse(readFileSync(join(dir, 'obsidian.json'), 'utf8'))
  let stopped = false
  function walk(root: string, vault: string, rel = '') {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (stopped) break
      const name = entry.name
      if (['.obsidian', '.trash', 'node_modules', '.git'].includes(name) || entry.isSymbolicLink()) continue
      const path = rel ? rel + '/' + name : name
      try {
        if (entry.isDirectory()) walk(root, vault, path)
        else if (entry.isFile() && /\.md$/i.test(name)) {
          const full = join(root, path)
          if (--files < 0 || (bytes -= statSync(full).size) < 0) {
            stopped = true
            got.unread.push({ line: 0, text: vault + '/' + path, why: 'Stopped here at the limit of 20,000 notes or 200 MB.' })
            break
          }
          for (const row of obsidian(vault, path, readFileSync(full, 'utf8'), here).rows) {
            if (got.rows.length === MOST_ROWS) {
              got.unread.push({ line: row.line, text: vault + '/' + path, why: `Stopped here. One import takes ${MOST_ROWS} tasks at most.` })
              stopped = true
              break
            }
            got.rows.push(row)
          }
        }
      } catch (e) {
        if (obj(e).code === 'EPERM') throw e
        got.unread.push({ line: 0, text: path, why: 'Could not read this note or folder.' })
      }
    }
  }
  for (const entry of Object.values(obj(config.vaults))) {
    const root = str(obj(entry).path)
    if (!isAbsolute(root) || stopped) continue
    try { walk(root, basename(root)) } catch (e) {
      if (!missing(e)) throw e
      got.unread.push({ line: 0, text: basename(root), why: 'This vault was not found.' })
    }
  }
  return got
}

/** Only after Import, inside the worker, may we look for the app's private files. */
export function readHere(id: string, d: Device, here: Here): Read {
  try {
    const mac = d.platform === 'darwin'
    const support = mac ? join(d.home, 'Library/Application Support') : d.roaming!
    let got: Read
    if (id === 'obsidian') got = vaults(join(d.platform === 'linux' ? join(d.home, '.config') : support, 'obsidian'), here)
    else if (id === 'things' && mac) {
      const root = join(d.home, 'Library/Group Containers/JLMPQHK86H.com.culturedcode.ThingsMac')
      const dirs = readdirSync(root).filter((name) => name.startsWith('ThingsData-'))
      const paths = [...dirs, ''].flatMap((dir) => {
        const path = join(root, dir, 'Things Database.thingsdatabase/main.sqlite')
        try { return [{ path, time: statSync(path).mtimeMs }] } catch (e) { if (!missing(e)) throw e; return [] }
      })
      const newest = paths.sort((a, b) => b.time - a.time)[0]
      got = newest ? things(snapshot(newest.path, d.temp, id), here) : empty('things', unknownLayout)
    } else if (id === 'microsoft' && d.platform === 'win32') {
      const root = join(d.local!, 'Packages/Microsoft.Todos_8wekyb3d8bbwe/LocalState/AccountsRoot')
      got = joined(readdirSync(root, { withFileTypes: true }).filter((a) => a.isDirectory()).map((a) => {
        try {
          const r = microsoft(snapshot(join(root, a.name, 'todosqlite.db'), d.temp, id), here)
          for (const row of r.rows) if (row.key) row.key = a.name + '/' + row.key
          if (!r.problem) return r
        } catch {
          // One account may no longer be on this PC.
        }
        const skipped = empty('outlook', unknownLayout)
        skipped.unread.push({ line: 0, text: 'Microsoft To Do', why: 'One account could not be read. Try signing in.' })
        return skipped
      }))
    } else if (id === 'ticktick' && (d.platform === 'linux' || d.platform === 'win32')) {
      const root = d.platform === 'linux' ? join(d.home, '.local/share') : support
      got = ticktick(snapshot(join(root, 'Tick_Tick/TickTick.db'), d.temp, id), here)
    } else return empty('none', unknownLayout)
    if (!got.rows.length && !got.problem) got.problem = 'No tasks were found. Try another way below.'
    if (got.rows.length > MOST_ROWS) {
      got.rows.length = MOST_ROWS
      got.unread.push({ line: 0, text: id, why: `One import takes ${MOST_ROWS} tasks at most.` })
    }
    return got
  } catch (e) {
    return empty('none', d.platform === 'darwin' && obj(e).code === 'EPERM'
      ? 'Allow Mayorly in System Settings, Privacy & Security, Full Disk Access, or try another way below.' : unknownLayout)
  }
}

/** Keep the deck responsive while a large database or vault is read. */
export function inWorker(id: string, device: Device, here: Here): Promise<Read> {
  return new Promise((resolve) => {
    const worker = new Worker(join(import.meta.dirname, 'movein.js'), { workerData: { id, device, here } })
    worker.once('message', resolve)
    const failed = () => resolve(empty('none', unknownLayout))
    worker.once('error', failed)
    worker.once('exit', failed)
  })
}
