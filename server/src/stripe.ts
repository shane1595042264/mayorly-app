import { webUrl } from './hosts.js'

// The few things Mayorly asks of Stripe for Premium (premium.ts), over its plain HTTP API: a price to sell, a page to pay
// on, a page to look after it on, and how a subscription stands. Stripe has the card, the receipts and, with its managed
// payments, the sales tax of whoever buys; nothing of that comes here.
//
// Its key is STRIPE_SECRET_KEY on the server, best a restricted one (docs/premium.md says which rights). With none,
// nothing is sold and nothing here runs.

const API = 'https://api.stripe.com/v1'
/** What a subscription's answer looks like changed with it; managed payments want this one or later. */
const VERSION = '2025-03-31.basil'
const TIMEOUT_MS = 20_000

/** There is a key to sell with. Whether it can be bought as well is sale.ts. */
export const selling = () => !!process.env.STRIPE_SECRET_KEY && !testKey()
/** A test key takes Stripe's test cards from anybody, and Mayorly's own AI costs real money: on the server everybody uses it counts as none. */
export const testKey = () => /^[a-z]+_test_/.test(process.env.STRIPE_SECRET_KEY ?? '') && !!process.env.RAILWAY_PROJECT_ID

export class StripeError extends Error {
  /** `said`: Stripe's own sentence, which may name a customer: never into a log or an answer but where nobody was asked about. */
  constructor(readonly status: number, message: string, readonly said = '', readonly param: string | null = null) {
    super(message)
  }
}

/** Fields by Stripe's own names, `line_items[0][price]` among them. `once`: asked twice under this name, it is done once. */
export async function stripe<T>(method: 'GET' | 'POST' | 'DELETE', path: string, fields: Record<string, string | number | boolean> = {}, once?: string): Promise<T> {
  const form = new URLSearchParams(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, String(v)])))
  const query = method === 'GET' && form.size ? `?${form}` : ''
  const headers: Record<string, string> = { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'stripe-version': VERSION }
  if (method !== 'GET') headers['content-type'] = 'application/x-www-form-urlencoded'
  if (once) headers['idempotency-key'] = once
  const res = await fetch(API + path + query, { method, headers, body: method === 'GET' ? undefined : form.toString(), signal: AbortSignal.timeout(TIMEOUT_MS) })
  const body = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string; param?: string } }) | null
  // What Stripe says of an error may name a customer, so only its code goes any further.
  if (!res.ok || !body) throw new StripeError(res.status, body?.error?.code ?? `Stripe ${res.status}`, body?.error?.message ?? '', body?.error?.param ?? null)
  return body
}

export interface Subscription {
  id: string
  status: string
  customer: string
  cancel_at_period_end?: boolean
  cancel_at?: number | null
  items?: { data?: { current_period_end?: number }[] }
  metadata?: Record<string, string>
}

export const premiumCents = () => Math.max(50, Math.round(Number(process.env.PREMIUM_CENTS) || 500))
/** "$5 a month", or "$4.50 a month". */
export const priceWords = () => `$${premiumCents() % 100 ? (premiumCents() / 100).toFixed(2) : premiumCents() / 100} a month`

const description = "Mayorly's own AI, on every device of the account, with nothing to set up."

async function describe(product: string) {
  try {
    const path = `/products/${encodeURIComponent(product)}`
    const current = await stripe<{ description: string | null }>('GET', path)
    if (current.description !== description) await stripe('POST', path, { description })
  } catch (err) {
    if (!(err instanceof StripeError && err.status === 403)) console.error('[premium] could not check the product description')
  }
}

/**
 * The price that is sold, by a name of its own, made with its product the first time. A price in Stripe never changes:
 * another amount is another price, and whoever pays already goes on with theirs.
 */
