import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// E2E_PRESS: a folder for the helper's script and the windows of the tests at the end, which press keys on this computer.
const { E2E_PRESS } = process.env

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' }, systemPreferences: { isTrustedAccessibilityClient: () => true } }))
vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn() } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_PRESS ?? '/nowhere' }))
const { presser } = await import('./press')
const { log } = await import('./log')
const { piecesOf } = await import('../shared/pressing')

type Asked = Record<string, unknown> & { do: string }

/**
 * A made-up desk behind a helper: which window has the keyboard and what is in it, and what a press of the shortcut does
 * to that. What was pressed and typed, and where.
 */
function desk(o: { ready?: object | null; readyMs?: number; own?: string; press?: (d: ReturnType<typeof desk>['at']) => void; no?: (a: Asked) => string | undefined; hangs?: (a: Asked) => boolean } = {}) {
  const at = { app: 'mail', window: 'm1' as string | null, el: 'e1', is: 'text' as 'text' | 'blank' | 'password' | 'other', windows: [['m1', 'mail']] as [string, string][] }
  const asked: Asked[] = []
  const typed: string[] = []
  const h = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), killed: false, kill: () => ((h.killed = true), h.emit('exit', null, 'SIGTERM'), true) })
  h.stdin.on('data', (d: Buffer) => {
    for (const line of d.toString().trim().split('\n')) {
      const a = JSON.parse(line) as Asked & { id: number }
      asked.push(a)
      if (o.hangs?.(a)) continue
      const no = o.no?.(a)
      if (!no && a.do === 'press') o.press?.(at)
      if (!no && a.do === 'type') typed.push(`${a.app} ${a.window}: ${a.text}`)
      if (!no && a.do === 'enter') typed.push(`${a.app} ${a.window}: Enter`)
      h.stdout.write(`${JSON.stringify({ id: a.id, ...(no ? { no } : a.do === 'look' ? at : { ok: true }) })}\n`)
    }
  })
  h.stdin.on('finish', () => h.emit('exit', 0, null))
  if (o.ready !== null) setTimeout(() => h.stdout.write(`${JSON.stringify(o.ready ?? { ready: true, own: o.own ?? 'mayorly' })}\n`), o.readyMs ?? 2)
  const said = () => [...typed.reduce((all, x) => ((i) => all.set(x.slice(0, i), (all.get(x.slice(0, i)) ?? '') + x.slice(i + 2).replace(/^Enter$/, '⏎')))(x.indexOf(': ')), new Map<string, string>())]
  return { h: h as unknown as ChildProcess & { killed: boolean }, at, asked, said, does: () => asked.map((a) => a.do).filter((x) => x !== 'look') }
}
/** The box of an app comes up over everything, and goes again. */
const box = (d: ReturnType<typeof desk>['at']) => {
  const open = d.windows.some(([w]) => w === 'c1')
  Object.assign(d, open ? { app: 'mail', window: 'm1', el: 'e1', windows: [['m1', 'mail']] } : { app: 'claude', window: 'c1', el: 'box', is: 'text', windows: [['m1', 'mail'], ['c1', 'claude']] })
}
const from = (mac: boolean, runs: (() => ReturnType<typeof desk>)[], more: Partial<Parameters<typeof presser>[0]> = {}) => {
  const made: ReturnType<typeof desk>[] = []
  return { made, p: presser({ mac, allowed: () => true, start: () => ((d) => (made.push(d), d.h))(runs[made.length]()), ...more }) }
}

