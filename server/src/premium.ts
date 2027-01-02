import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Premium } from '../../src/shared/premium'
import { standingOf } from './admin.js'
import { requireAuth, type AuthVars } from './auth.js'
import { pool } from './db.js'
import { jsonOf } from './document.js'
import { houseReady, type Purse } from './house.js'
import { webUrl } from './hosts.js'
import { addressOf, limited, type Counts } from './limits.js'
import { heard, hook, known, onSale } from './sale.js'
import { beginTrial, HAD_PREMIUM, NO_TRIAL, trialFor, trialPurse } from './trial.js'
import { page } from './site.js'
import { checkout, portal, price, priceWords, selling, stripe, type Subscription } from './stripe.js'

// Premium (MAYOR-150; docs/premium.md): who has it, buying it and looking after it. It is paid on Stripe's own page and
// ended on Stripe's own page; here is only which account has which subscription and until when.
//
// A subscription is read from Stripe itself each time something is heard of it: as somebody comes back from paying
// (/premium/thanks), as Stripe says that one changed (/premium/stripe), and by itself once the time paid for is over. So
// what arrives here is never believed, only taken as a reason to ask, and needs no secret of its own.
//
// An admin has it, and an email an admin added (admin.ts). Who tries it for some days: trial.ts.

/** These have it. `past_due`: the last payment did not go through, and Stripe tries it again for some days. */
export const GOOD_STATUSES = ['active', 'trialing', 'past_due'] as const
const GOOD = new Set<string>(GOOD_STATUSES)
/** One whose time is over is asked about again, this often at most. */
const AGAIN_MS = 3_600_000
/** Stripe renews within minutes of the end; until it is known, it goes on for so long. */
export const GRACE_MS = 3 * 86_400_000
const HOUR_MS = 3_600_000
const BODY = 512 * 1024

interface Row { customer: string; subscription: string; status: string; until: Date | null; ends: boolean; seen_at: Date }

async function rowOf(userId: string): Promise<Row | null> {
  return (await pool.query<Row>('SELECT customer, subscription, status, until, ends, seen_at FROM premium WHERE user_id = $1', [userId])).rows[0] ?? null
}

/** How a subscription stands now, asked of Stripe and written down for the account it was bought for. */
async function take(id: string): Promise<string | null> {
  const sub = await stripe<Subscription>('GET', `/subscriptions/${encodeURIComponent(id)}`)
  const user = sub.metadata?.user ?? ''
  if (!/^[0-9a-f-]{36}$/.test(user)) return null
  const end = sub.cancel_at ?? Math.max(0, ...(sub.items?.data ?? []).map((i) => i.current_period_end ?? 0))
  // One that is over says nothing of another the same person has since.
  await pool.query(
    `INSERT INTO premium (user_id, customer, subscription, status, until, ends, seen_at)
     SELECT id, $2, $3, $4, to_timestamp($5::double precision), $6, now() FROM users WHERE id = $1
     ON CONFLICT (user_id) DO UPDATE SET customer = excluded.customer, subscription = excluded.subscription, status = excluded.status, until = excluded.until, ends = excluded.ends, seen_at = now()
     WHERE premium.subscription = excluded.subscription OR excluded.status = ANY($7)`,
    [user, sub.customer, sub.id, sub.status, end || null, !!sub.cancel_at_period_end || !!sub.cancel_at, [...GOOD]],
  )
  console.log(`[premium] a subscription is ${sub.status}`)
  return user
}

const over = (r: Row) => !!r.until && r.until.getTime() < Date.now()
const good = (r: Row | null) => !!r && GOOD.has(r.status) && (!r.until || r.until.getTime() + GRACE_MS > Date.now())

// ---- a month's share of Mayorly's own AI ----

/** What an account's answers may cost in a month, in millionths of a dollar. An admin has no limit, nor has whoever was given it. */
const share = () => {
  const cents = Number(process.env.PREMIUM_AI_CENTS?.trim() || 200)
  // 0 is nothing at all, and not the same as no limit.
  return Math.max(1, Math.round((cents >= 0 ? cents : 200) * 10_000))
}
const month = () => new Date().toISOString().slice(0, 7)

async function usedBy(userId: string): Promise<number> {
  return Number((await pool.query<{ micro: string }>('SELECT micro FROM ai_months WHERE user_id = $1 AND month = $2', [userId, month()])).rows[0]?.micro ?? 0)
}

