import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firstRunState, migrate, reduce, syncContent, type Action, type MayorlyState } from '../core/index'
import { SIGNED_OUT, SyncClient, type SyncEngine, type SyncMark, type SyncStatus, type Takes } from './sync-client'

const T0 = new Date('2026-12-19T12:00:00Z').getTime()

/** A device's engine as main and the phone run it: one state, changed only through reduce. */
function engine(id: string, state: MayorlyState): SyncEngine & { state: MayorlyState; act(a: Action): void } {
  const subs = new Set<(s: MayorlyState) => void>()
  let n = 0
  const step = (...actions: Action[]) => {
    for (const a of actions) e.state = reduce(e.state, a, { now: Date.now(), newId: () => `${id}-${++n}`, random: () => 0.5, device: id }).state
    for (const f of subs) f(e.state)
  }
  const e = {
    state,
    deviceId: id,
    dispatch: (a: Action) => step(a),
    /** What a person does: the claim and the act are one step, told once. */
    act: (a: Action) => step({ type: 'desk/claim', name: 'Mac' }, a),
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
  it('keeps the calendars this device read of its own before signing in, and takes the others', async () => {
    let n = 0
    const local = engine('mac', firstRunState(T0, () => `l${++n}`))
    local.dispatch({ type: 'calendar/feed-add', id: 'home', label: 'Home', titles: true, by: { mac: { at: T0, from: 'Mac', cals: ['h'] } } })
    const server = reduce(firstRunState(T0, () => `s${++n}`), { type: 'calendar/feed-add', id: 'choir', label: 'Choir', titles: true, by: { phone: { at: T0, from: 'iPhone', cals: ['k'] } } }, { now: T0, newId: () => `s${++n}`, random: () => 0.5, device: 'phone' }).state
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string }) => new Response(JSON.stringify(!init?.method || init.method === 'GET' ? { revision: 5, state: server } : { revision: 6 }), { status: 200 })))
    const client = new SyncClient(local, 'http://api.test', platform, () => {})
    clients.push(client)
    client.setSession('token')
    await vi.waitFor(() => expect(local.state.calendar.feeds.map((f) => f.label).sort()).toEqual(['Choir', 'Home']))
  })
  it('keeps what was written here before signing in to an account that has things of its own', async () => {
    let n = 0
    const write = (e: ReturnType<typeof engine>, names: Record<string, string>) => {
      e.dispatch({ type: 'chore/add', title: names.chore })
      e.dispatch({ type: 'leisure/add', title: names.couch })
      e.dispatch({ type: 'market/add', title: names.market, price: 5 })
      e.dispatch({ type: 'rule/add', text: names.rule })
      e.dispatch({ type: 'calendar/event-add', title: names.event, start: T0, end: T0 + 3_600_000 })
    }
    const one = { chore: 'Dishes', couch: 'Arcane', market: 'Sushi', rule: 'Visas go to Legal', event: 'Dentist' }
    // Each kind of thing by itself is reason enough.
    for (const kind of ['all', 'chore', 'couch', 'market', 'rule', 'event'] as const) {
      const local = engine('phone', firstRunState(T0, () => `l${++n}`))
      if (kind === 'all') write(local, one)
      else local.dispatch(({ chore: { type: 'chore/add', title: one.chore }, couch: { type: 'leisure/add', title: one.couch }, market: { type: 'market/add', title: one.market, price: 5 }, rule: { type: 'rule/add', text: one.rule }, event: { type: 'calendar/event-add', title: one.event, start: T0, end: T0 + 3_600_000 } } as const)[kind])
      const account = engine('mac', firstRunState(T0, () => `s${++n}`))
      write(account, { chore: 'dishes', couch: 'Hades', market: 'Towels', rule: 'Rent goes to Home', event: 'Haircut' })
      account.dispatch({ type: 'chore/add', title: 'Mop' })
      const pushed: MayorlyState[] = []
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (!init?.method || init.method === 'GET') return new Response(JSON.stringify({ revision: 5, state: account.state }), { status: 200 })
        pushed.push((JSON.parse(init.body ?? '{}') as { state: MayorlyState }).state)
        return new Response(JSON.stringify({ revision: 6 }), { status: 200 })
      }))
      const client = new SyncClient(local, 'http://api.test', platform, () => {})
      clients.push(client)
      client.setSession('token')
      await vi.waitFor(() => expect(local.state.leisure.map((x) => x.title)).toContain('Hades'))
      const s = local.state
      const has = { chore: s.chores.map((x) => x.title.toLowerCase()), couch: s.leisure.map((x) => x.title), market: s.market.map((x) => x.title), rule: s.houseRules.map((x) => x.text), event: s.calendar.events.map((x) => x.title) }
      for (const k of kind === 'all' ? (Object.keys(one) as (keyof typeof one)[]) : [kind]) expect(has[k], kind).toContain(k === 'chore' ? 'dishes' : one[k])
      // The same chore on both is one.
      expect(has.chore.sort(), kind).toEqual(['dishes', 'mop'])
    }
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

/** A server that holds /sync/wait until told, and a computer's sync loop over it. */
function heldServer(first: () => Response | Promise<Response> | null = () => null) {
  let n = 0
  const doc = { revision: 5, state: firstRunState(T0, () => `s${++n}`) as MayorlyState, device: 'phone' as string }
  const waits: { have: number; answer: (r: Response) => void; aborted: boolean }[] = []
  let pulls = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; signal?: AbortSignal }) => {
    const at = new URL(url)
    if (at.pathname === '/sync/wait') {
      const now = first()
      if (now) return now
      const have = Number(at.searchParams.get('have'))
      // As the server does: something newer than the device has is said at once.
      if (doc.revision > have) return new Response(JSON.stringify({ revision: doc.revision }), { status: 200 })
      return new Promise<Response>((answer, refuse) => {
        const w = { have, answer, aborted: false }
        waits.push(w)
        init?.signal?.addEventListener('abort', () => {
          w.aborted = true
          refuse(new Error('aborted'))
        })
      })
    }
    if (init?.method === 'PUT') return new Response(JSON.stringify({ revision: ++doc.revision }), { status: 200 })
    pulls++
    const have = Number(at.searchParams.get('have'))
    return new Response(JSON.stringify(have === doc.revision ? { revision: doc.revision, unchanged: true, device: doc.device } : { revision: doc.revision, state: doc.state, device: doc.device }), { status: 200 })
  }))
  const local = engine('mac', firstRunState(T0, () => `l${++n}`))
  const make = (live: boolean) => {
    const c = new SyncClient(local, 'http://api.test', { ...platform, live }, () => {})
    clients.push(c)
    return c
  }
  return {
    doc,
    waits,
    local,
    make,
    get pulls() { return pulls },
    /** Another device writes: the request held open is answered. */
    news(change?: (s: MayorlyState) => MayorlyState, writer = 'phone') {
      doc.revision++
      doc.device = writer
      if (change) doc.state = change(doc.state)
      waits[waits.length - 1].answer(new Response(JSON.stringify({ revision: doc.revision }), { status: 200 }))
    },
  }
}
const settled = () => vi.advanceTimersByTimeAsync(200)
const asks = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/sync/wait')).length

