import { describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { stored } = await import('./stored.js')
const { BASE, makeUser } = await import('./test/flow.js')

const TOMATO = '\u{1f345}'
const half = TOMATO[0]
const wellFormed = (text: string) => { try { encodeURIComponent(text); return true } catch { return false } }

describe('a document as the database takes it', () => {
  it('is itself, emoji and all', () => {
    const doc = { title: `Sauce ${TOMATO}`, notes: 'a \\ud83c typed out, "quoted"\n', n: [1, null, true] }
    expect(stored(doc)).toBe(JSON.stringify(doc))
  })

  it('goes without half of an emoji and the character 0, wherever they are', () => {
    const doc = { title: `Sauce ${half}`, other: [`${TOMATO[1]} b`, { deep: `a\0b${TOMATO}` }] }
    const text = stored(doc)
    expect(JSON.parse(text)).toEqual({ title: 'Sauce ', other: [' b', { deep: `ab${TOMATO}` }] })
    expect(wellFormed(JSON.parse(text).other[1].deep)).toBe(true)
    // Either alone, too.
    expect([stored({ a: 'x\0' }), stored({ a: `x${half}` }), stored({ a: `${TOMATO[1]}x` })]).toEqual(['{"a":"x"}', '{"a":"x"}', '{"a":"x"}'])
  })

  it('so a push that holds one is taken, not refused for good', async () => {
    const user = await makeUser()
    const headers = { Authorization: `Bearer ${await issueToken(user, 0)}`, 'Content-Type': 'application/json' }
    const put = (baseRevision: number, state: unknown) => app.request(`${BASE}/sync/state`, { method: 'PUT', headers, body: JSON.stringify({ baseRevision, state, device: 'mac' }) })
    expect((await put(0, { schema: 1, title: `half ${half}`, zero: 'a\0b' })).status).toBe(200)
    // An older app's log, with an empty interval beside the one that starts with it, one inside the run, and one on its own.
    const at = (start: number, end: number | null) => ({ id: `${start}-${end}`, start, end })
    expect((await put(1, { schema: 1, segments: [at(0, 0), at(1, 5), at(5, 5), at(5, null), at(9, 9)] })).status).toBe(200)
    const { state } = (await pool.query<{ state: { segments: { id: string }[] } }>('SELECT state FROM states WHERE user_id = $1', [user])).rows[0]
    expect(state.segments.map((x) => x.id)).toEqual(['0-0', '1-5', '5-null'])
  })
})