/** Out of which the answer to one request is paid (house.ts): the trial's, this month's, or nobody counts. */
export function purseFor(userId: string, p: Premium): Purse {
  if (!p.on) throw new Error('No Premium')
  if (p.via === 'trial') return trialPurse(userId)
  const limit = p.ai.limit
  let when: string
  return {
    async hold(most) {
      when = month()
      if (!limit) return true
      // The first call of the month must fit as well.
      const { rows } = await pool.query(
        `INSERT INTO ai_months (user_id, month, micro) SELECT $1, $2, $3::bigint WHERE $3 <= $4::bigint
         ON CONFLICT (user_id, month) DO UPDATE SET micro = ai_months.micro + excluded.micro
         WHERE ai_months.micro + excluded.micro <= $4 RETURNING micro`, [userId, when, most, limit],
      )
      return !!rows.length
    },
    async settle(held, cost) {
      if (!limit) {
        if (cost) await pool.query(
          `INSERT INTO ai_months (user_id, month, uses, micro) VALUES ($1, $2, 1, $3)
           ON CONFLICT (user_id, month) DO UPDATE SET uses = ai_months.uses + 1, micro = ai_months.micro + excluded.micro`,
          [userId, when, cost],
        )
        return
      }
      // What it did cost, also where Google looked more up than was set aside: then the next one is refused.
      await pool.query(
        'UPDATE ai_months SET micro = micro - $3, uses = uses + $4 WHERE user_id = $1 AND month = $2',
        [userId, when, held - cost, Number(cost > 0)],
      )
    },
  }
}

/** How it stands for an account, or for nobody. `look`: Stripe may be asked where what is known is over; not while Siri waits. */
export async function premiumFor(userId: string | null, look = true): Promise<Premium> {
  if (look) await known()
  const nobody: Premium = { trial: null, sells: onSale(), on: false, via: null, until: null, ends: false, late: false, price: priceWords(), ai: { ready: houseReady(), used: 0, limit: 0 } }
  if (!userId) return nobody
  const [{ unlimited }, row, used] = await Promise.all([standingOf(userId), rowOf(userId), usedBy(userId)])
  let r = row
  if (look && r && selling() && GOOD.has(r.status) && over(r) && Date.now() - r.seen_at.getTime() > AGAIN_MS) {
    // Its time is over and Stripe has not been heard: it was renewed, or it was not.
    try {
      await take(r.subscription)
      r = await rowOf(userId)
    } catch (err) {
      console.error('[premium] could not ask how one stands:', err instanceof Error ? err.message : err)
    }
  }
  const paid = good(r)
  if (!paid && !unlimited) return trialFor(userId, nobody, !!r)
  const its = paid ? { via: 'paid' as const, until: r!.until?.toISOString() ?? null, ends: r!.ends, late: r!.status === 'past_due' } : { via: 'given' as const }
  return { ...nobody, on: true, ...its, ai: { ready: houseReady(), used, limit: unlimited ? 0 : share() } }
}

/** What is paid each month ends with the account, or it would go on being paid for nothing. Throws when Stripe could not be told. */
export async function endFor(userId: string): Promise<void> {
  const r = await rowOf(userId)
  if (!r || !selling() || !GOOD.has(r.status)) return
  try {
    await stripe('DELETE', `/subscriptions/${encodeURIComponent(r.subscription)}`)
  } catch (err) {
    // Ended there already.
    if ((err as { status?: number }).status !== 404) throw err
  }
}

const word = (title: string, text: string) => page(title, `<h1>${title}</h1><p class="lede">${text}</p>`)

