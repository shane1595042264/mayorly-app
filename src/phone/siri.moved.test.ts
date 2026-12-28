import { beforeEach, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'
import type { PhoneEngine } from './engine'

// The server moved the desk while the page slept, and the native part set what rings and what the lock screen shows
// (SiriDesk.swift). Once the account tells it, the page has to set its own, also where the desk is again just what it
// last saw. Until then what Siri set is right.

const T0 = Date.UTC(2026, 11, 21, 15, 0)
const PHONE = 'phone-1'
/** The iPhone: what it shows, what will ring, what it was called for. And the events of its Siri. */
const iphone = { shows: null as string | null, rings: new Set<number>(), names: [] as string[], calls: [] as string[], on: {} as Record<string, () => void> }
/** The account: whether it can be reached, and its word of what Siri did. */
const account = { heard: true, says: () => {} }

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true },
  registerPlugin: (name: string) => name === 'LiveActivity'
    ? { show: async (g: { title: string }) => { iphone.calls.push('show'); iphone.shows = g.title; return { shown: true } }, end: async () => { iphone.calls.push('end'); iphone.shows = null } }
    : { take: async () => ({ commands: [] }), done: async () => {}, refresh: async () => {}, addListener: async (event: string, fn: () => void) => { iphone.on[event] = fn } },
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    cancel: async ({ notifications }: { notifications: { id: number }[] }) => notifications.forEach(({ id }) => iphone.rings.delete(id)),
    checkPermissions: async () => ({ display: 'granted' }),
    schedule: async ({ notifications }: { notifications: { id: number }[] }) => notifications.forEach(({ id }) => iphone.rings.add(id)),
  },
}))
vi.mock('./platform', () => ({ web: false, native: true, API_URL: '', deviceName: 'iPhone', writeJson: async (_: string, f: { tasks: { title: string }[] }) => { iphone.names = f.tasks.map((t) => t.title) } }))
vi.mock('./account', () => ({ freshAccount: async () => { if (account.heard) account.says() }, signSiri: () => {} }))
vi.mock('./ai', () => ({ addLine: async () => [], pickTask: async () => null, preferred: () => null }))
vi.mock('./store', () => ({ actAll: () => {}, current: () => emptyState() }))
vi.mock('./feel', () => ({}))
vi.mock('./updater', () => ({ updateWaitsFor: () => {} }))

const page = { visibilityState: 'visible', looks: [] as (() => void)[] }
const settled = async () => { for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(200) }

/** A page that has been up for a while, asleep now, and what Siri's native part set meanwhile. */
async function asleep(make: (run: (a: Action) => void) => void) {
  vi.resetModules()
  const [{ startSiri }, { startAlarms }, { showDesk }] = [await import('./siri'), await import('./notify'), await import('./live')]
  let n = 0
  const subs = new Set<(s: MayorlyState) => void>()
  const engine = {
    state: emptyState(), deviceId: PHONE,
    on: (f: (s: MayorlyState) => void) => { subs.add(f); return () => subs.delete(f) },
    run: (a: Action, device = PHONE) => { engine.state = reduce(engine.state, a, { now: Date.now(), newId: () => `i${++n}`, random: () => 0.5, device }).state; subs.forEach((f) => f(engine.state)) },
  }
  engine.on((s) => void showDesk(s, PHONE))
  for (const text of ['write the report', 'do the dishes']) engine.run({ type: 'entry/capture', text })
  make(engine.run)
  startAlarms(engine as unknown as PhoneEngine)
  startSiri(engine as unknown as PhoneEngine)
  await settled()
  page.visibilityState = 'hidden'
  page.looks.forEach((f) => f())
  await settled()
  Object.assign(iphone, { shows: 'do the dishes', rings: new Set([1001, 1002, 1101]), names: ['buy milk'], calls: [] })
  account.says = () => {
    engine.state = { ...engine.state, pushes: { siri: 'c1' } }
    subs.forEach((f) => f(engine.state))
  }
  iphone.on.moved()
  await settled()
  return engine
}
const look = async () => {
  page.visibilityState = 'visible'
  page.looks.forEach((f) => f())
  await settled()
}

beforeEach(() => {
  Object.assign(iphone, { shows: null, rings: new Set(), names: [], calls: [], on: {} })
  Object.assign(account, { heard: true, says: () => {} })
  Object.assign(page, { visibilityState: 'visible', looks: [] })
  vi.stubGlobal('document', { get visibilityState() { return page.visibilityState }, addEventListener: (_: string, f: () => void) => page.looks.push(f) })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  vi.useFakeTimers({ now: T0 })
  return () => { vi.useRealTimers(); vi.unstubAllGlobals() }
})

it('sets the lock screen, the alarms and the names again though the desk is just what it last saw', async () => {
  await asleep(() => {})
  expect([iphone.shows, iphone.rings.size, iphone.names]).toEqual([null, 0, ['write the report', 'do the dishes']])
})

it('sets them by a desk that runs here as well', async () => {
  const engine = await asleep((run) => { run({ type: 'desk/claim', name: 'iPhone' }); run({ type: 'desk/deploy', mode: 'pomodoro' }) })
  const on = [...engine.state.entries].find((e) => e.id === engine.state.desk.block!.entryId)!.title
  expect([iphone.shows, iphone.rings.has(1001), iphone.rings.has(1101)]).toEqual([on, true, false])
})

it('leaves what Siri set while the account is out of reach, also when somebody looks', async () => {
  account.heard = false
  await asleep(() => {})
  await look()
  expect([iphone.shows, iphone.rings.size, iphone.calls]).toEqual(['do the dishes', 3, []])
  account.says()
  await settled()
  expect([iphone.shows, iphone.rings.size]).toEqual([null, 0])
})
