import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script, not typed
import { deadLock, failureLines, fewerTests, oldProofs, onPurpose, otherPackages, parts, proofMatches, pushCommits, pushes, sameButScripts, testEnvironment, testsBefore, uncovered, vitestResult } from '../../scripts/check-lib.mjs'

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

  it('has no test that is switched off', () => {
    const files = execFileSync('git', ['ls-files', '-z', '*.test.ts'], { encoding: 'utf8' }).split('\0').filter(Boolean)
    const off = files.filter((f) => /\b(?:it|test|describe)\.(?:skip|todo|only|fails)\b/.test(readFileSync(f, 'utf8')))
    expect(off).toEqual([])
  })

  it('knows what main was before each push, for what it held then', () => {
    const none = '0'.repeat(40)
    expect(pushes(`refs/heads/work ${sha} refs/heads/main ${other}`)).toEqual([{ sha, before: other }])
    expect(pushes(`refs/heads/main ${sha} refs/heads/main ${none}`)).toEqual([{ sha, before: null }])
  })

  it('tries the tests a push changes or takes away as they were, with what they stand on', () => {
    const status = ['M\tsrc/core/day.test.ts', 'D\tsrc/main/old.test.ts', 'A\tsrc/core/new.test.ts', 'M\tsrc/main/streamroom.fixture.ts', 'M\tserver/src/test/db.ts', 'M\tsrc/core/day.ts', ''].join('\n')
    expect(testsBefore(status)).toEqual([
      { path: 'src/core/day.test.ts', gone: false, test: true }, { path: 'src/main/old.test.ts', gone: true, test: true },
      { path: 'src/main/streamroom.fixture.ts', gone: false, test: false }, { path: 'server/src/test/db.ts', gone: false, test: false },
    ])
  })

  it('takes a promise back only where a commit says which and why', () => {
    const said = onPurpose(['A rest is black no more', '', 'Changed on purpose: src/shared/eyes.test.ts: a break only tells, as the founder asked for', 'Changed on purpose: src/core/day.test.ts: yes',
      'changed on purpose: src/core/a.test.ts: written small', 'Changed on purpose: src/core/b.test.ts'].join('\n'))
    expect([...said]).toEqual([['src/shared/eyes.test.ts', 'a break only tells, as the founder asked for']])
  })

  it('tells the parts in which fewer tests ran than before', () => {
    const of = (core: number, app: number) => ({ parts: [{ name: 'tests, core', tests: core }, { name: 'tests, app', tests: app }] })
    expect(fewerTests(of(5, 7), of(5, 9))).toEqual([])
    expect(fewerTests(of(5, 7), of(6, 6))).toEqual([{ name: 'tests, app', then: 7, now: 6 }])
    expect(fewerTests(of(5, 7), { parts: [{ name: 'tests, core', tests: 5 }] })).toEqual([{ name: 'tests, app', then: 7, now: 0 }])
    // Main was pushed from another computer, whose proof is not here.
    expect(fewerTests(null, of(1, 1))).toEqual([])
  })

  it('installs beside nothing that is in no commit, but for scripts somebody else has in package.json', () => {
    const is = JSON.stringify({ name: 'x', scripts: { test: 'vitest run' }, dependencies: { a: '1.0.0' } })
    const like = (o: object) => JSON.stringify({ ...JSON.parse(is), ...o }, null, 2)
    expect(sameButScripts(is, like({}))).toBe(true)
    expect(sameButScripts(is, like({ scripts: { test: 'vitest run', mobile: 'vite' } }))).toBe(true)
    expect(sameButScripts(is, like({ scripts: { test: 'true' } }))).toBe(false)
    expect(sameButScripts(is, like({ scripts: {} }))).toBe(false)
    expect(sameButScripts(is, like({ dependencies: { a: '2.0.0' } }))).toBe(false)
  })

  it('proves nothing with other packages than the commit asks for', () => {
    const asked = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/a/node_modules/b': { version: '2.0.0' }, 'node_modules/win': { version: '1.0.0', optional: true, os: ['win32'] } } }
    expect(otherPackages(asked, { packages: { 'node_modules/a': { version: '1.0.0' }, 'node_modules/a/node_modules/b': { version: '2.0.0' } } })).toEqual([])
    expect(otherPackages(asked, { packages: { 'node_modules/a': { version: '0.9.0' } } })).toEqual(['a 1.0.0, and 0.9.0 is there', 'b 2.0.0, which is not there'])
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
