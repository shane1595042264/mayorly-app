import { chmodSync, closeSync, fsyncSync, openSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// A file written whole or not at all: the save (store.ts), and what is sealed beside it (keep, below).

/** What a system holds back what is written for a moment, to do it in one go, goes onto the disk now. */
export function settle(path: string, how: 'r' | 'r+') {
  const fd = openSync(path, how)
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

/** The new name of a file, onto the disk. Windows opens no folder, and keeps the name safe by itself. */
export function settleFolder(dir: string) {
  if (process.platform === 'win32') return
  try {
    settle(dir, 'r')
  } catch {
    // A disk that cannot: then it is as it was before this was asked of it.
  }
}

/**
 * Whole or not at all: beside the file first, then in its place. `safe`: also when the power goes at that very moment.
 * A system may put the new name on the disk before what is in the file, and a save would come back empty.
 */
export function replace(file: string, text: string | Buffer, safe = true, mode?: number) {
  const beside = `${file}.tmp`
  writeFileSync(beside, text, { mode })
  if (mode !== undefined) chmodSync(beside, mode)
  if (safe) settle(beside, 'r+')
  renameSync(beside, file)
  if (safe) settleFolder(dirname(file))
}

/**
 * Something small nobody can make again by themselves, a sign-in or the AI keys: whole as above. Where something has the
 * file for a moment and the new one cannot take its place, it is written where it stands, as it always was: better than
 * not at all.
 */
export function keep(file: string, data: string | Buffer) {
  try {
    replace(file, data)
  } catch {
    writeFileSync(file, data)
  }
}
