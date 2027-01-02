import type { SaleIs } from '../../src/shared/admin'
import { PUBLIC_URL } from './connector/oauth.js'
import { arrived, checkout, hookAt, price, selling, stripe, StripeError, testKey } from './stripe.js'

// Whether somebody could buy Premium now (MAYOR-159). The key alone does not say so: Stripe refuses the page to pay on
// while something in the account is not finished, or where the key may not make one, and the screens would then offer what
// nobody can buy. So the server opens such a page by itself, as it starts and now and then, and ends it again at once: nobody
// sees it and nothing is paid. As long as Stripe refuses it, Premium is not on sale. No button leads to a page that is not
// there, and an admin reads why (Settings, Admin). It looks in the same go whether Stripe knows our address, and whether all
// it said there arrived.

interface Sale { is: SaleIs; said: string | null }

const AGAIN_MS = 10 * 60_000
const DAY_MS = 86_400_000
/** Nobody waits longer than this for the first look, or for the one an admin asks for. */
const WAIT_MS = 4_000

let sale: Sale = { is: 'asking', said: null }
let at = 0
let looks: Promise<void> | null = null

export const saleNow = (): Sale => (selling() ? sale : { is: 'off', said: null })
/** Sold, as far as anybody knows: what Stripe refuses is not. */
export const onSale = (): boolean => ['on', 'asking'].includes(saleNow().is)

/** What Stripe refuses for good, until somebody changes something there; null for one that only did not answer now. */
export function refusal(err: unknown): Sale | null {
  if (!(err instanceof StripeError) || err.status < 400 || err.status > 403) return null
  if (err.status === 401) return { is: 'key', said: null }
  const said = err.said.replace(/\b[a-z]{2,4}_(live|test)_\S+/g, 'the key').slice(0, 200) || null
  if (/managed.?payment/i.test(`${err.param ?? ''} ${err.said}`)) return { is: 'managed', said }
  // It names what the key would need, and part of the key, which goes no further.
  if (err.status === 403) return { is: 'rights', said: [...new Set(err.said.match(/rak_\w+/g) ?? [])].map((r) => r.slice(4).replace(/_/g, ' ')).join(', ') || null }
  return { is: 'other', said: said ?? err.message }
}

const WORDS: Record<SaleIs, string> = {
  off: 'nothing is sold', asking: 'not known yet whether it can be bought', on: 'it can be bought',
  managed: 'nobody can buy it: Stripe refuses it for its managed payments', key: 'nobody can buy it: Stripe does not know the key', rights: 'nobody can buy it: the key may not make a page to pay on', other: 'nobody can buy it: Stripe refuses the page to pay on',
}
/** The last word of each kind: the log has what changed. */
const told = new Map<string, string>()
function tell(what: string, line: string) {
  if (told.get(what) !== line) console.log(`[premium] ${line}`)
  told.set(what, line)
}
function now(next: Sale, more = '') {
  // Somebody's own try has nothing to add, and its words may name them.
  if (next.is !== sale.is || more) tell('sale', WORDS[next.is] + more)
  sale = next
}

/** Somebody has just tried to buy it, and this came of it. */
export function heard(err: unknown | null, more = '') {
  const no = err ? refusal(err) : { is: 'on' as const, said: null }
  if (no) now(no, more)
}

async function report(what: string, ask: () => Promise<string>) {
  tell(what, await ask().catch((err: unknown) =>
    err instanceof StripeError && err.status === 403 ? `the key may not look at ${what}` : `could not look at ${what}: ${err instanceof Error ? err.message : err}`))
}

let hooks: Promise<void> | null = null
/** Whether Stripe knows where to say that a subscription changed (it is told, where it does not), and whether all it said arrived. */
export const hook = (): Promise<void> => (hooks ??= (async () => {
  await report('the webhook', () => hookAt(`${PUBLIC_URL}/premium/stripe`))
  await report('what was sent to the webhook', arrived)
})().finally(() => { hooks = null }))

/** Opens a page to pay on for nobody, and ends it. One look at a time. */
export function look(): Promise<void> {
  if (!selling()) return Promise.resolve()
  at = Date.now()
  return (looks ??= (async () => {
    try {
      const s = await checkout({ 'line_items[0][price]': await price(true) })
      // The dashboard does not say whose sale it is, only this does: its page on managed payments says Get started where they work as well.
      const seller = s.automatic_tax?.liability?.type === 'stripe' ? ', and Stripe sells it in its own name, with the sales tax' : ', in the name of whoever runs this server, with the sales tax theirs'
      heard(null, seller + (s.livemode ? ', with a live key' : ', with a test key, so no card is really charged'))
      await stripe('POST', `/checkout/sessions/${s.id}/expire`).catch(() => {})
      await hook()
    } catch (err) {
      const no = refusal(err)
      heard(err, no?.said ? ` (${no.said})` : '')
      if (!no) console.error('[premium] could not look whether it can be bought:', err instanceof Error ? err.message : err)
    }
  })().finally(() => { looks = null }))
}

const inTime = (p: Promise<void>) => Promise.race([p, new Promise<void>((done) => { setTimeout(done, WAIT_MS).unref() })])
/** The server has just started: how it stands is known in a moment. */
export const known = async (): Promise<void> => { if (looks && sale.is === 'asking') await inTime(looks) }
/** An admin looks at it: what was refused may be mended by now. */
export const lookAgain = async (): Promise<void> => { if (selling() && sale.is !== 'on' && Date.now() - at > 20_000) await inTime(look()) }

export function startSale() {
  if (testKey()) tell('sale', 'nobody can buy it: the key is one of Stripe\'s test keys, and this server is open to everybody')
  void look()
  setInterval(() => { if (Date.now() - at >= (sale.is === 'on' ? DAY_MS : AGAIN_MS)) void look() }, AGAIN_MS).unref()
}
