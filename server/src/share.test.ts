import { createHash, randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken, revokeAll } = await import('./auth.js')
const { pool } = await import('./db.js')
const { heldNow } = await import('./live.js')
const { ADDED_A_DAY, guestEdit, MOST } = await import('./share.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { asOwner } = await import('./connector/account.js')
const { emptyState, onDeskId, reduce, wordsOf } = await import('./connector/core.js')
const { SyncClient } = await import('../../src/shared/sync-client')
const { addedIn, addedLine, SHOWN_MOST } = await import('../../src/shared/share')
type MayorlyState = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]
type Shared = { ledgerId: string; url: string; edit: boolean; notes: boolean }

// A ledger shared by a link, the whole way: the owner's Mac on its own sync loop, the server's routes and SQL, and a
// guest who has the link and nothing else.

/** The Mac: one state changed only through reduce, and its sync loop, which waits for news as the app's does. */
function mac(token: string) {
  const subs = new Set<(s: MayorlyState) => void>()
  const heard: string[] = []
  const d = {
    state: emptyState(),
    deviceId: 'mac-1',
    dispatch(...actions: Action[]) {
      const now = Date.now()
      const before = d.state
      for (const a of actions) d.state = reduce(d.state, a, { now, newId: randomUUID, random: () => 0.5, device: 'mac-1' }).state
      const added = addedIn(before, d.state, now)
      if (added.length && actions.some((a) => a.type.startsWith('sync/'))) heard.push(addedLine(added))
      for (const f of subs) f(d.state)
    },
    snapshot() {},
    on(f: (s: MayorlyState) => void) { subs.add(f); return () => void subs.delete(f) },
  }
  const sync = new SyncClient(d, BASE, { hash: (t) => t, loadMark: () => null, saveMark: () => {}, newDevice: () => 'mac-sync', live: true }, () => {})
  return {
    get state() { return d.state }, heard, act: (...a: Action[]) => d.dispatch({ type: 'desk/claim', name: 'MacBook' }, ...a), push: () => sync.flush(),
    start: () => sync.setSession(token), stop: () => sync.setSession(null), revision: () => sync.current().revision,
    ledger: (name: string) => d.state.ledgers.find((l) => l.name === name)!.id,
    task: (title: string) => d.state.entries.find((e) => e.title === title),
  }
}
const soon = (fn: () => void) => vi.waitFor(fn, { timeout: 2_000, interval: 5 })
const plain = globalThis.fetch
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (String(url).startsWith(BASE) ? app.request(url, init) : plain(url, init)))

