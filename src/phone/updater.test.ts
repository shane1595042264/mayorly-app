import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Which bundle a launch comes up on, over several launches: the built-in one, one on trial, one kept, and the
// way back from one that breaks. The phone here is what Capacitor does of it: a folder to serve from, one it
// remembers, and nothing at all when the folder it remembers is not there.

const HOME = '/App.app/public'
const LIB = '/Library/NoCloud/ionic_built_snapshots'
interface Bundle { commit: string; builtAt: number; breaks?: boolean; never?: boolean }

let phone: { bundles: Map<string, Bundle>; persisted: string | null; path: string; kept: Map<string, string>; session: Map<string, string>; shell: string }
type Updater = typeof import('./updater')
let page: Updater
let went = false

const storage = (m: () => Map<string, string>) => ({ getItem: (k: string) => m().get(k) ?? null, setItem: (k: string, v: string) => void m().set(k, v), removeItem: (k: string) => void m().delete(k) })
const ota = () => JSON.parse(phone.kept.get('mayorly.ota') ?? '{}') as { staged?: { commit: string }; trial?: { commit: string }; last?: { commit: string }; home?: string; bad: string[] }
const running = () => phone.bundles.get(phone.path)!.commit

/** The page as it loads from wherever the phone serves: on it goes to another one, or it draws, or it breaks. */
async function load(): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const b = phone.bundles.get(phone.path)
    if (!b) throw new Error(`no app at ${phone.path}`)
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({
      CapacitorHttp: {},
      WebView: {
        getServerBasePath: async () => ({ path: phone.path }),
        // Either loads the page again, from the same folder too.
        setServerBasePath: async (x: { path: string }) => { phone.path = x.path; went = true },
        setServerAssetPath: async (x: { path: string }) => { phone.path = `/App.app/${x.path}`; went = true },
        persistServerBasePath: async () => void (phone.persisted = phone.path),
      },
    }))
    vi.doMock('@capacitor/filesystem', () => ({
      Directory: { Library: 'LIBRARY' },
      Filesystem: {
        getUri: async (x: { path: string }) => ({ uri: `file:///Library/${x.path}` }),
        readdir: async () => ({ files: [...phone.bundles.keys()].filter((p) => p.startsWith(LIB)).map((p) => ({ name: p.slice(LIB.length + 1) })) }),
        rmdir: async (x: { path: string }) => void phone.bundles.delete(`/Library/${x.path}`),
      },
    }))
    vi.doMock('./platform', () => ({ native: true }))
    vi.doMock('./safearea', () => ({ insetsReady: async () => {} }))
    vi.doMock('../shared/build', () => ({ BUILD: { commit: b.commit, version: `0.1.${b.builtAt}`, builtAt: b.builtAt } }))
    vi.stubGlobal('__PHONE_SHELL__', phone.shell)
    went = false
    page = await import('./updater')
    if (!page.applyStagedAtLaunch()) {
      if (!b.breaks && !b.never) page.markBooted()
      await vi.advanceTimersByTimeAsync(0)
      return b.breaks ? `${b.commit} broke` : b.commit
    }
    await vi.advanceTimersByTimeAsync(0)
    if (!went) throw new Error('went nowhere')
  }
  throw new Error('round in circles')
}
/** The app closed and opened: Capacitor starts with what it remembers, by the folder's last name. */
async function launch(): Promise<string> {
  phone.session = new Map()
  phone.path = phone.persisted ? `${LIB}/${phone.persisted.split('/').pop()}` : HOME
  return load()
}
/** A newer bundle came down. */
function staged(commit: string, builtAt: number, how: Partial<Bundle> = {}) {
  phone.bundles.set(`${LIB}/${commit}`, { commit, builtAt, ...how })
  phone.kept.set('mayorly.ota', JSON.stringify({ ...ota(), staged: { commit, version: `0.1.${builtAt}`, path: `${LIB}/${commit}`, shell: phone.shell, builtAt } }))
}
async function back(): Promise<string> {
  expect(page.canGoBack()).toBe(true)
  await page.goBack()
  return load()
}

