import { execFileSync, execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { BuildInfo } from './src/shared/bridge'
import { parseNews, parseNotes } from './src/shared/notes'

// Stamped into every bundle at build time as __MAYORLY_BUILD__: the version, the commit,
// the moment of the build, and the top section of NOTES.md; for the phone what its newest sections have for a
// phone (src/shared/notes.ts). The app shows the notes once per build and the build in Settings, so a machine
// always knows what it is running.

function git(args: string): string {
  try {
    return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

/** As scripts/version.mjs works it out; without the whole history (a check on CI), the number of its notes alone. */
function versionHere(md: string): string {
  try {
    return execFileSync('node', ['scripts/version.mjs'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return `${/^## (\d+\.\d+) /m.exec(md)?.[1] ?? '0.0'}.0`
  }
}

export function buildInfo(phone = false): BuildInfo {
  // Tracked changes only: Vite drops a temporary copy of the config beside it while loading, which must not count.
  const commit = (git('rev-parse --short HEAD') || 'local') + (git('status --porcelain --untracked-files=no') ? '+' : '')
  let md = ''
  try {
    md = readFileSync('NOTES.md', 'utf8')
  } catch {
    // A build without its notes is still a build.
  }
  // CI works it out once for all of a release's builds (dist.yml), and ship:mac for the app and its pages.
  const version = process.env.MAYORLY_VERSION || versionHere(md)
  return { version, commit, builtAt: Date.now(), notes: phone ? null : parseNotes(md), ...(phone ? { news: parseNews(md) } : {}) }
}
