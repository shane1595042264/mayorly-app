import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// E2E_CALLS: a folder for the reader's script. The last test runs the real one then.
const { E2E_CALLS } = process.env
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => (process.env.E2E_CALLS ? process.cwd() : '/nowhere') } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_CALLS ?? '/nowhere' }))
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

describe('a reader that is asked', () => {
  /** One that answers a line with the next of these, as busy.swift and busy-watch.ps1 do; nothing for null. */
  function asked(answers: (string | null)[]) {
    const [stdin, stdout] = [new PassThrough(), new PassThrough()]
    const paces: number[] = []
    let killed = 0
    stdin.on('data', (d: Buffer) => { for (const _ of d.toString().trimEnd().split('\n')) ((a) => a && stdout.write(`${a}\n`))(answers.shift()) })
    const watch = busyWatch((every) => (paces.push(every), Object.assign(new EventEmitter(), { stdin, stdout, stderr: new PassThrough(), kill: () => void killed++ }) as never), 5000)
    return { watch, paces, killed: () => killed }
  }
  const zoom = '{"mic":["us.zoom.xos","app.mayorly.helper"],"on":true,"full":false,"awake":false}'

  it('says what is so now, not what was a few seconds ago, and has no timer meanwhile', async () => {
    const { watch, paces } = asked([clear, zoom, clear])
    watch.want('asked')
    expect([await watch.ask(), await watch.ask(), await watch.ask()]).toEqual([[], ['us.zoom.xos'], []])
    expect(paces).toEqual([0])
    // Never blind for want of a reading nobody asked for.
    vi.setSystemTime(Date.now() + 3_600_000)
    expect(watch.blind()).toBe(false)
  })

  it('says that it cannot tell: no answer, a failed one, a Mac that does not say whose the microphone is, no reader', async () => {
    const { watch } = asked([null, failed, '{"mic":null,"on":true,"full":false,"awake":false}'])
    watch.want('asked')
    expect([await watch.ask(), await watch.ask(), await watch.ask()]).toEqual([null, null, null])
    const none = busyWatch(() => null, 5000)
    none.want('asked')
    expect(await none.ask()).toBeNull()
    expect(none.blind()).toBe(true)
  })

  it('has as long as it is given: Windows takes a few seconds to start one', async () => {
    const { watch } = asked([null])
    watch.want('asked')
    const [soon, later] = [watch.ask(30), watch.ask(5000)]
    expect(await soon).toBeNull()
    const said = asked([null, clear])
    said.watch.want('asked')
    const waits = said.watch.ask(5000)
    await new Promise((r) => setTimeout(r, 30))
    void said.watch.ask(30)
    expect(await waits).toEqual([])
    void later
  })

  // The real one, started as the app starts it: on CI's Windows runner (ci.yml, job voice), and on a Mac that has built
  // it (scripts/mac-watch.mjs). It opens no microphone and asks for nothing.
  it.runIf(!!E2E_CALLS)('is there within seconds, and answers every question at once', async () => {
    vi.useRealTimers()
    const watch = busyWatch(undefined, 5000)
    const began = performance.now()
    watch.want('asked')
    expect(await watch.ask(30_000)).toEqual(expect.any(Array))
    const start = performance.now() - began
    const took: number[] = []
    for (let i = 0; i < 40; i++) {
      const at = performance.now()
      const said = await watch.ask()
      took.push(said ? performance.now() - at : Infinity)
      await new Promise((r) => setTimeout(r, i % 2 ? 2 : 100))
    }
    watch.stop()
    took.sort((a, b) => a - b)
    process.stdout.write(`\n::notice title=The call reader::there after ${start.toFixed(0)} ms, then ${took.filter(isFinite).length} of ${took.length} questions answered: half within ${took[20].toFixed(0)} ms, the slowest ${took.at(-1)!.toFixed(0)} ms\n`)
    expect(took.filter((ms) => !isFinite(ms))).toEqual([])
  }, 60_000)

  it('starts over when it is to read by itself as well, or no longer', () => {
    const { watch, paces, killed } = asked([])
    for (const on of ['asked', 'asked', true, true, 'asked', false] as const) watch.want(on)
    expect([paces, killed()]).toEqual([[0, 5000, 0], 3])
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
