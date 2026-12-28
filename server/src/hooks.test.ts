import { createHmac, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { emptyState, reduce } = await import('./connector/core.js')
const { eventsBetween } = await import('./events.js')
const { look, sent, signature, wire } = await import('./hooks.js')
const { BASE, makeUser } = await import('./test/flow.js')
type State = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]

// What an address of somebody's own hears of their list, and what becomes of one that does not answer.

const T0 = Date.UTC(2026, 11, 14, 15, 0)
const act = (s: State, ...steps: Action[]) => steps.reduce((x, a) => reduce(x, a, { now: T0, newId: randomUUID, random: () => 0.5, device: 'mac-1' }).state, s)
function start(): State {
  const s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers.push({ id: 'L-home', name: 'Home', code: 'HOM', criterion: 'The house', glyph: 'house', handWritten: true, createdAt: T0 })
  return act(s, { type: 'entry/capture', text: 'HOM: water the ferns by friday' }, { type: 'entry/capture', text: 'dentist' })
}

interface Heard { url: string; headers: Record<string, string>; body: { id: string; at: string; ping?: true; events: { type: string; task: Record<string, unknown> }[] }; raw: string }
let heard: Heard[] = []
let answers: ({ status: number } | { why: string })[] = []
beforeEach(() => {
  heard = []
  answers = []
  wire.send = async (url, headers, raw) => (heard.push({ url, headers, raw, body: JSON.parse(raw) }), answers.shift() ?? { status: 200 })
})
afterEach(() => void vi.restoreAllMocks())

