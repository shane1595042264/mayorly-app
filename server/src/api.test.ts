import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { app } = await import('./app.js')
const { forScripts, readBody } = await import('./api.js')
const { issueToken } = await import('./auth.js')
const { hashOf } = await import('./addresses.js')
const { emptyState, reduce } = await import('./connector/core.js')
const { BASE, makeUser } = await import('./test/flow.js')
type State = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]

// The API as a script meets it: its own tokens, one account's list, and that account as the Mac has it afterwards.

const T0 = Date.UTC(2026, 11, 14, 15, 0) // Monday, 9 AM in Chicago
let now = T0
let user = ''
let token = ''
let reader = ''
let mac: State
const at = (s: State, ...steps: Action[]) => steps.reduce((x, a) => reduce(x, a, { now, newId: randomUUID, random: () => 0.5, device: 'mac-1' }).state, s)

async function made(userId: string, change: boolean, name = 'Kitchen shortcut') {
  const res = await app.request(`${BASE}/api/tokens`, { method: 'POST', headers: { authorization: `Bearer ${await issueToken(userId, 0)}` }, body: JSON.stringify({ name, change }) })
  return (await res.json()) as { token: string; at: string; tokens: { id: string; name: string; change: boolean; used: string | null }[] }
}
async function call(method: string, path: string, body?: unknown, { as = token, headers = {} }: { as?: string; headers?: Record<string, string> } = {}) {
  const res = await app.request(`${BASE}/v1${path}`, {
    method, headers: { ...(as ? { authorization: `Bearer ${as}` } : {}), ...(body === undefined || typeof body === 'string' ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
  return { status: res.status, headers: res.headers, body: (await res.json()) as Record<string, any> }
}
const doc = async () => (await pool.query<{ revision: number; state: State; device: string }>('SELECT revision, state, device FROM states WHERE user_id = $1', [user])).rows[0]
const idOf = (title: string) => mac.entries.find((e) => e.title === title)!.id
/** The Mac, once its next sync has brought what the script did. */
const onMac = async () => at(mac, { type: 'sync/replace', state: (await doc()).state })

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  now = T0
  vi.setSystemTime(now)
  user = await makeUser()
  let s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers.push(
    { id: 'L-work', name: 'Work', code: 'WRK', criterion: 'The job', glyph: 'briefcase', handWritten: true, createdAt: T0 },
    { id: 'L-home', name: 'Home', code: 'HOM', criterion: 'The house', glyph: 'house', handWritten: true, createdAt: T0 },
  )
  s = at(s, { type: 'entry/capture', text: 'WRK: write the report #desk ~50m' }, { type: 'entry/capture', text: 'HOM: water the ferns #garden by today' }, { type: 'entry/capture', text: 'HOM: call the plumber by friday' }, { type: 'entry/capture', text: 'dentist' })
  mac = at(s, { type: 'desk/claim', name: 'MacBook' }, { type: 'desk/select', entryId: s.entries[0].id, ledgerId: 'L-work' })
  await pool.query(`INSERT INTO states (user_id, revision, state, device) VALUES ($1, 1, $2, 'mac')`, [user, JSON.stringify(mac)])
  token = (await made(user, true)).token
  reader = (await made(user, false, 'Board')).token
  now += 10 * 60_000
  vi.setSystemTime(now)
})
afterAll(() => void vi.useRealTimers())

describe('a token', () => {
  it('is seen once, as it is made, and kept as a hash', async () => {
    const m = await made(user, true, '  Status \n board  ')
    expect(m.token).toMatch(/^may_[A-Za-z0-9_-]{43}$/)
    expect(m.at).toBe(`${BASE}/v1`)
    expect(m.tokens.map((t) => [t.name, t.change])).toEqual(expect.arrayContaining([['Status board', true], ['Board', false], ['Kitchen shortcut', true]]))
    const { rows } = await pool.query('SELECT * FROM api_tokens WHERE user_id = $1', [user])
    expect(JSON.stringify(rows)).not.toContain(m.token)
    expect(rows.map((r) => (r as { hash: string }).hash)).toContain(hashOf(m.token))
    const list = await (await app.request(`${BASE}/api/tokens`, { headers: { authorization: `Bearer ${await issueToken(user, 0)}` } })).text()
    expect(list).not.toContain('may_')
  })

  it('says when it was last used, and nothing of another account', async () => {
    const other = await makeUser()
    const session = await issueToken(user, 0)
    const list = async (as = session) => ((await (await app.request(`${BASE}/api/tokens`, { headers: { authorization: `Bearer ${as}` } })).json()) as Awaited<ReturnType<typeof made>>).tokens
    expect((await list()).map((t) => t.used)).toEqual([null, null])
    await call('GET', '/ledgers')
    expect((await list()).find((t) => t.change)!.used).toBe(new Date(now).toISOString().replace(/\.\d+Z/, '.000Z') || expect.any(String))
    expect(await list(await issueToken(other, 0))).toEqual([])
    // Nobody ends what is another's.
    const id = (await list())[0].id
    await app.request(`${BASE}/api/tokens/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${await issueToken(other, 0)}` } })
    expect(await list()).toHaveLength(2)
    await app.request(`${BASE}/api/tokens/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${session}` } })
    expect(await list()).toHaveLength(1)
  })

  it('opens nothing once it is ended, by hand, by Sign out everywhere or with the account', async () => {
    const session = { authorization: `Bearer ${await issueToken(user, 0)}` }
    expect((await call('GET', '/tasks')).status).toBe(200)
    await app.request(`${BASE}/auth/signout-all`, { method: 'POST', headers: session })
    expect((await call('GET', '/tasks')).body).toMatchObject({ code: 'unauthorized', error: expect.stringContaining('Settings') })
    const gone = await makeUser()
    const t = (await made(gone, true)).token
    expect((await call('GET', '/tasks', undefined, { as: t })).body).toMatchObject({ tasks: [], total: 0 })
    await pool.query('DELETE FROM users WHERE id = $1', [gone])
    expect((await call('GET', '/tasks', undefined, { as: t })).status).toBe(401)
  })

  it('is no session: it signs nobody in, and a session is no token', async () => {
    for (const path of ['/sync/state', '/api/tokens', '/auth/sessions']) expect((await app.request(`${BASE}${path}`, { headers: { authorization: `Bearer ${token}` } })).status, path).toBe(401)
    expect((await call('GET', '/tasks', undefined, { as: await issueToken(user, 0) })).status).toBe(401)
    expect((await call('GET', '/tasks', undefined, { as: '' })).headers.get('www-authenticate')).toContain('Bearer')
  })

  it('that can only read changes nothing', async () => {
    const before = await doc()
    for (const [m, p, b] of [['POST', '/tasks', { line: 'dishes' }], ['PATCH', `/tasks/${idOf('dentist')}`, { title: 'x' }], ['POST', `/tasks/${idOf('dentist')}/clear`, undefined], ['POST', `/tasks/${idOf('dentist')}/reopen`, undefined], ['DELETE', `/tasks/${idOf('dentist')}`, undefined]] as const) {
      expect(await call(m, p, b, { as: reader }), `${m} ${p}`).toMatchObject({ status: 403, body: { code: 'read_only' } })
    }
    expect(await doc()).toEqual(before)
    for (const p of ['/tasks', '/ledgers', '/desk', `/tasks/${idOf('dentist')}`]) expect((await call('GET', p, undefined, { as: reader })).status).toBe(200)
  })

  it('is one of twenty at most', async () => {
    for (let i = 0; i < 18; i++) await pool.query('INSERT INTO api_tokens (user_id, name, hash, can_change) VALUES ($1, $2, $3, false)', [user, `t${i}`, `h-${user}-${i}`])
    const res = await app.request(`${BASE}/api/tokens`, { method: 'POST', headers: { authorization: `Bearer ${await issueToken(user, 0)}` }, body: '{"name":"one more"}' })
    expect([res.status, ((await res.json()) as { error: string }).error]).toEqual([409, expect.stringContaining('20 tokens')])
  })
})

