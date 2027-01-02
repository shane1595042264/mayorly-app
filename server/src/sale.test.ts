import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AdminCosts } from '../../src/shared/admin'
import { locked, premiumOf } from '../../src/shared/premium'

vi.mock('./db.js', () => import('./test/db.js'))
const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { look, onSale, refusal, saleNow, startSale } = await import('./sale.js')
const { COSTS, mountSite, UNSOLD } = await import('./site.js')
const { StripeError } = await import('./stripe.js')
const { BASE, makeUser } = await import('./test/flow.js')

/** What this test's Stripe says to a page to pay on, and what was asked of it. */
let says: () => Response = () => Response.json({ id: 'cs_live_1', livemode: true, url: 'https://checkout.stripe.com/1' })
let asked: { path: string; form: Record<string, string> }[] = []
const refuses = (status: number, error: Record<string, string>) => () => new Response(JSON.stringify({ error }), { status })
const opens = says
const description = "Mayorly's own AI, on every device of the account, with nothing to set up."
let product = description, hook = 'enabled', sent = 3, failures = 0, forbidden = false

beforeEach(() => {
  asked = []
  says = opens
  product = description
  hook = 'enabled'
  sent = 3
  failures = 0
  forbidden = false
  vi.stubEnv('STRIPE_SECRET_KEY', 'rk_live_madeup')
  vi.stubEnv('ADMIN_EMAILS', 'founder@example.com')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { method: string; body?: string }) => {
    const path = new URL(url).pathname.replace('/v1', '')
    const form = Object.fromEntries(init.method === 'GET' ? new URL(url).searchParams : new URLSearchParams(init.body))
    asked.push({ path, form })
    if (path === '/prices') return Response.json({ data: [{ id: 'price_1', product: 'prod_1' }] })
    if (path === '/products/prod_1') {
      if (form.description && forbidden) return refuses(403, {})()
      if (form.description) product = form.description
      return Response.json({ description: product })
    }
    if (path === '/webhook_endpoints') {
      if (forbidden) return refuses(403, {})()
      if (init.method === 'POST') hook = 'enabled'
      return Response.json({ data: hook ? [{ url: 'https://mayorly.test/premium/stripe', status: hook }] : [] })
    }
    if (path === '/events') return forbidden ? refuses(403, {})() : Response.json({ data: Array(form.delivery_success ? failures : sent).fill({}) })
    return path === '/checkout/sessions' ? says() : Response.json({})
  }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const call = async (email: string, method: string, path: string, body?: unknown) => {
  const token = await issueToken(await makeUser(email), 0)
  const res = await app.request(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return { status: res.status, body: await res.json() }
}

it('opens a page to pay on as somebody would, and ends it at once', async () => {
  await look()
  expect(saleNow()).toEqual({ is: 'on', said: null })
  expect(asked.map((a) => a.path)).toEqual(['/prices', '/products/prod_1', '/checkout/sessions', '/checkout/sessions/cs_live_1/expire', '/webhook_endpoints', '/events', '/events'])
  expect(asked[2].form).toMatchObject({ mode: 'subscription', 'line_items[0][price]': 'price_1', 'managed_payments[enabled]': 'true' })
  // It is nobody's: no account and no address.
  expect(Object.keys(asked[2].form).filter((k) => /customer|client_reference|metadata/.test(k))).toEqual([])
})

it('sells nothing while Stripe refuses the page to pay on: nothing is shut, and an admin reads why', async () => {
  says = refuses(400, { type: 'invalid_request_error', param: 'managed_payments[enabled]', message: 'Managed Payments is not enabled on your account.' })
  await look()
  expect(onSale()).toBe(false)
  expect(saleNow()).toEqual({ is: 'managed', said: 'Managed Payments is not enabled on your account.' })
  const p = await call('somebody@example.com', 'GET', '/premium')
  expect(p.body).toMatchObject({ sells: false, on: false })
  expect(locked(premiumOf(p.body), Date.now(), Date.now(), false)).toBe(false)
  expect((await call('another@example.com', 'GET', '/ai/allowance')).body).toMatchObject({ limit: 0 })
  expect(await call('buyer@example.com', 'POST', '/premium/checkout')).toMatchObject({ status: 503, body: { error: 'Premium is not on sale yet' } })
  // Turned on meanwhile: an admin's next look finds it, without waiting for the server's own.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
  says = opens
  expect(((await call('founder@example.com', 'GET', '/admin/costs')).body as AdminCosts).premium).toMatchObject({ sale: 'on', said: null })
  expect((await call('third@example.com', 'GET', '/premium')).body).toMatchObject({ sells: true })
})

it('has the log say whose sale it is, which no page of Stripe\'s does', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  for (const [type, words] of [['stripe', 'Stripe sells it in its own name'], ['self', 'in the name of whoever runs this server']] as const) {
    says = refuses(400, { message: 'Not finished.' })
    await look()
    says = () => Response.json({ id: 'cs_live_2', livemode: type === 'stripe', url: 'https://checkout.stripe.com/2', automatic_tax: { enabled: true, liability: { type } } })
    await look()
    const line = log.mock.calls.find(([s]) => s.includes(words))?.[0]
    expect(line).toContain(words)
    expect(line).toContain(type === 'stripe' ? ', with a live key' : ', with a test key, so no card is really charged')
  }
  log.mockRestore()
})

it('checks the address and failed events on every look, and logs only changes', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  hook = 'disabled'
  failures = 2
  product = 'The old words.'
  await look()
  expect(product).toBe(description)
  expect(log).toHaveBeenCalledWith('[premium] Stripe has our webhook, and somebody turned it off there')
  expect(log).toHaveBeenCalledWith('[premium] 2 of what was sent to the webhook in the last 30 days did not arrive')
  expect(asked.findLast((a) => a.path === '/events')?.form).toEqual({
    limit: '100', delivery_success: 'false', 'types[0]': 'customer.subscription.created', 'types[1]': 'customer.subscription.updated', 'types[2]': 'customer.subscription.deleted',
  })
  log.mockClear()
  await look()
  expect(log).not.toHaveBeenCalled()
  expect(asked.filter((a) => a.form.description)).toHaveLength(1)
  hook = ''
  failures = 0
  await look()
  expect(log).toHaveBeenCalledWith('[premium] Stripe did not have our webhook, and has it now')
  expect(log).toHaveBeenCalledWith('[premium] all that was sent to the webhook in the last 30 days arrived')
  expect(asked.filter((a) => a.form.url)).toHaveLength(1)
  await look()
  expect(log).toHaveBeenCalledWith('[premium] Stripe has our webhook, and it is turned on')
  // Nothing ever sent is not the same as all of it arrived.
  sent = 0
  await look()
  expect(log).toHaveBeenCalledWith('[premium] no subscription has changed in the last 30 days, so nothing was sent to the webhook')
  forbidden = true
  product = 'The old words.'
  await look()
  expect(onSale()).toBe(true)
  expect(log).toHaveBeenCalledWith('[premium] the key may not look at the webhook')
  expect(log).toHaveBeenCalledWith('[premium] the key may not look at what was sent to the webhook')
  expect(product).toBe('The old words.')
})