describe('hearing of other devices as they write', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => vi.useRealTimers())

  it('keeps one request open from the revision it has, and pulls the moment it is answered', async () => {
    const server = heldServer()
    server.make(true).setSession('token')
    await settled()
    expect(server.waits[server.waits.length - 1].have).toBe(5)
    const pulls = server.pulls
    server.news((s) => reduce(s, { type: 'entry/capture', text: 'from the phone' }, { now: T0, newId: () => 'e1', random: () => 0.5, device: 'phone' }).state)
    await settled()
    expect(server.pulls).toBe(pulls + 1)
    expect(server.local.state.entries.map((e) => e.title)).toContain('from the phone')
    // And waits again, from there.
    expect(server.waits[server.waits.length - 1].have).toBe(6)
    expect(server.waits.filter((w) => !w.aborted)).toHaveLength(server.waits.length)
  })

  it('says which agent wrote it, so the switch log can', async () => {
    const server = heldServer()
    const seen: Action[] = []
    const dispatch = server.local.dispatch.bind(server.local)
    server.local.dispatch = (a: Action) => {
      seen.push(a)
      dispatch(a)
    }
    server.make(true).setSession('token')
    await settled()
    server.news(undefined, 'connector:Claude')
    await settled()
    server.news(undefined, 'phone')
    await settled()
    expect(seen.filter((a) => a.type.startsWith('sync/')).map((a) => (a as { agent?: string }).agent)).toEqual([undefined, 'Claude', undefined])
  })

  it('never asks on a phone, and stops where the server has no such route', async () => {
    const server = heldServer()
    server.make(false).setSession('token')
    await settled()
    expect(asks()).toBe(0)
    const old = heldServer(() => new Response('', { status: 404 }))
    old.make(true).setSession('token')
    await vi.advanceTimersByTimeAsync(50_000)
    expect(asks()).toBe(1)
  })

  it('asks less and less often while the server cannot answer, and goes on polling', async () => {
    const server = heldServer(() => new Response('', { status: 503 }))
    server.make(true).setSession('token')
    await vi.advanceTimersByTimeAsync(180_000)
    // At once, then after 2, 10, 30, 60 and 60 seconds.
    expect(asks()).toBe(6)
    expect(server.pulls).toBeGreaterThanOrEqual(3)
  })

  it('gives up on a connection that died, and does not spin on a server that answers at once', async () => {
    const server = heldServer()
    server.make(true).setSession('token')
    await settled()
    const before = asks()
    await vi.advanceTimersByTimeAsync(63_000)
    expect(asks()).toBe(before + 1)
    let n = 0
    const hasty = heldServer(() => (n++, new Response(JSON.stringify({ revision: 0 }), { status: 200 })))
    hasty.make(true).setSession('token')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(n).toBeLessThanOrEqual(12)
  })

  it('slows down when the news never stops, as when two devices keep answering each other', async () => {
    const server = heldServer()
    server.make(true).setSession('token')
    await settled()
    const start = server.pulls
    // Answered every tenth of a second it is held, for half a minute.
    for (let i = 0; i < 300; i++) {
      const w = server.waits[server.waits.length - 1]
      if (w.have === server.doc.revision) server.news()
      await vi.advanceTimersByTimeAsync(100)
    }
    // Ten at once, then one every fifteen seconds; the poll adds none here.
    expect(server.pulls - start).toBeLessThanOrEqual(14)
    expect(server.pulls - start).toBeGreaterThanOrEqual(11)
  })

  it('asks afresh when poked, one request at a time, and lets go when signed out', async () => {
    const server = heldServer()
    const client = server.make(true)
    client.setSession('token')
    await settled()
    client.poke()
    await settled()
    expect(server.waits.filter((w) => !w.aborted)).toHaveLength(1)
    client.setSession(null)
    await settled()
    expect(server.waits.filter((w) => !w.aborted)).toHaveLength(0)
    const asked = asks()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(asks()).toBe(asked)
  })
})

describe('a desk moved here', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => vi.useRealTimers())

  /** This Mac signed in, matched with the server and running its own desk on `one`, with `two` beside it. */
  async function running(reachable = true) {
    let n = 0
    let revision = 1
    let doc = firstRunState(T0, () => `i${++n}`)
    const at = (s: MayorlyState, a: Action) => reduce(s, a, { now: Date.now(), newId: () => `i${++n}`, random: () => 0.5, device: 'mac' }).state
    for (const a of [{ type: 'desk/claim', name: 'Mac' }, { type: 'entry/capture', text: 'two' }, { type: 'entry/capture', text: 'one', start: true }] as Action[]) doc = at(doc, a)
    const sent: { at: number; task: string | null }[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method !== 'PUT') return new Response(JSON.stringify({ revision, state: doc, device: 'mac' }), { status: 200 })
      const s = JSON.parse(init.body!).state as MayorlyState
      sent.push({ at: Date.now() - T0, task: s.entries.find((e) => e.id === s.desk.block?.entryId)?.title ?? null })
      return reachable ? new Response(JSON.stringify({ revision: ++revision }), { status: 200 }) : new Response('', { status: 502 })
    }))
    const mac = engine('mac', firstRunState(T0, () => `i${++n}`))
    const c = new SyncClient(mac, 'http://api.test', platform, () => {})
    clients.push(c)
    c.setSession('token')
    // Past the look for work of its own that a sign-in ends with.
    await vi.advanceTimersByTimeAsync(3_000)
    expect(mac.state.desk.status).toBe('running')
    expect(sent).toEqual([])
    const id = (title: string) => mac.state.entries.find((e) => e.title === title)!.id
    return { mac, sent, act: mac.act, pick: (title: string): Action => ({ type: 'desk/select', entryId: id(title) }) }
  }

  it('is on the server within about a second, where any other change waits its turn', async () => {
    const { sent, act, pick } = await running()
    act({ type: 'entry/capture', text: 'three' })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(sent).toEqual([])
    act(pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    expect(sent).toHaveLength(1)
    expect(sent[0].task).toBe('two')
    // Once told, the server is told nothing more until something else changes.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sent).toHaveLength(1)
    act({ type: 'desk/pause' })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(sent).toHaveLength(2)
  })

  it('and so is a lock with the timer left going, and an unlock: what others make of the desk hangs on it', async () => {
    const { mac, sent } = await running()
    mac.dispatch({ type: 'desk/leave', at: Date.now(), on: true })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(sent).toHaveLength(1)
    mac.dispatch({ type: 'desk/back' })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(sent).toHaveLength(2)
  })

  it('and so is a task cleared in a rest, which leads to another then', async () => {
    const { mac, sent, act } = await running()
    act({ type: 'desk/skip' })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(mac.state.desk.block?.kind).toBe('rest')
    expect(sent).toHaveLength(1)
    act({ type: 'entry/complete', id: mac.state.entries.find((e) => e.title === 'one')!.id })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(sent).toHaveLength(2)
  })

  it('goes once for a burst of switches, with where they ended', async () => {
    const { sent, act, pick } = await running()
    for (const t of ['two', 'one', 'two', 'one', 'two']) {
      act(pick(t))
      await vi.advanceTimersByTimeAsync(150)
    }
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent.map((x) => x.task)).toEqual(['two'])
  })

  it('does not hurry a server that cannot be reached', async () => {
    const { mac, sent, act, pick } = await running(false)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    act(pick('two'))
    // A minute of the heartbeat changing the state every second.
    for (let i = 0; i < 60; i++) {
      await vi.advanceTimersByTimeAsync(1_000)
      mac.dispatch({ type: 'desk/tick' })
    }
    expect(sent.length).toBeGreaterThan(1)
    expect(sent.length).toBeLessThanOrEqual(24)
  })
})

/**
 * A server with the account's document, and one computer that matched it: `launch` starts its loop, as many
 * times as it is started. `put` and `get` say what becomes of the next requests: taken and answered (ok),
 * taken but the answer lost (lost), refused (down), past what it takes (big), of a session that is over (over), never
 * there (off), told to come back in 40 seconds (later) or only that it was too much (much), left on the wire until let go (hang), or left there by a system that does not listen when it is called
 * off (deaf). `takes`: what a server of today says it does, with the size of what it has.
 */