describe('reading', () => {
  it('gives the open tasks in the order of the flow, with their days in the account\'s own zone', async () => {
    const { body, status } = await call('GET', '/tasks')
    expect(status).toBe(200)
    expect(body.tasks.map((t: any) => t.title)).toEqual(['write the report', 'water the ferns', 'call the plumber', 'dentist'])
    expect(body).toMatchObject({ total: 4, time_zone: 'America/Chicago' })
    expect(body.tasks[1]).toMatchObject({ id: idOf('water the ferns'), ledger: { code: 'HOM', name: 'Home' }, state: 'open', due: '2026-12-14T23:59', not_before: null, tags: ['garden'], repeat: 'once', on_desk: false, created: new Date(T0).toISOString() })
    expect(body.tasks[0]).toMatchObject({ estimate_min: 50, on_desk: true })
    expect(body.tasks[3].ledger).toBeNull()
  })

  it('by ledger, day, tag and words, one or all of them, a page at a time', async () => {
    const titles = async (q: string) => (await call('GET', `/tasks?${q}`)).body.tasks.map((t: any) => t.title)
    expect(await titles('ledger=hom')).toEqual(['water the ferns', 'call the plumber'])
    expect(await titles('ledger=tray')).toEqual(['dentist'])
    expect(await titles('due_before=tomorrow')).toEqual(['water the ferns'])
    expect(await titles('due_before=today')).toEqual([])
    expect(await titles('due_before=2026-12-19')).toEqual(['water the ferns', 'call the plumber'])
    expect(await titles('due_before=2026-12-14T12:00')).toEqual([])
    expect(await titles('tag=%23Garden')).toEqual(['water the ferns'])
    expect(await titles('q=plumb')).toEqual(['call the plumber'])
    expect(await titles('q=the%20-ferns&ledger=home')).toEqual(['call the plumber'])
    expect((await call('GET', '/tasks?limit=3')).body).toMatchObject({ total: 4, next_offset: 3 })
    const last = (await call('GET', '/tasks?limit=3&offset=3')).body
    expect([last.tasks.length, 'next_offset' in last]).toEqual([1, false])
  })

  it('says what is wrong with a filter, and never leaves one out in silence', async () => {
    for (const [q, words] of [['due=today', 'no filter "due"'], ['ledger=Teeth', 'GET /v1/ledgers'], ['due_before=soon', 'not a time'], ['limit=many', 'whole number'], ['limit=500', '200']]) {
      const r = await call('GET', `/tasks?${q}`)
      expect(r.status, q).toBeGreaterThanOrEqual(400)
      expect(r.body.error, q).toContain(words)
    }
  })

  it('gives one task in whatever state it is, the ledgers, and the desk as the Mac runs it', async () => {
    expect((await call('GET', `/tasks/${idOf('dentist')}`)).body.task).toMatchObject({ title: 'dentist', state: 'open' })
    expect(await call('GET', '/tasks/nobody')).toMatchObject({ status: 404, body: { code: 'not_found', error: expect.stringContaining('GET /v1/tasks') } })
    expect((await call('GET', '/ledgers')).body).toMatchObject({ ledgers: [{ code: 'WRK', open_entries: 1 }, { code: 'HOM', open_entries: 2 }], tray: 1 })
    const before = await doc()
    expect((await call('GET', '/desk')).body).toMatchObject({ status: 'running', task: { title: 'write the report' }, elapsed_min: 10, running_on: { name: 'MacBook' } })
    expect(await doc()).toEqual(before)
  })
})