describe('a shortcut for words of the person\'s own', () => {
  beforeEach(() => void (vi.mocked(log.info).mockClear(), vi.mocked(log.warn).mockClear()))

  it('is pressed by the place of its key where that is known, and looked at no further with nothing to type', async () => {
    const { p, made } = from(true, [() => desk(), () => desk()])
    expect(await p.press('Cmd+Shift+A')).toBeNull()
    expect(await p.press('Alt+Z', 'KeyZ')).toBeNull()
    expect(made.map((d) => d.asked)).toEqual([[{ id: 1, do: 'press', mods: ['shift', 'cmd'], key: 'A' }], [{ id: 1, do: 'press', mods: ['alt'], key: 'Z', at: 'KeyZ' }]])
  })

  it('types what was said where it led, in pieces, and sends it', async () => {
    const { p, made } = from(true, [() => desk({ press: box })])
    const words = 'how far is the sun from Earth, é and 🍅?'
    expect(await p.press('Alt+Space', undefined, words, true)).toBeNull()
    expect(made[0].said()).toEqual([['claude c1', `${words}⏎`]])
    expect(made[0].asked.filter((a) => a.do === 'type').length).toBeGreaterThan(1)
    expect(vi.mocked(log.info).mock.calls.flat().join(' ')).toMatch(/typed into the text field it led to after \d+ ms/)
    // What was typed is in no log.
    expect(JSON.stringify([...vi.mocked(log.info).mock.calls, ...vi.mocked(log.warn).mock.calls])).not.toMatch(/sun|Earth/)
  })

  it('presses once more where the first one only closed the box, and never types into the mail beneath', async () => {
    const { p, made } = from(true, [() => ((d) => (box(d.at), d))(desk({ press: box }))])
    expect(await p.press('Alt+Space', undefined, 'hello', true)).toBeNull()
    expect([made[0].does().filter((x) => x === 'press').length, made[0].said()]).toEqual([2, [['claude c1', 'hello⏎']]])
  })

  it('says in words why nothing was typed', async () => {
    const { p, made } = from(true, [
      () => desk(),
      () => desk({ press: (d) => (box(d), (d.is = 'password')) }),
      () => desk({ no: (a) => (a.do === 'press' ? 'guard' : undefined) }),
      () => desk({ ready: { no: 'access' } }),
    ])
    expect(await p.press('Alt+Space', undefined, 'x')).toBe('Nothing to type in came up, so nothing was typed')
    expect(await p.press('Alt+Space', undefined, 'x')).toBe('That is a password box, so nothing was typed')
    expect(await p.press('Alt+K')).toMatch(/^Not pressed: some app guards the keyboard/)
    expect(await p.press('Alt+K')).toMatch(/^macOS lets Mayorly press no keys yet/)
    expect(made.map((d) => d.said())).toEqual([[], [], [], []])
    expect(await p.press('')).toMatch(/no such key/)
    expect(made).toHaveLength(4)
    const shut = presser({ mac: true, allowed: () => false, start: () => null })
    expect(await shut.press('Alt+K')).toMatch(/^macOS lets Mayorly press no keys yet/)
  }, 10_000)

  it('stops where something else comes up in the middle of it, and sends nothing', async () => {
    let n = 0
    const { p, made } = from(true, [() => desk({ press: box, no: (a) => (a.do === 'type' && ++n > 1 ? 'moved' : undefined) })])
    expect(await p.press('Alt+Space', undefined, 'a long question that takes more than one piece', true)).toBe('Something else came up in the middle of it, so not all of it was typed and nothing was sent')
    expect(made[0].does()).toEqual(['press', 'type', 'type'])
  })

  it('goes through one helper on Windows, started while somebody has such words, and again after it fell over', async () => {
    const { p, made } = from(false, [() => desk({ press: box }), () => desk({ no: () => 'admin' })])
    p.ready(true)
    p.ready(true)
    // Set on a Mac: a PC has no Cmd. Two at once go one after the other.
    expect(await Promise.all([p.press('Cmd+Shift+M'), p.press('Alt+Space', undefined, 'hello', true)])).toEqual([null, null])
    expect(made).toHaveLength(1)
    expect(made[0].asked.find((a) => a.do === 'press')).toMatchObject({ mods: ['ctrl', 'shift'], key: 'M' })
    made[0].h.kill()
    expect(await p.press('Alt+K')).toBe('Windows lets nobody press keys in an app that runs as administrator')
    expect(made).toHaveLength(2)
    p.ready(false)
    await vi.waitFor(() => expect(made[1].h.stdin!.writableEnded).toBe(true))
  })

  it('one that falls over again and again is left alone until somebody asks for a press', async () => {
    const falls = () => ((d) => (setTimeout(() => d.h.emit('exit', 1, null), 1), d))(desk({ ready: null }))
    const { p, made } = from(false, [falls, falls, falls, () => desk()])
    for (let i = 0; i < 6; i++) {
      p.ready(true)
      await new Promise((r) => setTimeout(r, 70))
    }
    expect(made).toHaveLength(3)
    expect(await p.press('Alt+K')).toBeNull()
    expect(made).toHaveLength(4)
  })

  it('does not wait for ever for one that hangs or takes its time, and one that cannot be started costs nothing', async () => {
    const FAILED = 'The shortcut was not pressed: Mayorly could not do it'
    const { p, made } = from(true, [() => desk({ hangs: () => true })], { lateMs: 30 })
    expect(await p.press('Alt+K')).toBe(FAILED)
    expect(made[0].h.killed).toBe(true)
    // Windows starts it as somebody logs in, which takes long: this press is given up, and the next finds it there.
    const slow = from(false, [() => desk({ readyMs: 80 })], { startMs: 20 })
    expect(await slow.p.press('Alt+K')).toBe(FAILED)
    await new Promise((r) => setTimeout(r, 100))
    expect(await slow.p.press('Alt+K')).toBeNull()
    expect([slow.made.length, slow.made[0].does()]).toEqual([1, ['press']])
    const none = presser({ mac: true, allowed: () => true, start: () => null })
    expect(await none.press('Alt+K')).toBe(FAILED)
    const broken = presser({ mac: false, allowed: () => true, start: () => { throw new Error('spawn EACCES') } })
    expect(() => broken.ready(true)).not.toThrow()
    expect(await broken.press('Alt+K')).toBe(FAILED)
  })
})

