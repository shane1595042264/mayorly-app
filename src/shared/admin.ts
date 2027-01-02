import { PROVIDER_LABEL, type AiProvider } from './ai/detect'

// The admin page's calls to mayorly-api (server/src/admin.ts): everyone split into the members,
// who are given Premium, and the rest; adding and removing a member by email; and what
// Mayorly's own AI key has cost. The session's bearer token rides along and the server checks it
// is an admin's.

export interface AdminPerson {
  email: string
  name: string | null
  /** Has an account; false for an email added before its owner signed up. */
  signedUp: boolean
  /** Free filings used on Mayorly's key, while there were any. */
  uses: number
  joinedAt: string | null
  /** Named in the server's ADMIN_EMAILS: always a member, removed only there. */
  admin: boolean
  /** When an admin made this email a member; null for an admin. */
  addedAt: string | null
}

export interface AdminPeople {
  members: AdminPerson[]
  others: AdminPerson[]
  /** The server sent its first 2000 and stopped. */
  truncated: boolean
}

export interface Spent { micro: number; uses: number }
/** Whether somebody could buy Premium now: no key, not known yet, yes, or what Stripe refuses the page to pay on for (server/src/sale.ts). */
export type SaleIs = 'off' | 'asking' | 'on' | 'managed' | 'key' | 'rights' | 'other'
/** Whether Mayorly's own key answers: no key, not known yet, yes, its maker does not let it in, or it is at a limit or has nothing left to pay with, which Google says in one sentence (server/src/house.ts). */
export type KeyIs = 'off' | 'asking' | 'in' | 'refused' | 'spent'
export type HouseKind = 'lines' | 'siri' | 'questions' | 'check' | 'before'
export interface AdminCosts {
  /** Whose key it is; null where Mayorly has no AI of its own. */
  provider: AiProvider | null
  /** Whether it answers, and its maker's words where it does not. Missing from a server that did not ask yet. */
  key?: { is: KeyIs; said: string | null }
  today: Spent
  month: Spent
  total: Spent
  /** The first day anything was counted, 'YYYY-MM-DD'. */
  since: string | null
  /** The last 30 days, by UTC, oldest first, only those with something on them; without 'before'. */
  days: ({ day: string } & Spent)[]
  /** This month by model and what for, dearest first. */
  by: ({ model: string; kind: HouseKind; input: number; output: number; searches: number; /** Its maker's price is not known here. */ guessed?: boolean } & Spent)[]
  /** This month by account, dearest first, twenty at most. */
  who: ({ email: string } & Spent)[]
  premium: { sale: SaleIs; said: string | null; cents: number; paying: number; ending: number; late: number }
  /** Who tries it: how many accounts may just now (0: nobody), how many ever did, and what all of them have cost beside the most they can. Missing from a server from before it. */
  trial?: { seats: number; began: number; micro: number; mostMicro: number }
}

export type CostDay = { day: string } & Spent

export const HOUSE_KIND_LABEL: Record<HouseKind, string> = {
  lines: 'Lines and voice',
  siri: 'Siri',
  questions: 'Ask AI',
  check: 'Checks of the key',
  before: 'Earlier total',
}

export const HOUSE_BILLING_URL: Record<AiProvider, string> = {
  gemini: 'https://aistudio.google.com/usage',
  openai: 'https://platform.openai.com/usage',
  anthropic: 'https://platform.claude.com/usage',
  xai: 'https://console.x.ai',
}
const HOUSE_KEYS_URL: Record<AiProvider, string> = {
  gemini: 'https://aistudio.google.com/api-keys',
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://platform.claude.com/settings/keys',
  xai: 'https://console.x.ai',
}

/** What is wrong with the key, in words, and where that is mended; null while it answers, and as long as nobody knows. */
export function keyTrouble(c: AdminCosts): { why: string; said: string | null; open: string; at: string } | null {
  if (!c.provider || !c.key) return null
  const maker = PROVIDER_LABEL[c.provider]
  if (c.key.is === 'refused') return { why: `${maker} refuses this key, so Mayorly's own AI answers nobody.`, said: c.key.said, open: 'Open keys', at: HOUSE_KEYS_URL[c.provider] }
  if (c.key.is === 'spent') return { why: 'The key is at a limit just now, or has nothing left to pay with.', said: c.key.said, open: 'Open billing', at: HOUSE_BILLING_URL[c.provider] }
  return null
}

