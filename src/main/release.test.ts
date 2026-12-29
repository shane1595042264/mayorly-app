import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script, not typed
import { together, verdict } from '../../scripts/ci-passed.mjs'
// @ts-expect-error a script, not typed
import { faults, wholeSave } from '../../scripts/smoke.mjs'
// @ts-expect-error a script, not typed
import { after, topVersion, versionOf } from '../../scripts/version.mjs'

// What stands between a push and every installed app (.github/workflows/dist.yml): ci.yml passed on the same commit
// (.github/workflows/checks.yml, scripts/ci-passed.mjs), and the packaged app came up (scripts/smoke.mjs). And the number it goes out under
// (scripts/version.mjs).

const job = (name: string, conclusion: string | null = null) => ({ name, status: conclusion ? 'completed' : 'in_progress', conclusion })

describe('whether ci has passed', () => {
  it('waits for every job, and passes with the last one', () => {
    expect(verdict([job('app', 'success'), job('drag')])).toMatchObject({ say: 'wait', names: ['drag'] })
    expect(verdict([job('app', 'success'), job('drag', 'success'), job('server', 'skipped')]).say).toBe('pass')
  })

  it('says no with the first that failed, whatever else is still going', () => {
    for (const how of ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure']) {
      expect(verdict([job('app', how), job('drag')])).toMatchObject({ say: 'fail', names: ['app'] })
    }
  })

  it('takes no jobs yet for no pass', () => {
    expect(verdict([]).say).toBe('wait')
    expect(verdict([job('talk', 'success')], ['talk']).say).toBe('wait')
  })

  it('neither waits for nor counts one that may fail, and names it when it did', () => {
    expect(verdict([job('app', 'success'), job('talk')], ['talk'])).toEqual({ say: 'pass', names: [], through: [] })
    expect(verdict([job('app', 'success'), job('talk', 'failure')], ['talk'])).toEqual({ say: 'pass', names: [], through: ['talk'] })
    expect(verdict([job('app', 'failure'), job('talk', 'failure')], ['talk'])).toMatchObject({ say: 'fail', names: ['app'] })
  })

  it('goes by any run of the commit that passed, else by the newest', () => {
    const [pass, wait, fail] = [{ say: 'pass' }, { say: 'wait' }, { say: 'fail' }]
    expect(together([fail, pass])).toBe(pass)
    expect(together([wait, fail])).toBe(wait)
    expect(together([fail, wait])).toBe(fail)
    expect(together([]).say).toBe('none')
  })

  it('lets nobody through that is not a job of ci.yml', () => {
    // Windows checks these out with line ends of its own.
    const read = (f: string) => readFileSync(f, 'utf8').replaceAll('\r', '')
    const jobs = [...read('.github/workflows/ci.yml').split('\njobs:\n')[1].matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1])
    const may = /MAY_FAIL: (.*)/.exec(read('.github/workflows/checks.yml'))![1].split(/\s+/).filter(Boolean)
    expect(jobs).toContain('app')
    expect(jobs).toEqual(expect.arrayContaining(may))
    // A job with a name of its own, or one that waits for another, is not what verdict() takes a job to be.
    expect(read('.github/workflows/ci.yml')).not.toMatch(/^ {4}(name|needs|strategy):/m)
  })
})

describe('whether the app came up', () => {
  const at = '2026-12-28T00:55:01.202Z'
  it('takes nothing amiss in an ordinary start', () => {
    expect(faults([
      `${at} info  Mayorly 0.1.258 win32 x64 electron 44.7.0 packaged=true`,
      `${at} warn  [updates] net::ERR_INTERNET_DISCONNECTED`,
      `${at} error child-process-gone {"type":"GPU","reason":"crashed","exitCode":1}`,
      `${at} error render-process-gone {"reason":"clean-exit","exitCode":0}`,
      `${at} error unhandledRejection Error: no answer`,
      '    at Plans.look (file:///app.asar/out/main/index.js:10:5)',
      `${at} info  [boot] up`,
    ].join('\n'))).toEqual([])
  })

  it('sees an error nobody caught, a page that went down and a launch that broke off', () => {
    const fatal = `${at} fatal uncaughtException Error: no such window`
    const page = `${at} error render-process-gone {"reason":"crashed","exitCode":5}`
    const boot = [`${at} error unhandledRejection TypeError: x is not a function`, '    at new Overlay (file:///app.asar/out/main/index.js:10:5)', '    at boot (file:///app.asar/out/main/index.js:900:3)'].join('\n')
    expect(faults(fatal)).toEqual([fatal])
    expect(faults(page)).toEqual([page])
    expect(faults(boot)).toHaveLength(1)
  })

  it('knows a save that is whole from a seed and from half a file', () => {
    expect(wholeSave(JSON.stringify({ lastBeat: 1, state: { schema: 1, ledgers: [], settings: {}, desk: {} } }))).toBe(true)
    for (const text of ['', '{"lastBeat":null,"state":{"schema":1}}', '{"lastBeat":1,"state":{"schema":1,"ledg']) expect(wholeSave(text)).toBe(false)
  })
})