/**
 * What no other test reaches: real key presses, Windows' own shortcuts, and what UI Automation says of the window that came
 * up. On CI's Windows runner alone (.github/workflows/ci.yml, job press), since the keys go to whatever is in front.
 */
describe.runIf(!!E2E_PRESS && process.platform === 'win32')('for real, on Windows', () => {
  const dir = E2E_PRESS!
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const until = async (what: string, yes: () => boolean, ms = 15_000) => {
    for (const from = Date.now(); !yes(); await wait(20)) if (Date.now() - from > ms) throw new Error(`never: ${what}`)
  }
  let n = 0
  /** A window of the test's own (scripts/e2e-press-box.cs). Mail is a program of its own by its name, as an AI's is. */
  async function open(kind: string, late = 60) {
    const file = join(dir, `${kind}-${++n}.txt`)
    const child = spawn(join(dir, kind === 'mail' ? 'mail.exe' : 'box.exe'), [kind, String(late), file])
    const gone = new Promise((r) => child.on('exit', r))
    await until(`${kind} is there`, () => existsSync(`${file}.ready`))
    return {
      async front() {
        writeFileSync(`${file}.do`, 'front')
        await until('mail is in front', () => existsSync(`${file}.front`))
        await wait(150)
      },
      async end() {
        writeFileSync(`${file}.do`, 'end')
        await gone
        const [pressed, entered, text, ...rest] = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\n')
        return { pressed: Number(pressed), entered: Number(entered), text, rest: rest.join('') }
      },
    }
  }
  let mail: Awaited<ReturnType<typeof open>>
  const p = presser()
  const told: string[] = []
  beforeAll(async () => {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Path '${resolve('scripts/e2e-press-box.cs')}' -OutputAssembly '${join(dir, 'box.exe')}' -OutputType WindowsApplication -ReferencedAssemblies System.Windows.Forms, System.Drawing`])
    copyFileSync(join(dir, 'box.exe'), join(dir, 'mail.exe'))
    p.ready(true)
    mail = await open('mail')
  }, 120_000)
  afterAll(async () => {
    p.ready(false)
    process.stdout.write(`\n::notice title=Pressed on Windows::${told.join('%0A')}\n`)
    // Not a letter of any of it went into what somebody was writing.
    expect(await mail.end()).toEqual({ pressed: 0, entered: 0, text: '', rest: '' })
  })

  const WORDS = 'How far is the sun, \u00e9t\u00e9 \u4f60\u597d? \u{1f345}'
  /** One press for each of these, whoever has the keyboard then: mail, or the box of the one before. */
  async function tried(kind: string, late = 60, { text = WORDS, enter = true, has = ['mail'] as ('mail' | 'box')[] } = {}) {
    const box = await open(kind, late)
    const why: (string | null)[] = []
    const ms: number[] = []
    for (const who of has) {
      if (who === 'mail') await mail.front()
      const from = Date.now()
      why.push(await p.press('Ctrl+Alt+J', 'KeyJ', text || undefined, enter))
      ms.push(Date.now() - from)
      await wait(400)
    }
    const is = await box.end()
    told.push(`${kind} after ${late} ms, with ${has.join(' and ')} in front: ${why.map((w, i) => `${w ?? 'done'} in ${ms[i]} ms`).join(', ')}, ${JSON.stringify(is)}`)
    return { why: why.length > 1 ? why : why[0], ...is }
  }

  it('types the words into the box that comes up, however late, and sends them', async () => {
    expect(await tried('field')).toEqual({ why: null, pressed: 1, entered: 1, text: WORDS, rest: '' })
    expect(await tried('field', 900, { enter: false })).toEqual({ why: null, pressed: 1, entered: 0, text: WORDS, rest: '' })
  }, 40_000)
  it('presses once more where the box was open and the shortcut closed it, also under another window once it is known', async () => {
    expect(await tried('switch', 60, { has: ['box', 'mail'] })).toEqual({ why: [null, null], pressed: 4, entered: 2, text: WORDS + WORDS, rest: '' })
  }, 40_000)
  it('a window that says nothing of what is in it gets them as well', async () => {
    expect(await tried('raw')).toEqual({ why: null, pressed: 1, entered: 1, text: '', rest: WORDS })
  }, 40_000)
  it('types nothing into a password box, nor where nothing came up', async () => {
    expect(await tried('password')).toEqual({ why: 'That is a password box, so nothing was typed', pressed: 1, entered: 0, text: '', rest: '' })
    expect(await tried('nothing')).toEqual({ why: 'Nothing to type in came up, so nothing was typed', pressed: 1, entered: 0, text: '', rest: '' })
  }, 40_000)
  it('stops where something else comes up in the middle of it, and sends nothing', async () => {
    // Long enough that stopping can be told from being done: a slow computer shows the other window a look or two late.
    const pieces = piecesOf(`${WORDS} `.repeat(6))
    const is = await tried('thief', 60, { text: pieces.join('') })
    expect(is).toMatchObject({ why: expect.stringContaining('Something else came up'), pressed: 1, entered: 0 })
    // Whole pieces from the start, and most of them never typed.
    const typed = is.text + is.rest
    const of = pieces.findIndex((_, i) => pieces.slice(0, i + 1).join('') === typed) + 1
    expect(of).toBeGreaterThan(0)
    expect(of).toBeLessThanOrEqual(pieces.length / 2)
  }, 40_000)
  it('presses alone where there is nothing to type, and says when there is no such key', async () => {
    expect(await tried('field', 60, { text: '' })).toEqual({ why: null, pressed: 1, entered: 0, text: '', rest: '' })
    expect(await p.press('Ctrl+Alt+NoSuchKey')).toContain('no such key')
  }, 40_000)
})
