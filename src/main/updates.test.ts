import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** macOS's own updater, and electron-updater's in front of it. */
const native = new EventEmitter()
const outer = Object.assign(new EventEmitter(), {
  checkForUpdates: vi.fn(async () => ({})),
  downloadUpdate: vi.fn(async () => []),
  quitAndInstall: vi.fn(),
})
const app = { isPackaged: true, getVersion: () => '0.1.0', quit: vi.fn() }
const spawned: { args: string[]; kill: ReturnType<typeof vi.fn> }[] = []
let signed = true
const fetched = vi.fn(async (): Promise<{ ok: boolean; status: number }> => ({ ok: false, status: 404 }))

vi.mock('electron', () => ({ app, autoUpdater: native, net: { fetch: fetched } }))
const image = vi.fn()
vi.mock('electron-updater', () => ({
  autoUpdater: outer,
  AppImageUpdater: class {
    constructor() { image(); return outer }
  },
}))
vi.mock('node:child_process', () => ({
  spawn: (_cmd: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), { unref: () => {}, kill: vi.fn() })
    spawned.push({ args, kill: child.kill })
    return child
  },
  spawnSync: () => ({ stdout: '', stderr: signed ? 'Authority=Developer ID Application: Somebody' : '', status: 0 }),
}))
const { DID_NOT_INSTALL, INSTALL_MS, installUpdates, NEWEST, NO_ANSWER, takeFailed } = await import('./updates')
const { STAGED_TRIES } = await import('./macupdate')

const system = process.platform
const exe = process.execPath
let dir = ''
const on = (platform: string) => Object.defineProperty(process, 'platform', { value: platform })

beforeEach(() => {
  vi.useFakeTimers()
  dir = mkdtempSync(join(tmpdir(), 'mayorly-updates-'))
  // An installed app, in a folder of its own that takes another one.
  mkdirSync(join(dir, 'Applications', 'Mayorly.app', 'Contents', 'MacOS'), { recursive: true })
  mkdirSync(join(dir, 'data'))
  writeFileSync(join(dir, 'app-update.yml'), 'provider: github\n')
  Object.assign(process, { resourcesPath: dir, execPath: join(dir, 'Applications', 'Mayorly.app', 'Contents', 'MacOS', 'Mayorly') })
  on('darwin')
  signed = true
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  native.removeAllListeners()
  outer.removeAllListeners()
  for (const f of [outer.checkForUpdates, outer.downloadUpdate, outer.quitAndInstall, app.quit]) f.mockClear()
  spawned.length = 0
  on(system)
  process.execPath = exe
  rmSync(dir, { recursive: true, force: true })
})
const data = () => join(dir, 'data')
const begin = () => {
  const updates = installUpdates(data())
  const heard: string[] = []
  const failed: string[] = []
  updates.onReady((v) => void heard.push(v))
  updates.onFailed = (why) => void failed.push(why)
  return { updates, heard, failed }
}
const info = (version: string) => ({ version, releaseDate: new Date().toISOString(), commit: 'abc1234' })

describe('an update on a signed Mac', () => {
  it('is offered once macOS has taken it, not when the file is here', () => {
    const { updates, heard } = begin()
    outer.emit('update-available', info('0.1.9'))
    expect(outer.downloadUpdate).toHaveBeenCalledTimes(1)
    outer.emit('update-downloaded', info('0.1.9'))
    expect(updates.ready()).toBeNull()
    native.emit('update-downloaded')
    expect(updates.ready()).toBe('0.1.9')
    expect(heard).toEqual(['0.1.9'])
  })

  it('is never offered when macOS turns it down, and is fetched again at the next look', () => {
    const { updates, heard, failed } = begin()
    outer.emit('update-available', info('0.1.9'))
    outer.emit('update-downloaded', info('0.1.9'))
    outer.emit('error', new Error('Cannot update while running on a read-only volume'))
    expect(updates.ready()).toBeNull()
    expect(heard).toEqual([])
    // Nothing was going in, so nothing has to come back.
    expect(failed).toEqual([])
    outer.emit('update-available', info('0.1.9'))
    expect(outer.downloadUpdate).toHaveBeenCalledTimes(2)
  })

  it('is fetched and told once, however often it is looked for', () => {
    const { heard } = begin()
    for (let i = 0; i < 3; i++) {
      outer.emit('update-available', info('0.1.9'))
      if (i === 0) outer.emit('update-downloaded', info('0.1.9'))
      native.emit('update-downloaded')
    }
    expect(outer.downloadUpdate).toHaveBeenCalledTimes(1)
    expect(heard).toEqual(['0.1.9'])
  })
})

