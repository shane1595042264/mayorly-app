import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../db.js', () => import('../test/db.js'))

const { app } = await import('../app.js')
const { issueToken } = await import('../auth.js')
const { BASE, makeUser, signedIn } = await import('../test/flow.js')
const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
const { emptyState, onDeskId, reduce } = await import('./core.js')
const { SyncClient } = await import('../../../src/shared/sync-client')
const { switchRecord } = await import('../../../src/shared/switchlog')
type MayorlyState = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]
type HudEvent = ReturnType<typeof reduce>['events'][number]
type SwitchRecord = NonNullable<ReturnType<typeof switchRecord>>

// "Switch to Baldur's Gate 3", said to Claude (MAYOR-73): the agent's one call, the server's own routes
// and SQL, and each computer's own sync loop (src/shared/sync-client.ts) with the request it holds open,
// the real reducer at both ends. Real time: how soon it lands is the point.

/** A device as main or the phone runs it: one state changed only through reduce, and its sync loop. */
function device(id: string, name: string, token: string, live: boolean) {
  const subs = new Set<(s: MayorlyState) => void>()
  const events: HudEvent[] = []
  const switches: SwitchRecord[] = []
  let sent = 0
  const d = {
    state: emptyState(),
    deviceId: id,
    events,
    switches,
    dispatch(...actions: Action[]) {
      const now = Date.now()
      const before = d.state
      const mine: HudEvent[] = []
      for (const a of actions) {
        const r = reduce(d.state, a, { now, newId: randomUUID, random: () => 0.5, device: id })
        d.state = r.state
        mine.push(...r.events)
      }
      events.push(...mine)
      const rec = switchRecord(before, d.state, actions[actions.length - 1], mine, undefined, now, randomUUID())
      if (rec) switches.push(rec)
      for (const f of subs) f(d.state)
    },
    /** What a person does here. */
    act: (a: Action) => d.dispatch({ type: 'desk/claim', name }, a),
    snapshot() {},
    on(f: (s: MayorlyState) => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    /** The title of the task on the desk. */
    doing: () => {
      const on = onDeskId(d.state)
      return d.state.entries.find((e) => e.id === on)?.title ?? d.state.leisure.find((x) => x.id === on)?.title ?? null
    },
    /** Changed here and not yet pushed waits a moment, as in the app; the tests push when they mean to. */
    push: () => sync.flush(),
    revision: () => sync.current().revision,
    stop: () => sync.setSession(null),
    sent: () => sent,
  }
  const sync = new SyncClient(d, BASE, { hash: (t) => t, loadMark: () => null, saveMark: () => {}, newDevice: () => `${id}-sync`, live }, () => {})
  const plain = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith(BASE)) return plain(url, init)
    if (init?.method === 'PUT') sent++
    return app.request(url, init)
  })
  return { ...d, get state() { return d.state }, set state(s) { d.state = s }, sync, start: () => sync.setSession(token) }
}

let user = ''
let claude: InstanceType<typeof Client>
let mac: ReturnType<typeof device>
let pc: ReturnType<typeof device>
let phone: ReturnType<typeof device>

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await claude.callTool({ name, arguments: args })
  return { error: r.isError === true, text: (r.content as { text: string }[])[0]?.text ?? '', data: r.structuredContent as Record<string, any> }
}
const soon = (fn: () => void) => vi.waitFor(fn, { timeout: 2_000, interval: 5 })

