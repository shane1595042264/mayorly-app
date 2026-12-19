// Builds the Mac app watcher (src/main/ai-watch.swift) into build/mac/ai-watch, one file for both
// Mac processors. electron-builder's afterPack (scripts/after-pack.cjs) runs it and puts the file in
// the app's Resources, where it is signed with the app; `npm run dev` on a Mac finds it in build/mac
// (node scripts/mac-watch.mjs). Built again only when the source or this script is newer. Needs
// Xcode's command-line tools; nothing on another system.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'src', 'main', 'ai-watch.swift')
export const MAC_WATCH = join(root, 'build', 'mac', 'ai-watch')

export function buildMacWatch({ force = false } = {}) {
  if (process.platform !== 'darwin') {
    console.log('mac-watch: not a Mac, nothing to build')
    return null
  }
  // A change to how it is built (the targets, the flags) counts as much as one to the source.
  const newest = Math.max(statSync(src).mtimeMs, statSync(fileURLToPath(import.meta.url)).mtimeMs)
  if (!force && existsSync(MAC_WATCH) && statSync(MAC_WATCH).mtimeMs >= newest) return MAC_WATCH
  mkdirSync(dirname(MAC_WATCH), { recursive: true })
  const parts = ['arm64', 'x86_64'].map((arch) => {
    const part = `${MAC_WATCH}-${arch}`
    execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos12.0`, src, '-o', part], { stdio: 'inherit' })
    return part
  })
  execFileSync('xcrun', ['lipo', '-create', ...parts, '-output', MAC_WATCH], { stdio: 'inherit' })
  for (const part of parts) rmSync(part, { force: true })
  console.log('mac-watch: built', MAC_WATCH)
  return MAC_WATCH
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildMacWatch({ force: process.argv.includes('--force') })