const DAY_MS = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Millionths of a dollar formatted for people: $0.00, under $0.01, or two decimals with commas. */
export function dollars(micro: number): string {
  if (!Number.isFinite(micro) || micro <= 0) return '$0.00'
  if (micro < 5_000) return 'under $0.01'
  const cents = Math.round(micro / 10_000)
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `$${whole}.${String(cents % 100).padStart(2, '0')}`
}

/** The same where there is room for the number alone: under the tomato. From a thousand dollars on without the cents. */
export const figure = (micro: number): string =>
  micro >= 999_995_000 ? dollars(Math.round(micro / 1_000_000) * 1_000_000).slice(0, -3) : dollars(micro).replace('under ', '<')

/** What the key has cost, as it stands right of the plans' bars under the tomato (hud/PlanBars.tsx): sums alone, and nobody's account. */
export interface KeyCost {
  total: Spent
  month: Spent
  today: Spent
  since: string | null
  /** What is wrong with the key, in a sentence; null while it answers. */
  wrong: string | null
}
/** Null where the server has no AI of its own. */
export const keyCostOf = (c: AdminCosts): KeyCost | null =>
  c.provider ? { total: c.total, month: c.month, today: c.today, since: c.since, wrong: keyTrouble(c)?.why ?? null } : null

/** What pointing at that number says. */
export function keyCostWords({ total, month, today, since, wrong }: KeyCost): string {
  const soFar = `${dollars(total.micro)} so far`
  if (wrong) return `${wrong} It has cost ${soFar}.`
  const answers = total.uses === 1 ? '1 answer' : `${total.uses.toLocaleString('en-US')} answers`
  const of = [
    // On the first of a month that is today, and in the first month it is all there is.
    ...(month.micro > today.micro && month.micro < total.micro ? [`${dollars(month.micro)} this month`] : []),
    ...(today.micro > 0 ? [`${dollars(today.micro)} today`] : []),
  ]
  return `Mayorly's AI key: ${soFar}, ${answers}${since ? ` since ${shortDay(since)}` : ''}.${of.length ? ` Of that, ${of.join(' and ')}.` : ''}`
}

/** 'YYYY-MM-DD' as 'Dec 30', read in UTC so local time zones never shift the day. */
export function shortDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return iso
  return `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}`
}

/** The last `count` UTC days up to today, oldest first, with empty days filled with zeros. */
export function fillDays(days: readonly CostDay[], count = 30, now = Date.now()): CostDay[] {
  const d = new Date(now)
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  const byDay = new Map(days.map((x) => [x.day, x]))
  const out: CostDay[] = []
  for (let i = count - 1; i >= 0; i--) {
    const day = new Date(end - i * DAY_MS).toISOString().slice(0, 10)
    const hit = byDay.get(day)
    out.push(hit ? { day, micro: hit.micro, uses: hit.uses } : { day, micro: 0, uses: 0 })
  }
  return out
}

/** One line in words for a day, such as "Dec 30: $0.02, 14 answers". */
export const dayLine = (d: CostDay): string =>
  `${shortDay(d.day)}: ${dollars(d.micro)}, ${d.uses === 1 ? '1 answer' : `${d.uses} answers`}`

export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

