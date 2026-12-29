import { afterEach, describe, expect, it, vi } from 'vitest'

// The safe area on a page: just enough of one to stand in for a web view that was, or was not, told
// its insets. WebKit's own part was measured on iOS 27.2 (MAYOR-68); this holds what Mayorly does.

type Insets = { t: number; r: number; b: number; l: number }
const NONE: Insets = { t: 0, r: 0, b: 0, l: 0 }
const ISLAND: Insets = { t: 59, r: 0, b: 34, l: 0 }
/** An iPhone Duo's: closed, half way, and lying open, as the simulator told a page of them (MAYOR-155). */
const STRIP: Insets = { t: 0, r: 84, b: 34, l: 0 }
const ON_ITS_WAY: Insets = { t: 82, r: 0, b: 34, l: 0 }
const COVER = 'width=device-width, initial-scale=1, viewport-fit=cover'

function page(o: { insets: Insets; stored?: string; /** Which asking brings them, 0 for never. */ comesOn?: number }) {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  let insets = o.insets
  let asked = 0
  let content = COVER
  const written: string[] = []
  const style = new Map<string, string>()
  const kept = new Map<string, string>(o.stored ? [['mayorly.safe', o.stored]] : [])
  const watching: (() => void)[] = []
  const shown: (() => void)[] = []
  const sized: (() => void)[] = []
  const told = (i: Insets) => {
    insets = i
    watching.forEach((f) => f())
  }
  const tag = {
    get content() {
      return content
    },
    set content(v: string) {
      written.push(v)
      const back = !content.includes('viewport-fit') && v.includes('viewport-fit=cover')
      content = v
      if (back && ++asked === o.comesOn) told(ISLAND)
    },
  }
  const doc = {
    visibilityState: 'visible',
    documentElement: { style: { setProperty: (k: string, v: string) => void style.set(k, v), removeProperty: (k: string) => void style.delete(k) } },
    body: { appendChild: () => {} },
    createElement: () => ({ isConnected: true, setAttribute() {}, style: {} }),
    querySelectorAll: () => [tag],
    addEventListener: (_: string, f: () => void) => void shown.push(f),
  }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('screen', { width: 375, height: 812 })
  vi.stubGlobal('innerWidth', 375)
  vi.stubGlobal('addEventListener', (_: string, f: () => void) => void sized.push(f))
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16))
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: `${insets.t}px`, paddingRight: `${insets.r}px`, paddingBottom: `${insets.b}px`, paddingLeft: `${insets.l}px` }))
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { watching.push(f) } observe() {} })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  /** The page is as wide as this from now on, and then told the insets that go with it. */
  const wide = (w: number, i: Insets) => {
    vi.stubGlobal('innerWidth', w)
    sized.forEach((f) => f())
    told(i)
  }
  return { style, kept, written, told, wide, tag, doc, asked: () => asked, show: () => shown.forEach((f) => f()) }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a page that WebKit never told its safe area', () => {
  it('draws clear of the clock at once with the room kept from last time, asks, and hands over to the real one', async () => {
    const p = page({ insets: NONE, stored: JSON.stringify([{ w: 375, t: 58, r: 0, b: 33, l: 0 }]), comesOn: 1 })
    const { keepSafeArea } = await import('./safearea')
    keepSafeArea()
    // Before anything is drawn.
    expect(Object.fromEntries(p.style)).toEqual({ '--kept-t': '58px', '--kept-r': '0px', '--kept-b': '33px', '--kept-l': '0px' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(p.written).toEqual(['width=device-width, initial-scale=1', COVER])
    expect(p.style.size).toBe(0)
    expect(JSON.parse(p.kept.get('mayorly.safe') ?? '')).toEqual([{ w: 375, ...ISLAND }])
  })

  it('has an iPhone’s usual room when nothing was kept', async () => {
    const p = page({ insets: NONE })
    const { keepSafeArea } = await import('./safearea')
    keepSafeArea()
    expect(p.style.get('--kept-t')).toBe('54px')
    expect(p.style.get('--kept-b')).toBe('34px')
  })

  it('asks four times and no more, keeps the room, leaves the viewport tag whole, and asks again when shown', async () => {
    const p = page({ insets: NONE })
    const { keepSafeArea } = await import('./safearea')
    keepSafeArea()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(p.asked()).toBe(4)
    expect(p.tag.content).toBe(COVER)
    expect(p.style.get('--kept-t')).toBe('54px')
    p.show()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(p.asked()).toBe(8)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves a page that has its insets alone, whatever the keyboard does to them', async () => {
    const p = page({ insets: ISLAND })
    const { keepSafeArea } = await import('./safearea')
    keepSafeArea()
    p.told({ ...ISLAND, b: 0 })
    p.told(ISLAND)
    await vi.advanceTimersByTimeAsync(5000)
    expect(p.written).toEqual([])
    expect(p.style.size).toBe(0)
    expect(JSON.parse(p.kept.get('mayorly.safe') ?? '')).toEqual([{ w: 375, ...ISLAND }])
  })

  it('keeps what stands in each shape of an iPhone Duo, and nothing it is told on the way from one to the next', async () => {
    const p = page({ insets: NONE })
    vi.stubGlobal('innerWidth', 466)
    const { keepSafeArea, keptFor } = await import('./safearea')
    keepSafeArea()
    p.told(STRIP)
    await vi.advanceTimersByTimeAsync(2000)
    // Unfolded: for a moment it is as wide as before with the room at the top.
    p.told(ON_ITS_WAY)
    await vi.advanceTimersByTimeAsync(200)
    p.wide(951, STRIP)
    await vi.advanceTimersByTimeAsync(2000)
    p.wide(669, ON_ITS_WAY)
    await vi.advanceTimersByTimeAsync(2000)
    const raw = p.kept.get('mayorly.safe') ?? null
    expect([466, 951, 669].map((w) => keptFor(raw, w))).toEqual([STRIP, STRIP, ON_ITS_WAY])
    expect(p.style.size).toBe(0)
  })
})

