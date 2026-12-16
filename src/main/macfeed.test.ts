import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AppUpdater } from 'electron-updater/out/AppUpdater'
import { describe, expect, it } from 'vitest'
import { APP_UPDATE_YML, parseFeed, pickZip, shouldOffer } from './macfeed'

const FEED = `version: 0.1.18
files:
  - url: Mayorly-0.1.18-arm64.zip
    sha512: aaa==
    size: 127908742
  - url: Mayorly-0.1.18-arm64.dmg
    sha512: bbb==
    size: 127823549
  - url: Mayorly-0.1.18-x64.zip
    sha512: ccc==
    size: 134775095
path: Mayorly-0.1.18-arm64.zip
sha512: aaa==
releaseDate: '2026-11-10T21:53:48.000Z'
commit: 5732b13
`

const at = Date.parse('2026-11-10T21:53:48.000Z')

describe('the Mac update feed', () => {
  it('reads the version, the commit, the date and every file', () => {
    const f = parseFeed(FEED)!
    expect(f.version).toBe('0.1.18')
    expect(f.commit).toBe('5732b13')
    expect(f.releaseDate).toBe('2026-11-10T21:53:48.000Z')
    expect(f.files).toHaveLength(3)
    expect(f.files[0]).toEqual({ url: 'Mayorly-0.1.18-arm64.zip', sha512: 'aaa==', size: 127908742 })
  })

  it('picks the zip for this Mac, never the disk image', () => {
    const f = parseFeed(FEED)!
    expect(pickZip(f, 'arm64')?.sha512).toBe('aaa==')
    expect(pickZip(f, 'x64')?.sha512).toBe('ccc==')
    expect(pickZip(f, 'ia32')).toBeNull()
  })

  it('is not a feed without a version or files', () => {
    expect(parseFeed('Not Found')).toBeNull()
    expect(parseFeed('version: 0.1.2\nfiles:\n')).toBeNull()
  })

  it('offers a release made from another commit after this build', () => {
    const f = parseFeed(FEED)!
    expect(shouldOffer(f, { version: '0.1.0', commit: '017487f+', builtAt: at - 60_000 })).toBe(true)
    expect(shouldOffer(f, { version: '0.1.17', commit: 'fe56a24', builtAt: at - 3_600_000 })).toBe(true)
  })

  it('never offers the commit this build stands on, dirty or not', () => {
    const f = parseFeed(FEED)!
    expect(shouldOffer(f, { version: '0.1.0', commit: '5732b13+', builtAt: at - 60_000 })).toBe(false)
    expect(shouldOffer(f, { version: '0.1.18', commit: '5732b13', builtAt: at - 60_000 })).toBe(false)
  })

  it('never offers a release older than a build shipped from a newer commit', () => {
    const f = parseFeed(FEED)!
    expect(shouldOffer(f, { version: '0.1.0', commit: '9999999', builtAt: at + 60_000 })).toBe(false)
  })
})

// electron-updater's own reading of the file, against a pretend app whose bundle has none: until
// 0.1.146 a ship:mac build found every release and failed each download on the missing file.
describe('the feed of a build without app-update.yml', () => {
  type Inside = Pick<AppUpdater, 'logger' | 'setFeedURL' | 'updateConfigPath'> & { getOrCreateDownloadHelper: () => Promise<{ cacheDir: string }> }
  const updater = (dir: string) => {
    const adapter = { version: '0.1.0', name: 'mayorly-app', baseCachePath: join(dir, 'caches'), userDataPath: dir, isPackaged: true, appUpdateConfigPath: join(dir, 'bundle', 'app-update.yml'), whenReady: async () => {} }
    // The base class is abstract and its adapter private; the download helper is what reads the file.
    const Base = AppUpdater as unknown as new (options: unknown, app: unknown) => Inside
    const u = new Base(null, adapter)
    u.logger = null
    return u
  }

  it('lets the download start, where setFeedURL alone does not', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-feed-'))
    try {
      const before = updater(dir)
      before.setFeedURL({ provider: 'github', owner: 'shane1595042264', repo: 'mayorly-app' })
      await expect(before.getOrCreateDownloadHelper()).rejects.toThrow(/ENOENT/)
      const config = join(dir, 'app-update.yml')
      writeFileSync(config, APP_UPDATE_YML)
      const after = updater(dir)
      after.updateConfigPath = config
      expect((await after.getOrCreateDownloadHelper()).cacheDir).toBe(join(dir, 'caches', 'mayorly-app-updater'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('names the releases electron-builder.yml publishes to, and its cache folder', () => {
    // Git checks the file out with CRLF on Windows.
    const config = readFileSync('electron-builder.yml', 'utf8').replace(/\r\n/g, '\n')
    const publish = /^publish:\n((?: {2}.*\n?)+)/m.exec(config)![1]
    for (const line of publish.trim().split('\n')) expect(APP_UPDATE_YML).toContain(`${line.trim()}\n`)
    const { name } = JSON.parse(readFileSync('package.json', 'utf8')) as { name: string }
    expect(APP_UPDATE_YML).toContain(`updaterCacheDirName: ${name}-updater\n`)
  })
})
