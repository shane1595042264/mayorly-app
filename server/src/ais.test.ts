import { describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { BASE, makeUser } = await import('./test/flow.js')

async function person() {
  const id = await makeUser()
  const token = await issueToken(id, 0)
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: res.status, body: (await res.json()) as any }
  }
  return { id, call }
}

describe('what the computers read of the AI plans', () => {
  it('keeps the last one of each computer, for this account alone', async () => {
    const a = await person()
    const b = await person()
    expect((await a.call('PUT', '/ais/mac', { name: 'Mac', report: { plans: [{ id: 'claude' }] } })).status).toBe(200)
    // Half an emoji in a name must not make the database refuse it.
    expect((await a.call('PUT', '/ais/pc', { name: 'PC \ud83d', report: { plans: [] } })).status).toBe(200)
    await a.call('PUT', '/ais/mac', { name: 'Mac', report: { plans: [{ id: 'gemini' }] } })
    const seen = (await a.call('GET', '/ais')).body.computers
    expect(seen.map((c: any) => [c.device, c.name, c.report.plans])).toEqual([['mac', 'Mac', [{ id: 'gemini' }]], ['pc', 'PC ', []]])
    expect(Math.abs(seen[0].at - Date.now())).toBeLessThan(60_000)
    expect((await b.call('GET', '/ais')).body.computers).toEqual([])
    await b.call('DELETE', '/ais/mac')
    await a.call('DELETE', '/ais/pc')
    expect((await a.call('GET', '/ais')).body.computers).toHaveLength(1)
  })

  it('holds eight computers and nothing older than a month, and wants a report and a session', async () => {
    const a = await person()
    for (let i = 0; i < 10; i++) {
      await a.call('PUT', `/ais/c${i}`, { name: `C${i}`, report: { n: i } })
      // Two within one millisecond have no order.
      await pool.query("UPDATE ai_reports SET at = at - interval '1 second' WHERE user_id = $1", [a.id])
    }
    expect((await a.call('GET', '/ais')).body.computers.map((c: any) => c.device)).toEqual(['c9', 'c8', 'c7', 'c6', 'c5', 'c4', 'c3', 'c2'])
    await pool.query("UPDATE ai_reports SET at = now() - interval '31 days' WHERE user_id = $1 AND device <> 'c9'", [a.id])
    expect((await a.call('GET', '/ais')).body.computers).toHaveLength(1)
    expect((await a.call('PUT', '/ais/c1', { name: 'x' })).status).toBe(400)
    expect((await app.request(`${BASE}/ais`)).status).toBe(401)
  })
})
