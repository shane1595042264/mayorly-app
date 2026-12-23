import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' } }))
vi.mock('./agents', () => ({ AGENT_DIR: '/nowhere' }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
const { busyWatch } = await import('./busywatch')

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

/** A reader stood in for, and what it says from now on. */
function reader(ours = () => false) {
  const out = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdout: out, stderr: new PassThrough(), kill: () => {} })
  const watch = busyWatch(() => child as never, undefined, ours)
  watch.want(true)
  const say = async (line: string, secs = 1) => {
    out.write(`${line}\n`)
    await new Promise((r) => setImmediate(r))
    vi.setSystemTime(Date.now() + secs * 1000)
  }
  return { watch, say }
}
const clear = '{"mic":[],"on":false,"full":false,"awake":false}'
const failed = '{"mic":null,"on":false,"full":false,"awake":null,"err":"access denied"}'

describe('a Mac that cannot say whose the microphone is', () => {
  it('says nothing of a call while voice has it, and what it knows when voice has not', async () => {
    let ours = true
    const { watch, say } = reader(() => ours)
    await say('{"mic":null,"on":true,"full":false,"awake":false}')
    // Nobody can say, so the pet says it is time, and nothing goes black over a call.
    expect([watch.why(), watch.blind()]).toEqual([null, true])
    ours = false
    expect([watch.why(), watch.blind()]).toEqual(['a microphone, or a headset that has one, is in use', false])
    ours = true
    await say('{"mic":["us.zoom.xos","app.mayorly"],"on":true,"full":false,"awake":false}')
    expect([watch.why(), watch.blind()]).toEqual(['a call (us.zoom.xos is listening)', false])
  })
})

describe('a reader whose readings fail', () => {
  it('never says that nobody is on a call, from the start or after good ones', async () => {
    for (const before of [0, 3]) {
      const { watch, say } = reader()
      for (let i = 0; i < before; i++) await say(clear)
      if (before) expect(watch.why()).toBeNull()
      for (let i = 0; i < 10; i++) await say(failed)
      expect([watch.why(), watch.blind()], `${before} good ones first`).toEqual(['checking', false])
      for (let i = 0; i < 20; i++) await say(failed)
      // Nobody can say: the pet does, and nothing goes black.
      expect(watch.blind(), `${before} good ones first`).toBe(true)
      await say(clear, 0)
      expect([watch.why(), watch.blind()]).toEqual([null, false])
    }
  })
})