function wire({ live = false, online }: { live?: boolean; online?: () => boolean } = {}) {
  type Fate = 'ok' | 'lost' | 'down' | 'big' | 'over' | 'off' | 'hang' | 'deaf' | 'later' | 'much'
  let n = 0
  const at = (s: MayorlyState, a: Action, device = 'mac', now = Date.now()) => reduce(s, a, { now, newId: () => `w${++n}`, random: () => 0.5, device }).state
  let doc = firstRunState(T0, () => `w${++n}`)
  for (const a of [{ type: 'desk/claim', name: 'Mac' }, { type: 'entry/capture', text: 'two' }, { type: 'entry/capture', text: 'one', start: true }] as Action[]) doc = at(doc, a)
  const server = { revision: 1, state: doc, writer: 'mac-sync', put: 'ok' as Fate, get: 'ok' as Fate, wait: null as (() => Response) | null, takes: undefined as Takes | undefined }
  const puts: { at: number; base: number; state: MayorlyState }[] = []
  const urls: string[] = []
  const hung: { go: () => void; dead: boolean }[] = []
  const json = (body: object, status = 200) => new Response(JSON.stringify(server.takes ? { ...body, takes: server.takes, bytes: JSON.stringify(server.state).length } : body), { status })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string; signal?: AbortSignal }) => {
    const to = new URL(url)
    urls.push(`${init?.method ?? 'GET'} ${to.pathname}${to.search}`)
    const never = () => new Promise<Response>((_, refuse) => init?.signal?.addEventListener('abort', () => refuse(new Error('aborted'))))
    if (to.pathname === '/sync/wait') return server.wait ? server.wait() : never()
    const work = (): Response => {
      if (init?.method !== 'PUT') {
        const have = Number(to.searchParams.get('have'))
        return json(have === server.revision ? { revision: server.revision, unchanged: true } : { revision: server.revision, state: server.state, device: server.writer })
      }
      const sent = JSON.parse(init.body!) as { baseRevision: number; state: MayorlyState; device: string }
      puts.push({ at: Date.now(), base: sent.baseRevision, state: sent.state })
      if (sent.baseRevision !== server.revision) return json({ revision: server.revision, state: server.state, device: server.writer }, 409)
      Object.assign(server, { revision: server.revision + 1, state: sent.state, writer: sent.device })
      return json({ revision: server.revision })
    }
    const fate = init?.method === 'PUT' ? server.put : server.get
    if (fate === 'down') return new Response('', { status: 502 })
    if (fate === 'big') return new Response('', { status: 413 })
    if (fate === 'later') return new Response('{}', { status: 429, headers: { 'Retry-After': '40' } })
    if (fate === 'much') return new Response('{}', { status: 429 })
    if (fate === 'over') return new Response('', { status: 401 })
    if (fate === 'off') throw new Error('no network')
    if (fate === 'deaf') return new Promise<Response>(() => {})
    if (fate === 'lost') {
      work()
      throw new Error('the network went')
    }
    if (fate === 'ok') return work()
    return new Promise<Response>((answer, refuse) => {
      const h = { go: () => answer(work()), dead: false }
      hung.push(h)
      init?.signal?.addEventListener('abort', () => {
        h.dead = true
        refuse(new Error('aborted'))
      })
    })
  }))
  let mark: unknown = null
  const backups: string[] = []
  const said: SyncStatus[] = []
  const mac = engine('mac', firstRunState(T0, () => `w${++n}`))
  mac.snapshot = (why: string) => void backups.push(why)
  const seen: Action[] = []
  const dispatch = mac.dispatch.bind(mac)
  mac.dispatch = (a: Action) => (seen.push(a), dispatch(a))
  /** The app reads its save, and its mark, off the disk. */
  const open = () => {
    const raw = JSON.parse(JSON.stringify(mac.state)) as MayorlyState
    const state = (mac.state = migrate(JSON.parse(JSON.stringify(raw)))!)
    const c = new SyncClient(mac, 'http://api.test', { hash: (t) => t, loadMark: () => mark, loadSave: () => ({ raw, state }), saveMark: (m) => void (mark = JSON.parse(JSON.stringify(m))), newDevice: () => 'mac-sync', live, online }, (x) => void said.push(x))
    clients.push(c)
    return c
  }
  const launch = async () => {
    const c = open()
    c.setSession('token')
    await vi.advanceTimersByTimeAsync(live ? 100 : 3_000)
    return c
  }
  /** The app is gone, its mark left on the disk: a signed-out loop would have forgotten that. */
  const quit = () => {
    for (const c of clients.splice(0)) {
      const inside = c as unknown as { token: null; clearTimers(): void }
      inside.token = null
      inside.clearTimers()
    }
  }
  const id = (title: string) => mac.state.entries.find((e) => e.title === title)!.id
  const names = (s: MayorlyState) => s.entries.map((e) => e.title).sort()
  return {
    server, puts, urls, hung, backups, said, seen, mac, open, launch, quit, at, names,
    mark: () => mark as SyncMark,
    /** The mark as an app from before there was a base left it, for the state as it is. */
    olderMark(s = mac.state) {
      const { revision, syncedAt, device } = mark as SyncMark
      mark = { revision, syncedAt, device, hash: syncContent(s, 'mac', true) }
    },
    act: mac.act,
    pick: (title: string): Action => ({ type: 'desk/select', entryId: id(title) }),
    id,
    /** Somebody else writes. */
    write(a: Action | Action[], device = 'phone', writer = 'phone-sync') {
      for (const x of [a].flat()) server.state = at(server.state, x, device)
      Object.assign(server, { revision: server.revision + 1, writer })
    },
    onDesk: (s: MayorlyState) => s.entries.find((e) => e.id === s.desk.block?.entryId)?.title ?? null,
  }
}

