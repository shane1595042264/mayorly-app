// Builds the Mac helpers into build/mac/, one file each for both Mac processors: the app watcher
// (src/main/ai-watch.swift -> ai-watch), which sees a prompt sent in an AI's desktop app or its page in a browser,
// the Contacts reader (src/main/contacts.swift -> contacts), the calendar's birthdays, what keeps
// an eye break off a call or a film (src/main/busy.swift -> busy), what knows when macOS holds
// shortcuts back beside a password box (src/main/keyguard.swift -> keyguard), what turns the sound
// off for an eye break in force mode (src/main/mute.swift -> mute), the voice Mayorly asks its
// questions with (src/main/speak.swift -> speak), what presses a shortcut for words of the
// person's own (src/main/press.swift -> press), the picture of the screen that may go along
// with a question to an AI (src/main/shot.swift -> shot), what is selected in the app in use,
// for a key that makes a task of it (src/main/grab.swift -> grab), and the reader of the calendars
// and the reminders the Mac has (src/main/dates.swift -> dates).
// electron-builder's afterPack (scripts/after-pack.cjs) runs this and puts them in the app's
// Resources, where they are signed with the app; `npm run dev` on a Mac finds them in build/mac
// (node scripts/mac-watch.mjs). Each is built again only when its source or this script is newer
// (--force: always). Needs Xcode's command-line tools; nothing on another system.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'build', 'mac')
/** Each helper: its source and the file it becomes. */
export const MAC_HELPERS = [
  { src: join(root, 'src', 'main', 'ai-watch.swift'), bin: join(out, 'ai-watch') },
  { src: join(root, 'src', 'main', 'contacts.swift'), bin: join(out, 'contacts') },
  { src: join(root, 'src', 'main', 'busy.swift'), bin: join(out, 'busy') },
  { src: join(root, 'src', 'main', 'keyguard.swift'), bin: join(out, 'keyguard') },
  { src: join(root, 'src', 'main', 'mute.swift'), bin: join(out, 'mute') },
  { src: join(root, 'src', 'main', 'speak.swift'), bin: join(out, 'speak') },
  { src: join(root, 'src', 'main', 'press.swift'), bin: join(out, 'press') },
  { src: join(root, 'src', 'main', 'shot.swift'), bin: join(out, 'shot') },
  { src: join(root, 'src', 'main', 'grab.swift'), bin: join(out, 'grab') },
  { src: join(root, 'src', 'main', 'dates.swift'), bin: join(out, 'dates') },
]
export const MAC_WATCH = MAC_HELPERS[0].bin

function build({ src, bin }, force) {
  // A change to how it is built (the targets, the flags) counts as much as one to the source.
  const newest = Math.max(statSync(src).mtimeMs, statSync(fileURLToPath(import.meta.url)).mtimeMs)
  if (!force && existsSync(bin) && statSync(bin).mtimeMs >= newest) return bin
  mkdirSync(dirname(bin), { recursive: true })
  const parts = ['arm64', 'x86_64'].map((arch) => {
    const part = `${bin}-${arch}`
    execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos12.0`, src, '-o', part], { stdio: 'inherit' })
    return part
  })
  execFileSync('xcrun', ['lipo', '-create', ...parts, '-output', bin], { stdio: 'inherit' })
  for (const part of parts) rmSync(part, { force: true })
  console.log('mac-watch: built', bin)
  return bin
}

/** Builds every helper that is missing or older than its source; their paths, or null off a Mac. */
export function buildMacHelpers({ force = false } = {}) {
  if (process.platform !== 'darwin') {
    console.log('mac-watch: not a Mac, nothing to build')
    return null
  }
  return MAC_HELPERS.map((h) => build(h, force))
}

/** The app watcher alone (kept for callers of the first version). */
export function buildMacWatch({ force = false } = {}) {
  return buildMacHelpers({ force })?.[0] ?? null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildMacHelpers({ force: process.argv.includes('--force') })