beforeAll(async () => {
  user = await makeUser()
  const token = await issueToken(user, 0)
  mac = device('mac-1', 'MacBook', token, true)
  mac.act({ type: 'ledger/create', name: 'Work', criterion: 'The job' } as Action)
  mac.act({ type: 'entry/capture', text: 'write the report' })
  mac.act({ type: 'entry/capture', text: 'send the report' })
  mac.act({ type: 'leisure/add', title: "Baldur's Gate 3" })
  mac.act({ type: 'leisure/add', title: 'Stream watch' })
  mac.state.tokens.push({ id: 'gift', at: Date.now() - 3_600_000, amount: 5, reason: 'harvest', tomatoes: 5, sittingId: 'old' })
  mac.act({ type: 'desk/select', entryId: mac.state.entries.find((e) => e.title === 'write the report')!.id })
  mac.start()
  await soon(() => expect(mac.sent()).toBeGreaterThan(0))
  await mac.push()
  await soon(() => expect(mac.revision()).toBeGreaterThan(0))
  pc = device('pc-1', 'Desktop', token, true)
  phone = device('phone-1', 'iPhone', token, false)
  pc.start()
  phone.start()
  await soon(() => expect(pc.revision()).toBe(mac.revision()))
  await soon(() => expect(phone.revision()).toBe(mac.revision()))
  const s = await signedIn(user)
  claude = new Client({ name: 'test', version: '1.0.0' })
  await claude.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    fetch: async (url, init) => app.request(String(url), init),
    requestInit: { headers: { authorization: `Bearer ${s.access}` } },
  }))
  mac.events.length = mac.switches.length = pc.events.length = 0
})

afterAll(async () => {
  for (const d of [mac, pc, phone]) d?.stop()
  await claude?.close()
  vi.unstubAllGlobals()
})