async function person() {
  const user = await makeUser()
  const auth = { authorization: `Bearer ${await issueToken(user, 0)}` }
  let state = start()
  let revision = 0
  const push = async (...steps: Action[]) => {
    state = act(state, ...steps)
    const res = await app.request(`${BASE}/sync/state`, { method: 'PUT', headers: auth, body: JSON.stringify({ baseRevision: revision, state, device: 'mac-sync' }) })
    expect(res.status).toBe(200)
    revision++
    await vi.waitFor(async () => { await sent() })
    await new Promise((r) => setTimeout(r, 10))
    await sent()
  }
  const api = async (method: string, path: string, body?: object) => {
    const res = await app.request(`${BASE}/api/tokens${path}`, { method, headers: auth, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: (await res.json()) as Record<string, any> }
  }
  const made = await api('POST', '', { name: 'Board', change: true })
  const id = made.body.tokens[0].id as string
  const hook = async () => (await api('GET', '')).body.tokens.find((t: any) => t.id === id).hook
  return { user, auth, id, token: made.body.token as string, api, push, hook, idOf: (title: string) => state.entries.find((e) => e.title === title)!.id }
}
type Person = Awaited<ReturnType<typeof person>>
const waiting = async (p: Person) => Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM hook_events WHERE token_id = $1', [p.id])).rows[0].n)
/** As if so much time had gone by for the address: its next try is due, and it has failed for that long. */
const later = async (p: Person, hours: number) => {
  await pool.query(`UPDATE api_tokens SET hook_next_at = now() - interval '1 second', hook_failing_since = hook_failing_since - $2 * interval '1 hour' WHERE id = $1`, [p.id, hours])
  await look()
  await sent()
}

describe('what is told of a change', () => {
  const s = start()
  const [ferns, dentist] = s.entries
  const told = (to: State, from: State | null = s, now = T0) => eventsBetween(from, to, now).map((e) => [e.type, e.task.title])

  it('is what became of the tasks, and nothing of what else is in the account', () => {
    expect(told(act(s, { type: 'entry/capture', text: 'dishes' }))).toEqual([['task.added', 'dishes']])
    expect(told(act(s, { type: 'entry/complete', id: dentist.id }))).toEqual([['task.cleared', 'dentist']])
    for (const patch of [{ title: 'dentist at nine' }, { ledgerId: 'L-home' }, { due: T0 }, { notBefore: T0 }]) expect(told(act(s, { type: 'entry/update', id: dentist.id, patch })).map((x) => x[0]), JSON.stringify(patch)).toEqual(['task.changed'])
    expect(told(act(s, { type: 'entry/delete', id: dentist.id }))).toEqual([['task.deleted', 'dentist']])
    expect(told(act(s, { type: 'entry/toLeisure', id: dentist.id }))).toEqual([['task.deleted', 'dentist']])
    const quiet: Action[] = [{ type: 'entry/note', id: dentist.id, text: 'Tuesday' }, { type: 'entry/subtask-add', id: dentist.id, text: 'Call' }, { type: 'entry/update', id: dentist.id, patch: { estimateMin: 30, tags: ['phone'] } }, { type: 'desk/claim', name: 'Mac' }, { type: 'desk/select', entryId: dentist.id }, { type: 'chore/add', title: 'mop' }, { type: 'leisure/add', title: 'Hades' }]
    expect(told(act(s, ...quiet))).toEqual([])
    // Back on the list is on the list.
    const gone = act(s, { type: 'entry/delete', id: dentist.id })
    expect(told(act(gone, { type: 'entry/restore', id: dentist.id }), gone)).toEqual([['task.added', 'dentist']])
    const done = act(s, { type: 'entry/complete', id: dentist.id })
    expect(told(act(done, { type: 'entry/reopen', id: dentist.id }), done)).toEqual([['task.added', 'dentist']])
    // One that comes back leaves its next.
    const often = act(s, { type: 'entry/update', id: ferns.id, patch: { repeat: { every: 'week', n: 1, days: [5] } as never } })
    expect(told(act(often, { type: 'entry/complete', id: ferns.id }), often)).toEqual([['task.cleared', 'water the ferns'], ['task.added', 'water the ferns']])
  })

  it('is the id, the title, the ledger and the days alone', () => {
    const to = act(s, { type: 'entry/note', id: ferns.id, text: 'a secret' }, { type: 'entry/update', id: ferns.id, patch: { title: 'water all the ferns' } })
    expect(eventsBetween(s, to, T0)).toEqual([{ type: 'task.changed', task: { id: ferns.id, title: 'water all the ferns', ledger: { code: 'HOM', name: 'Home' }, due: '2026-12-18T23:59', not_before: null } }])
    expect(eventsBetween(s, act(s, { type: 'entry/capture', text: 'x' }), T0)[0].task).toMatchObject({ ledger: null, due: null })
  })

  it('is nothing of tasks that were done long before they came', () => {
    const done = act(s, { type: 'entry/capture', text: 'old' }, { type: 'entry/capture', text: 'new' })
    for (const e of done.entries) if (e.title === 'old' || e.title === 'new') e.doneAt = e.title === 'old' ? T0 - 30 * 86_400_000 : T0 - 60_000
    expect(told(done)).toEqual([['task.cleared', 'new']])
    for (const odd of [{}, { entries: null }, { entries: [], settings: { calendar: { tz: 'Nowhere/Atall' } } }] as never[]) expect(eventsBetween(null, odd, T0)).toEqual([])
  })
})

describe('an address that hears', () => {
  it('is asked at once whether it does, with a secret seen once and kept sealed', async () => {
    const p = await person()
    answers = [{ status: 404 }]
    const { status, body } = await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    expect([status, body.answered]).toEqual([200, 'It answered 404.'])
    expect(body.secret).toMatch(/^mhs_[A-Za-z0-9_-]{43}$/)
    expect(body.tokens[0].hook).toEqual({ url: 'https://hooks.example.com/in', heard: null, failing: null, error: null, ended: null })
    expect(heard).toHaveLength(1)
    expect(heard[0].body).toMatchObject({ ping: true, events: [] })
    expect(JSON.stringify((await pool.query('SELECT * FROM api_tokens WHERE id = $1', [p.id])).rows)).not.toContain(body.secret)
    expect(JSON.stringify((await p.api('GET', '')).body)).not.toContain('mhs_')
    for (const url of ['http://example.com', 'https://127.0.0.1/', 'https://postgres.railway.internal/', '']) expect((await p.api('PUT', `/${p.id}/hook`, { url })).status, url).toBe(400)
    expect(heard).toHaveLength(1)
  })

  it('hears each change once it is written, whoever wrote it, signed so that it knows', async () => {
    const p = await person()
    await p.push()
    const { body } = await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    heard = []
    await p.push({ type: 'entry/capture', text: 'HOM: dishes tomorrow' })
    await p.push({ type: 'entry/note', id: p.idOf('dishes'), text: 'by hand' })
    await p.push({ type: 'entry/complete', id: p.idOf('dentist') })
    expect(heard.map((h) => h.body.events.map((e) => [e.type, e.task.title]))).toEqual([[['task.added', 'dishes']], [['task.cleared', 'dentist']]])
    const h = heard[0]
    expect(h.headers['Mayorly-Delivery']).toBe(h.body.id)
    const [t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(h.headers['Mayorly-Signature'])!.slice(1)
    expect(createHmac('sha256', body.secret).update(`${t}.${h.raw}`).digest('hex')).toBe(v1)
    expect(Math.abs(Number(t) * 1000 - Date.now())).toBeLessThan(5_000)
    expect(await waiting(p)).toBe(0)
    expect((await p.hook()).heard).not.toBeNull()
  })

  it('hears nothing of what its own token did, or the two would go round', async () => {
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    const other = await p.api('POST', '', { name: 'Shortcut', change: true })
    heard = []
    const post = (token: string, line: string) => app.request(`${BASE}/v1/tasks`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: line })
    expect((await post(p.token, 'one of its own')).status).toBe(201)
    expect((await post(other.body.token, 'one of another')).status).toBe(201)
    await vi.waitFor(() => expect(heard).toHaveLength(1))
    expect(heard[0].body.events.map((e) => e.task.title)).toEqual(['one of another'])
  })

  it('hears many at once in messages of a hundred', async () => {
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    heard = []
    await p.push(...Array.from({ length: 130 }, (_, i) => ({ type: 'entry/capture', text: `line ${i}` }) as Action))
    expect(heard.map((h) => h.body.events.length)).toEqual([100, 30])
  })
})

describe('an address that does not', () => {
  it('is tried again, later each time and in order, and then has all of it', async () => {
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    heard = []
    answers = [{ status: 500 }, { why: 'It could not be reached.' }]
    await p.push({ type: 'entry/capture', text: 'dishes' })
    await p.push({ type: 'entry/capture', text: 'mop' })
    // The second waits behind the first, which waits for its time.
    expect(heard).toHaveLength(1)
    expect(await p.hook()).toMatchObject({ error: 'It answered 500.', failing: expect.any(String), ended: null })
    const due = async () => Math.round((Number((await pool.query<{ s: string }>('SELECT extract(epoch FROM hook_next_at - now()) AS s FROM api_tokens WHERE id = $1', [p.id])).rows[0].s)) / 10) * 10
    expect(await due()).toBe(10)
    await look()
    await sent()
    expect(heard).toHaveLength(1)
    await later(p, 0)
    expect(heard).toHaveLength(2)
    expect(heard[1].body.id).toBe(heard[0].body.id)
    expect(await due()).toBe(60)
    expect(await p.hook()).toMatchObject({ error: 'It could not be reached.' })
    await later(p, 0)
    expect(heard.slice(2).map((h) => h.body.events[0].task.title)).toEqual(['dishes', 'mop'])
    expect(await p.hook()).toMatchObject({ error: null, failing: null, heard: expect.any(String) })
    expect(await waiting(p)).toBe(0)
  })

  it('is given up after a day of that, which Settings says, and is there again when it is asked for', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    answers = Array(10).fill({ status: 404 })
    await p.push({ type: 'entry/capture', text: 'dishes' })
    await later(p, 23)
    expect((await p.hook()).ended).toBeNull()
    await later(p, 2)
    expect(await p.hook()).toMatchObject({ ended: expect.any(String), error: 'It answered 404.' })
    expect(await waiting(p)).toBe(0)
    heard = []
    await p.push({ type: 'entry/capture', text: 'mop' })
    expect(heard).toHaveLength(0)
    answers = []
    const again = await p.api('POST', `/${p.id}/hook/again`)
    expect(again.body).toMatchObject({ answered: null })
    expect(again.body).not.toHaveProperty('secret')
    expect(await p.hook()).toMatchObject({ ended: null, error: null })
    await p.push({ type: 'entry/capture', text: 'sweep' })
    expect(heard.at(-1)!.body.events[0].task.title).toBe('sweep')
  })

  it('that says it is gone for good is taken at its word', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    answers = [{ status: 410 }]
    await p.push({ type: 'entry/capture', text: 'dishes' })
    expect((await p.hook()).ended).not.toBeNull()
  })

  it('never stands in the way of a write, whatever goes wrong with it', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    await pool.query('ALTER TABLE hook_events RENAME TO hook_events_away')
    try {
      await p.push({ type: 'entry/capture', text: 'dishes' })
    } finally {
      await pool.query('ALTER TABLE hook_events_away RENAME TO hook_events')
    }
    const { rows } = await pool.query<{ state: State }>('SELECT state FROM states WHERE user_id = $1', [p.user])
    expect(rows[0].state.entries.map((e) => e.title)).toContain('dishes')
    expect(err).toHaveBeenCalled()
  })

  it('goes with its token, taken off or ended', async () => {
    const p = await person()
    await p.push()
    await p.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/in' })
    answers = [{ status: 500 }]
    await p.push({ type: 'entry/capture', text: 'dishes' })
    expect(await waiting(p)).toBe(1)
    expect((await p.api('DELETE', `/${p.id}/hook`)).body.tokens[0].hook).toBeNull()
    expect(await waiting(p)).toBe(0)
    heard = []
    await p.push({ type: 'entry/capture', text: 'mop' })
    expect(heard).toHaveLength(0)
    const other = await person()
    expect((await other.api('PUT', `/${p.id}/hook`, { url: 'https://hooks.example.com/theirs' })).status).toBe(404)
    expect((await other.api('DELETE', `/${p.id}/hook`)).status).toBe(404)
  })
})

it('a signature is of the time and the body, under the secret', () => {
  expect(signature('mhs_x', '{}', 1_797_000_000_000)).toBe(`t=1797000000,v1=${createHmac('sha256', 'mhs_x').update('1797000000.{}').digest('hex')}`)
})