describe('work done here while the line is slow, down or gone', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('keeps a line captured while a push is on the wire, whoever writes next', async () => {
    const w = wire()
    await w.launch()
    w.server.put = 'hang'
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    expect(w.hung).toHaveLength(1)
    w.act({ type: 'entry/capture', text: 'call the bank' })
    w.server.put = 'ok'
    w.hung[0].go()
    await vi.advanceTimersByTimeAsync(100)
    expect(w.names(w.server.state)).toEqual(['one', 'two'])
    // Another device writes before the line has gone out: the copy there lacks it because it was never told, not because it was deleted.
    w.write({ type: 'entry/capture', text: 'from the phone' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(w.names(w.mac.state)).toEqual(['call the bank', 'from the phone', 'one', 'two'])
    expect(w.names(w.server.state)).toEqual(['call the bank', 'from the phone', 'one', 'two'])
  })

  it('tells the server at once of a switch and straight back again, made while the first was on the wire', async () => {
    const w = wire()
    await w.launch()
    w.server.put = 'hang'
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    w.act(w.pick('one'))
    w.server.put = 'ok'
    w.hung[0].go()
    await vi.advanceTimersByTimeAsync(2_500)
    expect(w.onDesk(w.server.state)).toBe('one')
  })

  it('sends a push that failed as soon as the server answers again, by whatever way it hears', async () => {
    const w = wire()
    await w.launch()
    w.server.put = w.server.get = 'down'
    w.act({ type: 'entry/capture', text: 'call the bank' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(w.puts).toHaveLength(0)
    w.server.put = w.server.get = 'ok'
    // A poll finds nothing new there, which is no reason to forget what is owed.
    await vi.advanceTimersByTimeAsync(41_000)
    expect(w.names(w.server.state)).toContain('call the bank')
  })

  it.each(['the next push', 'the next look'])('knows a push the server took although its answer was lost, and what was done here since wins over it: %s', async (how) => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'lost'
    w.act({ type: 'entry/update', id: w.id('one'), patch: { title: 'one, first' } })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(w.names(w.server.state)).toEqual(['one, first', 'two'])
    w.server.put = 'ok'
    w.act({ type: 'entry/update', id: w.id('one, first'), patch: { title: 'one, second' } })
    w.seen.length = 0
    if (how === 'the next look') c.poke()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(w.names(w.mac.state)).toEqual(['one, second', 'two'])
    expect(w.names(w.server.state)).toEqual(['one, second', 'two'])
    expect(w.seen.filter((a) => a.type.startsWith('sync/'))).toEqual([])
  })

  it('tells which of two unanswered pushes the server took, and sends what only the other had', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'lost'
    w.act({ type: 'entry/capture', text: 'arrived' })
    await vi.advanceTimersByTimeAsync(21_000)
    w.server.put = 'down'
    w.act({ type: 'entry/capture', text: 'never arrived' })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(w.names(w.server.state)).toEqual(['arrived', 'one', 'two'])
    w.server.put = 'ok'
    c.poke()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(w.names(w.server.state)).toEqual(['arrived', 'never arrived', 'one', 'two'])
  })

  it('does not take another device\'s write for its own lost one', async () => {
    const w = wire()
    await w.launch()
    // Nothing of the push arrived, and an agent wrote meanwhile under a revision with the same number.
    w.server.put = 'down'
    w.act({ type: 'entry/capture', text: 'call the bank' })
    await vi.advanceTimersByTimeAsync(20_000)
    w.server.put = 'ok'
    w.write({ type: 'entry/capture', text: 'asked of Claude' }, 'mayorly-connector', 'connector:Claude')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(w.names(w.mac.state)).toEqual(['asked of Claude', 'call the bank', 'one', 'two'])
    expect(w.names(w.server.state)).toEqual(['asked of Claude', 'call the bank', 'one', 'two'])
  })

  it('knows its own push in what another device wrote on top of it, so what was done here since still wins', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'lost'
    w.act({ type: 'entry/update', id: w.id('one'), patch: { title: 'one, first' } })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(w.names(w.server.state)).toEqual(['one, first', 'two'])
    w.server.put = 'ok'
    // The phone had that document, and wrote; here the title was corrected before either was heard of.
    w.write({ type: 'entry/capture', text: 'from the phone' })
    w.act({ type: 'entry/update', id: w.id('one, first'), patch: { title: 'one, second' } })
    c.poke()
    await vi.advanceTimersByTimeAsync(61_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['from the phone', 'one, second', 'two'])
    // And a line deleted here after that push is not brought back by it.
    w.server.put = 'lost'
    w.act({ type: 'entry/capture', text: 'a slip' })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(w.names(w.server.state)).toContain('a slip')
    w.server.put = 'ok'
    w.write({ type: 'entry/capture', text: 'from the phone too' })
    w.act({ type: 'entry/delete', id: w.id('a slip') })
    c.poke()
    await vi.advanceTimersByTimeAsync(61_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['from the phone', 'from the phone too', 'one, second', 'two'])
  })

  it('asks what became of a push with no answer before it sends another, and that one goes even with nothing new to say', async () => {
    const w = wire()
    const c = await w.launch()
    // Two lines written apart: what is here now is a merge, which has to go.
    w.mac.dispatch({ type: 'entry/capture', text: 'mine' })
    w.write({ type: 'entry/capture', text: 'theirs' })
    w.server.put = 'hang'
    c.poke()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(w.hung.length).toBeGreaterThan(0)
    // The network goes with the merge on the wire, and comes back.
    w.server.put = 'ok'
    vi.setSystemTime(Date.now() + 20_000)
    const from = w.urls.length
    c.poke()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(w.urls.slice(from).find((u) => u.includes('/sync/state'))).toMatch(/^GET/)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['mine', 'one', 'theirs', 'two'])
  })

  it('sends again further and further apart to a server that reads but cannot write, and says so meanwhile', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'down'
    const from = w.urls.length
    const t = Date.now()
    const tries: number[] = []
    let seen = from
    w.act({ type: 'entry/capture', text: 'call the bank' })
    for (let i = 0; i < 30 * 60; i++) {
      await vi.advanceTimersByTimeAsync(1_000)
      // The heartbeat changes the state every second, and a person now and then.
      w.mac.dispatch({ type: 'desk/tick' })
      if (i % 90 === 0) w.act({ type: 'entry/capture', text: `line ${i}` })
      for (; seen < w.urls.length; seen++) if (w.urls[seen].startsWith('PUT')) tries.push(Math.round((Date.now() - t) / 1000))
    }
    // The first, then after half a minute, two minutes, and ten and ten.
    expect(tries.length).toBeGreaterThanOrEqual(4)
    expect(tries.length).toBeLessThanOrEqual(6)
    expect(c.current()).toMatchObject({ phase: 'error', message: expect.stringContaining('could not save the last changes (502)') })
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(w.names(w.server.state)).toContain('call the bank')
    expect(c.current().phase).toBe('idle')
  })

  it('goes again when a server that has too much to do said to, with all that was done meanwhile and nothing said of it', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'later'
    const from = w.urls.length
    const puts = () => w.urls.slice(from).filter((u) => u.startsWith('PUT')).length
    w.act({ type: 'entry/capture', text: 'water the ferns' })
    await vi.advanceTimersByTimeAsync(25_000)
    expect(puts()).toBe(1)
    w.act({ type: 'entry/capture', text: 'dishes' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(puts()).toBe(1)
    expect(w.said.some((x) => x.phase === 'error')).toBe(false)
    expect(c.current()).not.toHaveProperty('refusedSince')
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(31_000)
    expect(puts()).toBe(2)
    expect(w.names(w.server.state)).toEqual(expect.arrayContaining(['dishes', 'water the ferns']))
    // Quit while it waits: what is here goes with the next launch.
    w.server.put = 'later'
    w.act({ type: 'entry/capture', text: 'dentist' })
    await vi.advanceTimersByTimeAsync(25_000)
    await c.flush(1_000)
    w.quit()
    w.server.put = 'ok'
    await w.launch()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(w.names(w.server.state)).toContain('dentist')
  })

  it('and loses nothing where it is only told that it was too much, as every app from before takes it', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'much'
    w.act({ type: 'entry/capture', text: 'water the ferns' })
    await vi.advanceTimersByTimeAsync(40_000)
    expect(c.current().phase).toBe('error')
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(w.names(w.server.state)).toContain('water the ferns')
    expect(c.current()).toMatchObject({ phase: 'idle' })
  })

  it('gives a pull a minute and a push three, then tries again', async () => {
    const w = wire()
    await w.launch()
    w.server.get = 'hang'
    await vi.advanceTimersByTimeAsync(58_000)
    expect(w.hung.map((h) => h.dead)).toEqual([false])
    await vi.advanceTimersByTimeAsync(61_000)
    expect(w.hung[0].dead).toBe(true)
    w.server.get = 'ok'
    w.server.put = 'hang'
    w.act({ type: 'entry/capture', text: 'call the bank' })
    await vi.advanceTimersByTimeAsync(100_000)
    const push = w.hung[w.hung.length - 1]
    expect(push.dead).toBe(false)
    await vi.advanceTimersByTimeAsync(180_000)
    expect(push.dead).toBe(true)
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(300_000)
    expect(w.names(w.server.state)).toContain('call the bank')
  })

  it('drops a request that was on the wire when the computer went to sleep, once it is poked', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.get = 'hang'
    await vi.advanceTimersByTimeAsync(58_000)
    expect(w.hung).toHaveLength(1)
    vi.setSystemTime(Date.now() + 8 * 3_600_000)
    w.server.get = 'ok'
    w.write({ type: 'entry/capture', text: 'overnight' })
    c.poke()
    await vi.advanceTimersByTimeAsync(300)
    expect(w.hung[0].dead).toBe(true)
    expect(w.names(w.mac.state)).toContain('overnight')
  })

  it('waits between one piece of news it cannot pull and the next', async () => {
    const w = wire({ live: true })
    const c = await w.launch()
    w.write({ type: 'entry/capture', text: 'news' })
    w.server.wait = () => new Response(JSON.stringify({ revision: w.server.revision }), { status: 200 })
    w.server.get = 'down'
    const from = w.urls.length
    c.poke()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(w.urls.slice(from).filter((u) => u.includes('/sync/wait')).length).toBeLessThanOrEqual(4)
    w.server.get = 'ok'
    w.server.wait = null
    await vi.advanceTimersByTimeAsync(31_000)
    expect(w.names(w.mac.state)).toContain('news')
  })

  it('looks for the server with a small question while it is away, and not at every switch', async () => {
    const w = wire()
    await w.launch()
    w.server.get = w.server.put = 'off'
    const from = w.urls.length
    for (let i = 0; i < 20; i++) {
      w.act(w.pick(i % 2 ? 'one' : 'two'))
      await vi.advanceTimersByTimeAsync(1_000)
    }
    const asked = w.urls.slice(from)
    // Once it was sent all of it. After that it is asked whether it is there.
    expect(asked.filter((u) => u.startsWith('PUT'))).toHaveLength(1)
    expect(asked.length).toBeLessThanOrEqual(10)
    w.server.get = w.server.put = 'ok'
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(3_000)
    expect(w.onDesk(w.server.state)).toBe('two')
  })

  it('gives up on a request the system would wait on for ever', async () => {
    const w = wire()
    await w.launch()
    w.server.get = 'deaf'
    await vi.advanceTimersByTimeAsync(58_000)
    w.server.get = 'ok'
    w.write({ type: 'entry/capture', text: 'news' })
    await vi.advanceTimersByTimeAsync(130_000)
    expect(w.names(w.mac.state)).toContain('news')
  })

  it('knows a push that arrives long after it was given up on, later than what was typed since', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'hang'
    w.act({ type: 'entry/update', id: w.id('one'), patch: { title: 'one, first' } })
    await vi.advanceTimersByTimeAsync(21_000)
    expect(w.hung).toHaveLength(1)
    // The lid was closed on it. Nothing of it is there when the computer wakes, so the next goes out, and then it arrives.
    vi.setSystemTime(Date.now() + 60_000)
    w.act({ type: 'entry/update', id: w.id('one, first'), patch: { title: 'one, second' } })
    c.poke()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(w.hung).toHaveLength(2)
    w.server.put = 'ok'
    w.hung[0].go()
    expect(w.names(w.server.state)).toEqual(['one, first', 'two'])
    w.hung[1].go()
    await vi.advanceTimersByTimeAsync(30_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['one, second', 'two'])
  })

  it('merges with the last document it has all of, also while that merge is still to send', async () => {
    const w = wire()
    const c = await w.launch()
    const one = w.server.state.entries.find((e) => e.title === 'one')!.id
    w.server.put = 'off'
    w.mac.dispatch({ type: 'entry/capture', text: 'mine' })
    w.write({ type: 'entry/update', id: one, patch: { title: 'one, by the phone' } })
    c.poke()
    await vi.advanceTimersByTimeAsync(500)
    expect(w.names(w.mac.state)).toEqual(['mine', 'one, by the phone', 'two'])
    // Thought better of there, before this computer's merge arrived.
    w.write({ type: 'entry/update', id: one, patch: { title: 'one' } })
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(61_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['mine', 'one', 'two'])
  })

  it('wants nothing of an answer that comes after signing out', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.get = 'hang'
    w.write({ type: 'entry/capture', text: 'the old account' })
    await vi.advanceTimersByTimeAsync(58_000)
    expect(w.hung).toHaveLength(1)
    w.hung[0].go()
    c.setSession(null)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(w.names(w.mac.state)).not.toContain('the old account')
    expect(w.mark()).toMatchObject({ revision: 0, hash: null })
  })

  it('nor of one that was being read as it signed out', async () => {
    const w = wire()
    const c = await w.launch()
    w.write({ type: 'entry/capture', text: 'the old account' })
    vi.mocked(fetch).mockImplementationOnce(async () => ({
      ok: true, status: 200,
      json: async () => (c.setSession(null), { revision: w.server.revision, state: w.server.state, device: 'phone-sync' }),
    }) as unknown as Response)
    c.poke()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(w.names(w.mac.state)).not.toContain('the old account')
    expect(w.mark()).toMatchObject({ revision: 0, hash: null })
  })

  it('asks at once after another sign-in, though a request of the last one was on the wire', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.get = 'hang'
    await vi.advanceTimersByTimeAsync(58_000)
    expect(w.hung).toHaveLength(1)
    c.setSession(null)
    w.server.get = 'ok'
    w.write({ type: 'entry/capture', text: 'news' })
    c.setSession('another')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(w.names(w.mac.state)).toContain('news')
  })

  it('and brings nothing of the last account along: not what it had in common with it, nor what its server refused', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'big'
    w.act({ type: 'entry/capture', text: 'mine' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(c.current().message).toContain('grown past')
    c.setSession(null)
    // Another account, with nothing of the first one's in it.
    const theirs = w.at({ ...w.server.state, entries: [], segments: [], sittings: [], desk: firstRunState(T0, () => 'x').desk, words: undefined }, { type: 'entry/capture', text: 'the other account' }, 'pc')
    Object.assign(w.server, { state: theirs, revision: 40, writer: 'pc-sync', put: 'ok' })
    c.setSession('another')
    await vi.advanceTimersByTimeAsync(3_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['mine', 'one', 'the other account', 'two'])
  })
})