it('tells a key that may not, or is not known, from a Stripe that does not answer', async () => {
  says = refuses(403, { message: "The provided key 'rk_live_*****abcd' does not have the required permissions for this endpoint. Having the 'rak_checkout_session_write' permission would allow this request to continue." })
  await look()
  expect(saleNow()).toEqual({ is: 'rights', said: 'checkout session write' })
  // Down for a while: what was known stays.
  says = refuses(503, {})
  await look()
  expect(saleNow().is).toBe('rights')
  says = refuses(401, { message: 'Invalid API Key provided: rk_live_*****abcd' })
  await look()
  expect(saleNow()).toEqual({ is: 'key', said: null })
  says = opens
  await look()
  expect(onSale()).toBe(true)
  says = refuses(500, {})
  await look()
  expect(onSale()).toBe(true)
  // What it says of anything else goes to the admin without a part of the key in it.
  expect(refusal(new StripeError(400, 'parameter_invalid', 'No such thing for rk_live_abcd1234 here'))).toEqual({ is: 'other', said: 'No such thing for the key here' })
  expect(refusal(new Error('fetch failed'))).toBeNull()
})

it('has the home page say what is so', async () => {
  expect(readFileSync(join(process.cwd(), '..', 'src', 'site', 'index.html'), 'utf8')).toContain(COSTS)
  const dir = mkdtempSync(join(tmpdir(), 'mayorly-site-'))
  try {
    writeFileSync(join(dir, 'index.html'), `<!doctype html><p>${COSTS}</p>`)
    const site = new Hono()
    mountSite(site, 'https://mayorly.example', 'https://mayorly.example', dir, onSale)
    const home = async () => (await site.request('/')).text()
    await look()
    expect(await home()).toContain(COSTS)
    says = refuses(400, { param: 'managed_payments[enabled]' })
    await look()
    expect(await home()).toContain(UNSOLD)
    expect(await home()).not.toContain(COSTS)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('sells nothing by a test key on the server everybody uses, where a test card would open an AI that costs real money', async () => {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_madeup')
  await look()
  expect(onSale()).toBe(true)
  asked = []
  vi.stubEnv('RAILWAY_PROJECT_ID', 'p')
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  expect([onSale(), saleNow().is]).toEqual([false, 'off'])
  startSale()
  expect(said).toHaveBeenCalledWith("[premium] nobody can buy it: the key is one of Stripe's test keys, and this server is open to everybody")
  expect(asked).toEqual([])
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_madeup')
  expect(onSale()).toBe(true)
})