describe('what Settings says of it', () => {
  it('follows a look: the newest, one that comes and is here, and why there was no answer', async () => {
    on('win32')
    const { updates } = begin()
    const heard: (string | null)[] = []
    updates.onView((v) => void heard.push(v.looking ? 'looking' : v.went))
    expect(updates.view()).toMatchObject({ off: null, at: null, went: null })
    expect(await updates.check()).toBe(NEWEST)
    expect([updates.view(), heard]).toMatchObject([{ went: 'newest', at: Date.now(), looking: false }, ['looking', 'newest']])
    outer.checkForUpdates.mockImplementationOnce(async () => {
      outer.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'))
      throw new Error('net::ERR_INTERNET_DISCONNECTED')
    })
    vi.setSystemTime(Date.now() + 60_000)
    await updates.check()
    expect(updates.view()).toMatchObject({ went: 'failed', why: 'this computer is offline', version: null, at: Date.now() })
    outer.emit('update-available', info('0.1.9'))
    expect(updates.view()).toMatchObject({ went: 'coming', version: '0.1.9', why: null })
    outer.emit('update-downloaded', info('0.1.9'))
    expect(updates.view()).toMatchObject({ went: 'ready', version: '0.1.9' })
    // Whatever a later look comes to, this one is here.
    outer.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'))
    expect(updates.view()).toMatchObject({ went: 'ready', version: '0.1.9' })
  })

  it('does not go on saying that one is on its way once it could not be fetched', async () => {
    on('win32')
    const { updates } = begin()
    outer.emit('update-available', info('0.1.9'))
    outer.emit('error', new Error('ENOSPC: no space left on device, write'))
    expect(updates.view()).toMatchObject({ went: 'failed', version: '0.1.9', why: 'the disk is full' })
    expect(await updates.check()).toBe(NEWEST)
  })

  it('knows the copies that do not update themselves', () => {
    app.isPackaged = false
    expect(begin().updates.view().off).toBe('code')
    app.isPackaged = true
    process.env.PORTABLE_EXECUTABLE_DIR = dir
    expect(begin().updates.view().off).toBe('portable')
    delete process.env.PORTABLE_EXECUTABLE_DIR
    on('win32')
    rmSync(join(dir, 'app-update.yml'))
    expect(begin().updates.view().off).toBe('feed')
  })
})

describe('Update now', () => {
  const here = () => {
    const s = begin()
    outer.emit('update-available', info('0.1.9'))
    outer.emit('update-downloaded', info('0.1.9'))
    native.emit('update-downloaded')
    return s
  }

  it('puts everything away, then goes', async () => {
    const { updates } = here()
    const order: string[] = []
    updates.beforeInstall = async () => void order.push('put away')
    outer.quitAndInstall.mockImplementationOnce(() => void order.push('install'))
    await updates.install()
    expect(order).toEqual(['put away', 'install'])
    // A second yes while it goes is the same one.
    await updates.install()
    expect(outer.quitAndInstall).toHaveBeenCalledTimes(1)
  })

  it('has the app go on when it is still here after 30 seconds', async () => {
    const { updates, failed } = here()
    await updates.install()
    vi.advanceTimersByTime(INSTALL_MS - 1)
    expect(failed).toEqual([])
    vi.advanceTimersByTime(1)
    expect(failed).toEqual(['still here after 30 s'])
    // Said at the start that follows, once.
    expect(begin().updates.failedBefore).toBe('0.1.9')
    expect(begin().updates.failedBefore).toBeNull()
  })

  it('counts the putting away too: a push that never ends holds nothing up', async () => {
    const { updates, failed } = here()
    updates.beforeInstall = () => new Promise(() => {})
    void updates.install()
    vi.advanceTimersByTime(INSTALL_MS)
    expect(failed).toHaveLength(1)
    expect(outer.quitAndInstall).not.toHaveBeenCalled()
  })

  it('goes on at once when the installer says that it cannot, and says it once', async () => {
    const { updates, failed } = here()
    await updates.install()
    outer.emit('error', new Error('ditto: no space left'))
    outer.emit('error', new Error('again'))
    vi.advanceTimersByTime(INSTALL_MS * 2)
    expect(failed).toEqual(['ditto: no space left'])
  })

  it('goes in whatever could not be put away', async () => {
    const { updates, failed } = here()
    updates.beforeInstall = async () => {
      throw new Error('no server')
    }
    await updates.install()
    expect(outer.quitAndInstall).toHaveBeenCalledTimes(1)
    expect(failed).toEqual([])
  })

  it('looks for nothing meanwhile, whose own errors would be taken for the installer\'s', async () => {
    const { updates } = here()
    outer.checkForUpdates.mockClear()
    updates.beforeInstall = () => new Promise(() => {})
    void updates.install()
    vi.advanceTimersByTime(INSTALL_MS - 1)
    expect(outer.checkForUpdates).not.toHaveBeenCalled()
  })

  it('goes back on Windows too, where the installer may not start', async () => {
    on('win32')
    const { updates, heard, failed } = begin()
    outer.emit('update-available', info('0.1.9'))
    expect(outer.downloadUpdate).not.toHaveBeenCalled()
    outer.emit('update-downloaded', info('0.1.9'))
    outer.emit('update-downloaded', info('0.1.9'))
    expect(heard).toEqual(['0.1.9'])
    outer.quitAndInstall.mockImplementationOnce(() => void outer.emit('error', new Error('spawn EACCES')))
    await updates.install()
    expect(failed).toEqual(['spawn EACCES'])
  })
})