beforeEach(() => {
  vi.useFakeTimers()
  phone = { bundles: new Map([[HOME, { commit: 'home', builtAt: 1 }]]), persisted: null, path: HOME, kept: new Map(), session: new Map(), shell: 's1' }
  vi.stubGlobal('localStorage', storage(() => phone.kept))
  vi.stubGlobal('sessionStorage', storage(() => phone.session))
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {} })
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('an update over the air', () => {
  it('is kept once it has drawn, with the one before it beside it and no older one', async () => {
    expect(await launch()).toBe('home')
    expect(page.canGoBack()).toBe(false)
    for (const [commit, at] of [['one', 2], ['two', 3], ['three', 4]] as const) {
      staged(commit, at)
      expect(await launch()).toBe(commit)
      expect(await launch()).toBe(commit)
      expect(page.canGoBack()).toBe(true)
    }
    expect([...phone.bundles.keys()]).toEqual([HOME, `${LIB}/two`, `${LIB}/three`])
  })

  it('that never says it has drawn is gone at the next launch, and is not taken again', async () => {
    staged('one', 2)
    await launch()
    staged('two', 3, { never: true })
    await launch()
    expect(running()).toBe('two')
    expect(await launch()).toBe('one')
    expect([ota().bad, ota().trial]).toEqual([['two'], undefined])
  })
})

describe('back to the last version', () => {
  it('from one that breaks on its trial, by hand, without another launch', async () => {
    staged('one', 2)
    await launch()
    staged('two', 3, { breaks: true })
    expect(await launch()).toBe('two broke')
    expect(await back()).toBe('one')
    expect(await launch()).toBe('one')
    expect(ota().bad).toEqual(['two'])
    // There is no going back and forth between the two.
    expect(page.canGoBack()).toBe(false)
  })

  it('from one that broke only later', async () => {
    staged('one', 2)
    await launch()
    staged('two', 3)
    await launch()
    phone.bundles.get(`${LIB}/two`)!.breaks = true
    expect(await launch()).toBe('two broke')
    expect(await back()).toBe('one')
    expect(await launch()).toBe('one')
    expect([...phone.bundles.keys()]).toEqual([HOME, `${LIB}/one`])
  })

  it('to the one that came with the install, which Capacitor is not told of: each launch hands over to it', async () => {
    staged('one', 2)
    await launch()
    phone.bundles.get(`${LIB}/one`)!.breaks = true
    expect(await launch()).toBe('one broke')
    expect(await back()).toBe('home')
    // Its folder stays, since the launch still begins there; without it there would be no app at all.
    expect(await launch()).toBe('home')
    expect(await launch()).toBe('home')
    expect(phone.persisted).toBe(`${LIB}/one`)
    // The next one that works takes over for good, and goes back past the broken one.
    staged('two', 3)
    expect(await launch()).toBe('two')
    expect(ota().home).toBeUndefined()
    phone.bundles.get(`${LIB}/two`)!.breaks = true
    expect(await launch()).toBe('two broke')
    expect(await back()).toBe('home')
    expect(await launch()).toBe('home')
  })

  it('still works when the app was closed on the way', async () => {
    staged('one', 2)
    await launch()
    staged('two', 3)
    await launch()
    phone.bundles.get(`${LIB}/two`)!.breaks = true
    await launch()
    await page.goBack()
    expect(await launch()).toBe('two broke')
    expect(await back()).toBe('one')
  })

  it('is over with a new install, whose own bundle may even be the one that was left', async () => {
    staged('one', 2)
    await launch()
    phone.bundles.get(`${LIB}/one`)!.breaks = true
    await launch()
    await back()
    // Installed anew: Capacitor forgets the folder, the page's storage stays.
    Object.assign(phone, { persisted: null, shell: 's2' })
    phone.bundles.set(HOME, { commit: 'one', builtAt: 5 })
    expect(await launch()).toBe('one')
    expect(page.canGoBack()).toBe(false)
  })

  it('takes the newer one at once where that is there already', async () => {
    staged('one', 2)
    await launch()
    staged('two', 3, { breaks: true })
    await launch()
    staged('three', 4)
    page.restartIntoUpdate()
    await vi.advanceTimersByTimeAsync(0)
    expect(await load()).toBe('three')
    // And from there it is the one that worked, not the one that never drew.
    expect(ota().last?.commit).toBe('one')
    expect([...phone.bundles.keys()]).toEqual([HOME, `${LIB}/one`, `${LIB}/three`])
  })
})
