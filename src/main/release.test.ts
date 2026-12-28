import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script, not typed
import { together, verdict } from '../../scripts/ci-passed.mjs'
// @ts-expect-error a script, not typed
import { faults, wholeSave } from '../../scripts/smoke.mjs'

// What stands between a push and every installed app (.github/workflows/dist.yml): ci.yml passed on the same commit
// (scripts/ci-passed.mjs), and the packaged app came up (scripts/smoke.mjs).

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
    const may = /MAY_FAIL: (.*)/.exec(read('.github/workflows/dist.yml'))![1].split(/\s+/).filter(Boolean)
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
