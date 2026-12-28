import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { pool } from './db.js'
import { requireAuth, type AuthVars } from './auth.js'
import { stored } from './stored.js'

// What each computer of an account last read of its AI plans (MAYOR-137, src/shared/aireport.ts), so the phone can show it.
// Beside the document and no part of it: a reading is a figure of the moment, not something to merge. The last one a
// computer, eight computers at most, and none older than a month.

const COMPUTERS = 8
const KEEP = "interval '30 days'"

/** An account none of whose computers says anything any more: its last readings go after the month as well. */
export const dropOldReports = async (): Promise<void> => void (await pool.query(`DELETE FROM ai_reports WHERE at < now() - ${KEEP}`))

export function mountAis(app: Hono<{ Variables: AuthVars }>) {
  app.get('/ais', requireAuth, async (c) => {
    const { rows } = await pool.query<{ device: string; name: string; report: unknown; at: Date }>(
      `SELECT device, name, report, at FROM ai_reports WHERE user_id = $1 AND at > now() - ${KEEP} ORDER BY at DESC`, [c.get('userId')])
    return c.json({ computers: rows.map((r) => ({ device: r.device, name: r.name, report: r.report, at: r.at.getTime() })) })
  })

  app.put('/ais/:device', requireAuth, bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const device = c.req.param('device')
    const body = (await c.req.json().catch(() => null)) as { name?: unknown; report?: unknown } | null
    if (!body?.report || typeof body.report !== 'object' || Array.isArray(body.report) || device.length > 80) return c.json({ error: 'report required' }, 400)
    const userId = c.get('userId')
    await pool.query(
      `INSERT INTO ai_reports (user_id, device, name, report, at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id, device) DO UPDATE SET name = EXCLUDED.name, report = EXCLUDED.report, at = now()`,
      [userId, device, JSON.parse(stored(typeof body.name === 'string' ? body.name.slice(0, 60) : '')), stored(body.report)])
    await pool.query(
      `DELETE FROM ai_reports WHERE user_id = $1 AND (at < now() - ${KEEP} OR device NOT IN (SELECT device FROM ai_reports WHERE user_id = $1 ORDER BY at DESC LIMIT ${COMPUTERS}))`, [userId])
    return c.json({ ok: true })
  })

  app.delete('/ais/:device', requireAuth, async (c) => {
    await pool.query('DELETE FROM ai_reports WHERE user_id = $1 AND device = $2', [c.get('userId'), c.req.param('device')])
    return c.json({ ok: true })
  })
}
