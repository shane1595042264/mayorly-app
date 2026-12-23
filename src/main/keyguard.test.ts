import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const said: string[] = []
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' } }))
vi.mock('./log', () => ({ log: { info: (_: string, t: string) => said.push(t), warn: (_: string, t: string) => said.push(t) } }))
const { keyGuard } = await import('./keyguard')

beforeEach(() => {
  said.length = 0
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})
afterEach(() => vi.useRealTimers())

/** A helper stood in for, and what it says. */
function helper() {
  const made: { out: PassThrough; child: EventEmitter; killed: boolean }[] = []
  const heard: string[] = []
  const guard = keyGuard({ changed: () => heard.push(`guard ${guard?.on()}`), running: () => heard.push(`running ${guard.running()?.join()}`), held: () => heard.push('held back') }, () => {
    const out = new PassThrough()
    const one = { out, killed: false, child: Object.assign(new EventEmitter(), { stdout: out, kill: () => void (one.killed = true) }) }
    made.push(one)
    return one.child as never
  })
  const say = async (...lines: string[]) => {
    for (const l of lines) made.at(-1)!.out.write(`${l}\n`)
    await new Promise((r) => setImmediate(r))
  }
  return { guard, heard, made, say, wait: (ms: number) => vi.advanceTimersByTimeAsync(ms) }
}

describe('the guard on the keyboard', () => {
  it('is known while it is up, and nobody can say before the helper has', async () => {
    const { guard, heard, say } = helper()
    expect(guard.on()).toBe(null)
    await say('{"guard":true}', '{"guard":true}', '{"guard":false}')
    expect([guard.on(), heard]).toEqual([false, ['guard true', 'guard false']])
  })
  it('tells of a shortcut held back once nothing has been written after it', async () => {
    const { heard, say, wait } = helper()
    await say('{"guard":true}', '{"option":1,"since":4000}')
    await wait(1000)
    await say('{"option":1,"since":1000}')
    await wait(1400)
    expect(heard).toEqual(['guard true'])
    await wait(200)
    expect(heard).toEqual(['guard true', 'held back'])
    await wait(60_000)
    expect(heard.length).toBe(2)
    await say('{"option":1,"since":60000}', '{"typed":true}')
    await wait(5000)
    expect(heard.length).toBe(2)
  })
  it('hears which window managers run, that none does as well, and a list that is the same is no news', async () => {
    const { guard, heard, say } = helper()
    expect(guard.running()).toBe(null)
    await say('{"running":[]}', '{"running":["com.knollsoft.Rectangle"]}', '{"running":["com.knollsoft.Rectangle"]}', '{"running":[]}')
    expect([guard.running(), heard]).toEqual([[], ['running ', 'running com.knollsoft.Rectangle', 'running ']])
  })
  it('sums an hour up in a line, and says nothing of an hour without', async () => {
    const { say, wait } = helper()
    await wait(10 * 60_000)
    await say('{"guard":true}')
    await wait(30 * 60_000)
    await say('{"guard":false}', '{"guard":true}', '{"option":1,"since":9000}')
    await wait(4 * 60_000)
    await say('{"guard":false}')
    await wait(20 * 60_000)
    expect(said).toEqual(['macOS guarded the keyboard for 34 of the last 60 minutes (2 times); meanwhile something was pressed with Option by itself: 1'])
    await wait(60 * 60_000)
    expect(said.length).toBe(1)
  })
  it('counts a night asleep beside a password box as no more than the hour', async () => {
    const { say, wait } = helper()
    await say('{"guard":true}')
    vi.setSystemTime(Date.now() + 8 * 3_600_000)
    await wait(60 * 60_000)
    expect(said).toEqual([expect.stringContaining('for 60 of the last 60 minutes')])
  })
  it('starts a helper that fell over again, a few times, though each says how things stand first', async () => {
    const { guard, made, say, wait } = helper()
    for (let i = 0; i < 8; i++) {
      await say('{"running":[]}', '{"guard":true}')
      made.at(-1)!.child.emit('exit', 1, null)
      expect(guard.on()).toBe(null)
      await wait(11_000)
    }
    expect(made.length).toBe(6)
    expect(said.at(-1)).toContain('not started again')
  })
  it('goes on starting one that falls once in a while', async () => {
    const { made, wait } = helper()
    for (let i = 0; i < 9; i++) {
      await wait(20 * 60_000)
      made.at(-1)!.child.emit('exit', 1, null)
      await wait(11_000)
    }
    expect(made.length).toBe(10)
  })
  it('goes with Mayorly', async () => {
    const { guard, made, heard, say, wait } = helper()
    await say('{"guard":true}', '{"option":1,"since":9000}')
    guard.stop()
    expect(made[0].killed).toBe(true)
    made[0].child.emit('exit', null, 'SIGTERM')
    await wait(60_000)
    expect([made.length, heard]).toEqual([1, ['guard true']])
  })
})