const tokenOf = (x: Shared) => x.url.split('#')[1]
let from = 0
/** Another address each, so no test uses up what another may ask for. */
const address = () => `203.0.113.${++from}`
/** Somebody with the link in a browser. */
function guest(token: string, name?: string, ip = address()) {
  const headers = { 'x-list': token, 'x-real-ip': ip }
  const answer = async (res: Response): Promise<Record<string, any>> => ({ status: res.status, ...((await res.json()) as Record<string, any>) })
  return {
    look: async () => answer(await app.request(`${BASE}/list/now`, { headers })),
    wait: async (v: string, signal?: AbortSignal) => answer(await app.request(`${BASE}/list/wait?v=${v}`, { headers, signal })),
    act: async (what: Record<string, unknown>, more: Record<string, string> = {}) =>
      answer(await app.request(`${BASE}/list/act`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json', origin: BASE, 'sec-fetch-site': 'same-origin', ...more }, body: JSON.stringify({ name, ...what }) })),
  }
}
const key = () => randomUUID()

let user = ''
let auth = ''
let home: ReturnType<typeof mac>
const owner = async (method: string, path: string, body?: unknown) => {
  const res = await app.request(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, ...((await res.json()) as { shares: Shared[]; error?: string }) }
}
const share = async (ledger = home.ledger('Groceries'), how = { edit: true, notes: false }) => (await owner('PUT', `/shares/${ledger}`, how)).shares.find((x) => x.ledgerId === ledger)!
const states = async (id: string) => (await pool.query<{ revision: number; state: MayorlyState; device: string | null }>('SELECT revision, state, device FROM states WHERE user_id = $1', [id])).rows[0]

beforeAll(async () => {
  user = await makeUser()
  auth = await issueToken(user, 0)
  home = mac(auth)
  home.act({ type: 'ledger/create', name: 'Groceries', criterion: 'What to buy' } as Action, { type: 'ledger/create', name: 'Private', criterion: 'Nobody else' } as Action)
  for (const text of ['groceries: eggs', 'groceries: bread', 'private: call the dentist']) home.act({ type: 'entry/capture', text })
  home.start()
  await home.push()
  await soon(() => expect(home.revision()).toBeGreaterThan(0))
})
afterAll(() => {
  home.stop()
  vi.unstubAllGlobals()
})
afterEach(() => vi.restoreAllMocks())

describe('sharing a ledger', () => {
  it('is one link a ledger, which stays the same as its choices change, and only the owner asks for', async () => {
    expect((await owner('GET', '/shares')).shares).toEqual([])
    const one = await share()
    expect(one).toEqual({ ledgerId: home.ledger('Groceries'), url: expect.stringMatching(/^https:\/\/mayorly\.test\/list#[A-Za-z0-9_-]{32}$/), edit: true, notes: false })
    expect(await share(undefined, { edit: false, notes: true })).toEqual({ ...one, edit: false, notes: true })
    expect((await owner('GET', '/shares')).shares).toHaveLength(1)
    for (const [method, path] of [['GET', '/shares'], ['PUT', '/shares/x'], ['POST', '/shares/x/renew'], ['DELETE', '/shares/x']]) expect((await app.request(`${BASE}${path}`, { method })).status).toBe(401)
    expect((await owner('PUT', '/shares/x', { edit: 'yes' })).status).toBe(400)
  })
  it('ends the old link the moment another is made, and any as it is stopped, for who waits there too', async () => {
    const old = guest(tokenOf(await share()))
    const { v } = await old.look()
    const waits = old.wait(v)
    await soon(() => expect(heldNow()).toBeGreaterThan(1))
    const { shares } = await owner('POST', `/shares/${home.ledger('Groceries')}/renew`)
    expect((await waits).gone).toBe(true)
    expect((await old.look()).status).toBe(404)
    const now = guest(tokenOf(shares[0]))
    expect((await now.look()).status).toBe(200)
    expect((await owner('DELETE', `/shares/${home.ledger('Groceries')}`)).shares).toEqual([])
    expect(await now.look()).toEqual(await old.look())
  })
  it('goes with Sign out everywhere, and with the account', async () => {
    const other = await makeUser()
    const mine = async () => (await pool.query('SELECT 1 FROM shares WHERE user_id = $1', [other])).rows.length
    const make = () => pool.query('INSERT INTO shares (user_id, ledger_id, token) VALUES ($1, $2, $3)', [other, 'l', randomUUID()])
    await make()
    await revokeAll(other)
    expect(await mine()).toBe(0)
    await make()
    await pool.query('DELETE FROM users WHERE id = $1', [other])
    expect(await mine()).toBe(0)
  })
  it('is of sixty ledgers at most', async () => {
    const other = await makeUser()
    const token = await issueToken(other, 0)
    const put = (n: number) => app.request(`${BASE}/shares/ledger-${n}`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: '{"edit":true,"notes":false}' })
    for (let i = 0; i < 60; i++) expect((await put(i)).status).toBe(200)
    expect((await put(60)).status).toBe(409)
    // One there is already can still be changed.
    expect((await put(3)).status).toBe(200)
  })
})

describe('the page', () => {
  it('is the same for everybody, small, for no search engine, in no frame, and runs its own script alone', async () => {
    const res = await app.request(`${BASE}/list`, { headers: { 'accept-encoding': 'gzip, br' } })
    const policy = res.headers.get('content-security-policy')!
    expect(res.status).toBe(200)
    expect(Number((await res.arrayBuffer()).byteLength)).toBeLessThan(12_000)
    const html = await (await app.request(`${BASE}/list`)).text()
    const script = /<script>([\s\S]*)<\/script>/.exec(html)![1]
    expect(policy).toContain(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`)
    for (const x of ["default-src 'none'", "connect-src 'self'", "frame-ancestors 'none'", "form-action 'none'", "require-trusted-types-for 'script'"]) expect(policy).toContain(x)
    expect(policy).not.toContain('unsafe')
    expect([res.headers.get('referrer-policy'), res.headers.get('x-robots-tag'), res.headers.get('x-content-type-options')]).toEqual(['no-referrer', 'noindex, nofollow', 'nosniff'])
    expect((await app.request(`${BASE}/list`, { headers: { 'if-none-match': res.headers.get('etag')! } })).status).toBe(304)
  })
})

describe('a guest with the link', () => {
  it('sees this one ledger and nothing else of the account', async () => {
    const r = await guest(tokenOf(await share())).look()
    expect(r.list.name).toBe('Groceries')
    expect(r.list.open.map((t: { title: string }) => t.title)).toEqual(['eggs', 'bread'])
    for (const word of ['dentist', 'Private', 'example.com', 'Pat', 'MacBook', user, 'What to buy', 'revision']) expect(JSON.stringify(r)).not.toContain(word)
  })
  it('sees the headings of the ledger, with what stands under them', async () => {
    const at = home.ledger('Groceries')
    home.act({ type: 'section/add', ledgerId: at, name: 'Bakery' }, { type: 'section/add', ledgerId: at, name: 'Cellar' }, { type: 'entry/update', id: home.task('bread')!.id, patch: { sectionId: `section:${at}:bakery`, level: 2 } })
    await home.push()
    const r = await guest(tokenOf(await share())).look()
    expect(r.list.sections).toEqual(['Bakery'])
    expect(r.list.open).toMatchObject([{ title: 'eggs' }, { title: 'bread', under: 0, level: 2 }])
    // Off again, for the ones after this.
    home.act({ type: 'section/remove', ledgerId: at, id: `section:${at}:bakery` }, { type: 'section/remove', ledgerId: at, id: `section:${at}:cellar` }, { type: 'entry/update', id: home.task('bread')!.id, patch: { level: null } })
    await home.push()
  })
  it('adds a task and ticks one, and the owner has both in a moment, under the name that was given', async () => {
    const sam = guest(tokenOf(await share()), ' Sam ')
    const eggs = home.task('eggs')!.id
    const before = await states(user)
    const added = await sam.act({ act: 'add', text: 'Milk by tomorrow', key: key() })
    expect(added).toMatchObject({ status: 200, said: 'Added Milk, due tomorrow' })
    expect(added.list.open.at(-1)).toMatchObject({ title: 'Milk', due: 'tomorrow' })
    await soon(() => expect(home.task('Milk')).toMatchObject({ by: 'Sam', ledgerId: home.ledger('Groceries'), due: expect.any(Number) }))
    expect(home.heard.at(-1)).toBe('Sam added Milk to Groceries')
    const heard = home.heard.length
    const ticked = await sam.act({ act: 'tick', id: eggs })
    expect(ticked.list.done.map((t: { title: string }) => t.title)).toEqual(['eggs'])
    await soon(() => expect(home.task('eggs')!.doneAt).not.toBeNull())
    // A tick says nothing.
    expect(home.heard).toHaveLength(heard)
    const after = await states(user)
    expect([after.device, after.revision > before.revision]).toEqual(['connector:Sam', true])
    // By no device: nobody's desk was told anything.
    expect(wordsOf(after.state)).toEqual(wordsOf(before.state))
    await sam.act({ act: 'untick', id: eggs })
    await soon(() => expect(home.task('eggs')!.doneAt).toBeNull())
  })
  it('ticks the lines of a checklist, and takes back what it just added, into the trash of the owner', async () => {
    const sam = guest(tokenOf(await share()), 'Sam')
    const bread = home.task('bread')!.id
    home.act({ type: 'entry/subtask-add', id: bread, text: 'sliced' })
    await home.push()
    const line = home.task('bread')!.subtasks![0].id
    const r = await sam.act({ act: 'line', id: bread, line, done: true })
    expect(r.list.open.find((t: { id: string }) => t.id === bread).lines).toEqual([{ id: line, text: 'sliced', done: true }])
    await soon(() => expect(home.task('bread')!.subtasks![0].done).toBe(true))
    const k = key()
    await sam.act({ act: 'add', text: 'Jam', key: k })
    // The same request again, its answer lost on the way, is no second one.
    expect((await sam.act({ act: 'add', text: 'Jam', key: k })).list.open.filter((t: { title: string }) => t.title === 'Jam')).toHaveLength(1)
    await soon(() => expect(home.task('Jam')).toBeDefined())
    // Whoever does not have its key cannot, though everybody sees its id.
    expect((await guest(tokenOf(await share())).act({ act: 'undo', key: key() })).list.open.some((t: { title: string }) => t.title === 'Jam')).toBe(true)
    expect((await sam.act({ act: 'undo', key: k })).said).toBe('Took back Jam')
    await soon(() => expect(home.state.trash.map((e) => e.title)).toContain('Jam'))
  })
  it('takes a task and writes under one, and the owner has both and answers there', async () => {
    const [sam, kim] = [guest(tokenOf(await share()), 'Sam'), guest(tokenOf(await share()), 'Kim')]
    const eggs = home.task('eggs')!.id
    const took = await sam.act({ act: 'take', id: eggs })
    expect(took.list.open.find((t: { id: string }) => t.id === eggs)).toMatchObject({ who: 'Sam' })
    expect(await kim.act({ act: 'take', id: eggs })).toMatchObject({ status: 409, error: 'Sam has that one.' })
    const k = key()
    for (let i = 0; i < 2; i++) await kim.act({ act: 'say', id: eggs, text: 'a dozen is enough', key: k })
    await soon(() => expect(home.task('eggs')).toMatchObject({ wait: { said: 'Sam' }, talk: [{ by: 'Kim', text: 'a dozen is enough' }] }))
    home.act({ type: 'entry/say', id: eggs, text: 'Yes' })
    await home.push()
    await soon(async () => expect((await sam.look()).list.open.find((t: { id: string }) => t.id === eggs).talk.map((x: { by: string; text: string }) => [x.by, x.text])).toEqual([['Kim', 'a dozen is enough'], ['', 'Yes']]))
    // Only the page that wrote it knows its key.
    expect((await sam.act({ act: 'unsay', id: eggs, key: key() })).list.open.find((t: { id: string }) => t.id === eggs).talk).toHaveLength(2)
    expect((await kim.act({ act: 'unsay', id: eggs, key: k })).list.open.find((t: { id: string }) => t.id === eggs).talk).toHaveLength(1)
    await sam.act({ act: 'leave', id: eggs })
    await soon(() => expect(home.task('eggs')!.wait).toBeUndefined())
  })
  it('hears of a change by the request it holds, and not of one elsewhere in the account', async () => {
    const [sam, kim] = [guest(tokenOf(await share()), 'Sam'), guest(tokenOf(await share()), 'Kim')]
    const { v } = await kim.look()
    let news: Record<string, any> | null = null
    const stop = new AbortController()
    void kim.wait(v, stop.signal).then((r) => (news = r))
    await soon(() => expect(heldNow()).toBeGreaterThan(1))
    home.act({ type: 'entry/capture', text: 'private: nobody is to know' })
    await home.push()
    await new Promise((r) => setTimeout(r, 60))
    expect(news).toBeNull()
    await sam.act({ act: 'add', text: 'Tea', key: key() })
    await soon(() => expect(news?.list.open.map((t: { title: string }) => t.title)).toContain('Tea'))
    expect(news!.v).not.toBe(v)
    // One that lets go is not held on to.
    const held = heldNow()
    void kim.wait((await kim.look()).v, stop.signal)
    stop.abort()
    await soon(() => expect(heldNow()).toBeLessThanOrEqual(held))
  })
  it('only looks where the link is only to look', async () => {
    const x = guest(tokenOf(await share(undefined, { edit: false, notes: false })), 'Sam')
    const before = await states(user)
    expect((await x.look()).list.edit).toBe(false)
    for (const a of [{ act: 'add', text: 'x', key: key() }, { act: 'tick', id: home.task('bread')!.id }]) expect(await x.act(a)).toMatchObject({ status: 409, error: 'This list can only be looked at.' })
    expect((await states(user)).revision).toBe(before.revision)
  })
  it('reaches nothing outside the ledger, and does nothing that is not on the short list', async () => {
    const sam = guest(tokenOf(await share()), 'Sam')
    const before = await states(user)
    const dentist = home.task('call the dentist')!.id
    for (const a of [{ act: 'tick', id: dentist }, { act: 'untick', id: dentist }, { act: 'line', id: dentist, line: 'x', done: true }]) expect((await sam.act(a)).status).toBe(409)
    for (const a of [{ act: 'delete', id: home.task('bread')!.id }, { act: 'entry/update', id: dentist, patch: { title: 'x' } }, { type: 'entry/delete', id: dentist }, {}, { act: 'add', text: 'x' }]) expect((await sam.act(a)).status).toBe(400)
    expect((await states(user)).revision).toBe(before.revision)
  })
  it('writes markup as the words it is', async () => {
    const sam = guest(tokenOf(await share()), '<img src=x onerror=alert(1)>')
    const text = '<script>alert(1)</script> & "quotes"'
    const res = await sam.act({ act: 'add', text, key: key() })
    expect(res.list.open.some((t: { title: string }) => t.title === text)).toBe(true)
    await soon(() => expect(home.task(text)?.by).toBe('img src x onerror alert(1)'))
    const raw = await app.request(`${BASE}/list/now`, { headers: { 'x-list': tokenOf(await share()), 'x-real-ip': address() } })
    expect(raw.headers.get('content-type')).toContain('application/json')
    expect(raw.headers.get('cache-control')).toBe('no-store')
  })
})

describe('the desk', () => {
  /** Twenty minutes into a task, on the Mac, and as the server has it. */
  const at = (...lines: string[]) => {
    const now = Date.now()
    let s = emptyState()
    const run = (t: number, ...as: Action[]) => { for (const a of as) s = reduce(s, a, { now: t, newId: randomUUID, random: () => 0.5, device: 'mac-1' }).state }
    run(now - 30 * 60_000, { type: 'ledger/create', name: 'Groceries', criterion: 'x' } as Action, ...lines.map((text): Action => ({ type: 'entry/capture', text: `groceries: ${text}` })))
    const id = (title: string) => s.entries.find((e) => e.title === title)!.id
    run(now - 20 * 60_000, { type: 'desk/claim', name: 'MacBook' }, { type: 'desk/select', entryId: id(lines[0]) } as Action)
    return { s, now, id, link: { ledgerId: s.ledgers[0].id, edit: true, notes: false }, run }
  }
  it('is not told of anything a guest does beside it', () => {
    const w = at('eggs', 'bread')
    for (const a of [{ act: 'tick', id: w.id('bread') }, { act: 'add', text: 'Milk', id: 'share-a' }] as const) {
      const { doc } = guestEdit(w.s, w.link, a, 'Sam', w.now)
      expect(doc!.desk).toEqual(w.s.desk)
      expect(doc!.words).toEqual(w.s.words)
      expect(doc!.segments).toEqual(w.s.segments)
    }
  })
  it('goes on to the next when the very task on it is ticked off, as an agent clearing it would have it', () => {
    const w = at('eggs', 'bread')
    const { doc, result } = guestEdit(w.s, w.link, { act: 'tick', id: w.id('eggs') }, 'Sam', w.now)
    const after = doc as unknown as MayorlyState
    expect(result.list.done.map((t) => t.title)).toEqual(['eggs'])
    expect(after.entries.find((e) => e.title === 'eggs')!.doneAt).not.toBeNull()
    expect(onDeskId(asOwner(after, w.now)!.s)).not.toBe(w.id('eggs'))
    expect(after.desk.device).toMatchObject({ id: 'mac-1', name: 'MacBook' })
    // The twenty minutes on it are kept.
    expect(after.segments.filter((x) => x.entryId === w.id('eggs')).reduce((n, x) => n + ((x.end ?? w.now) - x.start), 0)).toBeGreaterThan(19 * 60_000)
  })
  it('does not go back to where an AI prompt was typed: nobody typed one to a guest', () => {
    const w = at('eggs', 'bread')
    w.run(w.now - 60_000, { type: 'desk/select', entryId: w.id('bread') } as Action)
    w.run(w.now - 30_000, { type: 'desk/switch', prompt: 'claude' } as Action)
    const on = onDeskId(w.s)
    expect(on).toBe(w.id('eggs'))
    const { doc } = guestEdit(w.s, w.link, { act: 'tick', id: w.id('bread') }, 'Sam', w.now)
    expect(doc!.desk).toEqual(w.s.desk)
  })
})

describe('what cannot be done', () => {
  it('says the same of a link that was stopped, a wrong one, one of a ledger that is gone and an account that is gone', async () => {
    const other = await makeUser()
    const token = await issueToken(other, 0)
    const pc = mac(token)
    pc.act({ type: 'ledger/create', name: 'Paint', criterion: 'x' } as Action, { type: 'ledger/create', name: 'Tools', criterion: 'x' } as Action, { type: 'entry/capture', text: 'paint: white' })
    pc.start()
    await pc.push()
    await soon(() => expect(pc.revision()).toBeGreaterThan(0))
    const link = async (ledger: string) => {
      const res = await app.request(`${BASE}/shares/${ledger}`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: '{"edit":true,"notes":false}' })
      return tokenOf(((await res.json()) as { shares: Shared[] }).shares.find((x) => x.ledgerId === ledger)!)
    }
    const [paint, tools] = [await link(pc.ledger('Paint')), await link(pc.ledger('Tools'))]
    expect((await guest(paint).look()).list.open[0].title).toBe('white')
    const says = { status: 404, error: 'This list is no longer shared.', gone: true }
    const all = async (t: string) => [await guest(t).look(), await guest(t).wait('x'), await guest(t).act({ act: 'add', text: 'x', key: key() }), await guest(t).act({ act: 'tick', id: 'x' })]
    // Folded into another, as it is deleted into it: its tasks are not to be had by its old link, nor the other ledger.
    pc.act({ type: 'ledger/merge', from: pc.ledger('Paint'), into: pc.ledger('Tools') } as Action)
    if (pc.state.ledgers.some((l) => l.name === 'Paint')) pc.act({ type: 'ledger/delete', id: pc.ledger('Paint') } as Action)
    await pc.push()
    expect(pc.state.ledgers.map((l) => l.name)).toEqual(['Tools'])
    for (const r of await all(paint)) expect(r).toEqual(says)
    for (const t of ['A'.repeat(32), '', 'x', `${tools.slice(0, 31)}`, "' OR 1=1 --"]) for (const r of await all(t)) expect(r).toEqual(says)
    pc.stop()
    await pool.query('DELETE FROM users WHERE id = $1', [other])
    for (const r of await all(tools)) expect(r).toEqual(says)
  })
  it('asks the database for a wrong link as for any, so that both take as long', async () => {
    const asked = vi.spyOn(pool, 'query')
    await guest('not a token').look()
    const wrong = asked.mock.calls.map((c) => c[0])
    asked.mockClear()
    await guest('B'.repeat(32)).look()
    expect(asked.mock.calls.map((c) => c[0])).toEqual(wrong)
    expect(wrong).toHaveLength(1)
  })
  it('is what another site has a browser send, or what is too long', async () => {
    const sam = guest(tokenOf(await share()), 'Sam')
    const before = await states(user)
    const add = { act: 'add', text: 'x', key: key() }
    for (const more of [{ origin: 'https://evil.test' }, { origin: '' }, { 'sec-fetch-site': 'cross-site' }, { 'content-type': 'text/plain' }] as Record<string, string>[]) expect((await sam.act(add, more)).status).toBe(403)
    expect((await sam.act({ ...add, text: 'x'.repeat(5000) })).status).toBe(413)
    expect((await states(user)).revision).toBe(before.revision)
    // As long as may be, it is cut as any title is.
    expect((await sam.act({ ...add, text: 'y'.repeat(900) })).list.open.at(-1).title).toHaveLength(300)
  })
  it('is too much at once, from one address and by one link, looking and changing each for itself', async () => {
    const t = tokenOf(await share())
    const [ip, other] = [address(), address()]
    const look = (from: string, token = t) => app.request(`${BASE}/list/now`, { headers: { 'x-list': token, 'x-real-ip': from } })
    for (let i = 0; i < MOST.reads; i++) await look(ip, 'wrong')
    expect((await look(ip)).status).toBe(429)
    expect((await look(other)).status).toBe(200)
    const busy = guest(t, 'Sam', ip)
    for (let i = 0; i < MOST.writes; i++) expect((await busy.act({})).status).toBe(400)
    expect((await busy.act({ act: 'tick', id: 'x' })).status).toBe(429)
    // The rest of what one link takes, from as many addresses as it likes.
    const codes = new Set<number>()
    for (let i = 0; i < MOST.writesByLink; i++) codes.add((await guest(t, 'Sam', `198.51.100.${i % 200}`).act({})).status)
    expect([...codes]).toEqual([400, 429])
    await owner('DELETE', `/shares/${home.ledger('Groceries')}`)
  })
  it(`is more than ${ADDED_A_DAY} added in a day, or more than ${SHOWN_MOST} shown`, async () => {
    const link = await share()
    const sam = guest(tokenOf(link), 'Sam')
    await pool.query('UPDATE shares SET added = $2 WHERE token = $1', [tokenOf(link), ADDED_A_DAY - 1])
    const last = await sam.act({ act: 'add', text: 'the last one today', key: key() })
    expect(last.status).toBe(200)
    expect(await sam.act({ act: 'add', text: 'one more', key: key() })).toMatchObject({ status: 429, error: expect.stringContaining('200') })
    // Ticking goes on, and the next day so does adding.
    expect((await sam.act({ act: 'tick', id: last.list.open.at(-1).id })).status).toBe(200)
    await pool.query("UPDATE shares SET added_on = CURRENT_DATE - 1 WHERE token = $1", [tokenOf(link)])
    expect((await sam.act({ act: 'add', text: 'the next day', key: key() })).status).toBe(200)
    home.act(...Array.from({ length: SHOWN_MOST }, (_, i): Action => ({ type: 'entry/capture', text: `groceries: thing ${i}` })))
    // It heard of more than ten in this minute, and looks less often by itself: what it sends brings the rest.
    await home.push()
    await soon(() => expect(home.task('the next day')).toBeDefined())
    await home.push()
    const { list } = await sam.look()
    expect([list.open.length, list.more > 0]).toEqual([SHOWN_MOST, true])
  })
  it('leaves no word of a task in the log, whatever goes wrong', async () => {
    const link = await share()
    const said: string[] = []
    for (const how of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, how).mockImplementation((...x) => void said.push(x.map(String).join(' ')))
    const sam = guest(tokenOf(link), 'Sam')
    await sam.act({ act: 'add', text: 'something secret', key: key() })
    vi.spyOn(pool, 'connect').mockRejectedValueOnce(Object.assign(new Error('failed on: something secret'), { name: 'DatabaseError' }))
    expect((await sam.act({ act: 'add', text: 'something secret', key: key() })).status).toBe(500)
    expect(said).toEqual(['[share] an act failed: DatabaseError'])
  })
})
