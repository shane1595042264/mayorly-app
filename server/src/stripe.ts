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

export const selling = () => !!process.env.STRIPE_SECRET_KEY

export class StripeError extends Error {
  constructor(readonly status: number, message: string) {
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
  const body = (await res.json().catch(() => null)) as (T & { error?: { code?: string } }) | null
  // What Stripe says of an error may name a customer, so only its code goes any further.
  if (!res.ok || !body) throw new StripeError(res.status, body?.error?.code ?? `Stripe ${res.status}`)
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

const cents = () => Math.max(50, Math.round(Number(process.env.PREMIUM_CENTS) || 500))
/** "$5 a month", or "$4.50 a month". */
export const priceWords = () => `$${cents() % 100 ? (cents() / 100).toFixed(2) : cents() / 100} a month`

/**
 * The price that is sold, by a name of its own, made with its product the first time. A price in Stripe never changes:
 * another amount is another price, and whoever pays already goes on with theirs.
 */
export async function price(): Promise<string> {
  const name = `mayorly_premium_${cents()}`
  const found = await stripe<{ data: { id: string }[] }>('GET', '/prices', { 'lookup_keys[0]': name, active: true })
  if (found.data[0]) return found.data[0].id
  const product = await stripe<{ id: string }>('POST', '/products', {
    name: 'Mayorly Premium',
    description: 'Everything in Mayorly with an AI in it, on every device of the account.',
    // An AI service for personal use, in the cloud and downloaded: one of the codes Stripe's managed payments take.
    tax_code: 'txcd_10105003',
  }, `product-${name}`)
  const made = await stripe<{ id: string }>('POST', '/prices', { product: product.id, unit_amount: cents(), currency: 'usd', 'recurring[interval]': 'month', lookup_key: name }, `price-${name}`)
  return made.id
}

/** Stripe tells this address when a subscription changes. Set up by the server itself, once. */
export async function hookAt(url: string): Promise<void> {
  const all = await stripe<{ data: { url: string; status: string }[] }>('GET', '/webhook_endpoints', { limit: 100 })
  if (all.data.some((h) => h.url === url && h.status === 'enabled')) return
  await stripe('POST', '/webhook_endpoints', {
    url,
    description: 'Mayorly hears that a subscription began, changed or ended',
    'enabled_events[0]': 'customer.subscription.created',
    'enabled_events[1]': 'customer.subscription.updated',
    'enabled_events[2]': 'customer.subscription.deleted',
  })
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