describe('adding', () => {
  it('files a line as Capture does, signed with the token\'s name, and leaves the desk alone', async () => {
    const before = await doc()
    const r = await call('POST', '/tasks', { line: 'HOM: buy soap #errand tomorrow ~10m' })
    expect(r).toMatchObject({ status: 201, body: { ok: true, new: true, kind: 'task', task: { title: 'buy soap', ledger: { code: 'HOM' }, estimate_min: 10, tags: ['errand'], due: '2026-12-15T23:59' } } })
    const after = await doc()
    expect([after.revision, after.device]).toEqual([2, 'connector:Kitchen shortcut'])
    expect(after.state.desk).toEqual(before.state.desk)
    expect((await onMac()).desk).toMatchObject({ status: 'running', heldAt: null })
  })

  it('takes a line in whatever way a tool can send one', async () => {
    for (const [body, headers] of [
      ['"water the ivy"', { 'content-type': 'application/json' }], ['water the ivy', { 'content-type': 'text/plain' }], ['water the ivy', { 'content-type': 'application/x-www-form-urlencoded' }],
      ['line=water%20the%20ivy', { 'content-type': 'application/x-www-form-urlencoded' }], ['{"title":"water the ivy"}', {}],
    ] as const) expect((await call('POST', '/tasks', body, { headers })).body, body).toMatchObject({ kind: 'task', task: { title: 'water the ivy' } })
    expect((await call('POST', '/tasks', 'dishes\n\nmop the floor\n')).body).toMatchObject({ made: 2, results: [{ task: { title: 'dishes' } }, { task: { title: 'mop the floor' } }] })
    expect((await call('POST', '/tasks', { line: 'couch: Outer Wilds' })).body).toMatchObject({ kind: 'couch', title: 'Outer Wilds' })
    expect((await call('POST', '/tasks', { line: 'chore: dust the shelf' })).body).toMatchObject({ kind: 'chore', title: 'dust the shelf' })
  })

  it('takes a task with its fields, and says which one it cannot read', async () => {
    const r = await call('POST', '/tasks', { title: 'Book the room', ledger: 'Work', due: '2026-12-18T17:00', notes: 'For ten.', checklist: [{ text: 'Ask Pat' }], tags: ['phone'], repeat: 'every friday' })
    expect(r.body.task).toMatchObject({ title: 'Book the room', ledger: { code: 'WRK' }, due: '2026-12-18T17:00', notes: 'For ten.', tags: ['phone'], repeat: 'every Friday', checklist: [{ text: 'Ask Pat', done: false }] })
    const before = await doc()
    for (const [body, words] of [
      [{ title: 'x', due: 'soon' }, 'not a time'], [{ title: 'x', color: 'red' }, 'no field "color"'], [{ title: 'x', ledger: 'Teeth' }, 'GET /v1/ledgers'], [{ title: 'x', estimate_min: 'ten' }, 'estimate_min'],
      [{ line: 'x', due: 'today' }, 'Give a title'], [{ due: 'today' }, 'needs a title'], [{ line: ' ' }, 'empty'], ['{"line": ', 'JSON'], ['', 'Nothing was sent'],
    ] as const) {
      const no = await call('POST', '/tasks', body, { headers: { 'content-type': 'application/json' } })
      expect(no.status, JSON.stringify(body)).toBeGreaterThanOrEqual(400)
      expect(no.body.error, JSON.stringify(body)).toContain(words)
      expect(no.body.error).not.toMatch(/mayorly_/)
    }
    expect(await doc()).toEqual(before)
  })

  it('takes a hundred in one write, and says of each what became of it', async () => {
    const items = [...Array.from({ length: 97 }, (_, i) => `HOM: shelf ${i + 1}`), { title: 'Skirting', ledger: 'Teeth' }, { title: 'Paint the door', ledger: 'HOM' }, 'chore: sweep']
    const r = await call('POST', '/tasks', items)
    expect(r.body).toMatchObject({ made: 99, refused: 1 })
    expect(r.body.results[97]).toEqual({ ok: false, error: expect.stringContaining('Teeth') })
    expect(r.body.results[98]).toMatchObject({ ok: true, task: { title: 'Paint the door' } })
    const after = await doc()
    expect([after.revision, after.state.entries.length]).toEqual([2, mac.entries.length + 98])
    expect(await call('POST', '/tasks', { tasks: Array(101).fill('x') })).toMatchObject({ status: 400, body: { error: expect.stringContaining('100') } })
  })

  it('makes each once, however often a request with a key comes', async () => {
    const send = (key: string, body: unknown = [{ title: 'Rent', ledger: 'HOM' }, 'pay the water bill', 'couch: Hades', { title: '' }]) => call('POST', '/tasks', body, { headers: { 'Idempotency-Key': key } })
    const first = await send('run-1')
    expect(first.body).toMatchObject({ made: 3, refused: 1 })
    const again = await send('run-1')
    expect(again.body.made).toBe(0)
    expect(again.body.results.map((r: any) => r.task?.id ?? r.id)).toEqual(first.body.results.map((r: any) => r.task?.id ?? r.id))
    expect((await doc()).revision).toBe(2)
    // Cleared and thrown away since, they are still the same ones.
    const id = first.body.results[0].task.id
    await call('DELETE', `/tasks/${id}`)
    expect((await send('run-1')).body.results[0]).toMatchObject({ new: false, task: { id, state: 'deleted' } })
    expect((await send('run-2')).body.made).toBe(2)
    // One alone answers 200 the second time.
    expect([(await send('one', 'dust')).status, (await send('one', 'dust')).status]).toEqual([201, 200])
    // Nor do two accounts with one key meet.
    const other = (await made(await makeUser(), true)).token
    expect((await call('POST', '/tasks', 'pay the water bill', { as: other, headers: { 'Idempotency-Key': 'run-1' } })).status).toBe(201)
  })
})