describe('a switch asked of an AI agent', () => {
  it('is on the Mac in a moment, by the name as said, in one call', async () => {
    expect(mac.doing()).toBe('write the report')
    const t0 = Date.now()
    const r = await call('mayorly_start', { task: "Baldur's Gate three" })
    expect(r.error).toBe(false)
    expect(r.data).toMatchObject({ changed: true, desk: { status: 'running', block: 'leisure', task: { title: "Baldur's Gate 3" }, running_on: { name: 'MacBook' } } })
    await soon(() => expect(mac.doing()).toBe("Baldur's Gate 3"))
    expect(Date.now() - t0).toBeLessThan(1_500)
    // The Mac runs it as its own desk: nothing held, one interval open, Alt+Q goes back.
    expect(mac.state.desk).toMatchObject({ status: 'running', heldAt: null, device: { id: 'mac-1', name: 'MacBook' } })
    expect(mac.state.segments.filter((x) => x.end === null)).toHaveLength(1)
    expect(mac.state.desk.previous?.entryId).toBe(mac.state.entries.find((e) => e.title === 'write the report')!.id)
  })

  it('shows on the Mac as a switch made there, and the switch log names the agent', () => {
    expect(mac.events.map((e) => e.type)).toEqual(['switch'])
    expect(mac.switches).toHaveLength(1)
    expect(mac.switches[0]).toMatchObject({ cause: 'ai', via: 'Asked Claude', asked: 'Claude', from: { title: 'write the report' }, to: { title: "Baldur's Gate 3" } })
  })

  it('reaches the other computer too, which holds the desk and says nothing', async () => {
    await soon(() => expect(pc.doing()).toBe("Baldur's Gate 3"))
    expect(pc.state.desk.status).toBe('paused')
    expect(pc.state.desk.heldAt).not.toBeNull()
    expect(pc.events).toEqual([])
    // A phone hears at its next poll, as before.
    expect(phone.doing()).toBe('write the report')
    phone.sync.poke()
    await soon(() => expect(phone.doing()).toBe("Baldur's Gate 3"))
  })

  it('pauses and goes on when asked', async () => {
    await call('mayorly_pause')
    await soon(() => expect(mac.state.desk.status).toBe('paused'))
    await call('mayorly_resume')
    await soon(() => expect(mac.state.desk.status).toBe('running'))
  })

  it('asks which when a name fits several, and changes nothing', async () => {
    const before = mac.revision()
    const r = await call('mayorly_start', { task: 'report' })
    expect(r.error).toBe(false)
    expect(r.data).toMatchObject({ changed: false })
    expect(r.data.choices.map((c: { title: string }) => c.title).sort()).toEqual(['send the report', 'write the report'])
    expect(r.text).toContain('ask which one')
    expect(mac.revision()).toBe(before)
    const pick = r.data.choices.find((c: { title: string }) => c.title === 'send the report').task_id
    await call('mayorly_start', { task_id: pick })
    await soon(() => expect(mac.doing()).toBe('send the report'))
  })

  it('says so when nothing has the name, or none was given', async () => {
    const none = await call('mayorly_start', { task: 'the moon landing' })
    expect(none.error).toBe(true)
    expect(none.text).toContain('the moon landing')
    expect((await call('mayorly_start')).error).toBe(true)
    expect((await call('mayorly_start', { task: '  ' })).error).toBe(true)
  })

  it('takes a switch made on the Mac a moment before, not yet pushed, and loses no time of it', async () => {
    // Sending Claude the prompt is an Alt+Q of its own; the server has not heard of it yet.
    mac.act({ type: 'desk/select', leisureId: mac.state.leisure.find((x) => x.title === 'Stream watch')!.id })
    const said = Date.now()
    expect(mac.doing()).toBe('Stream watch')
    await call('mayorly_start', { task: "baldur's gate" })
    await soon(() => expect(mac.doing()).toBe("Baldur's Gate 3"))
    expect(mac.state.desk.status).toBe('running')
    expect(mac.state.segments.filter((x) => x.end === null)).toHaveLength(1)
    // The moment on the stream is in the log of intervals, ended where the agent's switch began.
    const stream = mac.state.segments.filter((x) => x.leisureId === mac.state.leisure.find((l) => l.title === 'Stream watch')!.id)
    expect(stream.length).toBeGreaterThan(0)
    expect(stream.every((x) => x.end !== null && x.end - said < 2_000)).toBe(true)
  })

  it('acts on the switch just made on the Mac: a pause asked for a moment later pauses the new task', async () => {
    const other = mac.state.entries.find((e) => e.title === 'write the report')!
    mac.act({ type: 'desk/select', entryId: other.id })
    // The Mac says so by itself within about a second, although it has pushed a moment ago: the PC shows it by then.
    await vi.waitFor(() => expect(pc.doing()).toBe('write the report'), { timeout: 3_000, interval: 20 })
    const r = await call('mayorly_pause')
    expect(r.data.desk).toMatchObject({ status: 'paused', task: { title: 'write the report' } })
    await soon(() => expect(mac.state.desk.status).toBe('paused'))
    expect(mac.doing()).toBe('write the report')
    await call('mayorly_resume')
    await soon(() => expect(mac.state.desk.status).toBe('running'))
  })

  it('clears what is on the desk with its ding and its coins', async () => {
    mac.events.length = 0
    const report = mac.state.entries.find((e) => e.title === 'write the report')!
    await call('mayorly_clear_entry', { entry_id: report.id })
    await soon(() => expect(mac.state.entries.find((e) => e.id === report.id)!.doneAt).not.toBeNull())
    expect(mac.events[0]).toMatchObject({ type: 'cleared', entryId: report.id, title: 'write the report' })
  })

  it('means the task a prompt was typed on, when it was typed to that agent and moved the desk', async () => {
    const [game, invoice] = [mac.state.leisure.find((x) => x.title === "Baldur's Gate 3")!, mac.state.entries.find((e) => e.title === 'send the report')!]
    for (const [app, on] of [['claude-app', 'send the report'], ['chatgpt-web', "Baldur's Gate 3"]] as const) {
      mac.act({ type: 'desk/select', leisureId: game.id })
      mac.act({ type: 'desk/select', entryId: invoice.id })
      // Enter, and the AI prompt rule has the desk on the game while it thinks.
      mac.act({ type: 'desk/switch', prompt: app })
      expect(mac.doing()).toBe("Baldur's Gate 3")
      const before = mac.revision()
      await mac.push()
      await soon(() => expect(mac.revision()).toBeGreaterThan(before))
      const r = await call('mayorly_pause')
      expect(r.data.desk).toMatchObject({ status: 'paused', task: { title: on } })
      await soon(() => expect([mac.state.desk.status, mac.doing()]).toEqual(['paused', on]))
    }
  })

  it('settles: once all have heard, nobody goes on writing', async () => {
    await mac.push()
    await pc.push()
    await new Promise((r) => setTimeout(r, 400))
    const [m, p] = [mac.sent(), pc.sent()]
    await new Promise((r) => setTimeout(r, 1_500))
    expect([mac.sent(), pc.sent()]).toEqual([m, p])
  })
})
