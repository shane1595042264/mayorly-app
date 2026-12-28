import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../db.js', () => import('../test/db.js'))

const { pool } = await import('../db.js')
const { app } = await import('../app.js')
const { STATE_LIMIT } = await import('../document.js')
const { BASE, makeUser, signedIn } = await import('../test/flow.js')
const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
const { emptyState, reduce, balance } = await import('./core.js')
type MayorlyState = ReturnType<typeof emptyState>

// The tools against one account's fake document, through a real MCP client talking to the real
// endpoint in process, and the document the connector writes merged on "the Mac" the way its sync
// loop merges any device's revision.

const MAC = 'mac-1'
const T0 = Date.UTC(2026, 11, 12, 15, 0) // 09:00 in Chicago
let now = T0
const ctx = (device = MAC) => ({ now, newId: randomUUID, random: () => 0.5, device })

/** The Mac's own copy: two ledgers, three entries, a couch item, five coins, a focus block running on the Mac for ten minutes. */
function macState(): MayorlyState {
  let s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers.push(
    { id: 'L-work', name: 'Work', code: 'WRK', criterion: 'The job', glyph: 'briefcase', handWritten: true, createdAt: T0 - 86_400_000 },
    { id: 'L-home', name: 'Home', code: 'HOM', criterion: 'The house', glyph: 'house', handWritten: true, createdAt: T0 - 86_400_000 },
  )
  for (const text of ['WRK: write the report ~50m', 'WRK: send the invoice', 'HOM: fix the sink']) s = reduce(s, { type: 'entry/capture', text }, ctx()).state
  s = reduce(s, { type: 'leisure/add', title: 'Hades' }, ctx()).state
  s.tokens.push({ id: 'gift', at: T0 - 3_600_000, amount: 5, reason: 'harvest', tomatoes: 5, sittingId: 'old' })
  const report = s.entries.find((e) => e.title === 'write the report')!
  s.calendar.blocks.push({ id: `${report.id}#0`, entryId: report.id, chunk: 0, of: 1, late: false, seq: 1, start: T0 + 2 * 3_600_000, end: T0 + 3 * 3_600_000, assumed: false })
  s = reduce(s, { type: 'desk/claim', name: 'MacBook' }, ctx()).state
  s = reduce(s, { type: 'desk/select', entryId: report.id, ledgerId: 'L-work' }, ctx()).state
  now += 10 * 60_000
  return s
}

let user = ''
let client: InstanceType<typeof Client>
let mac: MayorlyState

const doc = async () => (await pool.query<{ revision: number; state: MayorlyState; device: string }>('SELECT revision, state, device FROM states WHERE user_id = $1', [user])).rows[0]
async function call(name: string, args: Record<string, unknown> = {}) {
  vi.setSystemTime(now)
  const r = await client.callTool({ name, arguments: args })
  return { error: r.isError === true, text: (r.content as { text: string }[])[0]?.text ?? '', data: r.structuredContent as Record<string, any> }
}
const entryId = (title: string) => mac.entries.find((e) => e.title === title)!.id

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  user = await makeUser()
  mac = macState()
  await pool.query(`INSERT INTO states (user_id, revision, state, device) VALUES ($1, 1, $2, 'mac')`, [user, JSON.stringify(mac)])
  const s = await signedIn(user)
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    fetch: async (url, init) => app.request(String(url), init),
    requestInit: { headers: { authorization: `Bearer ${s.access}` } },
  }))
})

afterAll(async () => {
  await client?.close()
  vi.useRealTimers()
})