export async function price(refresh = false): Promise<string> {
  const name = `mayorly_premium_${premiumCents()}`
  const found = await stripe<{ data: { id: string; product: string }[] }>('GET', '/prices', { 'lookup_keys[0]': name, active: true })
  const old = found.data[0]
  if (old) {
    if (refresh && old.product) await describe(old.product)
    return old.id
  }
  const product = await stripe<{ id: string }>('POST', '/products', {
    name: 'Mayorly Premium',
    description,
    // An AI service for personal use, in the cloud and downloaded: one of the codes Stripe's managed payments take.
    tax_code: 'txcd_10105003',
  }, `product-${name}`)
  const made = await stripe<{ id: string }>('POST', '/prices', { product: product.id, unit_amount: premiumCents(), currency: 'usd', 'recurring[interval]': 'month', lookup_key: name }, `price-${name}`)
  return made.id
}

/** A page of Stripe's to pay on. */
export const checkout = (more: Record<string, string | number | boolean>): Promise<{ id: string; url: string; livemode: boolean; automatic_tax?: { liability?: { type?: string } | null } }> => stripe('POST', '/checkout/sessions', {
  mode: 'subscription',
  'line_items[0][quantity]': 1,
  // Stripe sells it in its own name, and has the sales tax of each country in hand.
  ...(process.env.STRIPE_MANAGED === '0' ? {} : { 'managed_payments[enabled]': true }),
  success_url: `${webUrl()}/premium/thanks?s={CHECKOUT_SESSION_ID}`,
  cancel_url: `${webUrl()}/premium/back`,
  ...more,
})

const EVENTS = ['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted']
const kinds = (field: string) => Object.fromEntries(EVENTS.map((type, i) => [`${field}[${i}]`, type]))

/** Stripe tells this address when a subscription changes: set up by the server itself, once. One that is turned off there was turned off by somebody. */
export async function hookAt(url: string): Promise<string> {
  const all = await stripe<{ data: { url: string; status: string }[] }>('GET', '/webhook_endpoints', { limit: 100 })
  const ours = all.data.filter((h) => h.url === url)
  if (ours.length) return ours.some((h) => h.status === 'enabled') ? 'Stripe has our webhook, and it is turned on' : 'Stripe has our webhook, and somebody turned it off there'
  await stripe('POST', '/webhook_endpoints', {
    url,
    description: 'Mayorly hears that a subscription began, changed or ended',
    ...kinds('enabled_events'),
  })
  return 'Stripe did not have our webhook, and has it now'
}

/** Whether what Stripe sent there arrived, of the 30 days it remembers. */
export async function arrived(): Promise<string> {
  const some = (more: Record<string, string | number | boolean>) => stripe<{ data: unknown[]; has_more?: boolean }>('GET', '/events', { ...kinds('types'), ...more })
  if (!(await some({ limit: 1 })).data.length) return 'no subscription has changed in the last 30 days, so nothing was sent to the webhook'
  const { data, has_more } = await some({ delivery_success: false, limit: 100 })
  return data.length ? `${data.length}${has_more ? ' or more' : ''} of what was sent to the webhook in the last 30 days did not arrive` : 'all that was sent to the webhook in the last 30 days arrived'
}

/** The page where somebody ends it, changes the card or finds a receipt. `at`: this server, for its pages. */
export async function portal(customer: string, at: string): Promise<string> {
  const known = await stripe<{ data: { id: string; metadata?: Record<string, string> }[] }>('GET', '/billing_portal/configurations', { active: true, limit: 100 })
  const mine = known.data.find((c) => c.metadata?.mayorly === '1')?.id
  const made = mine ? null : await stripe<{ id: string }>('POST', '/billing_portal/configurations', {
    'metadata[mayorly]': 1,
    'business_profile[privacy_policy_url]': `${at}/privacy`,
    'business_profile[terms_of_service_url]': `${at}/terms`,
    'features[subscription_cancel][enabled]': true,
    'features[subscription_cancel][mode]': 'at_period_end',
    'features[payment_method_update][enabled]': true,
    'features[invoice_history][enabled]': true,
  }, 'portal-1')
  const session = await stripe<{ url: string }>('POST', '/billing_portal/sessions', { customer, configuration: mine ?? made!.id, return_url: `${at}/premium/back` })
  return session.url
}
