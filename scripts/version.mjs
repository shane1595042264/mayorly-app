// Which version a commit is: the number in front of the top section of NOTES.md ("## 0.2 Ask AI in one line"), which goes up
// with every round of news, and how many commits came after the one that wrote it there. Worked out from git alone, so
// the build a Mac makes itself, a release and the phone's say the same of the same commit, and the next one says more
// (MAYOR-147; docs/release.md, Versions).
//   node scripts/version.mjs                         0.2.7
//   node scripts/version.mjs --commit <sha>          of an earlier one
//   node scripts/version.mjs --after v0.2.9          0.2.10 where 0.2.9 is out already: no installed app goes back
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The number in front of the top section, "0.2"; null for notes from before they had one. */
export const topVersion = (md) => /^## (?:(\d+\.\d+) )?/m.exec(md)?.[1] ?? null

/** Whichever is the higher: this one, or the next after the one that is out. */
export function after(version, latest) {
  const [v, l] = [version, latest].map((x) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(x ?? '')?.slice(1).map(Number))
  if (!l) return version
  const more = v && ((v[0] - l[0]) || (v[1] - l[1]) || (v[2] - l[2]))
  return more > 0 ? version : `${l[0]}.${l[1]}.${l[2] + 1}`
}

/** Null where its notes have no number. Throws where the history is not all here, and nothing could be counted. */
export function versionOf(dir, commit = '') {
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim()
  // As it lies here, a section not committed yet included.
  const top = topVersion(commit ? git('show', `${commit}:NOTES.md`) : readFileSync(join(dir, 'NOTES.md'), 'utf8'))
  if (!top) return null
  if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('only a part of the history is here')
  const at = commit || 'HEAD'
  const wrote = git('log', '--first-parent', '--format=%H', `-S## ${top} `, at, '--', 'NOTES.md').split('\n').filter(Boolean).at(-1)
  return `${top}.${wrote ? git('rev-list', '--count', '--first-parent', `${wrote}..${at}`) : 0}`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => ((i) => (i < 0 ? '' : process.argv[i + 1] ?? ''))(process.argv.indexOf(name))
  try {
    const version = after(versionOf(join(fileURLToPath(import.meta.url), '../..'), arg('--commit')), arg('--after'))
    if (!version) throw new Error('the top section of NOTES.md has no version in front of its title')
    console.log(version)
  } catch (err) {
    console.error(`version: ${err instanceof Error ? err.message : err}`)
    process.exitCode = 1
  }
}