describe('what a launch knows of the last match', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const entry = (s: MayorlyState, id: string) => s.entries.find((e) => e.id === id)
  const kinds = (w: ReturnType<typeof wire>) => w.seen.map((a) => a.type).filter((t) => t.startsWith('sync/'))

  it('what is typed before the first answer stays, beside what was written elsewhere meanwhile', async () => {
    const w = wire()
    await w.launch()
    const [one, two] = [w.id('one'), w.id('two')]
    w.quit()
    // Overnight: a line, a note on one task, the other's estimate.
    w.write([{ type: 'entry/capture', text: 'from the phone' }, { type: 'entry/note', id: one, text: 'their note' }, { type: 'entry/update', id: two, patch: { estimateMin: 40 } }])
    w.server.get = 'hang'
    await w.launch()
    w.act({ type: 'entry/update', id: one, patch: { title: 'one, renamed here' } })
    w.act({ type: 'entry/subtask-add', id: two, text: 'milk' })
    w.server.get = 'ok'
    w.hung.at(-1)!.go()
    await vi.advanceTimersByTimeAsync(30_000)
    for (const s of [w.mac.state, w.server.state]) {
      expect(w.names(s)).toEqual(['from the phone', 'one, renamed here', 'two'])
      expect(entry(s, one)).toMatchObject({ title: 'one, renamed here', notes: 'their note' })
      expect(entry(s, two)).toMatchObject({ estimateMin: 40, subtasks: [{ text: 'milk' }] })
    }
  })

  it('and so does what was typed with no network and a quit after it, while what was deleted elsewhere stays deleted', async () => {
    const w = wire()
    await w.launch()
    w.act({ type: 'entry/capture', text: 'three' })
    w.act({ type: 'ledger/create', name: 'Garden', criterion: 'plants' } as Action)
    await vi.advanceTimersByTimeAsync(30_000)
    const [one, two, three] = [w.id('one'), w.id('two'), w.id('three')]
    const garden = w.server.state.ledgers.find((l) => l.name === 'Garden')!.id
    w.server.get = w.server.put = 'off'
    w.act({ type: 'entry/update', id: one, patch: { title: 'one, on the train' } })
    await vi.advanceTimersByTimeAsync(60_000)
    w.quit()
    w.write([{ type: 'entry/note', id: one, text: 'their note' }, { type: 'entry/delete', id: two }, { type: 'entry/complete', id: three }, { type: 'ledger/delete', id: garden }])
    w.server.get = w.server.put = 'ok'
    await w.launch()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kinds(w).at(-1)).toBe('sync/merge')
    for (const s of [w.mac.state, w.server.state]) {
      expect(entry(s, one)).toMatchObject({ title: 'one, on the train', notes: 'their note' })
      expect([entry(s, two), s.trash.map((e) => e.title), s.ledgers.some((l) => l.id === garden)]).toEqual([undefined, ['two'], false])
      expect(entry(s, three)!.doneAt).not.toBeNull()
    }
  })

  it('a setting this device keeps to itself goes out as the account has it, and stays through a launch', async () => {
    const w = wire()
    await w.launch()
    const rests = w.mac.state.settings.autoStartRest
    w.mac.dispatch({ type: 'settings/scope', key: 'autoStartRest', scope: 'device' })
    w.mac.dispatch({ type: 'settings/update', patch: { autoStartRest: !rests } })
    const own = () => ({ rests: w.mac.state.settings.autoStartRest, focus: w.mac.state.settings.focusMin })
    await vi.advanceTimersByTimeAsync(60_000)
    // The desk it runs goes by it, and says so to whoever works out what it did; the account's setting is as it was.
    expect(w.server.state.desk.device).toMatchObject({ id: 'mac', own: { autoStartRest: !rests } })
    expect([w.server.state.settings.autoStartRest, 'here' in w.server.state]).toEqual([rests, false])
    w.act({ type: 'entry/capture', text: 'three' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect([w.names(w.server.state), w.server.state.settings.autoStartRest, 'here' in w.server.state]).toEqual([['one', 'three', 'two'], rests, false])
    // A launch later, with a line typed offline and the account's settings changed meanwhile: merged, each in its place.
    w.quit()
    w.write({ type: 'settings/update', patch: { autoStartRest: !rests, focusMin: 40 } })
    w.write({ type: 'settings/update', patch: { autoStartRest: rests } })
    w.server.get = 'hang'
    await w.launch()
    w.act({ type: 'entry/capture', text: 'four' })
    w.server.get = 'ok'
    w.hung.at(-1)!.go()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kinds(w).at(-1)).toBe('sync/merge')
    expect([own(), w.server.state.settings.autoStartRest, w.names(w.server.state)]).toEqual([{ rests: !rests, focus: 40 }, rests, ['four', 'one', 'three', 'two']])
    // Turned back, it is the account's, for the desk too.
    w.mac.dispatch({ type: 'settings/scope', key: 'autoStartRest', scope: 'universal' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect([own().rests, w.server.state.desk.device]).toEqual([rests, expect.not.objectContaining({ own: expect.anything() })])
  })

  it('and one made the same on every device goes to them all, and to what is typed on another', async () => {
    const w = wire()
    await w.launch()
    const sound = w.mac.state.settings.sound
    w.mac.dispatch({ type: 'settings/scope', key: 'sound', scope: 'universal' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(w.server.state.common).toEqual({ sound })
    w.write({ type: 'settings/update', patch: { sound: !sound } })
    await vi.advanceTimersByTimeAsync(70_000)
    expect([w.mac.state.settings.sound, w.server.state.common]).toEqual([!sound, { sound: !sound }])
  })

  it('sends what was changed before there was a session, though the server has nothing new', async () => {
    const w = wire()
    await w.launch()
    w.quit()
    const c = w.open()
    // The app is up and used while the sign-in is still being read.
    w.act({ type: 'entry/note', id: w.id('one'), text: 'typed at once' })
    c.setSession('token')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(entry(w.server.state, w.id('one'))!.notes).toBe('typed at once')
    expect(kinds(w)).toEqual(['sync/replace'])
  })

  it('of a mark an older app left, takes the save for in step when it was, by that app\'s own rule', async () => {
    const w = wire()
    await w.launch()
    w.act({ type: 'superset/save', superset: { name: 'Mornings', slots: [{ target: { kind: 'entry', entryId: w.id('one') }, focusMin: 20 }], restMin: 5, rounds: 1, onClear: 'next-slot' } } as unknown as Action)
    w.act({ type: 'entry/delete', id: w.id('two') })
    await vi.advanceTimersByTimeAsync(30_000)
    expect([w.server.state.supersets.length, w.server.state.trash.length]).toEqual([1, 1])
    // The desk is the phone's, so what this computer made of it by holding it is left out: by another rule than now.
    w.write([{ type: 'desk/claim', name: 'iPhone' }, { type: 'desk/pause' }])
    await vi.advanceTimersByTimeAsync(61_000)
    w.quit()
    w.olderMark()
    // Elsewhere both are taken away. With nothing to go by, this computer would bring them back.
    w.write([{ type: 'superset/delete', id: w.server.state.supersets[0].id }, { type: 'trash/empty' }])
    w.seen.length = 0
    await w.launch()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kinds(w)[0]).toBe('sync/replace')
    for (const s of [w.mac.state, w.server.state]) expect([s.supersets.length, s.trash.length]).toEqual([0, 0])
    expect(w.mark().base).toMatchObject({ supersets: [], trash: [] })
  })

  it('and writes it down in today\'s words at the first answer, though that brings nothing', async () => {
    const w = wire()
    await w.launch()
    w.quit()
    w.olderMark()
    expect(w.mark().base).toBeUndefined()
    await w.launch()
    expect(w.mark().base!.entries.map((e) => e.title).sort()).toEqual(['one', 'two'])
    expect(w.mark().hash).toBe(syncContent(w.mac.state, 'mac'))
    const puts = w.puts.length
    await vi.advanceTimersByTimeAsync(120_000)
    expect(w.puts.length).toBe(puts)
  })

  it('an older mark with work behind it has nothing in common to go by: both sides are kept', async () => {
    const w = wire()
    await w.launch()
    w.olderMark()
    const mark = JSON.stringify(w.mark())
    w.server.put = w.server.get = 'off'
    w.act({ type: 'entry/capture', text: 'typed offline' })
    w.quit()
    w.write({ type: 'entry/capture', text: 'from the phone' })
    w.server.put = w.server.get = 'ok'
    expect(JSON.stringify(w.mark())).toBe(mark)
    await w.launch()
    await vi.advanceTimersByTimeAsync(30_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['from the phone', 'one', 'two', 'typed offline'])
  })

  it('a mark that cannot be read, or whose save cannot, is one that has nothing in common', async () => {
    const w = wire()
    await w.launch()
    w.act({ type: 'entry/capture', text: 'typed here' })
    w.quit()
    w.mark().base = { entries: 'nonsense' } as never
    w.write({ type: 'entry/capture', text: 'from the phone' })
    await w.launch()
    await vi.advanceTimersByTimeAsync(30_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['from the phone', 'one', 'two', 'typed here'])
  })

  it('and brings nothing of it to another account', async () => {
    const w = wire()
    const c = await w.launch()
    expect(w.mark().base).not.toBeNull()
    c.setSession(null)
    expect(w.mark()).toMatchObject({ revision: 0, hash: null, base: null })
  })

  it('sends on the coins that time comes to only here', async () => {
    const w = wire()
    await w.launch()
    const one = w.id('one')
    // Another device's document has the hours of a cleared task, and nobody paid for them.
    const from = Date.now()
    const { desk } = w.server.state
    w.server.state = {
      ...w.server.state,
      desk: { ...desk, status: 'paused', runStartedAt: null },
      segments: w.server.state.segments.map((x) => ({ ...x, end: x.start + 50 * 60_000 })),
      entries: w.server.state.entries.map((e) => (e.id === one ? { ...e, doneAt: from + 50 * 60_000 } : e)),
      words: [...(w.server.state.words ?? []), { at: from + 50 * 60_000, by: 'phone' }],
    }
    vi.setSystemTime(from + 60 * 60_000)
    Object.assign(w.server, { revision: w.server.revision + 1, writer: 'phone-sync' })
    await vi.advanceTimersByTimeAsync(61_000)
    for (const s of [w.mac.state, w.server.state]) expect(s.tokens.filter((t) => t.reason === 'harvest' && t.entryId === one).map((t) => [t.amount, t.tomatoes])).toEqual([[2, 2]])
    const puts = w.puts.length
    await vi.advanceTimersByTimeAsync(300_000)
    expect(w.puts.length).toBe(puts)
  })
})

describe('what a computer keeps and tells', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => vi.useRealTimers())

  it('is quick with the first switch after a launch too, and sends what a quit cut short', async () => {
    const w = wire()
    await w.launch()
    // Quit and opened again, the server as it was left.
    const from = w.puts.length
    w.quit()
    await w.launch()
    const t = Date.now()
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_200)
    expect(w.puts.slice(from).map((p) => p.at - t <= 1_100)).toEqual([true])
    // Changed with the network off, and quit before it came back: found by the first look of the next launch.
    w.quit()
    w.mac.dispatch({ type: 'entry/capture', text: 'on the plane' })
    await w.launch()
    expect(w.names(w.server.state)).toContain('on the plane')
  })

  it('backs up what was here once for a burst of documents, and always before a merge', async () => {
    const w = wire({ live: false })
    const c = await w.launch()
    w.backups.length = 0
    vi.setSystemTime(Date.now() + 10 * 60_000)
    for (let i = 0; i < 10; i++) {
      w.write({ type: 'entry/capture', text: `filed ${i}` }, 'mayorly-connector', 'connector:Claude')
      c.poke()
      await vi.advanceTimersByTimeAsync(300)
    }
    expect(w.names(w.mac.state)).toContain('filed 9')
    expect(w.backups).toEqual(['before-sync'])
    w.mac.dispatch({ type: 'entry/capture', text: 'mine' })
    w.write({ type: 'entry/capture', text: 'theirs' })
    c.poke()
    await vi.advanceTimersByTimeAsync(300)
    expect(w.names(w.mac.state)).toEqual(expect.arrayContaining(['mine', 'theirs']))
    expect(w.backups).toHaveLength(2)
  })

  it('asks a server without the route again after ten minutes, since the next deploy may bring it', async () => {
    const w = wire({ live: true })
    w.server.wait = () => new Response('', { status: 404 })
    await w.launch()
    const waits = () => w.urls.filter((u) => u.includes('/sync/wait')).length
    expect(waits()).toBe(1)
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(waits()).toBe(1)
    w.server.wait = null
    await vi.advanceTimersByTimeAsync(61_000)
    expect(waits()).toBe(2)
  })

  it('names the desk it runs in the request it holds open, so the server knows this computer is up', async () => {
    const w = wire({ live: true })
    await w.launch()
    expect(w.urls.find((u) => u.includes('/sync/wait'))).toContain('device=mac-sync&desk=mac')
  })

  it('sends a desk it only watches as it runs over there, never as stopped', async () => {
    const w = wire()
    const c = await w.launch()
    w.write([{ type: 'desk/claim', name: 'iPhone' }, { type: 'desk/select', entryId: w.server.state.entries.find((e) => e.title === 'two')!.id }], 'phone-1')
    c.poke()
    await vi.advanceTimersByTimeAsync(300)
    expect(w.mac.state.desk).toMatchObject({ status: 'paused', device: { id: 'phone-1' } })
    expect(w.mac.state.desk.heldAt).not.toBeNull()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(w.puts).toEqual([])
    w.mac.dispatch({ type: 'entry/capture', text: 'filed here' })
    await vi.advanceTimersByTimeAsync(25_000)
    const sent = w.puts[w.puts.length - 1].state
    expect(w.names(sent)).toContain('filed here')
    expect(sent.desk).toMatchObject({ status: 'running', heldAt: null, device: { id: 'phone-1' } })
    expect(sent.segments.filter((x) => x.end === null)).toHaveLength(1)
  })

  it('sends its desk back when the server was told something older of it', async () => {
    const w = wire()
    const c = await w.launch()
    // An agent's pause, made on the desk as it was before the switch here a moment ago.
    const old = w.server.state
    await vi.advanceTimersByTimeAsync(5_000)
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    w.server.state = w.at({ ...old, entries: w.server.state.entries }, { type: 'desk/pause' })
    Object.assign(w.server, { revision: w.server.revision + 1, writer: 'connector:Claude' })
    c.poke()
    await vi.advanceTimersByTimeAsync(500)
    expect(w.onDesk(w.mac.state)).toBe('two')
    expect(w.mac.state.desk.status).toBe('running')
    expect(w.onDesk(w.server.state)).toBe('two')
    expect(w.server.state.desk.status).toBe('running')
    // Said once, not argued about.
    const said = w.puts.length
    await vi.advanceTimersByTimeAsync(120_000)
    expect(w.puts.length).toBe(said)
  })

  it.each(['off', 'lost'] as const)('and says it again only if it never arrived, though there is nothing else to say: %s', async (fate) => {
    const w = wire()
    const c = await w.launch()
    const old = w.server.state
    await vi.advanceTimersByTimeAsync(5_000)
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    const said = w.puts.length
    w.server.state = w.at({ ...old, entries: w.server.state.entries }, { type: 'desk/pause' })
    Object.assign(w.server, { revision: w.server.revision + 1, writer: 'connector:Claude' })
    w.server.put = fate
    c.poke()
    await vi.advanceTimersByTimeAsync(500)
    expect(w.onDesk(w.server.state)).toBe(fate === 'off' ? 'one' : 'two')
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(120_000)
    expect(w.onDesk(w.server.state)).toBe('two')
    expect(w.puts.length).toBe(said + 1)
  })

  it('is as quick to say that the desk is this computer\'s now, when somebody only used it', async () => {
    const w = wire()
    const c = await w.launch()
    // Paused on the phone. An agent asked to go on would do so there.
    w.write([{ type: 'desk/claim', name: 'iPhone' }, { type: 'desk/pause' }], 'phone-1')
    c.poke()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(w.mac.state.desk).toMatchObject({ status: 'paused', heldAt: null, device: { id: 'phone-1' } })
    w.act({ type: 'entry/capture', text: 'typed here' })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(w.server.state.desk).toMatchObject({ status: 'paused', device: { id: 'mac' } })
  })

  it('does not argue with a hold an app from before sent on', async () => {
    const w = wire()
    const c = await w.launch()
    w.write([{ type: 'desk/claim', name: 'iPhone' }, { type: 'desk/select', entryId: w.server.state.entries.find((e) => e.title === 'two')!.id }], 'phone-1')
    const now = Date.now() + 1_000
    // As a PC on that older app has it: stopped a second in, which is when it heard.
    w.server.state = { ...w.server.state, desk: { ...w.server.state.desk, status: 'paused', runStartedAt: null, bankMs: 1_000, heldAt: now }, segments: w.server.state.segments.map((x) => (x.end === null ? { ...x, end: now } : x)) }
    await vi.advanceTimersByTimeAsync(20_000)
    c.poke()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(w.mac.state.desk).toMatchObject({ status: 'paused', device: { id: 'phone-1' } })
    expect(w.puts).toEqual([])
  })

  it('carries on the sign of every device\'s last push, so each can tell its own', async () => {
    const w = wire()
    const c = await w.launch()
    w.write({ type: 'entry/capture', text: 'from the phone' })
    w.server.state = { ...w.server.state, pushes: { 'phone-sync': 'its last' } }
    c.poke()
    await vi.advanceTimersByTimeAsync(500)
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    expect(w.server.state.pushes).toEqual({ 'phone-sync': 'its last', 'mac-sync': expect.any(String) })
  })

  it('sends time the server has less of, told by when a run began, whatever id an older app gave it there', async () => {
    const w = wire()
    const c = await w.launch()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    // The same document but for the ids of its runs: nothing the server lacks, so nothing is said.
    const same = structuredClone(w.server.state)
    for (const x of same.segments) x.id = `old-${x.id}`
    Object.assign(w.server, { state: same, revision: w.server.revision + 1, writer: 'phone-sync' })
    let said = w.puts.length
    c.poke()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(w.puts.length).toBe(said)
    // One that ended the first run five minutes in, for want of word from this computer: told of the ten.
    const less = structuredClone(w.server.state)
    const first = less.segments.find((x) => x.end !== null && x.entryId === w.id('one'))!
    first.end = first.start + 5 * 60_000
    Object.assign(w.server, { state: less, revision: w.server.revision + 1, writer: 'connector:Claude' })
    said = w.puts.length
    c.poke()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(w.puts.length).toBe(said + 1)
    const time = (s: MayorlyState) => s.segments.filter((x) => x.entryId === w.id('one')).reduce((ms, x) => ms + (x.end ?? Date.now()) - x.start, 0)
    expect(Math.round(time(w.server.state) / 60_000)).toBe(10)
  })

  it('sends one claim\'s desk back three times at most, when somebody else is just as sure', async () => {
    const w = wire()
    const c = await w.launch()
    await vi.advanceTimersByTimeAsync(5_000)
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(1_100)
    const said = w.puts.length
    const other = structuredClone(w.server.state)
    other.desk.block!.entryId = w.id('one')
    for (let i = 0; i < 8; i++) {
      Object.assign(w.server, { state: structuredClone(other), revision: w.server.revision + 1, writer: 'twin' })
      c.poke()
      await vi.advanceTimersByTimeAsync(2_000)
      expect(w.onDesk(w.mac.state)).toBe('two')
    }
    expect(w.puts.length - said).toBeLessThanOrEqual(3)
    // A switch of your own is another claim, and is told.
    w.act(w.pick('one'))
    w.act(w.pick('two'))
    await vi.advanceTimersByTimeAsync(3_000)
    expect(w.onDesk(w.server.state)).toBe('two')
  })

  it('takes a server put back from a copy for one it never met, and loses nothing here or there', async () => {
    const w = wire()
    const c = await w.launch()
    const copy = { state: w.server.state, revision: w.server.revision }
    for (const text of ['three', 'four']) {
      w.act({ type: 'entry/capture', text })
      await vi.advanceTimersByTimeAsync(25_000)
    }
    expect(w.names(w.server.state)).toEqual(['four', 'one', 'three', 'two'])
    // The database is put back as it was at the start, and a phone writes to that.
    Object.assign(w.server, copy)
    w.write({ type: 'entry/capture', text: 'from the phone' })
    expect(w.server.revision).toBeLessThan(w.mark().revision)
    w.backups.length = 0
    c.poke()
    await vi.advanceTimersByTimeAsync(5_000)
    for (const s of [w.mac.state, w.server.state]) expect(w.names(s)).toEqual(['four', 'from the phone', 'one', 'three', 'two'])
    expect(w.backups).toEqual(['before-sync'])
  })

  it('says whether it is a computer, whose clock stopped while it was off, or a phone, whose did not', async () => {
    for (const live of [true, false]) {
      const w = wire({ live })
      await w.launch()
      const first = w.seen.find((a) => a.type === 'sync/replace' || a.type === 'sync/merge')
      expect(first).toMatchObject({ computer: live })
      for (const c of clients.splice(0)) c.setSession(null)
    }
  })
})

