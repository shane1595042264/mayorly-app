// npm run try:purchase [-- --open | --stub]. Only the return from Checkout needs to reach us from a browser.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { register } from 'node:module'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { serve } from '@hono/node-server'

const stub = process.argv.includes('--stub')
const say = (line) => process.stdout.write(`✓ ${line}\n`)
class Problem extends Error {}
function check(ok, why) { if (!ok) throw new Problem(why) }
function keyOf() {
  if (process.env.STRIPE_TEST_SECRET_KEY) return process.env.STRIPE_TEST_SECRET_KEY.trim()
  const git = spawnSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' })
  for (const root of [git.status === 0 && resolve(git.stdout.trim(), '..'), resolve('..')].filter(Boolean)) {
    const file = resolve(root, '.env.local')
    const line = existsSync(file) && readFileSync(file, 'utf8').match(/^[ \t]*STRIPE_TEST_SECRET_KEY[ \t]*=[ \t]*["']?([^"'\s#]+)/m)
    if (line) return line[1]
  }
}

let server, origin, app, stripe, user, checkout, session, ended = false, stopped = false
let step = 'reading the test key', calls = 0
const send = globalThis.fetch, local = randomUUID(), answer = 'The stand-in answered.'
const seconds = () => Math.floor(Date.now() / 1000)
const events = [], fake = { id: 'cs_test_0000000001', status: 'open', livemode: false, automatic_tax: { liability: { type: 'stripe' } } }
const sub = { object: 'subscription', id: 'sub_one', customer: 'cus_one', latest_invoice: 'in_one', status: 'active', cancel_at_period_end: false }
const invoice = { amount_paid: 500, currency: 'usd', total_taxes: [], hosted_invoice_url: 'https://invoice.stripe.com/stub', payments: { data: [{ payment: { payment_intent: 'pi_one' } }] } }
function pretend(method, path, form) {
  if (path === '/prices') return { data: [{ id: 'price_one' }] }
  if (path === '/checkout/sessions') {
    sub.metadata = { user: form['subscription_data[metadata][user]'] }
    return Object.assign(fake, { client_reference_id: form.client_reference_id, url: origin + '/pay', success_url: form.success_url.replace('{CHECKOUT_SESSION_ID}', fake.id) })
  }
  if (path === '/checkout/sessions/' + fake.id) return fake
  if (path === '/checkout/sessions/' + fake.id + '/expire') return Object.assign(fake, { status: 'expired' })
  if (path === '/webhook_endpoints') return { data: [{ url: origin + '/premium/stripe', status: 'enabled' }] }
  if (path === '/subscriptions/sub_one') {
    if (method === 'POST') sub.cancel_at_period_end = form.cancel_at_period_end === 'true'
    if (method === 'DELETE') sub.status = 'canceled'
    if (method !== 'GET') events.unshift({ id: `evt_0000000${events.length}`, type: 'customer.subscription.' + (method === 'POST' ? 'updated' : 'deleted'), data: { object: { ...sub } } })
    return sub
  }
  if (path === '/events') return { data: events.filter((e) => e.type === form.type) }
  if (path.startsWith('/events/')) return events.find((e) => path === '/events/' + e.id)
  if (path === '/invoices/in_one') return invoice
  if (path === '/payment_intents/pi_one') return { latest_charge: 'ch_one' }
  if (path === '/charges/ch_one') return { receipt_url: 'https://pay.stripe.com/stub', paid: true }
  if (path === '/billing_portal/configurations') return { data: [{ id: 'bpc_one', metadata: { mayorly: '1' } }] }
  if (path === '/billing_portal/sessions' && form.customer === sub.customer) return { url: 'https://billing.stripe.com/stub' }
  if (path === '/refunds' && form.charge === 'ch_one') return { status: 'succeeded', amount: 500 }
  if (path === '/customers/cus_one' && method === 'DELETE') return { deleted: sub.status === 'canceled' }
  throw new Problem('The Stripe stand-in did not recognise a request.')
}

async function guarded(url, init = {}) {
  const u = new URL(url), path = u.pathname.slice(3)
  if (u.origin === origin) return send(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(90_000) })
  if (u.origin === 'https://generativelanguage.googleapis.com' && u.pathname.endsWith(':generateContent')) {
    calls++
    return Response.json({ candidates: [{ content: { parts: [{ text: answer }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } })
  }
  check(u.origin === 'https://api.stripe.com' && u.pathname.startsWith('/v1/'), 'Blocked an unexpected destination.')
  const form = Object.fromEntries(init.method === 'GET' ? u.searchParams : new URLSearchParams(init.body))
  const res = stub ? Response.json(pretend(init.method, path, form)) : await send(url, { ...init, redirect: 'error' })
  // Keep the id even if the browser never comes back. Only this run's Checkout may be tidied up.
  if (res.ok && (path === '/checkout/sessions' || (checkout && path === '/checkout/sessions/' + checkout.id))) {
    const s = await res.clone().json()
    check(s.livemode === false && s.client_reference_id === user && /^cs_test_\w+$/.test(s.id), 'Checkout was not ours in test mode.')
    if (!checkout) checkout = s
    else if (s.id === checkout.id && s.status === 'complete') session = s
  }
  return res
}
async function page(address, name) {
  step = 'checking the ' + name
  for (let i = 0; i < 6; i++) {
    const u = new URL(address)
    check(u.protocol === 'https:' && /(^|\.)stripe\.com$/.test(u.hostname) && !u.port, 'Unexpected host for the ' + name + '.')
    const res = stub ? new Response(null, { status: /^https:\/\/(invoice|pay|billing)\.stripe\.com\/stub$/.test(u.href) ? 200 : 404 })
      : await send(u, { redirect: 'manual', signal: AbortSignal.timeout(20000) })
    await res.body?.cancel()
    if (res.status === 200) return say(`The ${name} answered 200.`)
    check(res.status >= 300 && res.status < 400 && res.headers.has('location'), `The ${name} answered ${res.status}.`)
    address = new URL(res.headers.get('location'), u)
  }
  throw new Problem('Too many redirects for the ' + name + '.')
}

async function start(key) {
  step = 'starting the local server'
  server = serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const u = new URL(req.url)
    if (stub && u.pathname === '/pay') return new Response('The stand-in pays this page itself.')
    const back = u.pathname === '/premium/back' || (u.pathname === '/premium/thanks' && checkout && u.searchParams.get('s') === checkout.id)
    return app && (back || req.headers.get('x-local') === local) ? app.fetch(req) : new Response(null, { status: 404 })
  } })
  await once(server, 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
  Object.assign(process.env, { PUBLIC_URL: origin, WEB_URL: origin, STRIPE_SECRET_KEY: key, JWT_SECRET: randomUUID(), ADMIN_EMAILS: '', TRIAL_ACCOUNTS: '0',
    HOUSE_AI_KEY: 'AIza' + 'k'.repeat(35), HOUSE_AI_MODEL: 'gemini-2.5-flash-lite', TSX_DISABLE_CACHE: '1' })
  globalThis.fetch = guarded
  // Redirect only the server's database import, just as the tests do. Never open the configured database.
  delete process.env.DATABASE_URL
  await import('tsx/esm')
  register('data:text/javascript,' + encodeURIComponent(`export async function resolve(name, context, next) {
    const r = await next(name, context)
    return r.url === '${new URL('../src/db.ts', import.meta.url).href}' ? { ...r, url: new URL('./test/db.ts', r.url).href } : r
  }`))
  app = (await import('../src/app.ts')).app
  stripe = (await import('../src/stripe.ts')).stripe
  user = await (await import('../src/test/flow.ts')).makeUser()
  say('Mayorly is listening locally with an in-memory database and a stand-in for Google.')
}
async function request(path, body, headers, status = 200) {
  const res = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-local': local, ...headers }, body: JSON.stringify(body) })
  check(res.status === status, `${path} answered ${res.status}, expected ${status}.`)
  return res.json()
}
async function device(name) {
  const token = await (await import('../src/auth.ts')).issueToken(user, 0)
  return (path = '/premium', body, status) => request(path, body, { authorization: 'Bearer ' + token, 'x-mayorly-device': name }, status)
}
async function tell(change) {
  const type = 'customer.subscription.' + change
  for (let i = 0; i < 20 && !stopped; i++) {
    const { data } = await stripe('GET', '/events', { type, limit: 100 })
    const event = data.find((e) => e.type === type && e.data.object.id === session.subscription && (change === 'deleted' || e.data.object.cancel_at_period_end))
    if (event) return check((await request('/premium/stripe', { id: event.id })).ok, 'Mayorly refused the event.')
    await wait(1000)
  }
  throw new Problem('Stripe did not report the subscription change in time.')
}
async function receipt(times) {
  step = 'reading the paid invoice'
  const s = await stripe('GET', '/subscriptions/' + session.subscription)
  const bill = await stripe('GET', '/invoices/' + s.latest_invoice, { 'expand[0]': 'payments' })
  const paid = bill.status_transitions?.paid_at
  check(paid && bill.amount_paid > 0 && bill.currency === 'usd', 'No paid USD invoice was found.')
  const [computer, phone] = times.map((t) => Math.max(0, t - paid))
  say(`Both devices saw paid Premium with the same end date. The computer knew after ${computer} s and the phone after ${phone} s.`)
  const tax = bill.tax || (bill.total_taxes ?? bill.total_tax_amounts ?? []).some((t) => t.amount > 0)
  const seller = session.automatic_tax?.liability?.type ?? (session.managed_payments?.enabled ? 'stripe' : bill.issuer?.type)
  say(`Paid ${(bill.amount_paid / 100).toFixed(2)} USD. ${tax ? 'Tax was added' : 'No tax was added'}. ${seller === 'stripe' ? 'Stripe sold it.' : seller === 'self' ? 'The server owner sold it.' : 'The seller was not named.'}`)
  const intent = bill.payment_intent ?? bill.payments?.data.find((p) => p.payment.payment_intent)?.payment.payment_intent
  check(bill.charge || intent, 'The invoice has no payment to follow.')
  const id = bill.charge ?? (await stripe('GET', '/payment_intents/' + intent)).latest_charge
  const charge = await stripe('GET', '/charges/' + id)
  check(charge.paid, 'The charge was not paid.')
  await page(bill.hosted_invoice_url, 'hosted invoice')
  await page(charge.receipt_url, 'receipt')
  return { id, amount: bill.amount_paid }
}

async function run() {
  const key = stub ? 'sk_test_stand_in' : keyOf()
  check(key, 'In Stripe, choose a sandbox, then Developers, API keys. Copy the Secret key beginning with sk_test_.\nPut it in .env.local at the checkout root as STRIPE_TEST_SECRET_KEY= followed by that key.')
  check(/^(sk|rk)_test_\w+$/.test(key), 'Refused the key. Only a Stripe test secret or restricted test key is allowed.')
  say(stub ? 'Stripe is a stand-in. No external requests will be made.' : 'The key is for a Stripe sandbox.')
  await start(key)
  const computer = await device('darwin;a%20computer'), phone = await device('ios;a%20phone')
  const both = async (test) => (await Promise.all([computer(), phone()])).every(test)
  const ask = (d, status) => d('/ai/generate', { system: 'Say hello.', prompt: 'Hello', maxTokens: 50 }, status)
  async function off() {
    check(await both((p) => p.sells && p.on === false), 'Both devices should see Premium for sale and off.')
    const before = calls
    await Promise.all([ask(computer, 402), ask(phone, 402)])
    check(calls === before, 'An unpaid request reached the AI.')
    say('Premium is for sale and off on both devices. Both AI requests returned 402.')
  }
  await off()
  check((await computer('/auth/sessions')).devices.length === 2, 'Two sessions were expected.')
  step = 'opening Checkout'
  const { url } = await computer('/premium/checkout', {}).catch(async (err) => {
    // Nobody was asked about, so what Stripe says of its refusal names nobody.
    const { is, said } = (await import('../src/sale.ts')).saleNow()
    throw new Problem(`${err.message} ${is === 'on' ? '' : `Stripe refuses the page to pay on (${is})${said ? `: ${said}` : '.'}`}${is === 'managed' ? ' Managed payments have to be turned on in the sandbox as well, or run it with STRIPE_MANAGED=0.' : ''}`.trim())
  })
  check(checkout && url === checkout.url && (stub || new URL(url).origin === 'https://checkout.stripe.com'), 'No test Checkout page was returned.')
  say('Checkout is ready. ' + url)
  if (!stub && process.argv.includes('--open')) check(spawnSync('open', [url], { env: { PATH: '/usr/bin:/bin' } }).status === 0, 'Could not open Checkout.')
  step = 'waiting for payment'
  if (stub) {
    check((await fetch(url)).ok, 'The stand-in Checkout did not open.')
    await wait(1000)
    Object.assign(fake, { status: 'complete', subscription: sub.id, customer: sub.customer })
    sub.items = { data: [{ current_period_end: seconds() + 30 * 86400 }] }
    invoice.status_transitions = { paid_at: seconds() }
    check((await fetch(fake.success_url)).ok && session, 'The return from Checkout failed.')
    say('The stand-in paid after one second and returned to Mayorly.')
  } else say('Use 4242 4242 4242 4242, any future date, any CVC, any name and any postcode.')
  const until = Date.now() + 15 * 60_000
  const seen = await Promise.all([computer, phone].map(async (read) => {
    for (; !stopped && Date.now() < until; await wait(Math.min(3000, until - Date.now()))) {
      const p = await read()
      if (p.on) return { ...p, at: seconds() }
    }
    throw new Problem('Stopped waiting for payment.')
  }))
  check(seen.every((p) => p.via === 'paid' && p.until && p.until === seen[0].until), 'The devices disagree about paid Premium.')
  check(session?.subscription && session.customer, 'The completed Checkout is missing.')
  check((await ask(phone, 200)).text === answer && calls === 1 && await both((p) => p.ai.used === 18), 'The stand-in answer or its cost was wrong.')
  say('The phone received the stand-in answer. Both devices counted 18 micro-dollars.')
  const charge = await receipt(seen.map((p) => p.at))
  await page((await computer('/premium/portal', {})).url, 'billing portal')
  step = 'ending renewal'
  const path = '/subscriptions/' + session.subscription
  await stripe('POST', path, { cancel_at_period_end: true })
  await tell('updated')
  check(await both((p) => p.on && p.ends), 'Both devices should keep Premium until the period ends.')
  say('Both devices kept Premium and saw that renewal had stopped.')
  step = 'refunding and ending the subscription'
  const refund = await stripe('POST', '/refunds', { charge: charge.id })
  check(refund.status === 'succeeded' && refund.amount === charge.amount, 'Stripe did not confirm a successful full refund.')
  say('Stripe confirmed the full refund with status succeeded.')
  check(await both((p) => p.on && p.ends) && (await stripe('GET', path)).status === 'active', 'The refund changed the subscription.')
  say('A refund alone left Premium on for both devices.')
  ended = (await stripe('DELETE', path)).status === 'canceled'
  check(ended, 'Stripe did not confirm cancellation.')
  await tell('deleted')
  say('Stripe ended the subscription. Mayorly received the cancellation event.')
  await off()
}
async function clean() {
  if (!checkout) return
  if (!session) {
    const path = '/checkout/sessions/' + checkout.id
    await stripe('POST', path + '/expire').catch(() => {})
    session = await stripe('GET', path)
    check(session.status !== 'open', 'The unpaid Checkout page could not be closed.')
  }
  check(session.client_reference_id === user && session.livemode === false, 'Could not verify the sandbox purchase for cleanup.')
  if (!ended && session.subscription) await stripe('DELETE', '/subscriptions/' + session.subscription).catch(() => {})
  if (!session.customer) return
  check((await stripe('DELETE', '/customers/' + session.customer)).deleted, 'Stripe did not confirm cleanup.')
  say('Removed the sandbox buyer.')
}

// Server logs and third-party errors can include identifiers. Only our checks go to the terminal.
console.log = console.warn = console.error = () => {}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopped = true })
function failed(err) {
  process.exitCode = 1
  process.stderr.write(`✗ ${err instanceof Problem ? err.message : 'Failed while ' + step + (Number.isInteger(err.status) ? ' (HTTP ' + err.status + ')' : '') + '.'}\n`)
}
await run().catch(failed)
stopped = true
step = 'cleaning up the sandbox'
await clean().catch(failed)
server?.close()
server?.closeAllConnections()