describe('which version it is', () => {
  /** A history of its own, each step a commit. */
  function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-version-'))
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    git('init', '-q', '-b', 'main')
    const notes = (...tops: string[]) => writeFileSync(join(dir, 'NOTES.md'), `# Notes\n\n${tops.map((t) => `## ${t}\n\n- A line.\n`).join('\n')}`)
    const commit = (what = 'x') => {
      appendFileSync(join(dir, 'work'), `${what}\n`)
      git('add', '-A')
      git('commit', '-qm', what)
      return git('rev-parse', 'HEAD')
    }
    return { dir, git, notes, commit }
  }

  it('is the number of the newest news and the commits since, another one for each commit', () => {
    const { dir, git, notes, commit } = repo()
    notes('Older, without a number')
    const before = commit()
    expect(versionOf(dir)).toBeNull()
    notes('0.2 One', 'Older, without a number')
    // Written and not committed yet: this is what the next commit begins with.
    expect(versionOf(dir)).toBe('0.2.0')
    commit()
    expect(versionOf(dir)).toBe('0.2.0')
    commit()
    const second = commit()
    expect(versionOf(dir)).toBe('0.2.2')
    // Said in other words it is the same version.
    notes('0.2 One, said better', 'Older, without a number')
    commit()
    expect(versionOf(dir)).toBe('0.2.3')
    // Somebody else's branch comes in as one step, whatever is in it.
    git('checkout', '-qb', 'other', second)
    for (let i = 0; i < 5; i++) {
      writeFileSync(join(dir, `other${i}`), '')
      git('add', '-A')
      git('commit', '-qm', 'o')
    }
    git('checkout', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'm', 'other')
    expect(versionOf(dir)).toBe('0.2.4')
    notes('0.20 Much later', '0.2 One, said better', 'Older, without a number')
    commit()
    expect(versionOf(dir)).toBe('0.20.0')
    expect([versionOf(dir, second), versionOf(dir, before)]).toEqual(['0.2.2', null])
    // A part of the history cannot be counted in.
    const part = mkdtempSync(join(tmpdir(), 'mayorly-version-'))
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, part], { stdio: 'ignore' })
    expect(() => versionOf(part)).toThrow(/history/)
  })

  it('is always more than what is out', () => {
    expect(after('0.2.0', 'v0.1.274')).toBe('0.2.0')
    expect(after('0.2.10', 'v0.2.9')).toBe('0.2.10')
    expect(after('0.2.9', 'v0.2.9')).toBe('0.2.10')
    // An earlier commit released again, from before the notes had numbers too.
    expect([after('0.2.3', 'v0.10.1'), after(null, 'v0.10.1'), after('1.0.0', 'v0.99.7'), after('0.2.0', '')]).toEqual(['0.10.2', '0.10.2', '1.0.0', '0.2.0'])
  })

  it('has a number in front of the newest news, and they go down from there', () => {
    const md = readFileSync('NOTES.md', 'utf8')
    expect(topVersion(md)).toMatch(/^\d+\.\d+$/)
    const all = [...md.matchAll(/^## (?:(\d+)\.(\d+) )?/gm)].map((m) => (m[1] ? +m[1] * 1000 + +m[2] : null))
    const numbered = all.filter((x) => x !== null)
    expect(all.slice(0, numbered.length)).toEqual(numbered)
    expect(new Set(numbered).size).toBe(numbered.length)
    expect(numbered).toEqual([...numbered].sort((a, b) => b! - a!))
  })
})
