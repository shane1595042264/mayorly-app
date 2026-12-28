import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crashReport } from '../../src/shared/crash'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { crashOf, dropOldCrashes, frameOf } = await import('./crash.js')
const { pool } = await import('./db.js')
const { BASE, makeUser } = await import('./test/flow.js')

let from = 0
/** Each from an address of its own, unless it is said whose. */
const send = (body: unknown, address = `10.0.0.${++from}`) =>
  app.request(`${BASE}/crash`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': address }, body: typeof body === 'string' ? body : JSON.stringify(body) })

const STACK = `TypeError: Cannot read properties of undefined (reading 'call the dentist about Pat')
    at Engine.run (file:///Users/pat/Applications/Mayorly.app/Contents/Resources/app.asar/out/main/index.js:1204:17)
    at async Object.<anonymous> (C:\\Users\\Pat Fern\\AppData\\Local\\Mayorly\\out\\main\\index.js:88:3)
    at new Store [as made] (file:///Users/pat/index.js?token=abc:7:1)
    at Array.map (<anonymous>)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
    at file:///Users/pat/x.js:9:9`
const crash = (over: Record<string, unknown> = {}) => ({ version: '0.1.250', commit: '09889c5', platform: 'mac', name: 'TypeError', stack: STACK, ...over })

beforeEach(async () => {
  await pool.query('DELETE FROM crashes')
})

const seen = async () => {
  const admin = await makeUser('founder@example.com').catch(async () => (await pool.query<{ id: string }>("SELECT id FROM users WHERE email = 'founder@example.com'")).rows[0].id)
  const res = await app.request(`${BASE}/crash`, { headers: { Authorization: `Bearer ${await issueToken(admin, 0)}` } })
  expect(res.status).toBe(200)
  return ((await res.json()) as { crashes: Record<string, any>[] }).crashes
}

describe('what is kept of a crash', () => {
  it('is where in the code it was, and never the message, a path or a word that is no name', () => {
    const c = crashOf(crash({ message: 'water the ferns', user: 'pat@example.com' }))!
    expect(c).toEqual({
      version: '0.1.250', commit: '09889c5', platform: 'mac', name: 'TypeError',
      stack: ['Engine.run index.js:1204:17', 'async Object.<anonymous> index.js:88:3', 'new Store index.js:7:1', 'Array.map native', 'process.processTicksAndRejections node:internal/process/task_queues:105:5', '? x.js:9:9'],
    })
    expect(JSON.stringify(c)).not.toMatch(/pat|dentist|Users|fern|token/i)
  })

  it('is all of what an app sends, which has thrown the rest away already', () => {
    const e = Object.assign(new TypeError('call the dentist about Pat'), { stack: STACK })
    const sent = crashReport(e, { version: '0.1.250', commit: '09889c5' }, 'mac')
    expect(JSON.stringify(sent)).not.toMatch(/dentist|Users|fern|token/i)
    expect(crashOf(sent)).toEqual(crashOf(crash()))
  })

  it('reads the phone\'s stacks as well', () => {
    expect(['run@capacitor://localhost/assets/index-a1b2.js:12:3456', '@capacitor://localhost/assets/index-a1b2.js:1:2', 'global code@capacitor://localhost/index.html:3', 'map@[native code]'].map(frameOf)).toEqual([
      'run index-a1b2.js:12:3456', '? index-a1b2.js:1:2', '? index.html:3', 'map native',
    ])
  })

  it('takes no other line for a frame', () => {
    for (const line of ['TypeError: dishes', 'no mail for pat@example.com:12:3', 'ask pat@home.js:1:1', 'at the dentist', 'at 5 (see notes)', 'call(dentist)', '', 'water the ferns:3:4']) expect(frameOf(line)).toBeNull()
    // A function named after what somebody typed is a place without a name.
    expect(frameOf('at Object.call the dentist (file:///x/index.js:1:2)')).toBe('? index.js:1:2')
  })

  it('needs a version and a system it knows, and takes no phrase for a kind of error', () => {
    expect(crashOf(crash({ version: 'call the dentist' }))).toBeNull()
    expect(crashOf(crash({ platform: 'the kitchen' }))).toBeNull()
    expect(crashOf(null)).toBeNull()
    expect(crashOf([])).toBeNull()
    expect(crashOf(crash({ name: 'Call the dentist', commit: 'dishes', stack: 7 }))).toEqual({ version: '0.1.250', commit: null, platform: 'mac', name: 'Error', stack: [] })
    expect(crashOf(crash({ stack: Array(500).fill('    at a (x.js:1:1)').join('\n') }))!.stack).toHaveLength(30)
  })
})

describe('POST /crash', () => {
  it('takes one from anybody, and counts the same one', async () => {
    for (const platform of ['mac', 'mac', 'windows']) expect((await send(crash({ platform }))).status).toBe(200)
    // The same place reached another way is the same crash; another version's, or another place, is not.
    const deep = STACK + '\n    at later (file:///x/other.js:1:1)'
    await send(crash({ stack: deep }))
    await send(crash({ version: '0.1.251' }))
    await send(crash({ stack: '    at Sync.pull (index.js:4:4)' }))
    const all = await seen()
    expect(all.map((c) => [c.version, c.count, c.platforms, c.stack[0]]).sort()).toEqual([
      ['0.1.250', 1, ['mac'], 'Sync.pull index.js:4:4'],
      ['0.1.250', 4, ['mac', 'windows'], 'Engine.run index.js:1204:17'],
      ['0.1.251', 1, ['mac'], 'Engine.run index.js:1204:17'],
    ])
    expect(all[0].firstSeen).toMatch(/^\d{4}-/)
  })

  it('takes nothing long, nothing that is none, and only so many from one address', async () => {
    expect((await send(crash({ stack: 'x'.repeat(20_000) }))).status).toBe(413)
    expect((await send('not json')).status).toBe(400)
    const codes = []
    for (let i = 0; i < 22; i++) codes.push((await send(crash(), '10.9.9.9')).status)
    expect(codes.filter((s) => s === 200)).toHaveLength(20)
    expect(codes.slice(-2)).toEqual([429, 429])
    expect((await send(crash(), '10.9.9.8')).status).toBe(200)
  })

  it('is read by an admin alone', async () => {
    expect((await app.request(`${BASE}/crash`)).status).toBe(401)
    const auth = { Authorization: `Bearer ${await issueToken(await makeUser(), 0)}` }
    expect((await app.request(`${BASE}/crash`, { headers: auth })).status).toBe(403)
  })

  it('is forgotten ninety days after it was last seen', async () => {
    await send(crash())
    await send(crash({ version: '0.1.1' }))
    await pool.query("UPDATE crashes SET last_seen = now() - interval '91 days' WHERE version = '0.1.1'")
    expect(await seen()).toHaveLength(1)
    await dropOldCrashes()
    expect((await pool.query('SELECT version FROM crashes')).rows).toEqual([{ version: '0.1.250' }])
  })
})