async function call<T>(apiUrl: string, token: string | null, path: string, init: RequestInit = {}): Promise<T> {
  if (!apiUrl || !token) throw new Error('Sign in as an admin first')
  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}`)
  return body
}

export const adminPeople = (apiUrl: string, token: string | null) => call<AdminPeople>(apiUrl, token, '/admin/people')
export const adminCosts = (apiUrl: string, token: string | null) => call<AdminCosts>(apiUrl, token, '/admin/costs')

export async function adminAdd(apiUrl: string, token: string | null, email: string): Promise<void> {
  await call(apiUrl, token, '/admin/members', { method: 'POST', body: JSON.stringify({ email: email.trim() }) })
}

export async function adminRemove(apiUrl: string, token: string | null, email: string): Promise<void> {
  await call(apiUrl, token, `/admin/members/${encodeURIComponent(email.trim().toLowerCase())}`, { method: 'DELETE' })
}

/** Sample figures for ?demo&admin previews, deterministic and consistent with the UTC calendar. */
export function sampleAdminCosts(now = Date.now(), sale: SaleIs = 'on', key: KeyIs = 'in'): AdminCosts {
  const d = new Date(now)
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  const dayAt = (ago: number) => new Date(end - ago * DAY_MS).toISOString().slice(0, 10)
  // [daysAgo, micro, uses], leaving some empty days so gaps show in the chart.
  const raw: [number, number, number][] = [
    [28, 12_000, 9], [26, 24_000, 18], [25, 8_000, 6], [23, 31_000, 22], [21, 19_000, 14],
    [19, 44_000, 27], [18, 15_000, 11], [17, 29_000, 19], [15, 62_000, 34], [14, 18_000, 12],
    [13, 35_000, 21], [11, 21_000, 15], [10, 48_000, 29], [9, 14_000, 10], [7, 56_000, 31],
    [6, 26_000, 17], [5, 19_000, 13], [4, 71_000, 38], [2, 33_000, 20], [1, 22_000, 14], [0, 31_000, 18],
  ]
  const days: CostDay[] = raw.map(([ago, micro, uses]) => ({ day: dayAt(ago), micro, uses }))
  const todayKey = dayAt(0)
  const monthKey = todayKey.slice(0, 7)
  const today = days.find((x) => x.day === todayKey) ?? { micro: 0, uses: 0 }
  const inMonth = days.filter((x) => x.day.startsWith(monthKey))
  const month: Spent = {
    micro: inMonth.reduce((n, x) => n + x.micro, 0),
    uses: inMonth.reduce((n, x) => n + x.uses, 0),
  }
  const earlier: Spent = { micro: 480_000, uses: 312 }
  const total: Spent = { micro: month.micro + earlier.micro, uses: month.uses + earlier.uses }
  const qUses = Math.max(1, Math.round(month.uses * 0.12))
  const sUses = Math.max(0, Math.round(month.uses * 0.18))
  const lUses = Math.max(0, month.uses - qUses - sUses)
  const qMicro = Math.round(month.micro * 0.56)
  const sMicro = Math.round(month.micro * 0.14)
  const lMicro = Math.max(0, month.micro - qMicro - sMicro)
  const by: AdminCosts['by'] = [
    { model: 'gemini-2.5-flash', kind: 'questions' as const, uses: qUses, input: qUses * 820, output: qUses * 460, searches: Math.max(1, Math.round(qUses * 0.4)), micro: qMicro },
    { model: 'gemini-2.5-flash-lite', kind: 'lines' as const, uses: lUses, input: lUses * 480, output: lUses * 64, searches: 0, micro: lMicro },
    { model: 'gemini-2.5-flash-lite', kind: 'siri' as const, uses: sUses, input: sUses * 510, output: sUses * 42, searches: 0, micro: sMicro },
  ].filter((x) => x.uses > 0).sort((a, b) => b.micro - a.micro)
  const who: AdminCosts['who'] = [
    { email: 'you@example.com', uses: Math.round(month.uses * 0.58), micro: Math.round(month.micro * 0.62) },
    { email: 'friend@example.com', uses: Math.round(month.uses * 0.24), micro: Math.round(month.micro * 0.23) },
    { email: 'sam@example.com', uses: Math.round(month.uses * 0.12), micro: Math.round(month.micro * 0.1) },
    { email: 'alex@example.com', uses: Math.max(1, month.uses - Math.round(month.uses * 0.58) - Math.round(month.uses * 0.24) - Math.round(month.uses * 0.12)), micro: Math.max(0, month.micro - Math.round(month.micro * 0.62) - Math.round(month.micro * 0.23) - Math.round(month.micro * 0.1)) },
  ].filter((x) => x.uses > 0)
  return {
    provider: 'gemini',
    trial: { seats: 0, began: 0, micro: 0, mostMicro: 0 },
    key: { is: key, said: key === 'refused' ? 'API key not valid. Please pass a valid API key.' : key === 'spent' ? 'You exceeded your current quota, please check your plan and billing details.' : null },
    today: { micro: today.micro, uses: today.uses },
    month,
    total,
    since: dayAt(48),
    days,
    by,
    who,
    premium: { sale, said: null, cents: 500, ...(sale === 'on' ? { paying: 3, ending: 1, late: 0 } : { paying: 0, ending: 0, late: 0 }) },
  }
}
