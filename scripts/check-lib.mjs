import { stripVTControlCharacters } from 'node:util'

const plain = (text) => stripVTControlCharacters(text).replaceAll('\u2014', '-')

export function testEnvironment(env) {
  const clean = { ...env }
  // A parent's team role must not change the role of a test's own helper, nor what somebody asked of a test in this terminal
  // before what is tried of it now (DAYS=2000, SEED=17, EYE_SRC=...).
  for (const name of Object.keys(clean)) if (/^(?:MAYORLY_ASKS|(?:EYE|E2E)_\w+|FROM|DAYS|STORIES|SEEDS?|PEEK|OWN|TIDY|SIRI|LONGER|MIXES)$/.test(name)) delete clean[name]
  return clean
}

export const parts = [
  { name: 'types', dir: '', tool: 'tsc', args: ['--noEmit', '-p', 'tsconfig.json'] },
  { name: 'server types', dir: 'server', tool: 'tsc', args: ['--noEmit'] },
  { name: 'tests, core', dir: '', tool: 'vitest', paths: ['src/core/', 'src/shared/'], args: ['src/core', 'src/shared', '--maxWorkers=2'] },
  { name: 'tests, app', dir: '', tool: 'vitest', paths: ['src/main/', 'src/site/'], args: ['src/main', 'src/site', '--maxWorkers=2'] },
  { name: 'tests, screens', dir: '', tool: 'vitest', paths: ['src/renderer/', 'src/phone/', 'vite.icons.test.ts'], args: ['src/renderer', 'src/phone', 'vite.icons.test.ts', '--maxWorkers=2'] },
  { name: 'tests, server', dir: 'server', tool: 'vitest', paths: ['server/src/'], args: ['--maxWorkers=1'] },
]

/** What goes to main, each commit once, and what main was before it. */
export function pushes(input) {
  const list = []
  for (const line of input.split(/\r?\n/).filter((line) => line.trim())) {
    const [, sha, remote, before] = line.trim().split(/\s+/)
    if (remote !== 'refs/heads/main' || /^0+$/.test(sha)) continue
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha ?? '')) throw new Error('Invalid commit in pre-push input.')
    if (!list.some((p) => p.sha === sha)) list.push({ sha, before: /^0*$/.test(before ?? '') ? null : before })
  }
  return list
}
export const pushCommits = (input) => pushes(input).map((p) => p.sha)

/** The tests a change touches, and what they stand on, out of `git diff --name-status`: as they were is how they are tried. */
export const testsBefore = (status) => status.split(/\r?\n/).map((line) => line.split('\t'))
  .filter(([kind, path]) => /^[MD]$/.test(kind) && /\.(?:test|fixtures?|setup)\.(?:ts|json)$|^server\/src\/test\//.test(path ?? ''))
  .map(([kind, path]) => ({ path, gone: kind === 'D', test: path.endsWith('.test.ts') }))

/** The parts in which fewer tests ran than before, out of two proofs. With one of them missing nobody can tell. */
export const fewerTests = (before, after) => (before?.parts && after?.parts ? before.parts : [])
  .map((p) => ({ name: p.name, then: p.tests, now: after.parts.find((n) => n.name === p.name)?.tests ?? 0 })).filter((p) => p.now < p.then)

/** "Changed on purpose: src/core/day.test.ts: what is otherwise now, and who asked for it", a line for each file. */
export const onPurpose = (messages) => new Map([...messages.matchAll(/^Changed on purpose: (\S+): (\S.{9,})$/gm)].map((m) => [m[1], m[2].trim()]))

/** Whether a package.json has nothing otherwise than the one in the commit, but for scripts of its own beside that one's. */
export function sameButScripts(committed, here) {
  const [a, b] = [committed, here].map((text) => JSON.parse(text))
  return JSON.stringify({ ...a, scripts: null }) === JSON.stringify({ ...b, scripts: null }) &&
    Object.entries(a.scripts ?? {}).every(([name, run]) => b.scripts?.[name] === run)
}

/** The packages a commit asks for that are not the ones installed. What is only for another system is not there, and may be so. */
export function otherPackages(asked, installed) {
  const out = []
  for (const [path, p] of Object.entries(asked.packages ?? {})) {
    if (!path || p.link) continue
    const has = installed.packages?.[path]
    if (!has) { if (!p.optional && !p.devOptional && !p.peer && !p.os && !p.cpu) out.push(`${path.replace(/^.*node_modules\//, '')} ${p.version}, which is not there`) }
    else if (has.version !== p.version) out.push(`${path.replace(/^.*node_modules\//, '')} ${p.version}, and ${has.version} is there`)
  }
  return out
}

export const uncovered = (files) => files.filter((file) => file.endsWith('.test.ts') && !parts.some((part) =>
  part.paths?.some((path) => path.endsWith('/') ? file.startsWith(path) : file === path)))

// The summary counts tests that ran. Skipped tests do not add evidence.
export function vitestResult(output) {
  const text = plain(output)
  const summary = [...text.matchAll(/^\s*Tests\s+(.+)$/gm)].at(-1)?.[1] ?? ''
  const count = (kind) => Number(new RegExp(`([\\d,]+) ${kind}\\b`).exec(summary)?.[1]?.replaceAll(',', '') ?? 0)
  const failed = [...new Set([...text.matchAll(/^\s*FAIL\s+(.+)$/gm)].map((match) => match[1].trim()))]
  return { tests: count('passed') + count('failed'), skipped: count('skipped') + count('todo'), failed, text }
}

export function proofMatches(proof, tree) {
  return !!proof && proof.tree === tree && typeof proof.commit === 'string' && Number.isFinite(Date.parse(proof.at)) &&
    Number.isFinite(proof.seconds) && proof.seconds >= 0 && Number.isInteger(proof.tests) && proof.tests >= 0 &&
    Array.isArray(proof.parts) && parts.every((part) => proof.parts.some((p) => p?.name === part.name && p.ok === true)) &&
    proof.parts.every((part) => part?.ok === true && Number.isFinite(part.seconds) && part.seconds >= 0 && Number.isInteger(part.tests) && part.tests >= 0)
}

export const oldProofs = (proofs, keep = 60) => [...proofs]
  .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.tree.localeCompare(b.tree)).slice(keep)

// A process we cannot inspect might still own the folder.
export const deadLock = (lock, alive) => Number.isInteger(lock?.pid) && lock.pid > 0 && !alive(lock.pid)

export function failureLines(output) {
  const lines = plain(output).split(/\r?\n/).map((line) => line.trimEnd()).filter(Boolean)
  // Tests of error handling can log expected errors before the actual failure report.
  let first = lines.findIndex((line) => /^\s*FAIL\s/.test(line))
  if (first < 0) first = lines.findIndex((line) => /\b(Error|error TS|AssertionError|Unhandled|EPERM|ENOENT|EMFILE)\b|^\s*[×✗]/.test(line))
  return lines.slice(first < 0 ? -30 : first, first < 0 ? undefined : first + 30)
}
