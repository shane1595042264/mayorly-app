import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseSections, type NewsSection } from '../shared/notes'
import type { BuildNotes } from '../shared/bridge'

const EYE: BuildNotes = { title: 'An eye', lines: ['It drains.', 'It fills.'] }
const SIRI: BuildNotes = { title: 'Siri', lines: ['She listens.'] }
const NEW: BuildNotes = { title: 'New', lines: ['One.', 'Two.', 'Three.'] }

let store: Map<string, string>
let full = false
/** The app opened on a build with these notes: what its card says, or null; `close` closes it. */
async function open(news: BuildNotes[], engine: { fresh?: boolean; scratch?: boolean } = {}, search = '', device: { sections?: NewsSection[]; web?: boolean; android?: boolean; native?: boolean; watch?: boolean } = {}) {
  vi.resetModules()
  const sections = device.sections ?? parseSections(news.map((n) => ['## ' + n.title, ...n.lines.map((l) => '- ' + l + ' <!-- all -->')].join('\n')).join('\n'))
  vi.doMock('../shared/build', () => ({ BUILD: { version: '1', commit: 'c', builtAt: 1, sections } }))
  vi.doMock('./platform', () => ({ web: !!device.web, android: !!device.android, native: !!device.native }))
  vi.doMock('./watch', () => ({ watchInstalled: async () => !!device.watch }))
  vi.stubGlobal('location', { search })
  let card: { news: BuildNotes[] } | null = null
  const react = { useSyncExternalStore: (_: unknown, get: () => typeof card) => get() }
  vi.doMock('react', () => react)
  const m = await import('./news')
  m.startNews({ fresh: false, scratch: false, ...engine })
  await vi.advanceTimersByTimeAsync(2000)
  card = m.useNews()
  return { m, says: card?.news ?? null, close: () => m.closeNews(), now: () => m.useNews() }
}

beforeEach(() => {
  vi.useFakeTimers()
  store = new Map()
  full = false
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error('QuotaExceededError'); store.set(k, v) },
  })
})

describe('what changed, on the phone', () => {
  it('a first run is no update, and the next build says only what is new in it', async () => {
    expect((await open([EYE], { fresh: true })).says).toBeNull()
    expect((await open([EYE])).says).toBeNull()
    expect((await open([NEW, EYE])).says).toEqual([NEW])
  })

  it('an app from before the card is told of the newest section, and closed it is read', async () => {
    const a = await open([EYE, SIRI])
    expect(a.says).toEqual([EYE])
    a.close()
    expect(a.now()).toBeNull()
    expect((await open([EYE, SIRI])).says).toBeNull()
  })

  it('not closed, it comes again; with a build that has nothing for a phone it does not', async () => {
    expect((await open([EYE])).says).toEqual([EYE])
    const b = await open([EYE])
    expect(b.says).toEqual([EYE])
    b.close()
    expect((await open([EYE])).says).toBeNull()
    expect((await open([])).says).toBeNull()
  })

  it('builds that were skipped come in one card', async () => {
    ;(await open([SIRI])).close()
    const later = await open([NEW, EYE, SIRI])
    expect(later.says).toEqual([NEW, EYE])
    later.close()
    expect((await open([NEW, EYE, SIRI])).says).toBeNull()
  })

  it('with no room to remember it, it still closes', async () => {
    const a = await open([EYE])
    full = true
    expect(() => a.close()).not.toThrow()
    expect(a.now()).toBeNull()
  })

  it('Settings brings the newest three back, and the browser with sample data shows it only when asked', async () => {
    const a = await open([NEW, EYE, SIRI, { title: 'Old', lines: ['Long ago.'] }], { fresh: true })
    a.m.openNews()
    expect(a.now()?.news.map((n) => n.title)).toEqual(['New', 'An eye', 'Siri'])
    expect((await open([NEW], { scratch: true }, '?demo')).says).toBeNull()
    const b = await open([NEW, EYE], { scratch: true }, '?demo&news')
    expect(b.says).toEqual([NEW, EYE])
    store.clear()
    b.close()
    expect(store.size).toBe(0)
  })
})

describe('who hears the news on the phone page', () => {
  const sections = parseSections(`## Today
- Computer.
- Browser. <!-- web -->
- Watch. <!-- watch -->
- Unfold. <!-- duo -->
- Small. <!-- phones -->
- Apple. <!-- iphone -->
- Android. <!-- android -->
- Vision. <!-- vision -->`)
  let unfolded = false
  let change: () => void
  beforeEach(() => {
    unfolded = false
    vi.stubGlobal('navigator', { userAgent: 'iPhone' })
    vi.stubGlobal('matchMedia', () => ({
      matches: unfolded,
      addEventListener: (_: string, f: () => void) => { change = f },
    }))
  })

  it('keeps the browser and Android separate even with room for two pages', async () => {
    unfolded = true
    const browser = await open([], {}, '', { sections, web: true, watch: true })
    expect(browser.says?.[0].lines).toEqual(['Browser.'])
    const android = await open([], {}, '', { sections, android: true, native: true, watch: true })
    expect(android.says?.[0].lines).toEqual(['Small.', 'Android.'])
  })

  it('waits until unfolded, remembers reading while open, and adds only an installed watch', async () => {
    const device = { sections, native: true }
    const phone = await open([], {}, '', device)
    expect(phone.says?.[0].lines).toEqual(['Small.', 'Apple.'])
    phone.close()
    unfolded = true
    change()
    await vi.advanceTimersByTimeAsync(500)
    expect(phone.now()?.news[0].lines).toEqual(['Unfold.'])
    phone.close()
    unfolded = false
    const paired = await open([], {}, '', { ...device, watch: true })
    expect(paired.says?.[0].lines).toEqual(['Watch.'])
    paired.close()
    unfolded = true
    expect((await open([], {}, '', device)).says).toBeNull()
    expect((await open([], {}, '', { ...device, watch: true })).says).toBeNull()
  })

  it('adds Duo news to an open card without leaving a second card behind', async () => {
    const phone = await open([], {}, '', { sections, native: true })
    change()
    expect(phone.now()?.news[0].lines).toEqual(['Unfold.', 'Small.', 'Apple.'])
    phone.close()
    await vi.advanceTimersByTimeAsync(500)
    expect(phone.now()).toBeNull()
  })

  it('does not call an iPad a Duo', async () => {
    vi.stubGlobal('navigator', { userAgent: 'iPad' })
    unfolded = true
    expect((await open([], {}, '', { sections, native: true })).says?.[0].lines).toEqual(['Small.', 'Apple.'])
  })
})