describe('the tools', () => {
  it('lists the tools, reads marked read-only and writes not destructive', async () => {
    const { tools } = await client.listTools()
    const byName = new Map(tools.map((t) => [t.name, t]))
    for (const name of ['fetch', 'mayorly_capture', 'mayorly_clear_entry', 'mayorly_get_coins', 'mayorly_get_desk', 'mayorly_get_plan', 'mayorly_list_couch', 'mayorly_list_entries', 'mayorly_list_ledgers', 'mayorly_pause', 'mayorly_resume', 'mayorly_start', 'search']) expect(byName.has(name)).toBe(true)
    for (const name of ['mayorly_get_desk', 'mayorly_list_entries', 'mayorly_list_ledgers', 'mayorly_list_couch', 'mayorly_get_coins', 'mayorly_get_plan', 'search', 'fetch']) {
      expect(byName.get(name)!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    }
    for (const name of ['mayorly_capture', 'mayorly_clear_entry', 'mayorly_start', 'mayorly_pause', 'mayorly_resume']) {
      expect(byName.get(name)!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    }
    for (const t of tools) {
      expect(t.title).toBeTruthy()
      expect(`${t.description} ${t.title}`).not.toContain('—')
    }
  })

  it('shows one that may only read the tools that read, and none of the others can be called', async () => {
    const all = (await client.listTools()).tools
    const s = await signedIn(user, { access: 'read' })
    const reader = new Client({ name: 'reader', version: '1.0.0' })
    await reader.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: async (url, init) => app.request(String(url), init), requestInit: { headers: { authorization: `Bearer ${s.access}` } } }))
    const names = (await reader.listTools()).tools.map((t) => t.name).sort()
    expect(names).toEqual(all.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort())
    expect(names).toEqual(expect.arrayContaining(['mayorly_get_desk', 'mayorly_list_entries', 'mayorly_get_settings', 'search', 'fetch']))
    expect(names.length).toBeLessThan(all.length / 2)
    expect(reader.getInstructions()).toContain('read only')
    expect(client.getInstructions()).not.toContain('read only')
    const before = await doc()
    for (const [name, args] of [['mayorly_capture', { text: 'dishes' }], ['mayorly_pause', {}], ['mayorly_create_entries', { entries: [{ title: 'dishes' }] }], ['mayorly_add_api_key', {}]] as const) {
      const r = await reader.callTool({ name, arguments: args }).then((x) => x.isError === true, () => true)
      expect(r, name).toBe(true)
    }
    expect((await reader.callTool({ name: 'mayorly_get_desk', arguments: {} })).structuredContent).toMatchObject({ task: { title: 'write the report' } })
    expect(await doc()).toEqual(before)
    await reader.close()
  })

  it('reads the desk as the Mac runs it', async () => {
    const r = await call('mayorly_get_desk')
    expect(r.error).toBe(false)
    expect(r.data).toMatchObject({ status: 'running', block: 'focus', task: { title: 'write the report' }, ledger: { code: 'WRK' }, elapsed_min: 10, running_on: { name: 'MacBook' }, coins: 5 })
    expect(r.data.summary).toContain('write the report')
    expect(JSON.parse(r.text)).toEqual(r.data)
  })

  it('lists open entries by ledger, filters by code, and pages', async () => {
    const all = await call('mayorly_list_entries')
    expect(all.data.total).toBe(3)
    expect(all.data.by_ledger.map((g: any) => g.ledger.code)).toEqual(['WRK', 'HOM'])
    expect(all.data.by_ledger[0].entries[0]).toMatchObject({ title: 'write the report', estimate_min: 50, on_desk: true })
    const home = await call('mayorly_list_entries', { ledger: 'home' })
    expect(home.data.total).toBe(1)
    const page = await call('mayorly_list_entries', { limit: 2 })
    expect(page.data).toMatchObject({ count: 2, has_more: true, next_offset: 2 })
    const bad = await call('mayorly_list_entries', { ledger: 'nope' })
    expect(bad.error).toBe(true)
    expect(bad.text).toContain('mayorly_list_ledgers')
  })

  it('reads ledgers, the couch list, coins and today', async () => {
    expect((await call('mayorly_list_ledgers')).data.ledgers.map((l: any) => l.code)).toEqual(['WRK', 'HOM'])
    const couch = await call('mayorly_list_couch')
    expect(couch.data).toMatchObject({ coins: 5, items: [{ title: 'Hades', on_desk: false }] })
    expect((await call('mayorly_get_coins')).data.coins).toBe(5)
    const plan = await call('mayorly_get_plan')
    expect(plan.data).toMatchObject({ date: '2026-12-12', time_zone: 'America/Chicago' })
    expect(plan.data.items).toHaveLength(1)
    expect(plan.data.items[0]).toMatchObject({ kind: 'planned work', title: 'write the report', ledger: 'WRK' })
    expect((await call('mayorly_get_plan', { date: '2026-12-13' })).data.items).toHaveLength(0)
  })

  it('searches and fetches the way ChatGPT asks', async () => {
    const found = await call('search', { query: 'invoice' })
    expect(found.data.results[0]).toMatchObject({ title: 'send the invoice' })
    expect(found.data.results[0].url).toContain(BASE)
    const item = await call('fetch', { id: found.data.results[0].id })
    expect(item.data).toMatchObject({ title: 'send the invoice', metadata: { kind: 'entry', ledger: 'WRK', open: true } })
    expect(item.data.text).toContain('Ledger: Work (WRK)')
    expect((await call('fetch', { id: 'entry:nobody' })).error).toBe(true)
  })

  it('files a line by its prefix as a new revision that leaves the Mac its desk', async () => {
    const before = await doc()
    const r = await call('mayorly_capture', { text: 'HOM: call the plumber ~15m' })
    expect(r.error).toBe(false)
    expect(r.data.filed).toMatchObject({ kind: 'entry', title: 'call the plumber', ledger: { code: 'HOM' }, estimate_min: 15 })
    const after = await doc()
    expect(after.revision).toBe(before.revision + 1)
    expect(after.device).toBe('connector:Claude')
    // Only the entries and the clerk's log moved: the desk and its claim are the Mac's, untouched.
    expect(after.state.desk).toEqual(before.state.desk)
    expect(after.state.segments).toEqual(before.state.segments)

    // The Mac, with nothing new of its own, takes the revision; with work of its own, merges it.
    const replaced = reduce(mac, { type: 'sync/replace', state: after.state }, ctx()).state
    expect(replaced.entries.some((e) => e.title === 'call the plumber')).toBe(true)
    expect(replaced.desk.status).toBe('running')
    expect(replaced.desk.heldAt).toBeNull()
    const busy = reduce(mac, { type: 'entry/capture', text: 'WRK: book the flight' }, ctx()).state
    const merged = reduce(busy, { type: 'sync/merge', state: after.state, syncedAt: T0 }, ctx()).state
    expect(merged.entries.map((e) => e.title)).toEqual(expect.arrayContaining(['call the plumber', 'book the flight']))
    expect(merged.desk).toEqual(busy.desk)
    mac = replaced
  })

  it('puts a couch line on the couch list', async () => {
    const r = await call('mayorly_capture', { text: 'couch: Outer Wilds' })
    expect(r.data.filed).toMatchObject({ kind: 'couch', title: 'Outer Wilds' })
    mac = reduce(mac, { type: 'sync/replace', state: (await doc()).state }, ctx()).state
  })

  it('clears an entry off the desk without touching the desk', async () => {
    const before = await doc()
    const r = await call('mayorly_clear_entry', { entry_id: entryId('fix the sink') })
    expect(r.error).toBe(false)
    const after = await doc()
    expect(after.state.entries.find((e) => e.title === 'fix the sink')!.doneAt).toBe(now)
    expect(after.state.desk.device).toEqual(before.state.desk.device)
    expect((await call('mayorly_clear_entry', { entry_id: entryId('fix the sink') })).data.summary).toContain('already cleared')
    expect((await call('mayorly_clear_entry', { entry_id: 'nobody' })).error).toBe(true)
    mac = reduce(mac, { type: 'sync/replace', state: after.state }, ctx()).state
    expect(mac.entries.find((e) => e.title === 'fix the sink')!.doneAt).toBe(now)
    expect(mac.desk.status).toBe('running')
  })

  it('pauses the desk as the Mac, and the Mac takes the pause as its own', async () => {
    now += 5 * 60_000
    const r = await call('mayorly_pause')
    expect(r.error).toBe(false)
    expect(r.data).toMatchObject({ changed: true, desk: { status: 'paused', elapsed_min: 15 } })
    const after = await doc()
    expect(after.state.desk.device).toMatchObject({ id: MAC, name: 'MacBook', at: now })
    // The Mac's run was still open in its copy; its next sync ends it where the pause did.
    now += 30_000
    const onMac = reduce(mac, { type: 'sync/replace', state: after.state }, ctx()).state
    expect(onMac.desk.status).toBe('paused')
    expect(onMac.desk.heldAt).toBeNull()
    expect(onMac.segments.filter((x) => x.end === null)).toHaveLength(0)
    expect(onMac.desk.bankMs).toBe(15 * 60_000)
    mac = onMac
    // Pausing again changes nothing and writes nothing.
    const rev = after.revision
    expect((await call('mayorly_pause')).data.changed).toBe(false)
    expect((await doc()).revision).toBe(rev)
  })

  it('resumes it, and the Mac runs it on from there', async () => {
    const r = await call('mayorly_resume')
    expect(r.data).toMatchObject({ changed: true, desk: { status: 'running' } })
    const onMac = reduce(mac, { type: 'sync/replace', state: (await doc()).state }, ctx()).state
    expect(onMac.desk.status).toBe('running')
    expect(onMac.desk.heldAt).toBeNull()
    mac = onMac
  })

  it('switches the desk to another entry, and another computer holds what the Mac runs', async () => {
    now += 60_000
    const r = await call('mayorly_start', { task_id: entryId('send the invoice') })
    expect(r.error).toBe(false)
    expect(r.data.desk).toMatchObject({ status: 'running', task: { title: 'send the invoice' }, switch_back_to: 'write the report' })
    const after = await doc()
    const onMac = reduce(mac, { type: 'sync/replace', state: after.state }, ctx()).state
    expect(onMac.desk.block?.entryId).toBe(entryId('send the invoice'))
    expect(onMac.desk.status).toBe('running')
    // A second computer that has never run the desk holds it where it stands.
    const pc = reduce(emptyState(), { type: 'sync/replace', state: after.state }, ctx('pc-1')).state
    expect(pc.desk.status).toBe('paused')
    expect(pc.desk.heldAt).toBe(now)
    mac = onMac
  })

  it('refuses the couch without a coin and a task that does not exist', async () => {
    expect((await call('mayorly_start', { task_id: 'nobody' })).error).toBe(true)
    await pool.query(`UPDATE states SET state = jsonb_set(state, '{tokens}', '[]'::jsonb) WHERE user_id = $1`, [user])
    const hades = mac.leisure.find((x) => x.title === 'Hades')!.id
    const r = await call('mayorly_start', { task_id: hades })
    expect(r.error).toBe(true)
    expect(r.text).toContain('No coins')
  })

  it('starts nothing on an account whose desk no computer has run', async () => {
    const other = await makeUser()
    await pool.query(`INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2)`, [other, JSON.stringify(emptyState())])
    const s = await signedIn(other)
    const c2 = new Client({ name: 'test2', version: '1.0.0' })
    await c2.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: async (url, init) => app.request(String(url), init), requestInit: { headers: { authorization: `Bearer ${s.access}` } } }))
    const r = await c2.callTool({ name: 'mayorly_pause', arguments: {} })
    expect(r.isError).toBe(true)
    // Filing still works, and reaches nobody else's document.
    const cap = await c2.callTool({ name: 'mayorly_capture', arguments: { text: 'buy milk' } })
    expect(cap.isError).toBeFalsy()
    expect((await doc()).state.entries.some((e) => e.title === 'buy milk')).toBe(false)
    expect(balance((await doc()).state)).toBe(0)
    await c2.close()
  })

  it('says that an account is full, and changes nothing, rather than carry it past what its devices may send', async () => {
    const other = await makeUser()
    let full = { ...emptyState(), ballast: 'x'.repeat(STATE_LIMIT - 200_000) } as MayorlyState
    for (const text of ['water the ferns', 'call the dentist']) full = reduce(full, { type: 'entry/capture', text }, ctx()).state
    full = reduce(full, { type: 'entry/delete', id: full.entries.find((e) => e.title === 'call the dentist')!.id }, ctx()).state
    await pool.query(`INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2)`, [other, JSON.stringify(full)])
    const s = await signedIn(other)
    const c2 = new Client({ name: 'test3', version: '1.0.0' })
    await c2.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: async (url, init) => app.request(String(url), init), requestInit: { headers: { authorization: `Bearer ${s.access}` } } }))
    const refused = await c2.callTool({ name: 'mayorly_capture', arguments: { text: 'buy milk' } })
    expect(refused.isError).toBe(true)
    expect((refused.content as { text: string }[])[0].text).toMatch(/^This account is full: it is 31\.8 MB and Mayorly's server takes 32 MB\. Nothing was changed\./)
    const revision = async () => (await pool.query<{ revision: number }>('SELECT revision FROM states WHERE user_id = $1', [other])).rows[0].revision
    expect(await revision()).toBe(1)
    // The way out is open.
    expect((await c2.callTool({ name: 'mayorly_empty_trash', arguments: { everything: true } })).isError).toBeFalsy()
    expect(await revision()).toBe(2)
    await c2.close()
  })
})
