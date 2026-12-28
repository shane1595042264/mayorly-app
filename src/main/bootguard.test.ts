import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOT_LOOKED } from '../shared/updateview'
import type { Updates } from './updates'

vi.mock('electron', () => ({ app: { getVersion: () => '0.1.0', isPackaged: true }, BrowserWindow: class {}, dialog: {}, shell: {}, autoUpdater: { on: () => {} }, net: {} }))
vi.mock('electron-updater', () => ({ autoUpdater: { on: () => {} } }))
const { BOOT_TRIES, BOOT_UP_MS, bootGuard, bootStep, readBoot, SAFE_BUTTONS, safeSteps } = await import('./bootguard')
const { NEWEST, NO_ANSWER } = await import('./updates')

describe('what a start is', () => {
  /** A build that dies at every start: which of them are safe mode. */
  const starts = (n: number, build = () => 'a') => {
    let kept = null as ReturnType<typeof readBoot>
    return Array.from({ length: n }, () => {
      const step = bootStep(kept, build())
      kept = step.kept
      return step.safe
    })
  }

  it('is safe mode after two that came to nothing, and every other one is an ordinary one from there', () => {
    expect(starts(7)).toEqual([false, false, true, false, true, false, true])
  })

  it('begins at none for another build: that is what puts it right', () => {
    const builds = ['a', 'a', 'b', 'b', 'b']
    expect(starts(5, () => builds.shift()!)).toEqual([false, false, false, false, true])
  })

  it('goes by nothing it cannot read', () => {
    expect(readBoot('{"build":"a","tries":2}')).toEqual({ build: 'a', tries: 2 })
    for (const raw of ['', '{"build":"a"', 'null', '[]', '{"tries":2}', '{"build":"a","tries":"2"}', '{"build":"a","tries":-1}']) expect(readBoot(raw)).toBeNull()
  })
})

describe('the boot guard', () => {
  let dir = ''
  let file = ''
  beforeEach(() => {
    vi.useFakeTimers()
    dir = mkdtempSync(join(tmpdir(), 'mayorly-boot-'))
    file = join(dir, 'boot.json')
  })
  afterEach(() => {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })
  const start = (build = 'a') => bootGuard(file, build)

  it('counts a start until the HUD has been up for 30 seconds', () => {
    const g = start()
    expect(g.counted).toBe(true)
    expect(existsSync(file)).toBe(true)
    g.loaded()
    vi.advanceTimersByTime(BOOT_UP_MS - 1)
    expect(existsSync(file)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(existsSync(file)).toBe(false)
    // A page loaded again hours later is no start.
    g.loaded()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is safe mode when the HUD never came up twice, and an ordinary start after that', () => {
    expect([start().safe, start().safe]).toEqual([false, false])
    expect(start().safe).toBe(true)
    const g = start()
    expect(g.safe).toBe(false)
    g.loaded()
    vi.advanceTimersByTime(BOOT_UP_MS)
    expect([start().safe, start().safe]).toEqual([false, false])
  })

  it('counts a page that went down within the 30 seconds, unless it came up again', () => {
    const g = start()
    g.loaded()
    vi.advanceTimersByTime(BOOT_UP_MS - 1000)
    g.died()
    vi.advanceTimersByTime(BOOT_UP_MS * 2)
    expect(existsSync(file)).toBe(true)
    g.loaded()
    vi.advanceTimersByTime(BOOT_UP_MS)
    expect(existsSync(file)).toBe(false)
  })

  it('takes a quit for no failed start once the HUD was there, and for one before that', () => {
    const g = start()
    g.left()
    expect(existsSync(file)).toBe(true)
    g.loaded()
    g.left()
    expect(existsSync(file)).toBe(false)
  })

  it('counts nothing for a start that only came to put an update in', () => {
    for (let i = 0; i < BOOT_TRIES + 1; i++) {
      const g = start()
      expect(g.safe).toBe(false)
      g.clear()
    }
  })

  it('just starts where it cannot write, whatever it read', () => {
    writeFileSync(file, JSON.stringify({ build: 'a', tries: BOOT_TRIES }))
    // A folder of that name takes no file, whoever runs the test.
    const inside = join(dir, 'gone', 'boot.json')
    expect(bootGuard(inside, 'a')).toMatchObject({ safe: false, counted: false })
    rmSync(file)
    mkdirSync(file)
    const g = start()
    expect(g).toMatchObject({ safe: false, counted: false })
    expect(() => g.clear()).not.toThrow()
  })

  it('keeps no more than the build and the count', () => {
    start('0.1.9 abc1234 5')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ build: '0.1.9 abc1234 5', tries: 1 })
  })
})