describe('changing', () => {
  it('changes what is given and nothing else', async () => {
    const id = idOf('call the plumber')
    const r = await call('PATCH', `/tasks/${id}`, { title: 'Call the plumber back', due: null, add_tags: ['phone'], append_notes: 'Ask for Pat.' })
    expect(r.body.task).toMatchObject({ id, title: 'Call the plumber back', due: null, tags: ['phone'], notes: 'Ask for Pat.', ledger: { code: 'HOM' } })
    expect((await onMac()).entries.find((e) => e.id === id)).toMatchObject({ title: 'Call the plumber back', notes: 'Ask for Pat.' })
    const rev = (await doc()).revision
    for (const [body, words] of [[{}, 'at least one field'], [{ colour: 1 }, 'no field "colour"'], [[], 'as JSON'], [{ check: ['Nothing'] }, 'checklist']] as const) expect((await call('PATCH', `/tasks/${id}`, body)).body.error).toContain(words)
    expect((await call('PATCH', '/tasks/nobody', { title: 'x' })).status).toBe(404)
    expect((await doc()).revision).toBe(rev)
  })

  it('clears, opens again, throws away and brings back, each as often as it is asked', async () => {
    const id = idOf('dentist')
    for (const _ of [1, 2]) expect((await call('POST', `/tasks/${id}/clear`)).body.task).toMatchObject({ state: 'cleared', cleared: '2026-12-14T09:10' })
    expect((await doc()).revision).toBe(2)
    expect((await call('GET', '/tasks')).body.total).toBe(3)
    for (const _ of [1, 2]) expect((await call('POST', `/tasks/${id}/reopen`)).body.task.state).toBe('open')
    for (const _ of [1, 2]) expect((await call('DELETE', `/tasks/${id}`)).body.task.state).toBe('deleted')
    expect((await doc()).revision).toBe(4)
    for (const [m, p] of [['PATCH', ''], ['POST', '/clear']]) expect(await call(m, `/tasks/${id}${p}`, m === 'PATCH' ? { title: 'x' } : undefined)).toMatchObject({ status: 422, body: { error: expect.stringContaining('/reopen') } })
    expect((await call('POST', `/tasks/${id}/reopen`)).body.task.state).toBe('open')
    for (const [m, p] of [['POST', '/clear'], ['POST', '/reopen'], ['DELETE', '']]) expect((await call(m, `/tasks/nobody${p}`)).status).toBe(404)
  })

  it('claims no desk: only the very task on it being cleared moves it on, as that computer', async () => {
    const before = await doc()
    await call('PATCH', `/tasks/${idOf('write the report')}`, { title: 'Write the long report' })
    expect((await doc()).state.desk).toEqual(before.state.desk)
    const { body } = await call('POST', `/tasks/${idOf('write the report')}/clear`)
    expect(body.task.state).toBe('cleared')
    const s = (await doc()).state
    expect(s.desk.device).toMatchObject({ id: 'mac-1', name: 'MacBook' })
    expect((await onMac()).entries.find((e) => e.id === idOf('write the report'))!.doneAt).toBe(now)
  })

  it('is never taken for the answer to a prompt typed to an AI a moment ago', async () => {
    // Typed on the report, the prompt put the ferns on the desk, and the script clears those.
    let s = at(mac, { type: 'desk/select', entryId: idOf('water the ferns'), ledgerId: 'L-home' }, { type: 'desk/select', entryId: idOf('write the report'), ledgerId: 'L-work' })
    s = at(s, { type: 'desk/switch', prompt: 'chatgpt-app' } as Action)
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(s)])
    expect((await call('GET', '/desk')).body.task.title).toBe('water the ferns')
    await call('POST', `/tasks/${idOf('water the ferns')}/clear`)
    const after = (await doc()).state
    expect(after.entries.find((e) => e.title === 'water the ferns')!.doneAt).toBe(now)
    expect(after.entries.find((e) => e.title === 'write the report')!.doneAt).toBeNull()
  })
})

