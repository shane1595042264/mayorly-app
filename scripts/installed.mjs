// Whether what was just installed is well: the version asked for, still up half a minute later, its start counted as a good one,
// nothing wrong in its log, and the browser's extension heard. ship-mac.sh asks as its last step. It reads Mayorly's own files
// and says numbers and the parts they are about, never a line of the log, which has the names of tasks in it.
//
//   node scripts/installed.mjs 0.7.11 [the second it was opened in, as date +%s says it]
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const version = process.argv[2]
/** The same version may have been up before, and its log is no word on this one. */
const opened = Number(process.argv[3] ?? 0) * 1000
const data = join(homedir(), 'Library/Application Support/Mayorly')
const read = (file) => {
  try {
    return readFileSync(join(data, file), 'utf8')
  } catch {
    return ''
  }
}
const up = () => {
  try {
    return execFileSync('pgrep', ['-f', '/Applications/Mayorly.app/Contents/MacOS/Mayorly'], { encoding: 'utf8' }).trim() !== ''
  } catch {
    return false
  }
}
/** The log from this start on, the file before it included, as one that was full in between. */
const since = () => {
  const lines = `${read('logs/mayorly.log.1')}\n${read('logs/mayorly.log')}`.split('\n')
  const at = lines.findLastIndex((l) => l.includes(` Mayorly ${version} `) && l.includes('packaged=true') && Date.parse(l.split(' ')[0]) >= opened)
  return at < 0 ? null : { at: Date.parse(lines[at].split(' ')[0]), lines: lines.slice(at) }
}

const bad = []
const began = Date.now()
let start = null
while (!(start = since()) && Date.now() - began < 20_000) await wait(500)
if (!start) bad.push(`its log does not say that ${version} has started`)
// Written down a moment after that line.
await wait(2000)
// Taken away once the HUD has been up for half a minute (bootguard.ts).
while (existsSync(join(data, 'boot.json')) && up() && Date.now() - began < 60_000) await wait(1000)
if (existsSync(join(data, 'boot.json'))) bad.push('its start is not counted as a good one after a minute')
if (!up()) bad.push('it is not running any more')
start = since() ?? start
const count = (level) => {
  const by = new Map()
  for (const l of start?.lines ?? []) {
    const m = /^\S+ (warn|error)\s+(\[[a-z -]+\])?/.exec(l)
    if (m?.[1] === level) by.set(m[2] ?? 'without a name', (by.get(m[2] ?? 'without a name') ?? 0) + 1)
  }
  return [...by].map(([what, n]) => `${n} ${what}`).join(', ')
}
if (count('error')) bad.push(`errors in its log: ${count('error')}`)
let heard = 'no browser extension heard yet'
try {
  const copies = JSON.parse(read('extension.json')).copies.filter((c) => start && c.at >= start.at)
  if (copies.length) heard = `the browser's extension heard, ${copies.map((c) => c.version ?? 'an old one').join(' and ')}`
} catch {
  // Nobody has the extension here.
}
if (bad.length) {
  console.error(`✗ Mayorly ${version} is installed, and something is wrong: ${bad.join('; ')}.`)
  process.exit(1)
}
console.log(`✓ Mayorly ${version} is up and its start was a good one; ${count('warn') ? `warnings in its log: ${count('warn')}` : 'nothing wrong in its log'}; ${heard}.`)