describe('what the server takes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const MB = 1024 * 1024

  it('is said beside how large the account is, from the first answer on, and as large as the last push was after it', async () => {
    const w = wire()
    w.server.takes = { gzip: true, bytes: 32 * MB }
    const c = await w.launch()
    expect(c.current()).toEqual({ phase: 'idle', at: expect.any(Number), revision: 1, bytes: JSON.stringify(w.server.state).length, limit: 32 * MB })
    const before = c.current().bytes!
    w.act({ type: 'entry/capture', text: 'water the ferns' })
    await vi.advanceTimersByTimeAsync(25_000)
    expect(w.puts).toHaveLength(1)
    expect(c.current().bytes).toBeGreaterThan(before)
    c.setSession(null)
    expect(c.current()).toEqual({ phase: 'off', at: null, revision: 0 })
  })

  it('is nothing to an older server, and nothing is made up for it', async () => {
    const w = wire()
    const c = await w.launch()
    expect(c.current()).toEqual({ phase: 'idle', at: expect.any(Number), revision: 1 })
    // One that is put back to an older version says no limit any more, and gets what it always got.
    w.server.takes = { gzip: true, bytes: 10 }
    w.act({ type: 'entry/capture', text: 'dishes' })
    await vi.advanceTimersByTimeAsync(25_000)
    w.server.takes = undefined
    w.act({ type: 'entry/capture', text: 'ferns' })
    await vi.advanceTimersByTimeAsync(400_000)
    expect(c.current()).not.toHaveProperty('limit')
    expect(w.names(w.server.state)).toContain('ferns')
  })

  it('and one too large for it is not sent, says what to do and since when, and goes once it is small enough', async () => {
    const w = wire()
    const c = await w.launch()
    const size = JSON.stringify(w.server.state).length
    w.server.takes = { gzip: true, bytes: size + 1_500 }
    await vi.advanceTimersByTimeAsync(61_000)
    const long = 'x'.repeat(1_900)
    w.act({ type: 'entry/note', id: w.id('one'), text: long })
    const since = Date.now()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(w.puts).toHaveLength(0)
    const is = c.current()
    expect(is).toMatchObject({ phase: 'error', limit: size + 1_500, message: expect.stringContaining('On a computer, empty the trash and take off outside calendars you do not need, or tell us with Feedback.') })
    expect(is.bytes).toBeGreaterThan(is.limit!)
    expect(is.refusedSince! - since).toBeLessThan(25_000)
    // A restart does not make it younger, and still nothing is sent.
    w.quit()
    const again = await w.launch()
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(again.current()).toMatchObject({ phase: 'error', refusedSince: is.refusedSince })
    expect(w.puts).toHaveLength(0)
    // The note is cut: within minutes the server has it, and nothing is said any more.
    w.act({ type: 'entry/note', id: w.id('one'), text: 'short' })
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 30_000)
    expect(w.server.state.entries.find((e) => e.title === 'one')!.notes).toBe('short')
    expect(again.current()).toMatchObject({ phase: 'idle' })
    expect(again.current()).not.toHaveProperty('refusedSince')
    expect(w.mark().refusedSince ?? null).toBeNull()
  })

  it('and goes at once when the server takes more than it did', async () => {
    const w = wire()
    w.server.takes = { gzip: true, bytes: 100 }
    const c = await w.launch()
    w.act({ type: 'entry/capture', text: 'ferns' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(c.current().message).toMatch(/^This account is 0 MB|^This account is 0\.\d MB and the server takes 0 MB, so what changes here stays on this device\./)
    expect(w.puts).toHaveLength(0)
    w.server.takes = { gzip: true, bytes: 32 * MB }
    await vi.advanceTimersByTimeAsync(61_000)
    expect(w.puts).toHaveLength(1)
    expect(c.current()).toMatchObject({ phase: 'idle', limit: 32 * MB })
  })

  it('and one it only cannot save just now is refused since then too, until it can', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.put = 'down'
    w.act({ type: 'entry/capture', text: 'ferns' })
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(Date.now() - c.current().refusedSince!).toBeGreaterThan(3_500_000)
    w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(c.current()).not.toHaveProperty('refusedSince')
    expect(w.names(w.server.state)).toContain('ferns')
  })

  it('forgets a refusal when what it was about is gone from here as well', async () => {
    const w = wire()
    const c = await w.launch()
    const size = JSON.stringify(w.server.state).length
    w.server.takes = { bytes: size + 1_500 }
    await vi.advanceTimersByTimeAsync(61_000)
    const was = w.mac.state
    w.act({ type: 'entry/note', id: w.id('one'), text: 'x'.repeat(1_900) })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(c.current().refusedSince).toBeDefined()
    w.mac.state = { ...was }
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(c.current()).toMatchObject({ phase: 'idle' })
    expect(c.current()).not.toHaveProperty('refusedSince')
    expect(w.puts).toHaveLength(0)
  })
})

