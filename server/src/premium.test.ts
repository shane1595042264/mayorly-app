import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { locked, premiumOf } from '../../src/shared/premium'

vi.mock('./db.js', () => import('./test/db.js'))
/** Leave the purse in house.ts at work. Only the provider is made up. */
const house = vi.hoisted(() => ({ fails: false, asked: [] as string[] }))
vi.mock('../../src/shared/ai/providers', async (real) => ({
  ...await real<typeof import('../../src/shared/ai/providers')>(),
  generate: async (_provider: string, _key: string, _model: string, q: { prompt: string }) => {
    house.asked.push(q.prompt)
    if (house.fails) throw new Error('busy')
    return { text: '{"code":"HOM"}', inputTokens: 2_000, outputTokens: 100 }
  },
}))
vi.mock('../../src/shared/ai/answer', async (real) => ({
  ...await real<typeof import('../../src/shared/ai/answer')>(),
  ask: async (_provider: string, _key: string, _model: string, q: { question: string }, tell: (b: unknown) => void) => {
    house.asked.push(q.question)
    if (house.fails) throw new Error('busy')
    tell({ kind: 'text', text: 'About 150 ' })
    tell({ kind: 'text', text: 'million km.' })
    return { inputTokens: 1_000, outputTokens: 200, searches: 1, end: 'whole' }
  },
}))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { BASE, makeUser } = await import('./test/flow.js')

const DAY = 86_400
const soon = (days: number) => Math.floor(Date.now() / 1000) + days * DAY

/** A Stripe of this test's own: what was asked of it, and the few things it holds. */
function madeUpStripe() {
  const calls: { method: string; path: string; form: Record<string, string>; once: string | null }[] = []
  const subs = new Map<string, Record<string, unknown>>()
  const sessions = new Map<string, Record<string, unknown>>()
  const events = new Map<string, Record<string, unknown>>()
  const prices: { id: string }[] = [], hooks: { url: string; status: string }[] = [], portals: { id: string; metadata: Record<string, string> }[] = []
  const down = { is: false }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    const u = new URL(url)
    if (u.host !== 'api.stripe.com') throw new Error(`nobody asks ${u.host} here`)
    if (init.headers.authorization !== 'Bearer rk_test_1') return new Response('{"error":{"code":"api_key_invalid"}}', { status: 401 })
    const path = u.pathname.replace('/v1', '')
    const form = Object.fromEntries(init.method === 'GET' ? u.searchParams : new URLSearchParams(init.body))
    calls.push({ method: init.method, path, form, once: init.headers['idempotency-key'] ?? null })
    if (down.is) return new Response('{"error":{"code":"down"}}', { status: 503 })
    const answer = (x: unknown) => (x ? Response.json(x) : new Response('{"error":{"code":"resource_missing"}}', { status: 404 }))
    if (path === '/events') return answer({ data: [] })
    if (path === '/prices' && init.method === 'GET') return answer({ data: prices })
    if (path === '/products') return answer({ id: 'prod_1' })
    if (path === '/prices') return prices.push({ id: 'price_1' }), answer(prices[0])
    if (path === '/webhook_endpoints' && init.method === 'GET') return answer({ data: hooks })
    if (path === '/webhook_endpoints') return hooks.push({ url: form.url, status: 'enabled' }), answer({ id: 'we_1' })
    if (path === '/billing_portal/configurations' && init.method === 'GET') return answer({ data: portals })
    if (path === '/billing_portal/configurations') return portals.push({ id: 'bpc_1', metadata: { mayorly: form['metadata[mayorly]'] } }), answer(portals[0])
    if (path === '/billing_portal/sessions') return answer({ url: `https://billing.stripe.com/${form.customer}/${form.configuration}` })
    if (path === '/checkout/sessions') {
      const id = `cs_test_${String(sessions.size).padStart(10, '0')}`
      sessions.set(id, { id, status: 'open', subscription: null, user: form.client_reference_id })
      return answer({ id, url: `https://checkout.stripe.com/${id}` })
    }
    const [, kind, id] = path.split('/')
    if (kind === 'checkout') return answer(sessions.get(path.split('/')[3]))
    if (kind === 'subscriptions' && init.method === 'DELETE') Object.assign(subs.get(id) ?? {}, { status: 'canceled' })
    return answer({ subscriptions: subs, events }[kind]?.get(id))
  }))
  return {
    calls, subs, down,
    /** Somebody pays on the page: the subscription is there, and the browser comes back with its id. */
    paid(user: string, more: Record<string, unknown> = {}) {
      const sub = { id: `sub_${subs.size + 1}`, object: 'subscription', status: 'active', customer: `cus_${user.slice(0, 4)}`, cancel_at_period_end: false, items: { data: [{ current_period_end: soon(30) }] }, metadata: { user }, ...more }
      subs.set(sub.id, sub)
      const s = [...sessions.values()].reverse().find((x) => x.user === user)
      if (s) Object.assign(s, { status: 'complete', subscription: sub.id })
      return { sub, session: s?.id as string }
    },
    says(sub: string) {
      const id = `evt_${String(events.size).padStart(10, '0')}`
      events.set(id, { id, type: 'customer.subscription.created', data: { object: { object: 'subscription', id: sub } } })
      return id
    },
  }
}