describe('too much of it', () => {
  it('is so many requests in ten minutes by an account, and says when there are more', async () => {
    let last = await call('GET', '/ledgers')
    for (let i = 0; i < 600 && last.status === 200; i++) last = await call('GET', '/ledgers', undefined, { as: i % 2 ? token : reader })
    expect(last).toMatchObject({ status: 429, body: { code: 'too_many', error: expect.stringContaining('Try again in') } })
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0)
    // To change something is counted by itself.
    expect((await call('POST', '/tasks', 'dishes')).status).toBe(201)
    vi.setSystemTime(now + 11 * 60_000)
    expect((await call('GET', '/ledgers')).status).toBe(200)
  }, 60_000)

  it('is so many guesses from one place, and whoever has a token there still gets in', async () => {
    const from = { 'x-real-ip': '203.0.113.77' }
    const codes: number[] = []
    for (let i = 0; i < 65; i++) codes.push((await call('GET', '/tasks', undefined, { as: `may_${'x'.repeat(43)}`, headers: from })).status)
    expect([codes.filter((x) => x === 401).length, codes.filter((x) => x === 429).length]).toEqual([60, 5])
    expect((await call('GET', '/tasks', undefined, { headers: from })).status).toBe(200)
  })

  it('is a body of more than two megabytes', async () => {
    expect(await call('POST', '/tasks', { title: 'x', notes: 'y'.repeat(2.1 * 1024 * 1024) })).toMatchObject({ status: 413, body: { code: 'too_large' } })
  })
})