describe('nothing getting through', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0 + 60_000)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('is said once it has been an hour, since the first try that failed, and no more once one has not', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.get = w.server.put = 'off'
    const since = Date.now()
    await vi.advanceTimersByTimeAsync(55 * 60_000)
    expect(c.current()).toMatchObject({ phase: 'error' })
    expect(c.current()).not.toHaveProperty('failingSince')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    const is = c.current().failingSince!
    expect(is - since).toBeLessThan(61_000)
    // A restart in the middle of it: nothing is said before it has failed there too, and then since when it was.
    w.quit()
    const again = await w.launch()
    expect(again.current()).not.toHaveProperty('failingSince')
    await vi.advanceTimersByTimeAsync(12 * 60_000)
    expect(again.current().failingSince).toBe(is)
    w.server.get = w.server.put = 'ok'
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(again.current()).toMatchObject({ phase: 'idle' })
    expect(again.current()).not.toHaveProperty('failingSince')
    expect(w.mark().failingSince ?? null).toBeNull()
  })

  it('is not a night with the lid closed, nor a laptop with no network', async () => {
    let online = true
    const w = wire({ online: () => online })
    const c = await w.launch()
    w.server.get = w.server.put = 'off'
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    // Asleep: no try is made, and the clock is nine hours on at the next one.
    vi.setSystemTime(Date.now() + 9 * 3_600_000)
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(c.current()).not.toHaveProperty('failingSince')
    online = false
    await vi.advanceTimersByTimeAsync(5 * 3_600_000)
    expect(c.current()).not.toHaveProperty('failingSince')
    online = true
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(c.current()).toHaveProperty('failingSince')
  })

  it('is over with the session: the next account starts with nothing', async () => {
    const w = wire()
    const c = await w.launch()
    w.server.get = w.server.put = 'down'
    await vi.advanceTimersByTimeAsync(70 * 60_000)
    expect(c.current()).toHaveProperty('failingSince')
    c.setSession(null)
    expect(c.current()).toEqual({ phase: 'off', at: null, revision: 0 })
    expect(w.mark().failingSince ?? null).toBeNull()
  })

  it('says of a document from a newer Mayorly that this one has to be updated', async () => {
    const w = wire()
    w.server.state = { ...w.server.state, schema: 99 as never }
    w.server.revision++
    const c = await w.launch()
    expect(c.current()).toMatchObject({ phase: 'error', newer: true })
  })
})

