import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => process.cwd() } }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: (...a: unknown[]) => process.env.E2E_SPEAK && console.log(...a) } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_SPEAK_DIR ?? '/nowhere' }))
import { FIRST, fromWav, speaker } from './speak'

// The voice Mayorly speaks with, by the lines of its helper; and with E2E_SPEAK=1 the real helper of this computer,
// which plays nothing.

/** A helper that writes down what it is asked, and answers when it is told to. */
function helper() {
  const asked: { id: number; text: string }[] = []
  const raw: string[] = []
  const all: (EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; ended: boolean; kill(): boolean })[] = []
  const spawn = () => {
    const h: (typeof all)[number] = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), ended: false, kill: () => h.emit('exit', null, 'SIGTERM') })
    h.stdin.on('data', (d: Buffer) => d.toString().split('\n').filter(Boolean).forEach((l) => (raw.push(l), asked.push(JSON.parse(l)))))
    h.stdin.on('finish', () => (h.ended = true))
    all.push(h)
    return h as unknown as ChildProcess
  }
  const says = (line: unknown) => all.at(-1)!.stdout.write(`${typeof line === 'string' ? line : JSON.stringify(line)}\n`)
  return { spawn, asked, raw, all, says, sound: (id: number) => says({ id, rate: 22050, sound: Buffer.from(Int16Array.of(1, -2, 3).buffer).toString('base64') }) }
}
const settle = () => new Promise((r) => setTimeout(r, 5))

describe('its voice', () => {
  it('runs while it is wanted, and has its first question ready before anybody asks', async () => {
    const h = helper()
    const s = speaker(h.spawn)
    expect(h.all).toHaveLength(0)
    s.ready(true)
    s.ready(true)
    await settle()
    expect(h.all).toHaveLength(1)
    expect(h.asked).toEqual([{ id: 1, text: FIRST }])
    expect(s.voice()).toBeNull()
    h.says({ voice: 'Samantha', plain: true })
    h.sound(1)
    await settle()
    expect(s.voice()).toEqual({ name: 'Samantha', plain: true })
    expect(await s.say(FIRST)).toEqual({ rate: 22050, sound: Int16Array.of(1, -2, 3) })
    expect(h.asked).toHaveLength(1)
    s.ready(false)
    await settle()
    expect(h.all[0].ended).toBe(true)
  })

  it('makes each thing once, sends nothing but ASCII, and makes all again in a better voice', async () => {
    const h = helper()
    const s = speaker(h.spawn)
    s.ready(true)
    h.says({ voice: 'Samantha', plain: true })
    const [a, b] = [s.say('One, café “Zoë”.'), s.say('One, café “Zoë”.')]
    await settle()
    expect(h.asked.map((x) => x.text)).toEqual([FIRST, 'One, café “Zoë”.'])
    expect(h.raw.every((l) => /^[\x20-\x7e]*$/.test(l))).toBe(true)
    h.sound(2)
    expect(await a).toBe(await b)
    // One was downloaded.
    h.says({ voice: 'Ava', plain: false })
    await settle()
    expect(s.voice()).toEqual({ name: 'Ava', plain: false })
    void s.say('One, café “Zoë”.')
    await settle()
    expect(h.asked).toHaveLength(3)
  })

  it('what failed, or came too late, is nothing, and is tried again the next time', async () => {
    const h = helper()
    const s = speaker(h.spawn, 40)
    s.ready(true)
    const a = s.say('One.')
    await settle()
    h.says('no JSON')
    h.says({ id: 2, error: 'no sound came' })
    expect(await a).toBeNull()
    expect(await s.say('One.')).toBeNull()
    expect(h.asked.filter((x) => x.text === 'One.')).toHaveLength(2)
  })

  it('a helper that falls is started again as something is to be said, three times, and then it is left', async () => {
    const h = helper()
    const s = speaker(h.spawn, 40)
    s.ready(true)
    for (let i = 0; i < 5; i++) {
      const p = s.say(`${i}`)
      await settle()
      h.all.at(-1)!.emit('exit', 3, null)
      expect(await p).toBeNull()
    }
    expect(h.all).toHaveLength(3)
    // Turned off and on, it may again.
    s.ready(false)
    s.ready(true)
    expect(h.all).toHaveLength(4)
  })

  it('one that hangs is started again: not for one answer that comes late, but when nothing comes at all', async () => {
    const h = helper()
    const s = speaker(h.spawn, 40)
    s.ready(true)
    h.sound(1)
    await settle()
    // All of a question late at once, on a computer that is busy, and then there after all.
    expect(await Promise.all([s.say('One.'), s.say('Two.'), s.say('Three.')])).toEqual([null, null, null])
    h.sound(2)
    await settle()
    expect(await s.say('One.')).toBeNull()
    expect(h.all).toHaveLength(1)
    // Nothing any more.
    expect(await s.say('Two.')).toBeNull()
    expect(await s.say('Three.')).toBeNull()
    void s.say('Four.')
    await settle()
    expect(h.all).toHaveLength(2)
    expect(h.asked.at(-1)!.text).toBe('Four.')
  })

  it('wakes each new one, also after a rest: its first words take a second', async () => {
    const h = helper()
    const s = speaker(h.spawn)
    s.ready(true)
    h.sound(1)
    await s.say(FIRST)
    s.ready(false)
    s.ready(true)
    await settle()
    expect(h.asked.map((x) => x.text)).toEqual([FIRST, FIRST])
  })

  it('a computer without one says nothing', async () => {
    const s = speaker(() => null)
    s.ready(true)
    expect([await s.say('One.'), s.voice()]).toEqual([null, null])
    const broken = speaker(() => { throw new Error('EACCES') })
    broken.ready(true)
    expect(await broken.say('One.')).toBeNull()
  })
})

