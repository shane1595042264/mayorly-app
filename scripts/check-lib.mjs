import { stripVTControlCharacters } from 'node:util'

const plain = (text) => stripVTControlCharacters(text).replaceAll('\u2014', '-')

export function testEnvironment(env) {
  const clean = { ...env }
  // A parent's team role must not change the role of a test's own helper.
  delete clean.MAYORLY_ASKS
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

export function pushCommits(input) {
  const commits = []
  for (const line of input.split(/\r?\n/).filter((line) => line.trim())) {
    const [, sha, remote] = line.trim().split(/\s+/)
    if (remote !== 'refs/heads/main' || /^0+$/.test(sha)) continue
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha ?? '')) throw new Error('Invalid commit in pre-push input.')
    if (!commits.includes(sha)) commits.push(sha)
  }
  return commits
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
