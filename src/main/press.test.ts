import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// E2E_PRESS: a folder for the helper's script and the windows of the tests at the end, which press keys on this computer.
const { E2E_PRESS } = process.env

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' }, systemPreferences: { isTrustedAccessibilityClient: () => true } }))
vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn() } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_PRESS ?? '/nowhere' }))
const { presser, windowsOf, THEIRS_MS } = await import('./press')
const { log } = await import('./log')
const { piecesOf } = await import('../shared/pressing')
const { MAC_PANELS, panelStep, panelWatch, screenLine } = await import('../shared/screenwatch')

type Asked = Record<string, unknown> & { do: string }
type PanelReading = import('../shared/screenwatch').PanelReading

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
      if (!no && a.do === 'click') Object.assign(at, { app: a.app, window: a.window, el: 'box', is: 'text' })
      if (!no && a.do === 'escape') Object.assign(at, { app: 'mail', window: 'm1', el: 'e1', windows: at.windows.filter(([w]) => w !== a.window) })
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

  it('clicks into a box that leaves the keyboard where it was, goes on there the next time, and closes it with Esc', async () => {
    const shy = (d: ReturnType<typeof desk>['at']) => void d.windows.push(['p1', 'aside'])
    const { p, made } = from(false, [() => desk({ press: shy })])
    expect(await p.press('Alt+Space', undefined, 'how far', true)).toBeNull()
    expect(await p.press('Alt+Space', undefined, 'and the moon', true)).toBeNull()
    expect(made[0].said()).toEqual([['aside p1', 'how far\u23ceand the moon\u23ce']])
    expect(made[0].does().filter((x) => x !== 'type' && x !== 'enter')).toEqual(['press', 'click'])
    expect(vi.mocked(log.info).mock.calls.flat().join(' ')).toMatch(/after \d+ ms, after a click.*which was open/)
    // They have gone back to their mail.
    Object.assign(made[0].at, { app: 'mail', window: 'm1' })
    expect(await p.close('Alt+Space')).toBeNull()
    expect([made[0].does().slice(-2), made[0].at.windows]).toEqual([['click', 'escape'], [['m1', 'mail']]])
    // It is closed, and so nobody's Esc.
    expect(await p.close('Alt+Space')).toBeNull()
    expect(made[0].does().filter((x) => x === 'escape')).toHaveLength(1)
  })

  it('puts the cursor into what a shortcut opens that was pressed by hand, presses and types nothing, and waits for nothing the next time', async () => {
    const A = 'at.studio.AsideBrowser'
    const opens = (d: ReturnType<typeof desk>['at']) => void d.windows.push(['p1', A])
    const { p, made } = from(true, [() => desk(), () => desk({ press: opens })])
    p.ready(true, true)
    const by = p.follow('Alt+Space')
    // Pressed twice before it is done: once is enough.
    expect(await p.follow('Alt+Space')).toBe(false)
    setTimeout(() => opens(made[0].at), 60)
    expect(await by).toBe(true)
    expect([made[0].does(), made[0].said()]).toEqual([['click'], []])
    // The app it is known for is asked to say what is in it before it has come up.
    expect(made[0].asked[0]).toMatchObject({ do: 'look', apps: [A] })
    expect(vi.mocked(log.info).mock.calls.flat().join(' ')).toMatch(/the cursor is in what a shortcut opened, at\.studio\.AsideBrowser, after \d+ ms/)
    // It has the cursor: this press closes it.
    Object.assign(made[0].at, { over: ['p1'] })
    expect([await p.follow('Alt+Space'), made[0].does()]).toEqual([false, ['click']])
    // Mayorly's own press reaches it as one by hand does.
    const typed = p.press('Alt+Space', undefined, 'how far', true)
    expect(await p.follow('Alt+Space')).toBe(false)
    expect([await typed, made.length]).toEqual([null, 2])
    p.ready(true, false)
    expect(made[0].h.stdin!.writableEnded).toBe(true)
  })

  it('follows nothing on Windows, nor before macOS lets it click', async () => {
    const made: unknown[] = []
    const start = () => (made.push(1), desk().h)
    expect(await presser({ mac: false, allowed: () => true, start }).follow('Alt+Space')).toBe(false)
    const p = presser({ mac: true, allowed: () => false, start })
    p.ready(true, true)
    expect([await p.follow('Alt+Space'), made]).toEqual([false, []])
  })

  it('says into which app a question was sent, and of none that was only typed', async () => {
    const sent: string[] = []
    const { p } = from(true, [() => desk({ press: box }), () => desk({ press: box })], { sent: (a) => sent.push(a) })
    expect(await p.press('Alt+Space', undefined, 'how far', false)).toBeNull()
    expect(sent).toEqual([])
    expect(await p.press('Alt+Space', undefined, 'how far', true)).toBeNull()
    expect(sent).toEqual(['claude'])
  })

  it('"quit" is of Mayorly\'s own answer first, else of the box that was typed into, for as long as that may be there', async () => {
    let [own, now] = [null as number | null, 1000]
    const closed: string[] = []
    const o = windowsOf({ at: () => own, does: (x) => (closed.push(`own ${x}`), null) }, { press: async (k) => (k === 'Alt+K' ? 'no' : null), close: async (k) => (closed.push(k), null) }, { say: () => {}, now: () => now })
    const t = { id: 'ask', words: 'ask AI', does: 'type' as const, keys: 'Alt+Space', enter: true }
    expect(o.answers.at()).toBeNull()
    await o.press({ ...t, keys: 'Alt+K' }, 'hello')
    await o.press({ ...t, does: 'keys' }, '')
    expect(o.answers.at()).toBeNull()
    await o.press(t, 'hello')
    expect(o.answers.at()).toBe(1000)
    expect(o.answers.does('read')).toMatch(/other app/)
    own = 2000
    o.answers.does('close')
    own = null
    o.answers.does('close')
    expect([closed, o.answers.at()]).toEqual([['own close', 'Alt+Space'], null])
    await o.press(t, 'hello')
    now += THEIRS_MS
    expect(o.answers.at()).toBeNull()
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
        rmSync(`${file}.front`, { force: true })
        writeFileSync(`${file}.do`, 'front')
        await until(`${kind} is in front`, () => existsSync(`${file}.front`))
        await wait(200)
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
    const before = vi.mocked(log.warn).mock.calls.length
    for (const who of has) {
      await (who === 'mail' ? mail : box).front()
      const from = Date.now()
      why.push(await p.press('Ctrl+Alt+J', 'KeyJ', text || undefined, enter))
      ms.push(Date.now() - from)
      await wait(400)
    }
    const is = await box.end()
    told.push(`${kind} after ${late} ms, with ${has.join(' and ')} in front: ${why.map((w, i) => `${w ?? 'done'} in ${ms[i]} ms`).join(', ')}, ${JSON.stringify(is)}${vi.mocked(log.warn).mock.calls.slice(before).map((c) => ` (${c.join(' ')})`).join('')}`)
    return { why: why.length > 1 ? why : why[0], ...is }
  }

  it('types the words into the box that comes up, however late, and sends them', async () => {
    expect(await tried('field')).toEqual({ why: null, pressed: 1, entered: 1, text: WORDS, rest: '' })
    expect(await tried('field', 900, { enter: false })).toEqual({ why: null, pressed: 1, entered: 0, text: WORDS, rest: '' })
  }, 40_000)
  it('presses once more where the box was open and the shortcut closed it, and goes on in it once it is known', async () => {
    // Known by then, and open under their mail: it is clicked into, without a press.
    expect(await tried('switch', 60, { has: ['box', 'mail'] })).toEqual({ why: [null, null], pressed: 2, entered: 2, text: WORDS + WORDS, rest: '' })
  }, 40_000)
  it('a window that says nothing of what is in it gets them as well', async () => {
    expect(await tried('raw')).toEqual({ why: null, pressed: 1, entered: 1, text: '', rest: WORDS })
    // Windows does not always let one have the keyboard, and this one never asks for it: it is clicked in its middle.
    expect(await tried('shy')).toEqual({ why: null, pressed: 1, entered: 1, text: '', rest: WORDS })
    // Not where there is something in it that a click would press.
    expect(await tried('asks')).toMatchObject({ why: 'Nothing to type in came up, so nothing was typed', pressed: 1, entered: 0, rest: '' })
  }, 60_000)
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

/** The same with a page of Chromium's that comes up and leaves the keyboard where it was, as Aside's popup does (scripts/e2e-press-popup.cjs), on both systems. */
/**
 * A hosted computer has windows of its own that come up now and then. One that takes the keyboard in the middle stops the
 * typing, as it has to, and says nothing against it: that, and nothing else, is tried once more.
 */
const unlessIntruded = <A extends unknown[]>(test: (...a: A) => Promise<void>) => async (...a: A) => {
  try {
    await test(...a)
  } catch (err) {
    const e = err as { message: string; diff?: string; actual?: unknown }
    if (!`${e.message} ${e.diff} ${JSON.stringify(e.actual)}`.includes('Something else came up in the middle')) throw err
    process.stdout.write('\n::notice title=Something else came up::and it was tried once more\n')
    await test(...a)
  }
}

describe.runIf(!!E2E_PRESS && process.platform !== 'linux')('for real, a popup that leaves the keyboard where it was', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const mac = process.platform === 'darwin'
  let electron = ''
  // It is only fetched once somebody asks where it is, and says so first.
  beforeAll(() => void (electron = execFileSync(process.execPath, ['-p', "require('electron')"], { encoding: 'utf8' }).trim().split(/\r?\n/).at(-1)!), 120_000)
  const stand = (kind: string) => {
    const file = join(E2E_PRESS!, `popup-${kind}.json`)
    // The one of the test before said here what it did, and was told to go.
    for (const x of ['', '.end', '.front', '.tab', '.chat', '.other']) rmSync(file + x, { force: true })
    const child = spawn(electron, [resolve('scripts/e2e-press-popup.cjs'), kind, file], { stdio: 'inherit' })
    let gone = ''
    child.on('error', (err) => (gone = err.message)).on('exit', (code) => (gone = `it stopped (${code})`))
    const is = () => JSON.parse(readFileSync(file, 'utf8')) as { pressed: number; up: boolean; text: string; entered: number; focused: boolean; sent?: number; taken?: boolean; host?: string }
    return {
      is,
      async until(what: (x: ReturnType<typeof is>) => boolean, ms = 20_000) {
        for (const from = Date.now(); ; await wait(40)) {
          try {
            const x = is()
            if (what(x)) return x
          } catch {
            // Not there yet, or being written.
          }
          if (Date.now() - from > ms) throw new Error(`${kind} never did: ${existsSync(file) ? readFileSync(file, 'utf8') : gone || `it never started: ${electron}`}`)
        }
      },
      front: () => writeFileSync(`${file}.front`, ''),
      go: (where: 'tab' | 'chat' | 'other') => writeFileSync(`${file}.${where}`, ''),
      async end() {
        writeFileSync(`${file}.end`, '')
        for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) await wait(100)
        child.kill()
      },
    }
  }
  it('is clicked into, takes the words and Enter, goes on when it is open still, and closes', unlessIntruded(async () => {
    const [mail, popup] = [stand('mail'), stand('popup')]
    const p = mac ? presser({ mac, allowed: () => true, start: () => spawn(resolve('build', 'mac', 'press'), ['--parent', String(process.pid)], { stdio: ['pipe', 'pipe', 'inherit'] }) }) : presser()
    const why = () => [...vi.mocked(log.info).mock.calls, ...vi.mocked(log.warn).mock.calls].map((c) => c.join(' ')).join(' | ')
    vi.mocked(log.info).mockClear()
    vi.mocked(log.warn).mockClear()
    try {
      expect(await popup.until((x) => x.pressed === 0)).toMatchObject({ taken: false, up: false })
      mail.front()
      await mail.until((x) => x.focused)
      const from = Date.now()
      expect([await p.press('Ctrl+Alt+J', 'KeyJ', 'How far is the sun?', true), why()]).toEqual([null, expect.stringContaining('after a click')])
      const took = Date.now() - from
      expect(await popup.until((x) => x.entered === 1)).toMatchObject({ pressed: 1, up: true, text: 'How far is the sun?' })
      // Back in their mail, with the popup open over it.
      mail.front()
      await mail.until((x) => x.focused)
      expect([await p.press('Ctrl+Alt+J', 'KeyJ', ' And the moon?', true), why()]).toEqual([null, expect.stringContaining('which was open')])
      expect(await popup.until((x) => x.entered === 2)).toMatchObject({ pressed: 1, text: 'How far is the sun? And the moon?' })
      mail.front()
      await mail.until((x) => x.focused)
      expect([await p.close('Ctrl+Alt+J', 'KeyJ'), why()]).toEqual([null, expect.any(String)])
      expect(await popup.until((x) => !x.up)).toMatchObject({ pressed: 1 })
      expect(mail.is()).toMatchObject({ text: '', entered: 0 })
      process.stdout.write(`\n::notice title=A popup on ${process.platform}::done in ${took} ms; ${why()}\n`)
    } finally {
      process.stdout.write(`\n${why()}\n`)
      p.ready(false)
      await Promise.all([mail.end(), popup.end()])
    }
  }), 180_000)
  // Skydive's: a frame round the whole screen, a glow, a panel that is smaller than its window; and the shortcut ends it while it is on (MAYOR-125).
  it.runIf(mac).each(['shy', 'takes'])('an app that is known is written in, off or on, and never ended for it (%s)', unlessIntruded(async (kind) => {
    const mail = stand('mail')
    const [file, bin] = [join(E2E_PRESS!, `panel-${kind}.json`), join(E2E_PRESS!, 'e2e-press-panel')]
    if (!existsSync(bin)) execFileSync('swiftc', [resolve('scripts/e2e-press-panel.swift'), '-o', bin], { stdio: 'inherit' })
    for (const x of ['', '.end']) rmSync(file + x, { force: true })
    const child = spawn(bin, [kind, file], { stdio: 'inherit' })
    // It has no bundle, so it goes by its process.
    const home = { app: String(child.pid) }
    const is = async (what: (x: { pressed: number; up: boolean; text: string; entered: number }) => boolean) => {
      for (const from = Date.now(); ; await wait(40)) {
        const x = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
        if (x && what(x)) return x
        if (Date.now() - from > 15_000) throw new Error(`the panel never did: ${JSON.stringify(x)}; ${why()}`)
      }
    }
    const why = () => [...vi.mocked(log.info).mock.calls, ...vi.mocked(log.warn).mock.calls].map((c) => c.join(' ')).join(' | ')
    vi.mocked(log.info).mockClear()
    vi.mocked(log.warn).mockClear()
    const helper = () => spawn(resolve('build', 'mac', 'press'), ['--parent', String(process.pid)], { stdio: ['pipe', 'pipe', 'inherit'] })
    try {
      await is((x) => x.pressed === 0)
      mail.front()
      await mail.until((x) => x.focused)
      expect([await presser({ mac, allowed: () => true, start: helper }).press('Ctrl+Alt+K', 'KeyK', 'How far is the sun?', true, home), why()]).toEqual([null, expect.any(String)])
      expect(await is((x) => x.entered === 1)).toMatchObject({ pressed: 1, up: true, text: 'How far is the sun?' })
      mail.front()
      await mail.until((x) => x.focused)
      // Another run of Mayorly's, which has never been there: it is on, and not pressed.
      expect([await presser({ mac, allowed: () => true, start: helper }).press('Ctrl+Alt+K', 'KeyK', ' And the moon?', true, home), why()]).toEqual([null, expect.stringContaining('which was open')])
      expect(await is((x) => x.entered === 2)).toMatchObject({ pressed: 1, up: true, text: 'How far is the sun? And the moon?' })
      expect(mail.is()).toMatchObject({ text: '', entered: 0 })
    } finally {
      process.stdout.write(`\n${why()}\n`)
      writeFileSync(`${file}.end`, '')
      await mail.end()
      child.kill()
    }
  }), 120_000)
  // Aside's popup from end to end: its shortcut by hand, the question typed at once, and that is a prompt (MAYOR-104, 105).
  // Then a window as ChatGPT's app has them (MAYOR-121).
  it.runIf(mac)('gets the cursor when its shortcut is pressed by hand, and what is asked there is seen', async () => {
    const [mail, popup] = [stand('mail'), stand('popup')]
    const helper = () => spawn(resolve('build', 'mac', 'press'), ['--parent', String(process.pid)], { stdio: ['pipe', 'pipe', 'inherit'] })
    // The popup is known as Aside's is, by its app: it may be up before the first look.
    const [hands, p] = [presser({ mac, allowed: () => true, start: helper }), presser({ mac, allowed: () => true, start: helper, shy: ['com.github.Electron'] })]
    const said = () => vi.mocked(log.info).mock.calls.map((c) => c.join(' ')).join(' | ')
    vi.mocked(log.info).mockClear()
    let eye = null as ReturnType<typeof spawn> | null
    const { name, ...chatgpt } = MAC_PANELS['com.openai.codex']
    try {
      p.ready(true, true)
      // Both of them have the shortcut.
      expect(await mail.until((x) => x.taken !== undefined)).toMatchObject({ taken: false })
      const { host } = await popup.until((x) => x.taken !== undefined)
      expect(popup.is()).toMatchObject({ taken: false, up: false, host: expect.stringMatching(/^[a-p]{32}$/) })
      const seen: string[] = []
      const lines: PanelReading[] = []
      const watch = panelWatch()
      const looks = (panel: object) => {
        eye?.kill()
        eye = spawn(resolve('build', 'mac', 'ai-watch'), [JSON.stringify({ parent: process.pid, every: 800, panels: { 'com.github.Electron': panel } })], { stdio: ['ignore', 'pipe', 'inherit'] })
        createInterface({ input: eye.stdout! }).on('line', (x) => {
          const r = screenLine(x)
          if (!r || !('panel' in r)) return
          lines.push(r)
          const is = panelStep(watch, r)
          if (is) seen.push(is)
        })
      }
      looks({ name: 'aside', scheme: 'chrome-extension', host, stop: ['Stop'], fresh: ['^/?$'] })
      mail.front()
      await mail.until((x) => x.focused)
      // By hand: the shortcut alone, and Mayorly hears it as the popup does.
      expect(await hands.press('Ctrl+Alt+J', 'KeyJ')).toBe(null)
      await mail.until((x) => x.pressed === 1)
      const from = Date.now()
      expect([await p.follow('Ctrl+Alt+J', 'KeyJ'), said()]).toEqual([true, expect.stringContaining('the cursor is in what a shortcut opened')])
      const took = Date.now() - from
      expect(await popup.until((x) => x.focused)).toMatchObject({ up: true, pressed: 1 })
      const until = async (what: () => boolean, why: string) => {
        for (const since = Date.now(); !what(); await wait(50)) if (Date.now() - since > 10_000) throw new Error(`${why}: ${JSON.stringify(lines.slice(-6))} ${JSON.stringify(seen)}`)
      }
      // Nothing is being answered there, though a button has the word on it.
      await until(() => lines.at(-1)?.busy === false, 'never seen idle')
      expect(await hands.press('Ctrl+Alt+J', 'KeyJ', 'How far is the sun?', true)).toBe(null)
      expect(await popup.until((x) => x.entered === 1)).toMatchObject({ text: 'How far is the sun?' })
      await until(() => seen.length > 0, 'the question was not seen')
      await until(() => lines.at(-1)?.busy === false, 'never idle again')
      expect(seen).toEqual(['typed'])
      // Its new tab, which goes as the question is sent (MAYOR-116).
      const before = lines.length
      popup.go('tab')
      await until(() => lines.slice(before).some((x) => x.fresh && x.busy === false && x.letters === 0), 'the new tab was never seen')
      expect(await hands.press('Ctrl+Alt+J', 'KeyJ', 'And the moon?', true)).toBe(null)
      // It is no box the hands know, so they may have closed and opened it on the way.
      expect(await popup.until((x) => x.entered === 2)).toMatchObject({ up: true })
      await until(() => seen.length > 1, 'the question on the new tab was not seen')
      await until(() => lines.at(-1)?.busy === false && !lines.at(-1)?.fresh, 'the chat was never idle')
      expect(seen).toEqual(['typed', 'typed'])
      // A window of ChatGPT's app: a new chat, which has its name from its first message on, and the next message in it.
      popup.go('chat')
      looks({ name, ...chatgpt })
      const chats = () => lines.filter((x) => x.app === name)
      await until(() => chats().some((x) => x.fresh && x.busy === false), 'the new chat was never seen')
      for (const [i, words] of ['How far is Mars?', 'And Venus?'].entries()) {
        expect(await hands.press('Ctrl+Alt+J', 'KeyJ', words, true)).toBe(null)
        await popup.until((x) => x.sent === i + 1)
        await until(() => seen.length > 2 + i, `question ${i + 1} in the chat was not seen`)
        await until(() => chats().at(-1)?.busy === false && !chats().at(-1)?.fresh, 'the chat was never idle')
        await wait(3000)
      }
      // One gone to that is still answering is no prompt: nothing was written.
      popup.go('other')
      await until(() => chats().at(-1)?.busy === true, 'the other chat was never seen')
      await until(() => chats().at(-1)?.busy === false, 'the other chat never came to an end')
      expect(seen.filter((x) => x === 'typed')).toHaveLength(4)
      expect(new Set(chats().map((x) => x.page)).size).toBe(3)
      expect(mail.is()).toMatchObject({ text: '', entered: 0 })
      process.stdout.write(`\n::notice title=A popup opened by hand::the cursor in it after ${took} ms; ${said()}\n`)
    } finally {
      process.stdout.write(`\n${said()}\n`)
      eye?.kill()
      p.ready(false)
      await Promise.all([mail.end(), popup.end()])
    }
  }, 90_000)
})
