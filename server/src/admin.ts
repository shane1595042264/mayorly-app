import type { Context, Hono, Next } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { pool } from './db.js'
import { requireAuth, type AuthVars } from './auth.js'
import { readAdminCosts } from './costs.js'
import { houseKey, houseProvider, lookAgain as askKeyAgain } from './house.js'
import { GOOD_STATUSES, GRACE_MS } from './premium.js'
import { lookAgain, saleNow } from './sale.js'
import { premiumCents } from './stripe.js'

// Who is given Premium, and the page that says so. The admins are named by email in
// ADMIN_EMAILS (comma separated, set on the server, never in the code); members are the emails an
// admin added (ai_members), kept by email so someone can be added before they sign up, and
// matched to an account by its email whatever way it signed in (Google, Apple). An admin is
// always a member. Nothing else about anyone is shown: email, name, when they joined, how many
// free filings they used while there were any.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_LIST = 2000

export const admins = (): string[] =>
  (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

export const isAdminEmail = (email: string | null | undefined) => !!email && admins().includes(email.toLowerCase())

export interface Standing {
  email: string | null
  admin: boolean
  /** Given Premium: an admin, or an email an admin added. */
  unlimited: boolean
}

export async function standingOf(userId: string): Promise<Standing> {
  const { rows } = await pool.query<{ email: string; member: boolean }>(
    `SELECT u.email, EXISTS (SELECT 1 FROM ai_members m WHERE m.email = lower(u.email)) AS member FROM users u WHERE u.id = $1`,
    [userId],
  )
  const row = rows[0]
  if (!row) return { email: null, admin: false, unlimited: false }
  const admin = isAdminEmail(row.email)
  return { email: row.email, admin, unlimited: admin || row.member }
}

export async function requireAdmin(c: Context<{ Variables: AuthVars }>, next: Next) {
  const { admin } = await standingOf(c.get('userId'))
  if (!admin) return c.json({ error: 'Admins only' }, 403)
  await next()
}

export interface Person {
  email: string
  name: string | null
  /** Has an account; false for an email added before its owner signed up. */
  signedUp: boolean
  /** Free filings used on Mayorly's key, while there were any. */
  uses: number
  joinedAt: string | null
  admin: boolean
  /** When an admin made this email a member; null for an admin from ADMIN_EMAILS. */
  addedAt: string | null
}

export function mountAdmin(app: Hono<{ Variables: AuthVars }>) {
  /** Everyone, split into the members (given Premium) and the rest. */
  app.get('/admin/people', requireAuth, requireAdmin, async (c) => {
    const adminList = admins()
    const { rows } = await pool.query<{ email: string; name: string | null; uses: number | null; joined_at: Date | null; added_at: Date | null; signed_up: boolean }>(
      `SELECT lower(u.email) AS email, u.name, u.ai_uses AS uses, u.created_at AS joined_at, m.added_at, true AS signed_up
         FROM users u LEFT JOIN ai_members m ON m.email = lower(u.email)
       UNION ALL
       SELECT m.email, NULL, NULL, NULL, m.added_at, false
         FROM ai_members m WHERE NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = m.email)
       ORDER BY joined_at DESC NULLS FIRST
       LIMIT ${MAX_LIST}`,
    )
    const seen = new Set<string>()
    const people: Person[] = rows
      .filter((r) => (seen.has(r.email) ? false : (seen.add(r.email), true)))
      .map((r) => ({
        email: r.email,
        name: r.name,
        signedUp: r.signed_up,
        uses: r.uses ?? 0,
        joinedAt: r.joined_at ? r.joined_at.toISOString() : null,
        admin: adminList.includes(r.email),
        addedAt: r.added_at ? r.added_at.toISOString() : null,
      }))
    // An admin who has not signed up yet is still listed, as a member.
    for (const email of adminList) {
      if (!seen.has(email)) people.push({ email, name: null, signedUp: false, uses: 0, joinedAt: null, admin: true, addedAt: null })
    }
    const members = people.filter((p) => p.admin || p.addedAt)
    const others = people.filter((p) => !p.admin && !p.addedAt)
    return c.json({ members, others, truncated: rows.length >= MAX_LIST })
  })

  app.get('/admin/costs', requireAuth, requireAdmin, async (c) => {
    c.header('Cache-Control', 'no-store')
    await Promise.all([lookAgain(), askKeyAgain()])
    const { is, said } = saleNow()
    return c.json(await readAdminCosts(houseProvider(), houseKey(), { sale: is, said, cents: premiumCents(), goodStatuses: GOOD_STATUSES, graceMs: GRACE_MS }))
  })

  app.post('/admin/members', requireAuth, requireAdmin, bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!EMAIL.test(email) || email.length > 320) return c.json({ error: 'That is not an email address' }, 400)
    const by = (await standingOf(c.get('userId'))).email
    await pool.query('INSERT INTO ai_members (email, added_by) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING', [email, by])
    console.log('[admin] member added')
    return c.json({ ok: true })
  })

  app.delete('/admin/members/:email', requireAuth, requireAdmin, async (c) => {
    const email = decodeURIComponent(c.req.param('email')).trim().toLowerCase()
    if (isAdminEmail(email)) return c.json({ error: 'An admin is always a member; change ADMIN_EMAILS on the server instead' }, 400)
    await pool.query('DELETE FROM ai_members WHERE email = $1', [email])
    console.log('[admin] member removed')
    return c.json({ ok: true })
  })
}