describe('a session the server ended', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const ended = { phase: 'off', at: null, revision: 0, message: SIGNED_OUT, endedAt: expect.any(Number) }

  it('is said to the shell once, and stands until somebody signs in again, over a restart too', async () => {
    const w = wire()
    const c = await w.launch()
    const told = vi.fn(() => c.setSession(null))
    c.onExpired = told
    w.server.get = 'over'
    await vi.advanceTimersByTimeAsync(61_000)
    expect(told).toHaveBeenCalledOnce()
    expect(c.current()).toEqual(ended)
    expect(w.said.at(-1)).toEqual(ended)
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(told).toHaveBeenCalledOnce()
    // The server knows that this one is over.
    expect(w.urls.filter((u) => u.includes('signout'))).toEqual([])
    w.quit()
    const next = w.open()
    expect(next.current()).toEqual(ended)
    // Signed in again it is over, and what was done meanwhile goes up.
    w.act({ type: 'entry/capture', text: 'ferns' })
    w.server.get = 'ok'
    next.setSession('another')
    expect(next.current()).toEqual({ phase: 'syncing', at: null, revision: 0 })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(next.current().phase).toBe('idle')
    expect(w.names(w.server.state)).toContain('ferns')
    next.setSession(null)
    expect(next.current()).toEqual({ phase: 'off', at: null, revision: 0 })
  })

  it('is one too when a push finds it out, or another request of the shell\'s', async () => {
    const w = wire()
    const c = await w.launch()
    c.onExpired = () => c.setSession(null)
    w.server.put = 'over'
    w.act({ type: 'entry/capture', text: 'ferns' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(c.current()).toEqual(ended)
    w.server.put = 'ok'
    c.setSession('another')
    await vi.advanceTimersByTimeAsync(3_000)
    c.expired()
    expect(c.current()).toEqual(ended)
    // Nobody is signed in: there is nothing to end.
    const at = c.current().endedAt
    await vi.advanceTimersByTimeAsync(1_000)
    c.expired()
    expect(c.current().endedAt).toBe(at)
  })

  it('is none when a person signs out, which the server is told', async () => {
    const w = wire()
    const c = await w.launch()
    expect(w.urls.filter((u) => u.includes('signout'))).toEqual([])
    c.setSession(null)
    c.setSession(null)
    expect(w.urls.filter((u) => u.includes('signout'))).toEqual(['POST /auth/signout'])
    expect(c.current()).toEqual({ phase: 'off', at: null, revision: 0 })
    w.quit()
    expect(w.open().current()).toEqual({ phase: 'off', at: null, revision: 0 })
  })
})

describe('what a device says it is', () => {
  const said = (device: string, name?: string) => {
    let header: string | null = null
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      header = new Headers(init?.headers).get('x-mayorly-device')
      return new Response(JSON.stringify({ revision: 0, state: null }))
    }))
    const c = new SyncClient(engine('mac', firstRunState(T0, () => crypto.randomUUID())), 'http://api.test', { ...platform, newDevice: () => device, name }, () => {})
    clients.push(c)
    c.setSession('token')
    return vi.waitFor(() => (expect(header).not.toBeNull(), header))
  }
  it('is its system, and its name where it has one, in letters a header can hold', async () => {
    expect(await said('darwin-1a2b3c4d')).toBe('darwin')
    expect(await said('win32-1a2b3c4d', 'Küche; 花')).toBe('win32;K%C3%BCche%3B%20%E8%8A%B1')
    expect(await said('ios-1', 'a\ud83e')).toBe('ios;a')
    expect(await said('odd\nname-1', '')).toBe('oddname')
  })
})

describe('a long document', () => {
  /** One device with a long note, and a server that keeps what it is sent as it came. */
  const long = async (takes: Takes | undefined, answer: (body: unknown, times: number) => Response = () => new Response(JSON.stringify({ revision: 2, takes }))) => {
    const local = engine('mac', firstRunState(T0, () => crypto.randomUUID()))
    for (let i = 0; i < 40; i++) {
      local.dispatch({ type: 'entry/capture', text: `洗碗 🪴 ${i}` })
      local.dispatch({ type: 'entry/note', id: local.state.entries[i].id, text: '花 '.repeat(900) })
    }
    const puts: { body: unknown; headers: Headers }[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') return new Response(JSON.stringify(puts.length ? { revision: 2, unchanged: true, takes } : { revision: 0, state: null, takes }))
      puts.push({ body: init.body, headers: new Headers(init.headers) })
      return answer(init.body, puts.length)
    }))
    const c = new SyncClient(local, 'http://api.test', platform, () => {})
    clients.push(c)
    c.setSession('token')
    await vi.waitFor(() => expect(c.current()).toMatchObject({ phase: 'idle', revision: 2 }), { timeout: 5_000 })
    return { local, c, puts }
  }
  const unpacked = async (file: File) => new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()

  it('goes packed to a server that reads that, as a file, which an iPhone hands on as it is', async () => {
    const { local, c, puts } = await long({ gzip: true, bytes: 32 * 1024 * 1024 })
    expect(puts).toHaveLength(1)
    const [{ body, headers }] = puts
    expect(body).toBeInstanceOf(File)
    expect([headers.get('content-encoding'), headers.get('content-type'), headers.get('authorization')]).toEqual(['gzip', 'application/json', 'Bearer token'])
    const text = await unpacked(body as File)
    expect((body as File).size).toBeLessThan(20_000)
    expect((JSON.parse(text) as { state: MayorlyState }).state.entries.map((e) => [e.title, e.notes])).toEqual(local.state.entries.map((e) => [e.title, e.notes]))
    // The size is of the document as it is, in bytes and not in letters.
    expect(c.current().bytes).toBe(new TextEncoder().encode(text).length)
  })

  it('goes as it is to one that never said so, and where nothing here can pack it', async () => {
    expect(typeof (await long(undefined)).puts[0].body).toBe('string')
    vi.stubGlobal('CompressionStream', undefined)
    const { puts } = await long({ gzip: true })
    expect([typeof puts[0].body, puts[0].headers.get('content-encoding')]).toEqual(['string', null])
  })

  it('goes again as it is when it does not arrive as it was sent, and from then on', async () => {
    for (const status of [400, 415]) {
      const { local, c, puts } = await long({ gzip: true }, (body) => (typeof body === 'string' ? new Response(JSON.stringify({ revision: 2 })) : new Response('', { status })))
      expect(puts.map((p) => typeof p.body)).toEqual(['object', 'string'])
      expect(c.current()).not.toHaveProperty('refusedSince')
      // The server says once more that it reads it, as it does in every answer.
      await c.fresh(1_000)
      local.dispatch({ type: 'entry/capture', text: 'ferns' })
      await c.flush()
      expect(puts.map((p) => typeof p.body)).toEqual(['object', 'string', 'string'])
    }
  })

  it('is let go of when somebody signs out while it is being packed', async () => {
    const { local, c, puts } = await long({ gzip: true })
    local.dispatch({ type: 'entry/capture', text: 'ferns' })
    const going = c.flush()
    c.setSession(null)
    await going
    await new Promise((r) => setTimeout(r, 50))
    expect(puts).toHaveLength(1)
    expect(c.current()).toEqual({ phase: 'off', at: null, revision: 0 })
  })
})
