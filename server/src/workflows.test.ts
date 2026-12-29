import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The workflows may put something on every computer, so what they are made of is held to a few rules here: an action by
// its commit, no job that may do more than it has to, and a check from outside that fails only for a server that is down.

const at = new URL('../../.github/workflows/', import.meta.url)
const files = readdirSync(at).filter((f) => f.endsWith('.yml')).map((f) => ({ f, text: readFileSync(new URL(f, at), 'utf8').replace(/\r\n/g, '\n') }))
const of = (f: string) => files.find((x) => x.f === f)!.text

describe('the workflows', () => {
  it('name every action by its commit, with its version beside it', () => {
    const uses = files.flatMap(({ f, text }) => [...text.matchAll(/^ *- uses: (.*)$/gm)].map((m) => `${f}: ${m[1]}`))
    expect(uses.length).toBeGreaterThan(20)
    for (const u of uses) expect(u).toMatch(/: [\w.-]+\/[\w.-]+@[0-9a-f]{40}( # v\d+\.\d+\.\d+)?$/)
    for (const u of uses.filter((x) => x.includes(' actions/'))) expect(u).toMatch(/ # v\d/)
    // One commit an action, everywhere the same.
    const by = new Map<string, Set<string>>()
    for (const u of uses) { const [name, commit] = u.replace(/^.*?: /, '').split('@'); by.set(name, (by.get(name) ?? new Set()).add(commit)) }
    for (const [name, commits] of by) expect([...commits], name).toHaveLength(1)
  })

  it('say what they may do, and only what makes a release may write', () => {
    for (const { f, text } of files) {
      // voice-models.yml is one job, which makes a release, and runs again whenever it is changed: so it is left as it is.
      if (f !== 'voice-models.yml') expect(text.split('\njobs:\n')[0], f).toMatch(/^permissions:( \{\}|\n {2}contents: read)$/m)
      expect([...text.matchAll(/: write$/gm)].length, f).toBe(f === 'dist.yml' || f === 'voice-models.yml' ? 1 : 0)
    }
  })

  it('leave no sign-in of GitHub\'s behind in what was checked out', () => {
    for (const { f, text } of files) expect([...text.matchAll(/persist-credentials: false/g)].length, f).toBe([...text.matchAll(/uses: actions\/checkout@/g)].length)
  })

  it('never hold a release back for a hole somebody found in a package', () => {
    expect(of('ci.yml')).toMatch(/^ {2}audit:$/m)
    expect(/MAY_FAIL: (.*)/.exec(of('dist.yml'))![1].split(' ')).toContain('audit')
  })

  it('ask from outside whether the server is up, with no secret, and make no release by that', () => {
    const text = of('uptime.yml')
    expect(text).toContain('/health')
    expect(text).not.toMatch(/secrets\.|github\.token/)
    expect(of('dist.yml')).toContain("'.github/workflows/uptime.yml'")
  })
  it('builds the three Apple simulators without signing and annotates compiler failures', () => {
    const text = of('apple.yml')
    expect(text).toContain('runs-on: xcode-27')
    expect(text).toContain('node ../../scripts/aloud.mjs swift test')
    for (const scheme of ['MayorlyWatch', 'MayorlyVision', 'App']) expect(text).toContain(`-scheme ${scheme} -configuration Debug`)
    expect(text.match(/node scripts\/aloud.mjs xcodebuild/g)).toHaveLength(3)
    expect(text.match(/CODE_SIGNING_ALLOWED=NO/g)).toHaveLength(3)
    expect(text).toContain('name: apple-simulator')
    expect(text).not.toMatch(/secrets\.|altool|notarytool|allowProvisioning/)
  })

})