describe('a WAV file', () => {
  const wav = (o: { kind?: number; channels?: number; bits?: number; more?: number } = {}) => {
    const fmt = Buffer.alloc(8 + 16 + (o.more ?? 0))
    fmt.write('fmt ')
    fmt.writeUInt32LE(16 + (o.more ?? 0), 4)
    fmt.writeUInt16LE(o.kind ?? 1, 8)
    fmt.writeUInt16LE(o.channels ?? 1, 10)
    fmt.writeUInt32LE(16000, 12)
    fmt.writeUInt16LE(o.bits ?? 16, 22)
    const list = Buffer.from('LIST\x03\0\0\0abc\0', 'latin1')
    const data = Buffer.alloc(8 + 4)
    data.write('data')
    data.writeUInt32LE(4, 4)
    data.writeInt16LE(7, 8)
    data.writeInt16LE(-7, 10)
    return Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE', 'latin1'), fmt, list, data])
  }
  it('is the sound in it, past what else it holds', () => {
    for (const more of [0, 2]) expect(fromWav(wav({ more }))).toEqual({ rate: 16000, sound: Int16Array.of(7, -7) })
  })
  it('is nothing when it is something else', () => {
    for (const b of [wav({ kind: 3 }), wav({ channels: 2 }), wav({ bits: 8 }), Buffer.from('no file'), Buffer.from('RIFF\0\0\0\0WAVE', 'latin1')]) expect(fromWav(b)).toBeNull()
  })
})

describe.runIf(process.env.E2E_SPEAK)('this computer\'s own', () => {
  beforeEach(() => void vi.useRealTimers())
  afterEach(() => {})
  it('says a question and its choices, soon, and is gone when it is not wanted', async () => {
    const s = speaker(undefined, 60_000)
    const t = Date.now()
    s.ready(true)
    const rows: string[] = []
    for (const text of [FIRST, "One, Baldur's Gate three.", 'Two, call Dana about the lease.', 'Did you mean one on one with Mike?', 'Café Zoë?']) {
      const from = Date.now()
      const p = await s.say(text)
      expect(p, text).not.toBeNull()
      const top = p!.sound.reduce((a, x) => Math.max(a, Math.abs(x)), 0)
      expect(top, text).toBeGreaterThan(3000)
      const ms = (p!.sound.length * 1000) / p!.rate
      expect(ms, text).toBeGreaterThan(300)
      expect(ms, text).toBeLessThan(6000)
      const loud = [...p!.sound].findIndex((x) => Math.abs(x) > 600)
      const tail = [...p!.sound].reverse().findIndex((x) => Math.abs(x) > 600)
      rows.push(`${text.length} letters: ${Math.round(ms)} ms of sound at ${p!.rate} Hz, had in ${Date.now() - from} ms, ${Math.round((loud * 1000) / p!.rate)} ms of quiet before and ${Math.round((tail * 1000) / p!.rate)} after`)
    }
    console.log(`::notice title=Its own voice::${JSON.stringify(s.voice())}, the first after ${Date.now() - t} ms in all%0A${rows.join('%0A')}`)
    expect(s.voice()?.name).toBeTruthy()
    s.ready(false)
  }, 120_000)
})
