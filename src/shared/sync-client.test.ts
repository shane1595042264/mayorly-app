import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstRunState, reduce, type Action, type MayorlyState } from '../core/index'
import { SyncClient, type SyncEngine } from './sync-client'

const T0 = new Date('2026-12-19T12:00:00Z').getTime()

/** A device's engine as main and the phone run it: one state, changed only through reduce. */
function engine(id: string, state: MayorlyState): SyncEngine & { state: MayorlyState } {
  const subs = new Set<(s: MayorlyState) => void>()
  let n = 0
  const e = {
    state,
    deviceId: id,
    dispatch(a: Action) {
      e.state = reduce(e.state, a, { now: Date.now(), newId: () => `${id}-${++n}`, random: () => 0.5, device: id }).state
      for (const f of subs) f(e.state)
    },
    snapshot() {},
    on(f: (s: MayorlyState) => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
  }
  return e
}

const platform = { hash: (t: string) => String(t.length) + t.slice(-64), loadMark: () => null, saveMark: () => {}, newDevice: () => 'test-device' }

const clients: SyncClient[] = []
afterEach(() => {
  for (const c of clients.splice(0)) c.setSession(null)
  vi.unstubAllGlobals()
})

describe('the first sync of a device that never synced', () => {
  it("merges the birthdays it read before signing in, rather than taking the server's copy whole", async () => {
    let n = 0
    const local = engine('mac', firstRunState(T0, () => `l${++n}`))
    local.dispatch({ type: 'birthdays/read', people: [{ name: 'Ann Lee', month: 3, day: 14 }], from: 'MacBook' })
    const server = reduce(firstRunState(T0, () => `s${++n}`), { type: 'birthdays/read', people: [{ name: 'Bo Chen', month: 2, day: 29 }], from: 'iPhone' }, { now: T0, newId: () => `s${++n}`, random: () => 0.5, device: 'phone' }).state
    const pushed: MayorlyState[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (!init?.method || init.method === 'GET') return new Response(JSON.stringify({ revision: 5, state: server }), { status: 200 })
      pushed.push((JSON.parse(init.body ?? '{}') as { state: MayorlyState }).state)
      return new Response(JSON.stringify({ revision: 6 }), { status: 200 })
    }))
    const client = new SyncClient(local, 'http://api.test', platform, () => {})
    clients.push(client)
    client.setSession('token')
    await vi.waitFor(() => expect(pushed.length).toBeGreaterThan(0))
    expect(Object.keys(local.state.birthdays).sort()).toEqual(['mac', 'phone'])
    expect(Object.keys(pushed[pushed.length - 1].birthdays).sort()).toEqual(['mac', 'phone'])
  })
  it("still takes the server's copy whole when this device has nothing of its own", async () => {
    let n = 0
    const local = engine('pc', firstRunState(T0, () => `l${++n}`))
    const server = reduce(firstRunState(T0, () => `s${++n}`), { type: 'birthdays/read', people: [{ name: 'Bo Chen', month: 2, day: 29 }] }, { now: T0, newId: () => `s${++n}`, random: () => 0.5, device: 'phone' }).state
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string }) => {
      calls.push(init?.method ?? 'GET')
      return new Response(JSON.stringify({ revision: 5, state: server }), { status: 200 })
    }))
    const client = new SyncClient(local, 'http://api.test', platform, () => {})
    clients.push(client)
    client.setSession('token')
    await vi.waitFor(() => expect(Object.keys(local.state.birthdays)).toEqual(['phone']))
    expect(calls).toEqual(['GET'])
  })
})
