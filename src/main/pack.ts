import { createReadStream, createWriteStream } from 'node:fs'
import { open, readdir, rename, stat, unlink, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip, gunzip, gunzipSync } from 'node:zlib'

// The copies in backups/ (store.ts), packed: years of tasks are megabytes, and there are twenty of them. One is made as
// it always was, a plain copy of the save, which takes no time worth speaking of, and packed later, a piece at a time on
// threads of Node's own, so the pet never stands still for it. The newest PLAIN stay as they are: an app from before
// this looks for `.json` alone, and has to find one if somebody goes back to it.

export const PLAIN = 2

/** Which files in there are copies, packed or not. */
export const isCopy = (name: string) => /^mayorly-.*\.json(\.gz)?$/.test(name)

/** By what is in it and not by its name: a file somebody unpacked by hand is still one. */
const packed = (raw: Buffer) => raw[0] === 0x1f && raw[1] === 0x8b

/** A copy, or the save, as it was written. Throws for one that was cut off in the middle. */
export const textOf = (raw: Buffer): string => (packed(raw) ? gunzipSync(raw) : raw).toString('utf8')

/** The same, with the work somewhere else. */
export const textLater = (raw: Buffer): Promise<string> =>
  packed(raw) ? new Promise((yes, no) => gunzip(raw, (err, out) => (err ? no(err) : yes(out.toString('utf8'))))) : Promise.resolve(raw.toString('utf8'))

/** How long what is in it is. */
async function lengthOf(path: string): Promise<number> {
  let n = 0
  await pipeline(createReadStream(path), createGunzip(), new Writable({ write: (chunk: Buffer, _enc, done) => { n += chunk.length; done() } }))
  return n
}

/** One of them: the packed one stands whole, on the disk and read back, before the plain one goes. It says the same time, which is what the list goes by. */
async function packOne(path: string): Promise<void> {
  const to = `${path}.gz`
  const [was, there] = [await stat(path), await stat(to).catch(() => null)]
  // Both of them: stopped just before the last step, or an older app made this one since, and then each stays.
  if (there) return Math.abs(there.mtimeMs - was.mtimeMs) < 1 ? unlink(path) : undefined
  const beside = `${to}.tmp`
  try {
    await pipeline(createReadStream(path), createGzip(), createWriteStream(beside, { mode: was.mode }))
    const file = await open(beside, 'r+')
    await file.sync().finally(() => file.close())
    if ((await lengthOf(beside)) !== was.size) throw new Error('what was packed is not what was there')
    await utimes(beside, was.atime, was.mtime)
    await rename(beside, to)
  } catch (err) {
    await unlink(beside).catch(() => {})
    throw err
  }
  await unlink(path)
}

/** Packs every plain one but the newest, one after the other. `names`: what there is, the newest first. How many it packed. */
export async function packOld(dir: string, names: string[]): Promise<number> {
  // Left by one that was stopped halfway.
  for (const n of await readdir(dir)) if (n.startsWith('mayorly-') && n.endsWith('.gz.tmp')) await unlink(join(dir, n)).catch(() => {})
  let n = 0
  for (const name of names.slice(PLAIN)) {
    if (name.endsWith('.gz')) continue
    try {
      await packOne(join(dir, name))
      n++
    } catch (err) {
      // Pruned meanwhile, a disk with no room, or somebody has the file: it is a copy as it is, and is tried again with the next.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[store] could not pack ${name}:`, err instanceof Error ? err.message : String(err))
    }
  }
  return n
}