describe('whatever else is asked', () => {
  it('is answered in JSON', async () => {
    expect(await call('GET', '/nothing')).toMatchObject({ status: 404, body: { code: 'not_found' } })
    expect(await call('PUT', '/tasks')).toMatchObject({ status: 404 })
    expect((await (await app.request(`${BASE}/v1`)).json()) as object).toMatchObject({ tasks: `${BASE}/v1/tasks` })
    const pre = await app.request(`${BASE}/v1/tasks`, { method: 'OPTIONS', headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' } })
    expect([pre.status, pre.headers.get('access-control-allow-origin'), pre.headers.get('access-control-allow-headers')]).toEqual([204, '*', expect.stringContaining('Idempotency-Key')])
  })

  it('never names a tool of the assistants, whatever an edit says', async () => {
    const { readFileSync } = await import('node:fs')
    const said = readFileSync(new URL('../../src/shared/edits.ts', import.meta.url), 'utf8')
    const all = [...said.matchAll(/new ToolError\((['"`])(.+?)\1\)/g)].map((m) => m[2])
    expect(all.length).toBeGreaterThan(30)
    for (const x of all) {
      expect(forScripts(x), x).not.toMatch(/mayorly_/)
      expect(forScripts(x).length, x).toBeGreaterThan(5)
    }
  })

  it('reads a body by what it is', () => {
    expect(readBody('text/plain', '42')).toEqual({ items: ['42'], many: false })
    expect(readBody('', '["a","b"]')).toEqual({ items: ['a', 'b'], many: true })
    expect(readBody('application/json', '{"tasks":["a"]}')).toEqual({ items: ['a'], many: true })
  })
})
