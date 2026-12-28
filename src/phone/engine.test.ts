import { afterEach, describe, expect, it, vi } from 'vitest'

// The engine itself, with what the phone gives it stood in for: no files, no app lifecycle.
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', readJson: async () => null, writeJson: async () => {} }))

import { PhoneEngine } from './engine'

const TZ = 'America/Chicago'

async function engineAt(iso: string): Promise<PhoneEngine> {
  vi.useFakeTimers({ now: new Date(iso), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.stubGlobal('location', { search: '?fresh' })
  const engine = await PhoneEngine.boot()
  engine.dispatch({ type: 'settings/update', patch: { calendar: { ...engine.state.settings.calendar, tz: TZ } } })
  vi.runOnlyPendingTimers()
  return engine
}

const planned = (e: PhoneEngine, title: string) => {
  const entry = e.state.entries.find((x) => x.title === title)
  return !!entry && e.state.calendar.blocks.some((b) => b.entryId === entry.id)
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the phone engine', () => {
  it('plans what the person changed in the same step, so the calendar never shows the old plan beside the new', async () => {
    const engine = await engineAt('2026-12-21T09:00:00-06:00')
    const seen: boolean[] = []
    engine.on((s) => seen.push(s.entries.some((x) => x.title === 'deep work')))
    engine.act({ type: 'entry/capture', text: 'deep work ~60' })
    // The first state anyone sees with the entry already has it on the calendar.
    expect(seen).toEqual([true])
    expect(planned(engine, 'deep work')).toBe(true)
  })

  it('plans what a recipe makes as any other task', async () => {
    const engine = await engineAt('2026-12-21T09:00:00-06:00')
    engine.act({ type: 'recipe/add', recipe: { id: 'r', name: 'Ferns', line: 'Water the ferns ~30', when: { kind: 'key', key: 'Alt+1' }, estimateMin: null, start: false, enabled: true, createdAt: 0 } })
    engine.act({ type: 'recipe/run', id: 'r', day: '2026-12-21' })
    expect(planned(engine, 'Water the ferns')).toBe(true)
  })

  it('lets what came on its own (a sync, the clerk) wait a moment, and then plans it', async () => {
    const engine = await engineAt('2026-12-21T09:00:00-06:00')
    engine.dispatch({ type: 'entry/capture', text: 'from the computer ~45' })
    expect(planned(engine, 'from the computer')).toBe(false)
    vi.advanceTimersByTime(300)
    expect(planned(engine, 'from the computer')).toBe(true)
  })
})
