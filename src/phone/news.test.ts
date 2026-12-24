import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BuildNotes } from '../shared/bridge'

const EYE: BuildNotes = { title: 'An eye', lines: ['It drains.', 'It fills.'] }
const SIRI: BuildNotes = { title: 'Siri', lines: ['She listens.'] }
const NEW: BuildNotes = { title: 'New', lines: ['One.', 'Two.', 'Three.'] }

let store: Map<string, string>
let full = false
/** The app opened on a build with these notes: what its card says, or null; `close` closes it. */
async function open(news: BuildNotes[], engine: { fresh?: boolean; scratch?: boolean } = {}, search = '') {
  vi.resetModules()
  vi.doMock('../shared/build', () => ({ BUILD: { version: '1', commit: 'c', builtAt: 1, notes: null, news } }))
  vi.stubGlobal('location', { search })
  let card: { news: BuildNotes[] } | null = null
  const react = { useSyncExternalStore: (_: unknown, get: () => typeof card) => get() }
  vi.doMock('react', () => react)
  const m = await import('./news')
  m.startNews({ fresh: false, scratch: false, ...engine })
  vi.advanceTimersByTime(2000)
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
