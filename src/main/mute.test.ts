import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// E2E_MUTE: a folder for the helper's script. The tests at the end run the real one then, and turn this computer's sound off for a moment.
const { E2E_MUTE } = process.env
const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => (process.env.E2E_MUTE ? process.cwd() : '/nowhere') } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_MUTE ?? '/nowhere' }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.slice(1).join(' ')), warn: (...a: unknown[]) => said.log.push(a.slice(1).join(' ')) } }))
const { helperOf, muter } = await import('./mute')

let dir: string
let note: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mute-'))
  note = join(dir, 'mute.txt')
  said.log.length = 0
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
/** In steps: a helper takes a turn or two to answer, and where the timers are 16 ms apart (Windows) so is each of those. */
const soon = async (ms = 5) => {
  for (let i = 0; i < 5; i++) await tick(ms / 5)
}

/** The computer's sound, and helpers for it that do as mute.swift and mute.ps1 do. `away`: headphones that were put away. */
function computer(o: { muted?: boolean; none?: boolean; hangs?: number } = {}) {
  const c = { muted: !!o.muted, away: false, started: 0, running: [] as { stop(): void; look(): void }[] }
  const start = () => {
    const n = ++c.started
    const [stdin, stdout] = [new PassThrough(), new PassThrough()]
    const proc = Object.assign(new EventEmitter(), { stdin, stdout, stderr: new PassThrough(), kill: () => me.stop() })
    let holds = existsSync(note)
    const say = (x: object) => stdout.write(`${JSON.stringify(x)}\n`)
    const exit = (code: number | null, signal: string | null) => {
      c.running = c.running.filter((r) => r !== me)
      proc.emit('exit', code, signal)
    }
    const off = () => {
      if (holds && c.away) return say({ off: 'away' })
      const how = !holds ? 'nothing' : c.muted ? 'back' : 'theirs'
      if (holds) {
        c.muted = holds = false
        rmSync(note)
      }
      say({ off: how })
    }
    const me = { stop: () => exit(null, 'SIGKILL'), look: () => void (holds && !c.away && off()) }
    c.running.push(me)
    void tick().then(() => {
      if (n <= (o.hangs ?? 0)) return
      if (holds) off()
      stdin.on('data', (d: Buffer) => {
        for (const word of d.toString().trim().split('\n')) {
          if (word === 'off') off()
          else if (o.none) say({ on: 'cannot' })
          else if (c.muted) say({ on: 'before' })
          else {
            c.muted = holds = true
            writeFileSync(note, 'mute::Speakers')
            say({ on: 'muted' })
          }
        }
      })
      stdin.on('end', () => {
        off()
        exit(0, null)
      })
    })
    return proc as never
  }
  return { c, start }
}

describe('the sound, off for a break', () => {
  it('goes off, is written down while it is, and is back before what waits for it', async () => {
    const { c, start } = computer()
    const mute = muter(note, start)
    mute.warm()
    mute.warm()
    await soon()
    expect([c.started, c.muted, existsSync(note)]).toEqual([1, false, false])
    mute.on()
    await soon()
    expect([c.muted, readFileSync(note, 'utf8')]).toEqual([true, 'mute::Speakers'])
    let then: boolean | null = null
    mute.off(() => (then = c.muted))
    await soon(20)
    // The helper is gone with it, and nothing is left to give back.
    expect([then, existsSync(note), c.running.length]).toEqual([false, false, 0])
    // And the next break is as the first.
    mute.on()
    await soon()
    expect([c.started, c.muted]).toEqual([2, true])
    mute.off()
    await soon(20)
    expect([c.muted, said.log]).toEqual([false, ['the sound is off meanwhile', 'the sound is back', 'the sound is off meanwhile', 'the sound is back']])
  })

  it('with nothing held the end of a break waits for nothing, and a helper that was not needed goes', async () => {
    const { c, start } = computer()
    const mute = muter(note, start)
    let then = 0
    mute.off(() => then++)
    mute.warm()
    await soon()
    mute.off(() => then++)
    expect([then, c.started]).toEqual([2, 1])
    await soon()
    expect([c.running.length, said.log]).toEqual([0, []])
  })

  it('what was muted before stays so, and what the person changed meanwhile is theirs', async () => {
    const quiet = computer({ muted: true })
    const one = muter(note, quiet.start)
    one.on()
    await soon()
    one.off()
    await soon(20)
    expect([quiet.c.muted, existsSync(note)]).toEqual([true, false])
    const { c, start } = computer()
    const two = muter(note, start)
    two.on()
    await soon()
    c.muted = false
    two.off()
    await soon(20)
    expect([c.muted, said.log.at(-1)]).toEqual([false, 'the sound was changed meanwhile, and stays so'])
  })
})