async function person(email?: string) {
  const id = await makeUser(email)
  const token = await issueToken(id, 0)
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const text = await res.text()
    return { status: res.status, text, body: text.startsWith('{') && !text.includes('\n') ? JSON.parse(text) : null }
  }
  return { id, call, premium: async () => premiumOf((await call('GET', '/premium')).body)! }
}
const reads = { system: 's', prompt: 'Water the ferns', maxTokens: 100 }
const hear = (id: unknown) => app.request(`${BASE}/premium/stripe`, { method: 'POST', body: JSON.stringify({ id, type: 'customer.subscription.updated', data: { object: { status: 'active' } } }) })

beforeEach(() => {
  Object.assign(house, { fails: false, asked: [] })
  vi.stubEnv('HOUSE_AI_KEY', 'sk-ant-made-up-for-testing')
  vi.stubEnv('HOUSE_AI_MODEL', 'claude-haiku-5-5')
  vi.stubEnv('STRIPE_SECRET_KEY', 'rk_test_1')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Premium', () => {
  it('gives no free filings even while nothing is sold', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '')
    const a = await person()
    const nobody = await (await app.request(`${BASE}/premium`)).json()
    expect(nobody).toMatchObject({ sells: false, on: false, price: '$5 a month' })
    expect(locked(await a.premium(), Date.now(), Date.now(), false)).toBe(false)
    expect((await a.call('POST', '/premium/checkout')).status).toBe(503)
    expect((await a.call('GET', '/ai/allowance')).body).toMatchObject({ used: 0, limit: 0, available: true, unlimited: false })
    expect((await a.call('POST', '/ai/generate', reads)).status).toBe(402)
    house.fails = true
    expect((await a.call('POST', '/ai/generate', reads)).status).toBe(402)
    expect((await a.call('GET', '/ai/allowance')).body.used).toBe(0)
    expect(house.asked).toEqual([])
  })

  it('is bought on Stripe\'s page, and on from the moment the browser comes back', async () => {
    const stripe = madeUpStripe()
    const a = await person(), b = await person()
    expect(locked(await a.premium(), Date.now(), Date.now(), false)).toBe(true)
    expect((await a.call('POST', '/ai/generate', reads)).status).toBe(402)
    expect((await a.call('GET', '/ai/allowance')).body.limit).toBe(0)

    const page = await a.call('POST', '/premium/checkout')
    expect(page.body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//)
    const sold = stripe.calls.find((c) => c.path === '/checkout/sessions')!.form
    expect(sold).toMatchObject({ mode: 'subscription', 'line_items[0][price]': 'price_1', client_reference_id: a.id, 'subscription_data[metadata][user]': a.id, 'managed_payments[enabled]': 'true' })
    expect(sold['subscription_data[trial_period_days]']).toBeUndefined()
    expect(stripe.calls.find((c) => c.path === '/prices' && c.method === 'POST')!.form).toMatchObject({ unit_amount: '500', currency: 'usd', 'recurring[interval]': 'month' })
    expect(stripe.calls.find((c) => c.path === '/products')!.form.description).toBe("Mayorly's own AI, on every device of the account, with nothing to set up.")
    expect(stripe.calls.find((c) => c.path === '/products')!.form.tax_code).toBe('txcd_10105003')

    // Come back without paying, nothing is on; paid, it is, before Stripe has said a word.
    const { session } = stripe.paid(a.id)
    const thanks = await app.request(`${BASE}/premium/thanks?s=${session}`)
    expect(await thanks.text()).toContain('Premium is on')
    const p = await a.premium()
    expect(p).toMatchObject({ on: true, via: 'paid', ends: false, late: false })
    expect(Date.parse(p.until!)).toBeGreaterThan(Date.now() + 29 * DAY * 1000)
    expect(locked(await b.premium(), Date.now(), Date.now(), false)).toBe(true)
    expect((await a.call('POST', '/premium/checkout')).status).toBe(409)
    // The second to buy finds the price there, and Stripe is told where to say things only once.
    await b.call('POST', '/premium/checkout')
    await vi.waitFor(() => expect(stripe.calls.filter((c) => c.path === '/webhook_endpoints' && c.method === 'POST')).toHaveLength(1))
    expect(stripe.calls.filter((c) => c.path === '/products')).toHaveLength(1)
  })

  it('goes by what Stripe says when asked, never by what is sent here', async () => {
    const stripe = madeUpStripe()
    const a = await person()
    // Whoever writes that somebody has paid is not believed: there is no such event, or it says something else.
    expect((await hear('evt_0000000099')).status).toBe(200)
    expect((await hear('cs_not_one')).status).toBe(400)
    expect((await a.premium()).on).toBe(false)

    const { sub } = stripe.paid(a.id)
    expect((await hear(stripe.says(sub.id))).status).toBe(200)
    expect((await a.premium()).on).toBe(true)
    // Ended by the person: on until what is paid is over, and it says so.
    Object.assign(sub, { cancel_at_period_end: true })
    await hear(stripe.says(sub.id))
    expect(await a.premium()).toMatchObject({ on: true, ends: true })
    Object.assign(sub, { status: 'past_due', cancel_at_period_end: false })
    await hear(stripe.says(sub.id))
    expect(await a.premium()).toMatchObject({ on: true, late: true, ends: false })
    Object.assign(sub, { status: 'canceled' })
    await hear(stripe.says(sub.id))
    expect((await a.premium()).on).toBe(false)
    // Bought again. What is said of the old one afterwards takes nothing away.
    const again = stripe.paid(a.id)
    await hear(stripe.says(again.sub.id))
    await hear(stripe.says(sub.id))
    expect((await a.premium()).on).toBe(true)
    // Stripe out of reach: it has to say it again.
    stripe.down.is = true
    expect((await hear(stripe.says(sub.id))).status).toBe(503)
  })

  it('logs each event by the type Stripe returned, with nothing identifying the buyer', async () => {
    const stripe = madeUpStripe(), a = await person('buyer@example.com')
    const { sub } = stripe.paid(a.id)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await hear(stripe.says(sub.id))
      await hear(stripe.says(sub.id))
      expect(log.mock.calls.filter(([line]) => line === '[premium] Stripe said customer.subscription.created')).toHaveLength(2)
      for (const part of ['subscription.updated', a.id, 'buyer@example.com', sub.customer, 'rk_test_1']) expect(JSON.stringify(log.mock.calls)).not.toContain(part)
    } finally {
      log.mockRestore()
    }
  })

  it('asks again by itself when the time is over and nothing was heard', async () => {
    const stripe = madeUpStripe()
    const a = await person()
    const { sub } = stripe.paid(a.id)
    await hear(stripe.says(sub.id))
    const past = async (days: number) => pool.query("UPDATE premium SET until = now() - make_interval(days => $2), seen_at = now() - interval '2 hours' WHERE user_id = $1", [a.id, days])
    await past(1)
    expect(Date.parse((await a.premium()).until!)).toBeGreaterThan(Date.now())
    // Stripe not to be reached: some days of grace, then no more.
    stripe.down.is = true
    await past(1)
    expect((await a.premium()).on).toBe(true)
    await past(4)
    expect((await a.premium()).on).toBe(false)
  })

  it('opens the page to look after it, and ends it with the account', async () => {
    const stripe = madeUpStripe()
    const a = await person()
    expect((await a.call('POST', '/premium/portal')).status).toBe(404)
    const { sub } = stripe.paid(a.id)
    await hear(stripe.says(sub.id))
    expect((await a.call('POST', '/premium/portal')).body.url).toBe(`https://billing.stripe.com/${sub.customer}/bpc_1`)
    await a.call('POST', '/premium/portal')
    expect(stripe.calls.filter((c) => c.path === '/billing_portal/configurations' && c.method === 'POST')).toHaveLength(1)
    // While Stripe cannot be told, the account stays, or it would go on being paid for.
    stripe.down.is = true
    expect((await a.call('DELETE', '/account')).status).toBe(503)
    stripe.down.is = false
    expect((await a.call('DELETE', '/account')).status).toBe(200)
    expect(stripe.subs.get(sub.id)!.status).toBe('canceled')
    expect((await pool.query('SELECT 1 FROM premium WHERE user_id = $1', [a.id])).rows).toHaveLength(0)
  })

  it('has a share of Mayorly\'s AI for each month, by what the answers cost', async () => {
    const stripe = madeUpStripe()
    const a = await person()
    await hear(stripe.says(stripe.paid(a.id).sub.id))
    expect((await a.call('POST', '/ai/generate', { ...reads, prompt: 'x'.repeat(100_000) })).status).toBe(200)
    const { ai } = await a.premium()
    // Two thousand in and a hundred out of Haiku 5.5: 250 millionths of a dollar.
    expect(ai).toEqual({ ready: true, used: 250, limit: 2_000_000 })
    await pool.query('UPDATE ai_months SET micro = 2000000 WHERE user_id = $1', [a.id])
    const no = await a.call('POST', '/ai/generate', reads)
    expect(no.status).toBe(402)
    expect(no.body.error).toContain('used up')
    // Another month begins with nothing used.
    await pool.query("UPDATE ai_months SET month = '2020-01' WHERE user_id = $1", [a.id])
    expect((await a.call('POST', '/ai/generate', reads)).status).toBe(200)
  })

  it('is given by whoever runs the server, without a limit', async () => {
    madeUpStripe()
    vi.stubEnv('ADMIN_EMAILS', 'maker@example.com')
    const maker = await person('maker@example.com')
    expect(await maker.premium()).toMatchObject({ on: true, via: 'given', until: null, ai: { limit: 0 } })
    expect((await maker.call('POST', '/ai/generate', reads)).status).toBe(200)
    const friend = await person('friend@example.com')
    expect((await friend.premium()).on).toBe(false)
    expect((await maker.call('POST', '/admin/members', { email: 'friend@example.com' })).status).toBe(200)
    expect(await friend.premium()).toMatchObject({ on: true, via: 'given' })
  })

  it('answers a question as it is written, a line for each bit', async () => {
    const stripe = madeUpStripe()
    const a = await person()
    vi.stubEnv('HOUSE_AI_MODEL', 'claude-sonnet-5-5')
    const q = { system: 'Answer.', question: 'How far is the sun?', before: [{ question: 'a', answer: 'b' }], web: true, how: 'quick' }
    expect((await a.call('POST', '/ai/ask', q)).status).toBe(402)
    await hear(stripe.says(stripe.paid(a.id).sub.id))
    const lines = (await a.call('POST', '/ai/ask', q)).text.trim().split('\n').map((l) => JSON.parse(l))
    expect(lines.map((l) => l.kind)).toEqual(['by', 'text', 'text', 'end'])
    expect(lines[3]).toMatchObject({ end: 'whole', model: 'claude-sonnet-5-5' })
    // Its tokens and one search.
    expect((await a.premium()).ai.used).toBe(1_000 * 2 + 200 * 10 + 14_000)
    house.fails = true
    expect((await a.call('POST', '/ai/ask', q)).text).toContain('"kind":"failed"')
    expect((await a.call('POST', '/ai/ask', { system: 'x' })).status).toBe(400)
  })
})