describe('an update taken at launch', () => {
  /** The updater with a bundle downloaded by the last session, on a phone. */
  async function launch(p: ReturnType<typeof page>) {
    const went: string[] = []
    vi.doMock('@capacitor/core', () => ({ CapacitorHttp: {}, WebView: { getServerBasePath: async () => ({ path: '/App.app/public' }), setServerBasePath: async (x: { path: string }) => void went.push(x.path) } }))
    vi.doMock('@capacitor/filesystem', () => ({ Directory: {}, Filesystem: {} }))
    vi.doMock('./platform', () => ({ native: true }))
    vi.doMock('../shared/build', () => ({ BUILD: { commit: 'old', builtAt: 1, version: '1' } }))
    vi.stubGlobal('__PHONE_SHELL__', 'shell')
    p.kept.set('mayorly.ota', JSON.stringify({ staged: { commit: 'new', version: '2', path: '/new', shell: 'shell', builtAt: 2 }, bad: [] }))
    const { applyStagedAtLaunch } = await import('./updater')
    expect(applyStagedAtLaunch()).toBe(true)
    return went
  }

  it('waits for the safe area before it goes to the new page, which would never be told it otherwise', async () => {
    const p = page({ insets: NONE })
    const went = await launch(p)
    await vi.advanceTimersByTimeAsync(300)
    expect(went).toEqual([])
    // Nothing is on trial until it goes: an app closed here tries the same bundle next time.
    expect(JSON.parse(p.kept.get('mayorly.ota') ?? '')).toHaveProperty('staged.commit', 'new')
    p.told(ISLAND)
    await vi.advanceTimersByTimeAsync(100)
    expect(went).toEqual(['/new'])
    expect(JSON.parse(p.kept.get('mayorly.ota') ?? '')).toMatchObject({ trial: { commit: 'new' } })
  })

  it('goes anyway when the safe area never comes', async () => {
    const p = page({ insets: NONE })
    const went = await launch(p)
    await vi.advanceTimersByTimeAsync(1000)
    expect(went).toEqual(['/new'])
  })
})
