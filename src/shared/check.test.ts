import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script, not typed
import { deadLock, failureLines, oldProofs, parts, proofMatches, pushCommits, testEnvironment, uncovered, vitestResult } from '../../scripts/check-lib.mjs'

const sha = 'a'.repeat(40)
const other = 'b'.repeat(40)
const proof = {
  tree: sha, commit: other, at: '2026-12-31T12:00:00.000Z', seconds: 12, tests: 4,
  parts: parts.map((part: { name: string }) => ({ name: part.name, ok: true, seconds: 2, tests: 0 })),
}

describe('the local proof', () => {
  it('does not pass the checking agent\'s team role to a test helper', () => {
    const env = { MAYORLY_ASKS: '1', PATH: '/local/bin', CI: '1' }
    expect(testEnvironment(env)).toEqual({ PATH: '/local/bin', CI: '1' })
    expect(env.MAYORLY_ASKS).toBe('1')
  })

  it('checks only commits being pushed to main', () => {
    const input = [
      `refs/heads/work ${sha} refs/heads/main ${other}`,
      `refs/heads/main ${other} refs/heads/topic ${sha}`,
      `refs/heads/main ${sha} refs/heads/main ${other}`,
      `(delete) ${'0'.repeat(40)} refs/heads/main ${other}`,
      `refs/tags/v1 ${other} refs/tags/v1 ${'0'.repeat(40)}`,
    ].join('\r\n')
    expect(pushCommits(input)).toEqual([sha])
    expect(pushCommits(`HEAD ${other} refs/heads/main ${'0'.repeat(40)}`)).toEqual([other])
    expect(pushCommits('')).toEqual([])
    expect(() => pushCommits('HEAD broken refs/heads/main 0')).toThrow('Invalid commit')
  })

  it('knows a proof by its tree, not its commit', () => {
    expect(proofMatches(proof, sha)).toBe(true)
    expect(proofMatches({ ...proof, commit: sha }, sha)).toBe(true)
  })

  it('rejects a different tree', () => {
    expect(proofMatches(proof, other)).toBe(false)
  })

  it('does not trust missing, broken or failed proofs', () => {
    expect(proofMatches(null, sha)).toBe(false)
    expect(proofMatches({ tree: sha }, sha)).toBe(false)
    expect(proofMatches({ ...proof, parts: [] }, sha)).toBe(false)
    expect(proofMatches({ ...proof, parts: [null] }, sha)).toBe(false)
    expect(proofMatches({ ...proof, at: 'yesterday' }, sha)).toBe(false)
    expect(proofMatches({ ...proof, parts: [...proof.parts, { name: 'stream', ok: false, seconds: 1, tests: 0 }] }, sha)).toBe(false)
  })

  it('finds test files in no part, without mistaking similar directory names', () => {
    expect(uncovered(['src/core/a.test.ts', 'server/src/a.test.ts', 'vite.icons.test.ts', 'src/core-extra/a.test.ts', 'scripts/a.test.ts', 'server/scripts/a.test.ts', 'README.md']))
      .toEqual(['src/core-extra/a.test.ts', 'scripts/a.test.ts', 'server/scripts/a.test.ts'])
  })

  it('covers every test file git knows in this repository', () => {
    const files = execFileSync('git', ['ls-files', '-z', '*.test.ts'], { encoding: 'utf8' }).split('\0')
    expect(uncovered(files)).toEqual([])
  })

  it('keeps the newest 60 proofs without changing the list it was given', () => {
    const proofs = Array.from({ length: 65 }, (_, n) => ({ tree: String(n), at: new Date(n * 1000).toISOString() }))
    expect(oldProofs(proofs).map((p: { tree: string }) => p.tree)).toEqual(['4', '3', '2', '1', '0'])
    expect(proofs[0].tree).toBe('0')
    expect(oldProofs(proofs.slice(0, 60))).toEqual([])
  })

  it('takes over a dead process lock, but leaves a live or unreadable one alone', () => {
    expect(deadLock({ pid: 42 }, (pid: number) => pid !== 42)).toBe(true)
    expect(deadLock({ pid: 42 }, () => true)).toBe(false)
    expect(deadLock(null, () => false)).toBe(false)
    expect(deadLock({ pid: -1 }, () => false)).toBe(false)
    expect(deadLock({ pid: '42' }, () => false)).toBe(false)
  })

  it('limits diagnostics to 30 plain lines', () => {
    const text = `prefix\n\u001b[31mError: wrong\u001b[0m\n${Array.from({ length: 50 }, (_, n) => `line ${n}`).join('\n')}`
    expect(failureLines(text)).toHaveLength(30)
    expect(failureLines(text)[0]).toBe('Error: wrong')
    expect(failureLines('Error: expected in a passing test\n FAIL  actual test\nAssertionError: wrong')[0]).toBe(' FAIL  actual test')
    expect(vitestResult('')).toMatchObject({ tests: 0, failed: [] })
  })

  it('reads counts and failed names from real Vitest output', () => {
    // Captured with -t, once green and once with an assertion deliberately reversed.
    const green = ` ✓ src/shared/check.test.ts (9 tests | 8 skipped) 2ms
 Test Files  1 passed (1)
      Tests  1 passed | 8 skipped (9)
   Duration  108ms (transform 63%, setup 17%, import 8%, tests 7%, worker 6%)`
    const red = ` FAIL  src/shared/check.test.ts > the local proof > rejects a different tree
AssertionError: expected false to be true // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed | 8 skipped (9)
   Duration  111ms (transform 59%, setup 15%, tests 13%, import 7%, worker 5%)`
    expect(vitestResult(green)).toMatchObject({ tests: 1, skipped: 8, failed: [] })
    expect(vitestResult(`\u001b[31m${red}\u001b[0m`)).toMatchObject({ tests: 1, skipped: 8,
      failed: ['src/shared/check.test.ts > the local proof > rejects a different tree'] })
    expect(vitestResult(' Tests  2 failed | 1,234 passed | 3 skipped (1239)')).toMatchObject({ tests: 1236, skipped: 3 })
  })
})
