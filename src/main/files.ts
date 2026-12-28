import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { open, readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isFileId, type FileRef } from '@core/index'
import { endedAs, openAs, safeName } from '../shared/files'
import type { FileStore } from '../shared/filesync'
import { settleFolder } from './whole'

// The bytes of the pictures and files on tasks, on a computer: files/ beside the save, each under the sha256 of what is
// in it, for whoever runs this account of the computer alone. What each is called is in the save. Sending and fetching
// is shared/filesync.ts; this is the folder, and a copy with a name for whatever leaves it.

/** Whole or not at all, as whole.ts writes the save, but without holding everything up: a film may take a second. */
async function put(file: string, bytes: Uint8Array, mode: number) {
  const beside = `${file}.${process.pid}-${(turn += 1)}.tmp`
  try {
    const to = await open(beside, 'w', mode)
    try {
      await to.writeFile(bytes)
      await to.sync()
    } finally {
      await to.close()
    }
    await rename(beside, file)
  } catch (err) {
    await rm(beside, { force: true }).catch(() => {})
    throw err
  }
}
let turn = 0

export class TaskFiles implements FileStore {
  readonly dir: string
  /** Copies with a name of their own, made for Open and for Show in the folder, and gone as Mayorly starts again. */
  private readonly opened: string

  constructor(dataDir: string) {
    this.dir = join(dataDir, 'files')
    this.opened = join(dataDir, 'opened')
    this.clear()
  }

  private folder(dir = this.dir): string {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    return dir
  }

  private clear() {
    try {
      // Windows takes no file away that is only to be read.
      for (const d of readdirSync(this.opened)) for (const f of readdirSync(join(this.opened, d))) chmodSync(join(this.opened, d, f), 0o600)
    } catch {
      // Nothing was opened.
    }
    try {
      rmSync(this.opened, { recursive: true, force: true })
    } catch {
      // One is open in another program: at the next start, then.
    }
  }

  async list(): Promise<string[]> {
    const all = await readdir(this.dir).catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return []; throw err })
    // What a write left that never came to its end.
    for (const name of all) if (name.endsWith('.tmp')) await rm(join(this.dir, name), { force: true }).catch(() => {})
    return all.filter(isFileId)
  }

  async read(id: string): Promise<Uint8Array | null> {
    if (!isFileId(id)) return null
    return readFile(join(this.dir, id)).catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return null; throw err })
  }

  async write(id: string, bytes: Uint8Array): Promise<void> {
    if (!isFileId(id)) throw new Error('a file goes by its sha256')
    await put(join(this.folder(), id), bytes, 0o600)
    settleFolder(this.dir)
  }

  async remove(id: string): Promise<void> {
    if (isFileId(id)) await rm(join(this.dir, id), { force: true })
  }

  async loadSince(): Promise<Record<string, number>> {
    try {
      const raw = JSON.parse(await readFile(join(this.dir, 'unnamed.json'), 'utf8')) as Record<string, unknown>
      return Object.fromEntries(Object.entries(raw).filter((x): x is [string, number] => isFileId(x[0]) && typeof x[1] === 'number'))
    } catch {
      return {}
    }
  }

  async saveSince(since: Record<string, number>): Promise<void> {
    if (!Object.keys(since).length && !existsSync(this.dir)) return
    await put(join(this.folder(), 'unnamed.json'), Buffer.from(JSON.stringify(since)), 0o600)
  }

  /**
   * A copy under its own name, for the folder's window or another program. Only to be read: what is changed in it would
   * be gone with it. `toOpen`: called what its bytes are, whatever its name says, and null for what is not opened from here.
   */
  async copy(f: Pick<FileRef, 'id' | 'name'>, bytes: Uint8Array, toOpen: boolean): Promise<string | null> {
    if (!isFileId(f.id)) return null
    const ending = toOpen ? openAs(bytes) : null
    if (toOpen && !ending) return null
    const dir = this.folder(join(this.folder(this.opened), f.id.slice(0, 16)))
    const at = join(dir, ending ? endedAs(f.name, ending) : safeName(f.name))
    if (!existsSync(at)) await put(at, bytes, 0o400)
    return at
  }
}

export const shaOf = async (bytes: Uint8Array): Promise<string> => createHash('sha256').update(bytes).digest('hex')