describe('the sound, cut off from its way back', () => {
  it('headphones put away in the middle of a break: the helper waits for them, and the breaks go on', async () => {
    const { c, start } = computer()
    const mute = muter(note, start)
    mute.on()
    await soon()
    c.away = true
    let then = 0
    mute.off(() => then++)
    await soon(20)
    // The end of the break waits for nothing; every second that passes asks whether there is something to end.
    for (let i = 0; i < 5; i++) mute.off()
    await soon()
    expect([then, c.running.length, existsSync(note)]).toEqual([1, 1, true])
    c.away = false
    c.running[0].look()
    await soon()
    expect([c.muted, c.started, c.running.length, existsSync(note)]).toEqual([false, 1, 0, false])
  })

  it('a helper ended by force: another gives back what it held, at once', async () => {
    const { c, start } = computer()
    const mute = muter(note, start)
    mute.on()
    await soon()
    c.running[0].stop()
    await soon(20)
    expect([c.muted, c.started, existsSync(note)]).toEqual([false, 2, false])
    // The break goes on, and ends like any other.
    let then = false
    mute.off(() => (then = true))
    await soon(20)
    expect([then, c.muted]).toEqual([true, false])
  })

  it('one that says nothing holds up nothing, and another takes over', async () => {
    const { c, start } = computer({ hangs: 1 })
    writeFileSync(note, 'mute::Speakers')
    c.muted = true
    const mute = muter(note, start, 600)
    mute.on()
    const at = performance.now()
    await new Promise<void>((r) => mute.off(r))
    expect(performance.now() - at).toBeGreaterThan(300)
    expect([c.muted, c.started]).toEqual([true, 1])
    await vi.waitFor(() => expect([c.muted, c.started, existsSync(note)]).toEqual([false, 2, false]))
    expect(performance.now() - at).toBeLessThan(5000)
  })

  it('both gone, as when the power went: the next launch gives it back, once', async () => {
    writeFileSync(note, 'mute::Speakers')
    const { c, start } = computer({ muted: true })
    muter(note, start)
    await soon(20)
    expect([c.muted, existsSync(note), c.running.length]).toEqual([false, false, 0])
    muter(note, start)
    expect(c.started).toBe(1)
  })

  it('no helper can run at that launch: the note stays for the next', async () => {
    writeFileSync(note, 'mute::Speakers')
    muter(note, () => null)
    await soon(20)
    expect(existsSync(note)).toBe(true)
  })

  it('one that falls over each time is given up after a few, though every second asks for the sound to be on', () => {
    vi.useFakeTimers()
    try {
      writeFileSync(note, 'mute::Speakers')
      let started = 0
      const mute = muter(note, () => {
        started++
        const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => {} })
        setTimeout(() => proc.emit('exit', 1, null), 50)
        return proc as never
      })
      for (let s = 0; s < 120; s++) {
        vi.advanceTimersByTime(1000)
        mute.off()
      }
      expect(started).toBe(4)
      expect(existsSync(note)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('no way to turn it off', () => {
  it('a helper that falls over before it has answered turned nothing off, and that is said', async () => {
    const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => {} })
    const mute = muter(note, () => proc as never)
    mute.on()
    proc.emit('exit', 1, null)
    await soon()
    mute.off()
    expect(mute.cannot()).toBe(true)
    // And one that did is no news any more.
    const { start } = computer()
    const next = muter(note, start)
    next.on()
    await soon()
    expect(next.cannot()).toBe(false)
    next.off()
    await soon(20)
  })

  it('an output with no mute, or a build with no helper: says so, and the break goes on without', async () => {
    const mute = muter(note, computer({ none: true }).start)
    mute.on()
    await soon()
    expect(mute.cannot()).toBe(true)
    mute.off()
    for (const start of [() => null, () => { throw new Error('EACCES') }]) {
      let n = 0
      const none = muter(note, () => (n++, start()))
      for (let i = 0; i < 45; i++) none.warm()
      none.on()
      expect([none.cannot(), n]).toEqual([true, 3])
      let then = false
      none.off(() => (then = true))
      expect(then).toBe(true)
    }
  })
})

// The real one, started as the app starts it: on CI's Windows runner (ci.yml), which has no sound of its own, and by
// hand on a computer that has, where nothing plays.
describe.runIf(!!E2E_MUTE)('the real helper', () => {
  const word = async (from: number, ms = 60_000) => {
    const at = performance.now()
    while (said.log.length <= from && performance.now() - at < ms) await soon(5)
    return said.log[from]
  }
  /** Whether the sound is off, which a second one can only tell by trying. */
  const muted = async () => {
    const other = muter(join(dir, 'other.txt'))
    const n = said.log.length
    other.on()
    const how = await word(n)
    await new Promise<void>((r) => other.off(r))
    await soon(300)
    said.log.splice(n)
    return how === 'the sound was off already'
  }

  it('turns the sound off and gives it back at the end', async () => {
    const mute = muter(note)
    mute.warm()
    const at = performance.now()
    mute.on()
    const first = await word(0)
    process.stdout.write(`\n::notice title=The sound's helper::after ${Math.round(performance.now() - at)} ms: ${first}\n`)
    expect([first, existsSync(note)]).toEqual(mute.cannot() ? ['the sound stays on: this output has no mute', false] : ['the sound is off meanwhile', true])
    if (mute.cannot()) return mute.off()
    expect(await muted()).toBe(true)
    const end = performance.now()
    await new Promise<void>((r) => mute.off(r))
    const took = performance.now() - end
    expect(said.log.at(-1)).toBe('the sound is back')
    process.stdout.write(`\n::notice title=The sound's helper::and back within ${Math.round(took)} ms\n`)
    expect([took < 400, existsSync(note), await muted()]).toEqual([true, false, false])
  }, 120_000)

  // Windows ends with a program what that has started, unless it is told otherwise.
  it('lives on when Mayorly is ended by force, for as long as it takes to give back what it holds', async () => {
    // An output that nobody has, so nothing here is turned on or off: it says that it is away, and once more as it goes.
    writeFileSync(note, 'mute::nobody has this one')
    const out = join(dir, 'said.txt')
    const says = () => readFileSync(out, 'utf8').split('\n').filter((l) => l.includes('away')).length
    const [cmd, args, how] = helperOf(note, 0)!
    const fd = openSync(out, 'a')
    const parent = spawn(process.execPath, ['-e', `require('node:child_process').spawn(${JSON.stringify(cmd)}, ${JSON.stringify(args)}, { ...${JSON.stringify(how)}, stdio: ['pipe', 1, 2] }); setInterval(() => {}, 1000)`], { stdio: ['ignore', fd, fd] })
    closeSync(fd)
    await vi.waitFor(() => expect(says()).toBe(1), 60_000)
    parent.kill('SIGKILL')
    await vi.waitFor(() => expect(says()).toBe(2), 10_000)
    expect(readFileSync(note, 'utf8')).toBe('mute::nobody has this one')
    process.stdout.write(`\n::notice title=The sound's helper::it outlived whoever started it\n`)
  }, 120_000)
})