describe('an update that did not go in', () => {
  it('is not spoken of once another build runs', () => {
    writeFileSync(join(data(), 'update-failed.json'), JSON.stringify({ version: '0.1.9', build: 'some other build' }))
    expect(takeFailed(data())).toBeNull()
    expect(existsSync(join(data(), 'update-failed.json'))).toBe(false)
    expect(DID_NOT_INSTALL).not.toContain('0.1.9')
  })
})

describe('a staged update on a Mac without a Developer ID', () => {
  const root = () => join(data(), 'updates')
  const stage = (tries?: number) => {
    const at = join(root(), '0.1.9', 'Mayorly.app')
    mkdirSync(at, { recursive: true })
    writeFileSync(join(root(), 'staged.json'), JSON.stringify({ feed: { version: '0.1.9', commit: 'abc1234', releaseDate: new Date().toISOString(), files: [] }, app: at, tries }))
  }
  const tries = () => (JSON.parse(readFileSync(join(root(), 'staged.json'), 'utf8')) as { tries: number }).tries
  beforeEach(() => {
    signed = false
  })

  it('goes in at the launch, each try counted before it is made', async () => {
    stage()
    const { updates } = begin()
    expect(updates.atLaunch).toBe(true)
    expect(tries()).toBe(1)
    await updates.install()
    expect(tries()).toBe(1)
    expect(spawned).toHaveLength(1)
    expect(app.quit).toHaveBeenCalledTimes(1)
  })

  it('is dropped after two that came to nothing, and said: no starting over for ever', async () => {
    stage()
    for (let i = 0; i < STAGED_TRIES; i++) expect(begin().updates.atLaunch).toBe(true)
    const { updates } = begin()
    expect(updates.atLaunch).toBeUndefined()
    expect(updates.failedBefore).toBe('0.1.9')
    expect(existsSync(root())).toBe(false)
    expect(await updates.check()).not.toBe(NEWEST)
  })

  it('says why it could not look, and not that this is the newest', async () => {
    const { updates } = begin()
    expect(await updates.check()).toBe(NO_ANSWER)
    expect(updates.view()).toMatchObject({ went: 'failed', why: 'the newest release is still being put together', looking: false })
  })

  it('says that one could not be fetched, where it took the look for all there was to it', async () => {
    const feed = `version: 0.1.9\ncommit: abc1234\nreleaseDate: ${new Date().toISOString()}\nfiles:\n  - url: Mayorly-0.1.9-${process.arch}.zip\n    sha512: x\n    size: 1\n`
    fetched.mockImplementationOnce(async () => ({ ok: true, status: 200, text: async () => feed }) as never)
    let answer = () => {}
    fetched.mockImplementationOnce(() => new Promise((yes) => { answer = () => yes({ ok: false, status: 503 }) }))
    const { updates } = begin()
    expect(await updates.check()).toBe('Version 0.1.9 is on its way')
    answer()
    await vi.waitFor(() => expect(updates.view()).toMatchObject({ went: 'failed', version: '0.1.9', why: 'GitHub answered 503' }))
    // And the next look finds it anew.
    expect(await updates.check()).toBe(NO_ANSWER)
  })

  it('takes the waiting script back when the app does not go', async () => {
    stage()
    const { updates, failed } = begin()
    await updates.install()
    vi.advanceTimersByTime(INSTALL_MS)
    expect(failed).toHaveLength(1)
    expect(spawned[0].kill).toHaveBeenCalled()
  })
})

describe('Linux updates', () => {
  afterEach(() => { vi.unstubAllEnvs() })

  it('chooses the image updater even with a deb marker in the mount', () => {
    on('linux')
    vi.stubEnv('APPIMAGE', '/home/test/mayorly')
    writeFileSync(join(dir, 'package-type'), 'deb')
    begin()
    expect(image).toHaveBeenCalledOnce()
    expect(outer).toHaveProperty('autoInstallOnAppQuit', true)
  })

  it('disables the unpacked copy even after the deb was made', async () => {
    on('linux')
    vi.stubEnv('APPIMAGE', undefined)
    writeFileSync(join(dir, 'package-type'), 'deb')
    const { updates } = begin()
    expect(updates.view().off).toBe('unpacked')
    expect(await updates.check()).toBe('This copy does not update itself')
    expect(outer.checkForUpdates).not.toHaveBeenCalled()
  })

  it('gives the deb time for the password prompt', async () => {
    on('linux')
    vi.stubEnv('APPIMAGE', undefined)
    process.execPath = '/opt/Mayorly/mayorly'
    writeFileSync(join(dir, 'package-type'), 'deb')
    const { updates, failed } = begin()
    outer.emit('update-downloaded', info('0.1.9'))
    expect(updates.ready()).toBe('0.1.9')
    await updates.install()
    expect(outer.quitAndInstall).toHaveBeenCalledWith(true, true)
    vi.advanceTimersByTime(INSTALL_MS)
    expect(failed).toEqual([])
  })
})
