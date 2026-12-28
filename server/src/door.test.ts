import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MayorlyState } from '../../src/core/model'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { app } = await import('./app.js')
const { issueToken, revokeAll } = await import('./auth.js')
const { lineOf } = await import('./door.js')
const { BASE, makeUser } = await import('./test/flow.js')

let from = 0
const send = (path: string, body: string, type = 'application/json', method = 'POST') =>
  app.request(`${BASE}${path}`, { method, headers: { 'content-type': type, 'x-real-ip': `203.0.113.${++from % 250}` }, ...(method === 'GET' ? {} : { body }) })
const mine = async (session: string, path = '/add/address', method = 'POST') => (await (await app.request(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${session}` } })).json()) as { token: string | null }
const kept = async (user: string) => (await pool.query<{ state: MayorlyState; writer: string; revision: number }>('SELECT state, device AS writer, revision FROM states WHERE user_id = $1', [user])).rows[0]
const open = async () => {
  const user = await makeUser()
  const session = await issueToken(user, 0)
  const { token } = await mine(session)
  return { user, session, at: `/add/${token}`, token: token! }
}
afterEach(() => void vi.restoreAllMocks())

describe('what was sent, read', () => {
  it.each([
    ['application/json', '{"text":" water  the ferns ","notes":"two of them","from":"Shortcuts"}', { text: 'water the ferns', notes: 'two of them', from: 'Shortcuts', id: null }],
    ['application/json; charset=utf-8', '{"title":"Fix the gate","url":"https://example.com/a?b=1","id":17}', { text: 'Fix the gate', notes: 'https://example.com/a?b=1', from: '', id: '17' }],
    ['application/x-www-form-urlencoded', 'subject=Letter+from+the+bank&body=Sign+it%0Aand+send+it+back', { text: 'Letter from the bank', notes: 'Sign it\nand send it back', from: '', id: null }],
    ['text/plain', 'Buy towels\r\nthe big ones\nand soap', { text: 'Buy towels', notes: 'the big ones\nand soap', from: '', id: null }],
    ['', '{"text":"no type said"}', { text: 'no type said', notes: '', from: '', id: null }],
    // What curl says of a line nobody told it the type of.
    ['application/x-www-form-urlencoded', 'call the dentist', { text: 'call the dentist', notes: '', from: '', id: null }],
    ['application/json', '"a line alone"', { text: 'a line alone', notes: '', from: '', id: null }],
  ])('%s %s', (type, body, line) => expect(lineOf(type, body)).toEqual(line))

  it('is nothing where there is nothing to add', () => {
    for (const [type, body] of [['application/json', '{'], ['application/json', '[]'], ['application/json', '{"text":"  "}'], ['text/plain', ''], ['application/json', '{"text":{"a":1}}']]) expect(lineOf(type, body)).toBeNull()
  })

  it('cuts the end of a long note, never its link, and takes no link that is none', () => {
    const { notes } = lineOf('application/json', JSON.stringify({ text: 'x', notes: 'n'.repeat(5000), url: 'https://example.com/page' }))!
    expect([notes.length <= 2000, notes.endsWith('\nhttps://example.com/page')]).toEqual([true, true])
    expect(lineOf('application/json', '{"text":"x","url":"javascript:alert(1)"}')!.notes).toBe('')
  })
})

describe('an address that adds a task', () => {
  it('files the line as Capture does, with its day and its notes, and the devices hear who sent it', async () => {
    const { user, at } = await open()
    const res = await send(at, JSON.stringify({ text: 'Water the ferns by friday', url: 'https://example.com/ferns', from: 'My <b>form</b>' }))
    expect([res.status, await res.json()]).toEqual([200, { ok: true, title: 'Water the ferns', to: 'Tray', new: true }])
    const { state, writer } = await kept(user)
    expect(state.entries).toHaveLength(1)
    expect(state.entries[0]).toMatchObject({ title: 'Water the ferns', ledgerId: null, notes: 'https://example.com/ferns' })
    expect(state.entries[0].due).toBeGreaterThan(Date.now())
    expect(writer).toBe('connector:My bformb')
  })

  it('makes one task of one id, however often it is called', async () => {
    const { user, at } = await open()
    const twice = [await send(at, '{"text":"Pay the gas","id":"mail-1"}'), await send(at, '{"text":"Pay the gas","id":"mail-1"}'), await send(at, '{"text":"Pay the gas","id":"mail-2"}')]
    expect((await Promise.all(twice.map((r) => r.json()))).map((r) => (r as { new: boolean }).new)).toEqual([true, false, true])
    expect((await kept(user)).state.entries.map((e) => e.title)).toEqual(['Pay the gas', 'Pay the gas'])
  })

  it('gives nothing away and does nothing else', async () => {
    const { user, at, token } = await open()
    await send(at, '{"text":"Pay the gas"}')
    const before = (await kept(user)).revision
    const seen = await send(at, '', '', 'GET')
    expect(seen.status).toBe(200)
    // The same words for one there is and one there is not.
    expect(await seen.text()).toBe(await (await send(`/add/${'x'.repeat(32)}`, '', '', 'GET')).text())
    expect((await send(`/add/${'x'.repeat(32)}`, '{"text":"a"}')).status).toBe(404)
    expect((await send('/add/short', '{"text":"a"}')).status).toBe(404)
    expect((await send(at, '{}')).status).toBe(400)
    expect((await send(at, JSON.stringify({ text: 'a', notes: 'x'.repeat(200_000) }))).status).toBe(413)
    expect((await kept(user)).revision).toBe(before)
    // It is no sign-in: nothing else opens with it.
    expect((await app.request(`${BASE}/sync/state`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(401)
  })

  it('is one address an account until a new one is made, and ends with Sign out everywhere', async () => {
    const { user, session, at, token } = await open()
    expect((await mine(session)).token).toBe(token)
    expect((await mine(session, '/add/address', 'GET')).token).toBe(token)
    const { token: next } = await mine(session, '/add/address/rotate')
    expect(next).not.toBe(token)
    expect((await send(at, '{"text":"a"}')).status).toBe(404)
    expect((await send(`/add/${next}`, '{"text":"a"}')).status).toBe(200)
    await revokeAll(user)
    expect((await send(`/add/${next}`, '{"text":"a"}')).status).toBe(404)
  })

  it('stops a loop gone wrong', async () => {
    const { at } = await open()
    const all: number[] = []
    for (let i = 0; i < 122; i++) all.push((await send(at, `{"text":"line","id":"same"}`)).status)
    expect([all.filter((x) => x === 200).length, all.at(-1)]).toEqual([120, 429])
  })
})
