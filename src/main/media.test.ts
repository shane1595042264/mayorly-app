import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// E2E_MEDIA: a folder for the helper's script. The test at the end plays a film in a window of its own then, on CI alone:
// it makes a sound, and "play" goes to whatever the computer last played.
const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => (process.env.E2E_MEDIA ? process.cwd() : '/nowhere') } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_MEDIA ?? '/nowhere' }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.slice(1).join(' ')), warn: (...a: unknown[]) => said.log.push(a.slice(1).join(' ')) } }))
const { pauser } = await import('./media')

beforeEach(() => void (said.log.length = 0))
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms))

/** A computer with something on, and helpers that do as busy.swift --media and media.ps1 do. */
function computer(plays: string | null = 'Aside') {
  const c = { plays, words: [] as string[], started: 0, live: 0, proc: null as (EventEmitter & { stdin: PassThrough; stdout: PassThrough }) | null }
  const start = () => {
    c.started++
    c.live++
    const [stdin, stdout] = [new PassThrough(), new PassThrough()]
    const proc = Object.assign(new EventEmitter(), { stdin, stdout, stderr: new PassThrough() })
    let held: string | null = null
    const play = () => {
      if (held) c.plays = held
      stdout.write(`${JSON.stringify({ played: !!held })}\n`)
      held = null
    }
    stdin.on('data', (d: Buffer) => {
      for (const word of d.toString().trim().split('\n')) {
        c.words.push(word)
        if (word !== 'pause') continue
        stdout.write(`${JSON.stringify({ paused: c.plays })}\n`)
        held = c.plays
        c.plays = null
      }
    })
    stdin.on('end', () => {
      if (held) play()
      c.live--
      proc.emit('exit', 0, null)
    })
    c.proc = proc
    return proc as unknown as ChildProcess
  }
  return Object.assign(c, { start })
}

describe('the video that waits for an eye break', () => {
  it('stops as the screen goes black, goes on after it, and leaves nothing running', async () => {
    const c = computer()
    const m = pauser(c.start)
    for (let i = 0; i < 45; i++) m.warm()
    expect(c.started).toBe(1)
    m.on()
    await tick()
    expect(c.plays).toBe(null)
    // The rule looks once a second: nothing more is said while it is black.
    m.warm()
    m.on()
    m.off()
    await tick()
    expect([c.plays, c.words, c.live]).toEqual(['Aside', ['pause'], 0])
    expect(said.log).toEqual(['a video waits for the break: Aside', 'the video goes on'])
    for (let i = 0; i < 100; i++) m.cool()
    expect(c.started).toBe(1)
  })

  it('says nothing where nothing plays, and goes when no break is near any more', async () => {
    const c = computer(null)
    const m = pauser(c.start)
    m.warm()
    m.cool()
    await tick()
    expect([c.words, c.live]).toEqual([[], 0])
    m.on()
    m.off()
    await tick()
    expect([c.words, c.live, said.log]).toEqual([['pause'], 0, []])
  })

  it('a helper that is missing, cannot start or falls over costs no break, and is not started every second', async () => {
    let n = 0
    for (const start of [() => null, () => { throw new Error('EACCES') }]) {
      n = 0
      const m = pauser(() => (n++, start()))
      for (let i = 0; i < 45; i++) m.warm()
      m.on()
      m.off()
      expect(n).toBe(1)
    }
    const c = computer()
    const m = pauser(c.start)
    m.warm()
    c.proc!.emit('exit', 3, null)
    for (let i = 0; i < 30; i++) m.warm()
    expect(c.started).toBe(1)
    m.on()
    m.off()
    // With the next break it is tried again.
    m.warm()
    expect(c.started).toBe(2)
  })
})

describe.runIf(!!process.env.E2E_MEDIA)('for real', () => {
  let page: ChildProcess | null = null
  afterEach(() => void page?.kill())
  /** A window that plays, and what it says of it. */
  const player = (kind: 'video' | 'music') => {
    const heard: string[] = []
    page = spawn(process.execPath, ['node_modules/electron/cli.js', 'scripts/e2e-media.cjs', kind], { stdio: ['ignore', 'pipe', 'inherit'] })
    createInterface({ input: page.stdout! }).on('line', (l) => heard.push(l.trim()))
    return { heard, until: (word: string, ms: number) => vi.waitFor(() => expect(heard.at(-1)).toBe(word), ms) }
  }

  it('pauses a film in a window and lets it go on', async () => {
    const film = player('video')
    await film.until('plays', 60_000)
    const m = pauser()
    m.warm()
    await tick(6000)
    const at = performance.now()
    m.on()
    await film.until('stands', 10_000)
    process.stdout.write(`\n::notice title=The video waits::after ${Math.round(performance.now() - at)} ms; ${said.log.join('; ')}\n`)
    await tick(4000)
    expect(film.heard.at(-1)).toBe('stands')
    m.off()
    await film.until('plays', 8000)
    process.stdout.write(`\n::notice title=The video waits::and goes on; ${said.log.join('; ')}\n`)
  }, 120_000)

  // Windows does not tell a browser's film from its song.
  it.runIf(process.platform === 'darwin')('leaves music alone', async () => {
    const song = player('music')
    await song.until('plays', 60_000)
    const m = pauser()
    m.on()
    await tick(4000)
    expect(song.heard.at(-1)).toBe('plays')
    m.off()
    await tick(1000)
    expect(said.log).toEqual([])
  }, 120_000)
})
