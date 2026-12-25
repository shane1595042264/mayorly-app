import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type MayorlyState } from '@core/index'
import { forceBefore, forceBreaks, forceCourse, forceRing, ringAt } from '../shared/eyes'
import type { PhoneEngine } from './engine'
import type { ForcePlugin } from './force'

const MIN = 60_000
const at = (h: number, m: number, s = 0) => new Date(2026, 11, 25, h, m, s).getTime()

describe('the clock of force mode', () => {
  it('comes at its minute and every 20 after it, whatever the hour', async () => {
    const { anchorAt } = await import('./force')
    const a = anchorAt(7, at(10, 7, 40))
    expect(forceBreaks(a, at(10, 7, 40), at(11, 30))).toEqual([at(10, 27), at(10, 47), at(11, 7), at(11, 27)])
    expect(forceBefore(a, at(10, 27))).toBe(at(10, 27))
    // The same number all day, or everything set by it would be set again every 20 minutes.
    expect([at(0, 1), at(13, 59), at(23, 8)].map((t) => anchorAt(7, t))).toEqual([a, a, a])
  })

  it('has an eye that fills in the 20 seconds and is empty as the next one comes', async () => {
    const { anchorAt } = await import('./force')
    const a = anchorAt(0, at(10, 0))
    const full = (t: number) => Math.round(ringAt(forceRing(a, t), t) * 1000) / 1000
    expect([full(at(10, 0)), full(at(10, 0, 10)), full(at(10, 0, 20)), full(at(10, 10, 10)), full(at(10, 19, 59))]).toEqual([0, 0.5, 1, 0.5, 0.001])
    // As told at one moment, it goes on by itself.
    expect(ringAt(forceRing(a, at(10, 5)), at(10, 15))).toBeCloseTo(ringAt(forceRing(a, at(10, 15)), at(10, 15)), 5)
    expect(forceCourse(a, at(10, 5)).drains).toEqual([0, 20, 40, 60, 80, 100].map((m) => at(10, 0) + m * MIN))
    // In a break's 20 seconds it is that one that fills.
    expect(forceCourse(a, at(10, 20, 5)).drains.slice(0, 2)).toEqual([at(10, 0), at(10, 20)])
  })
})

describe('force mode on the phone', () => {
  let mod: typeof import('./force')
  let state: MayorlyState
  let said: string[]
  let heard: (() => void)[]
  let phone: { access: string; picked: number; on: boolean; minute?: number }
  const eyes = (patch: Partial<MayorlyState['settings']['eyes']>) => {
    state = { ...state, settings: { ...state.settings, eyes: { ...state.settings.eyes, ...patch } } }
    heard.forEach((f) => f())
  }
  const engine = {
    get state() { return state },
    scratch: true,
    on: (f: () => void) => void heard.push(f),
    dispatch: (a: { patch: { eyes: MayorlyState['settings']['eyes'] } }) => {
      said.push('dispatch')
      eyes(a.patch.eyes)
    },
  } as unknown as PhoneEngine
  const plugin: ForcePlugin = {
    status: async () => (said.push('status'), { ...phone }),
    ask: async () => (said.push('ask'), { ...(phone = { ...phone, access: phone.access === 'unasked' ? 'allowed' : phone.access }) }),
    pick: async () => (said.push('pick'), { ...(phone = { ...phone, picked: 3 }) }),
    set: async ({ on }) => (said.push(on ? 'on' : 'off'), { ...(phone = { ...phone, on, minute: 7 }) }),
  }
  const rest = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }

  beforeEach(async () => {
    vi.resetModules()
    vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' })
    said = []
    heard = []
    phone = { access: 'unasked', picked: 0, on: false }
    state = { settings: { ...DEFAULT_SETTINGS } } as MayorlyState
    mod = await import('./force')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('turned on for the first time asks iOS, then which apps, then starts', async () => {
    await mod.startForce(engine, plugin)
    expect([mod.forced(at(10, 0)), said]).toEqual([null, ['status']])
    await mod.setForce(true)
    expect(said).toEqual(['status', 'dispatch', 'ask', 'pick', 'on'])
    expect(state.settings.eyes).toMatchObject({ on: true, force: true })
    expect(mod.forced(at(10, 0))).toBe(mod.anchorAt(7, at(10, 0)))
    expect(mod.nextForced(at(10, 7, 1))).toBe(at(10, 27))
    // Nothing is set again for a state that changed nothing of it; the eye break off turns it off as well.
    heard.forEach((f) => f())
    eyes({ on: false })
    await rest()
    expect(said.slice(5)).toEqual(['off'])
    expect(mod.forced(at(10, 0))).toBeNull()
  })

  it('turned on by another device asks iOS nothing by itself', async () => {
    await mod.startForce(engine, plugin)
    eyes({ on: true, force: true })
    await rest()
    expect(said).toEqual(['status'])
    expect(mod.forced(at(10, 0))).toBeNull()
  })

  it('refused, it stands in Settings and covers nothing', async () => {
    phone.access = 'refused'
    await mod.startForce(engine, plugin)
    await mod.setForce(true)
    expect(said).toEqual(['status', 'dispatch', 'ask'])
    expect(mod.forced(at(10, 0))).toBeNull()
  })

  it('found running at the launch, it goes on', async () => {
    phone = { access: 'allowed', picked: 3, on: true, minute: 11 }
    state = { settings: { ...DEFAULT_SETTINGS, eyes: { ...DEFAULT_SETTINGS.eyes, on: true, force: true } } } as MayorlyState
    await mod.startForce(engine, plugin)
    expect(mod.forced(at(10, 0))).not.toBeNull()
  })

  it('a build without the plugin, or an iPhone before iOS 16, has none of it', () => {
    expect(mod.forceView(undefined).available).toBe(false)
    expect(mod.forceView({ access: 'none' }).available).toBe(false)
    expect(mod.forceView({ access: 'allowed', picked: 2, on: true, minute: 40 })).toMatchObject({ on: false, minute: null })
  })
})