describe('safe mode', () => {
  /** An updater by hand, and a question that is up until somebody answers it or it is taken down. */
  const scene = (check: Promise<string>, ready: string | null = null) => {
    const calls: string[] = []
    const asked: string[] = []
    let version = ready
    let onReady: ((v: string) => void) | null = null
    let answer: ((n: number | null) => void) | null = null
    const updates: Updates = {
      ready: () => version,
      onReady: (fn) => void (onReady = fn),
      beforeInstall: async () => void calls.push('put away'),
      install: async () => void calls.push('install'),
      onFailed: null,
      failedBefore: null,
      check: () => check,
      view: () => NOT_LOOKED,
      onView: () => {},
    }
    const over = safeSteps({
      updates,
      ask: (detail, signal) => new Promise((done) => {
        asked.push(detail)
        answer = (n) => {
          answer = null
          done(n)
        }
        signal.addEventListener('abort', () => answer?.(null))
      }),
      download: () => void calls.push('download'),
      folder: () => void calls.push('folder'),
      again: () => void calls.push('again'),
      quit: () => void calls.push('quit'),
    })
    return {
      calls, asked, over, updates,
      up: () => answer !== null,
      press: async (label: string) => {
        answer!(SAFE_BUTTONS.indexOf(label))
        await tick()
      },
      arrives: async (v: string) => {
        version = v
        onReady!(v)
        await tick()
      },
    }
  }
  const tick = () => new Promise((done) => setTimeout(done, 0))
  const never = new Promise<string>(() => {})

  it('says so at once and looks meanwhile', async () => {
    const s = scene(never)
    expect(s.asked).toHaveLength(1)
    expect(s.asked[0]).toMatch(/^Looking for a newer version/)
    expect(s.updates.beforeInstall).toBeNull()
  })

  it('stays up over the folder and the download, and goes at Try again and at Quit', async () => {
    const s = scene(never)
    await s.press('Open data folder')
    await s.press('Download')
    expect(s.up()).toBe(true)
    await s.press('Try again')
    await s.over
    expect(s.calls).toEqual(['folder', 'download', 'again'])
    const q = scene(never)
    await q.press('Quit')
    await q.over
    expect(q.calls).toEqual(['quit'])
  })

  it('says what came of the look', async () => {
    const s = scene(Promise.resolve(NEWEST))
    await tick()
    expect(s.asked.at(-1)).toMatch(/^There is no newer version yet/)
    const off = scene(Promise.resolve(NO_ANSWER))
    await tick()
    expect(off.asked.at(-1)).toMatch(/^Could not look/)
    const coming = scene(Promise.resolve('Version 0.1.9 is on its way'))
    await tick()
    expect(coming.asked.at(-1)).toBe('Version 0.1.9 is on its way. It goes in by itself and Mayorly opens again.')
    for (const x of [s, off, coming]) expect(x.up()).toBe(true)
  })

  it('puts a newer version in the moment it is here, once, with nobody asked', async () => {
    const s = scene(never)
    await s.arrives('0.1.9')
    await s.over
    expect(s.up()).toBe(false)
    expect(s.calls).toEqual(['install'])
    const waiting = scene(never, '0.1.9')
    await waiting.over
    expect(waiting.asked).toEqual([])
    expect(waiting.calls).toEqual(['install'])
  })

  it('comes back when the update did not go in, and does not try it again by itself', async () => {
    const s = scene(never)
    // Before the question has even been taken down, and once more long after.
    await s.arrives('0.1.9')
    s.updates.onFailed!('still here')
    await tick()
    expect(s.up()).toBe(true)
    expect(s.asked.at(-1)).toMatch(/did not go in/)
    expect(s.calls).toEqual(['install'])
    await s.press('Quit')
    expect(s.calls).toEqual(['install', 'quit'])
  })

  it('has one question up, however fast the installer gives up', async () => {
    const s = scene(never)
    s.updates.install = async () => s.updates.onFailed!('refused')
    await s.arrives('0.1.9')
    expect(s.asked).toHaveLength(2)
    await s.press('Quit')
    expect(s.calls).toEqual(['quit'])
  })
})
