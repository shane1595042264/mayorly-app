import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { serve, type ServerType } from '@hono/node-server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { entryEditShape, newEntryShape } = await import('./connector/tools.js')
const { emptyState, reduce } = await import('./connector/core.js')
const { signature } = await import('./hooks.js')
const { makeUser } = await import('./test/flow.js')

// docs/api.md is what somebody types off, so its lines are run here as they stand there, by a real shell with a real
// curl, against this very server; what it shows of an answer has to be in the answer, and nothing it leaves out unsaid.

const guide = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const blocks = [...guide.matchAll(/^```(\w+)\n([\s\S]*?)^```$/gm)].map((m) => ({ kind: m[1], text: m[2] }))
const lines = blocks.filter((b) => b.kind === 'sh')
const shown = (has: string) => JSON.parse(blocks.find((b) => b.kind === 'json' && b.text.includes(has))!.text) as Record<string, any>

let server: ServerType
let env: Record<string, string> = {}
let user = ''
const state = async () => (await pool.query<{ state: ReturnType<typeof emptyState> }>('SELECT state FROM states WHERE user_id = $1', [user])).rows[0].state
const run = (line: string) => new Promise<Record<string, any>>((done, fail) => execFile('sh', ['-c', line.replace(/\bcurl /, 'curl -sS ')], { env: { ...process.env, ...env } }, (err, out, said) => (err ? fail(new Error(said)) : done(JSON.parse(out)))))
const block = (has: string) => run(lines.find((b) => b.text.includes(has))!.text)

beforeAll(async () => {
  user = await makeUser()
  const now = Date.now()
  let s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers.push({ id: 'L-home', name: 'Home', code: 'HOM', criterion: 'The house', glyph: 'house', handWritten: true, createdAt: now })
  let n = 0
  for (const text of ['write the report', 'HOM: Water the ferns #garden by today']) s = reduce(s, { type: 'entry/capture', text }, { now, newId: () => `t-${++n}`, random: () => 0.5, device: 'mac' }).state
  await pool.query('INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2)', [user, JSON.stringify(s)])
  await new Promise<void>((up) => { server = serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch }, () => up()) })
  const made = await app.request('/api/tokens', { method: 'POST', headers: { authorization: `Bearer ${await issueToken(user, 0)}` }, body: '{"name":"Guide","change":true}' })
  env = { MAYORLY: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, MAYORLY_TOKEN: ((await made.json()) as { token: string }).token, ID: s.entries[1].id }
})
afterAll(() => void server.close())

describe('docs/api.md', () => {
  it('has lines that do what it says they do', async () => {
    const all: Record<string, any>[] = []
    for (const l of lines) all.push(await run(l.text))
    expect(all.length).toBeGreaterThanOrEqual(12)
    for (const [i, a] of all.entries()) expect(a.error, lines[i].text).toBeUndefined()
    const s = await state()
    const titles = s.entries.map((e) => e.title)
    expect(titles).toEqual(expect.arrayContaining(['water the ferns', 'Book the dentist', 'dishes', 'mop the floor', 'buy boxes', 'Call the movers']))
    expect(s.entries.find((e) => e.title === 'water the ferns')).toMatchObject({ notes: 'The big one too.', tags: ['garden'], ledgerId: 'L-home' })
    // The one it changed, cleared, opened again and threw away.
    expect(s.trash).toMatchObject([{ id: env.ID, tags: ['garden', 'phone'], notes: 'Ask for the morning.', doneAt: null }])
  })

  it('shows answers as they are', async () => {
    await run('curl -X POST "$MAYORLY/tasks/$ID/reopen" -H "Authorization: Bearer $MAYORLY_TOKEN"')
    const list = await run('curl "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN"')
    const [real, told] = [list.tasks.find((t: { id: string }) => t.id === env.ID), shown('"position"').tasks[0]]
    expect(Object.keys(told).sort()).toEqual(Object.keys(real).sort())
    expect(told.watch_stream).toBe(real.watch_stream)
    const many = await block('move-in-2030')
    expect(Object.keys(shown('"made"')).sort()).toEqual(Object.keys(many).sort())
    expect(many.results[2]).toEqual(shown('"made"').results[2])
    expect(many).toMatchObject({ made: 0, refused: 1 })
    expect(Object.keys(await block('Book the dentist')).sort()).toEqual(Object.keys(shown('4a1c...')).sort())
    const reader = await app.request('/api/tokens', { method: 'POST', headers: { authorization: `Bearer ${await issueToken(user, 0)}` }, body: '{"name":"Board","change":false}' })
    const no = await run(`curl "$MAYORLY/tasks" -H "Authorization: Bearer ${((await reader.json()) as { token: string }).token}" -d x`)
    expect(no).toEqual(shown('"read_only"'))
  })

  it('names every field there is to change, and none that is not there', () => {
    const table = guide.slice(guide.indexOf('## Changing'), guide.indexOf('Clear it when it is done'))
    const named = new Set([...table.matchAll(/^\| (`[^|]+)\|/gm)].flatMap((m) => [...m[1].matchAll(/`(\w+)`/g)].map((x) => x[1])).concat(table.includes('`skip`') ? 'skip' : []))
    const real = Object.keys(entryEditShape.shape)
    expect([...named].sort()).toEqual(real.sort())
    // What a new one may have is told by leaving out those that go by what is there.
    for (const x of real) if (!(x in newEntryShape.shape)) expect(x).toMatch(/^(add|append|remove)_|^(un)?check$/)
  })

  it('says how a call is known to be Mayorly\'s in a way that works', () => {
    const js = blocks.find((b) => b.kind === 'js')!.text.replace(/^import .*$/m, '')
    const { createHmac, timingSafeEqual } = process.getBuiltinModule('node:crypto')
    const check = new Function('createHmac', 'timingSafeEqual', `${js}; return fromMayorly`)(createHmac, timingSafeEqual) as (h: string, body: string, secret: string) => boolean
    const body = '{"events":[]}'
    expect(check(signature('mhs_a', body), body, 'mhs_a')).toBe(true)
    expect(check(signature('mhs_b', body), body, 'mhs_a')).toBe(false)
    expect(check(signature('mhs_a', body), `${body} `, 'mhs_a')).toBe(false)
    expect(check(signature('mhs_a', body, Date.now() - 3_600_000), body, 'mhs_a')).toBe(false)
  })

  it('has nothing of a real account in it', () => {
    expect(guide).not.toMatch(/may_[\w-]{10}|mhs_[\w-]{10}|—/)
  })
})