export function mountPremium(app: Hono<{ Variables: AuthVars }>) {
  let hooked = false
  const buys: Counts = new Map(), trials: Counts = new Map(), told: Counts = new Map(), back: Counts = new Map()

  // Asked by whoever is signed in, for their account, and by anybody for whether it is sold and for how much.
  app.get('/premium', (c, next) => (c.req.header('authorization') ? requireAuth(c, next) : next()), async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json(await premiumFor(c.get('userId') ?? null))
  })

  app.post('/premium/trial', requireAuth, async (c) => {
    const userId = c.get('userId')
    if (limited(userId, buys, 20, HOUR_MS)) return c.json({ error: 'Try again in an hour' }, 429)
    if (limited(addressOf(c), trials, 5, 24 * HOUR_MS)) return c.json({ error: 'Try again tomorrow.' }, 429)
    await known()
    if (!houseReady() || !onSale()) return c.json({ error: NO_TRIAL }, 503)
    const error = (await standingOf(userId)).unlimited ? HAD_PREMIUM : await beginTrial(userId)
    if (error) return c.json({ error }, error === NO_TRIAL ? 503 : 409)
    return c.json(await premiumFor(userId))
  })

  app.post('/premium/checkout', requireAuth, async (c) => {
    if (!onSale()) return c.json({ error: 'Premium is not on sale yet' }, 503)
    const userId = c.get('userId')
    if (limited(userId, buys, 20, HOUR_MS)) return c.json({ error: 'Try again in an hour' }, 429)
    const r = await rowOf(userId)
    if (good(r)) return c.json({ error: 'This account has it already' }, 409)
    const { rows } = await pool.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [userId])
    try {
      const session = await checkout({
        'line_items[0][price]': await price(),
        client_reference_id: userId,
        // Somebody who had it before is the same customer, with their receipts in one place.
        ...(r ? { customer: r.customer } : { customer_email: rows[0]?.email ?? '' }),
        'subscription_data[metadata][user]': userId,
      })
      heard(null)
      if (!hooked) {
        hooked = true
        void hook()
      }
      return c.json({ url: session.url })
    } catch (err) {
      heard(err)
      console.error('[premium] no page to pay on:', err instanceof Error ? err.message : err)
      return c.json({ error: 'The page to pay on could not be opened. Try again in a moment.' }, 502)
    }
  })

  app.post('/premium/portal', requireAuth, async (c) => {
    const userId = c.get('userId')
    if (limited(userId, buys, 20, HOUR_MS)) return c.json({ error: 'Try again in an hour' }, 429)
    const r = await rowOf(userId)
    if (!r || !selling()) return c.json({ error: 'Nothing is paid for this account' }, 404)
    try {
      return c.json({ url: await portal(r.customer, webUrl()) })
    } catch (err) {
      console.error('[premium] no page to look after it on:', err instanceof Error ? err.message : err)
      return c.json({ error: 'The page could not be opened. Try again in a moment.' }, 502)
    }
  })

  // Where the browser comes back to from paying. The account has it from this moment, before Stripe says so by itself.
  app.get('/premium/thanks', async (c) => {
    c.header('Cache-Control', 'no-store')
    const id = c.req.query('s') ?? ''
    if (!selling() || !/^cs_\w{10,200}$/.test(id) || limited(addressOf(c), back, 30)) return c.html(word('Go back to Mayorly', 'It shows how your Premium stands.'))
    try {
      const s = await stripe<{ status: string; subscription: string | null }>('GET', `/checkout/sessions/${id}`)
      if (s.status === 'complete' && s.subscription && (await take(s.subscription))) return c.html(word('Premium is on', 'Thank you. Go back to Mayorly: it is on for every device of your account. Your receipt comes by mail.'))
    } catch (err) {
      console.error('[premium] coming back from paying:', err instanceof Error ? err.message : err)
    }
    return c.html(word('Go back to Mayorly', 'If you have paid, Premium is on within a minute. If not, nothing was charged.'))
  })
  app.get('/premium/back', (c) => c.html(word('Go back to Mayorly', 'You can close this page.')))

  // Stripe says that something changed. What it says is not read, only which event it was: that one is asked for.
  app.post('/premium/stripe', bodyLimit({ maxSize: BODY }), async (c) => {
    if (!selling()) return c.json({ ok: true })
    if (limited(addressOf(c), told, 600)) return c.json({ error: 'Too many' }, 429)
    const id = (jsonOf(await c.req.text()) as { id?: unknown } | null)?.id
    if (typeof id !== 'string' || !/^evt_\w{8,200}$/.test(id)) return c.json({ error: 'Not an event' }, 400)
    try {
      const event = await stripe<{ type: string; data?: { object?: { object?: string; id?: string } } }>('GET', `/events/${id}`)
      console.log(`[premium] Stripe said ${event.type}`)
      const o = event.data?.object
      if (o?.object === 'subscription' && o.id) await take(o.id)
      return c.json({ ok: true })
    } catch (err) {
      // There is no such event: somebody else wrote this. Anything else Stripe says again by itself.
      if ((err as { status?: number }).status === 404) return c.json({ ok: true })
      console.error('[premium] an event could not be looked up:', err instanceof Error ? err.message : err)
      return c.json({ error: 'Say it again later' }, 503)
    }
  })
}
