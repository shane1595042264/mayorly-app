import { PLAN_IDS, PLAN_NAME, type PlanId } from './ai/plans'

// What is left of the AI plans a person pays for by the month (MAYOR-122). Such a plan is no credit that keeps: what is not
// used when a limit resets is gone. So every limit is told with where one should be by now to use all of it, and what goes
// unused at this pace. Here is how the makers' own programs and the Gemini app's page of limits read, and that arithmetic, pure;
// asking them is main/usage.ts.

export type UsageId = PlanId
export const USAGE_NAME: Record<UsageId, string> = PLAN_NAME
export const USAGE_IDS: UsageId[] = PLAN_IDS
/** Where each maker shows the same. */
export const USAGE_PAGE: Record<UsageId, string> = { claude: 'https://claude.ai/settings/usage', chatgpt: 'https://chatgpt.com/codex/settings/usage', gemini: 'https://gemini.google.com/usage' }

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
export const WEEK = 7 * DAY

export interface Limit {
  id: string
  /** "Week", "5 hours", "Week, Opus". */
  name: string
  /** How much of it is used, 0 to 100. */
  used: number
  /** When it starts over; null where that is not told, as of a window nothing was asked in yet. */
  resetsAt: number | null
  /** How long it is from one reset to the next. */
  windowMs: number
  /** The one that says how much of the plan is left: its longest, for everything it does. */
  main: boolean
  /** Seen starting over before its reset, between two good readings. */
  early?: { at: number; after: number; used: number }
}
export interface PlanUsage {
  id: UsageId
  /** Read; not signed in; nothing here to ask; there, but it would not say; or nobody has looked yet. */
  is: 'ready' | 'out' | 'missing' | 'failed' | 'unknown'
  /** "Max", "Pro, $100". */
  plan: string | null
  /** What `plan` is called by its maker's program, for what hangs on it. */
  key: string | null
  limits: Limit[]
  /** When `limits` were read. */
  at: number | null
  /** Why there is no newer reading, where that is more than `is` says. */
  why?: string
}
export const usageUnknown = (id: UsageId): PlanUsage => ({ id, is: 'unknown', plan: null, key: null, limits: [], at: null })

// ---- how each says it ----

type Json = Record<string, any>
const part = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)
const share = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.min(100, Math.max(0, x)) : null)
const span = (ms: number): string => (ms >= 27 * DAY ? 'Month' : Math.round(ms / DAY) === 7 ? 'Week' : ms >= DAY ? `${Math.round(ms / DAY)} days` : `${Math.round(ms / HOUR)} hours`)

/** A plan by the name its maker's site has for it; null for one that is not known. */
export const planTitle = (id: UsageId, key: string | null): string | null => (key ? (id === 'claude' ? CLAUDE_PLANS : id === 'chatgpt' ? CHATGPT_PLANS : {})[key] ?? null : null)

const CLAUDE_PLANS: Record<string, string> = { pro: 'Pro', max: 'Max', ultra: 'Ultra', team: 'Team', enterprise: 'Enterprise' }
/** What Claude Code answers to `get_usage`, its own request for a usage meter. It asks no model, so it uses nothing up. */
export function claudeUsage(answer: unknown, at: number): PlanUsage {
  const x = part(answer) ? answer : {}
  const key = typeof x.subscription_type === 'string' ? x.subscription_type : null
  const base = { ...usageUnknown('claude'), key, plan: planTitle('claude', key) ?? key }
  if (x.rate_limits_available !== true) return { ...base, is: 'out' }
  if (!part(x.rate_limits)) return { ...base, is: 'failed' }
  const limits: Limit[] = []
  const add = (id: string, name: string, windowMs: number, w: unknown, main = false) => {
    const used = part(w) ? share(w.utilization) : null
    const resets = part(w) && typeof w.resets_at === 'string' ? Date.parse(w.resets_at) : NaN
    if (used !== null) limits.push({ id, name, used, resetsAt: Number.isFinite(resets) ? resets : null, windowMs, main })
  }
  const r = x.rate_limits
  add('week', 'Week', WEEK, r.seven_day, true)
  add('5h', '5 hours', 5 * HOUR, r.five_hour)
  add('week-opus', 'Week, Opus', WEEK, r.seven_day_opus)
  add('week-sonnet', 'Week, Sonnet', WEEK, r.seven_day_sonnet)
  for (const m of Array.isArray(r.model_scoped) ? r.model_scoped : []) {
    const name = part(m) && typeof m.display_name === 'string' ? m.display_name.slice(0, 30) : ''
    if (name && !limits.some((l) => l.name === `Week, ${name}`)) add(`week-${name.toLowerCase()}`, `Week, ${name}`, WEEK, m)
  }
  return { ...base, is: limits.length ? 'ready' : 'failed', limits, at }
}

const CHATGPT_PLANS: Record<string, string> = { free: 'Free', go: 'Go', plus: 'Plus', prolite: 'Pro, $100', pro: 'Pro, $200', promax: 'Pro, $500', team: 'Team', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' }
/** What Codex, in the ChatGPT app, answers to `account/rateLimits/read`: one limit for all that ChatGPT Work, Codex and Skydive do, and others by name. */
export function codexUsage(answer: unknown, at: number): PlanUsage {
  const x = part(answer) ? answer : {}
  const by = part(x.rateLimitsByLimitId) && Object.keys(x.rateLimitsByLimitId).length ? x.rateLimitsByLimitId : { codex: x.rateLimits }
  const first = part(by.codex) ? by.codex : x.rateLimits
  const key = part(first) && typeof first.planType === 'string' ? first.planType : null
  const base = { ...usageUnknown('chatgpt'), key, plan: planTitle('chatgpt', key) }
  const limits: Limit[] = []
  for (const [id, l] of Object.entries(by)) {
    if (!part(l)) continue
    const mine = id === 'codex'
    const called = typeof l.limitName === 'string' ? l.limitName.slice(0, 30) : id
    const windows = [l.primary, l.secondary].flatMap((w) => {
      const used = part(w) ? share(w.usedPercent) : null
      const windowMs = part(w) && typeof w.windowDurationMins === 'number' && w.windowDurationMins > 0 ? w.windowDurationMins * MIN : WEEK
      return used === null ? [] : [{ used, windowMs, resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null }]
    }).sort((a, b) => b.windowMs - a.windowMs)
    windows.forEach((w, i) => limits.push({ ...w, id: `${id}-${i}`, name: mine ? span(w.windowMs) : `${span(w.windowMs)}, ${called}`, main: mine && i === 0 }))
  }
  limits.sort((a, b) => Number(b.main) - Number(a.main))
  return { ...base, is: limits.length ? 'ready' : 'failed', limits, at: limits.length ? at : null }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** "Resets at 11:50 AM", "Resets tomorrow at 9:00 AM", "Resets Jan 2 at 7:50 PM", by this computer's clock, as the page writes it. */
export function resetIn(text: string, now: number): number | null {
  const t = text.replace(/[\u202f\u00a0]/g, ' ').match(/resets\s+(?:on\s+)?(?:(today|tomorrow)|([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?)?,?\s*(?:at\s+)?(\d{1,2}):(\d{2})\s*([ap]m)?/i)
  if (!t) return null
  const [, day, month, date, year, h, min, half] = t
  const hour = half ? (Number(h) % 12) + (/p/i.test(half) ? 12 : 0) : Number(h)
  const d = new Date(now)
  const m = month ? MONTHS.indexOf(month.toLowerCase()) : -1
  if (month && m < 0) return null
  const on = (y: number, mo: number, da: number) => new Date(y, mo, da, hour, Number(min)).getTime()
  if (month) {
    const at = on(year ? Number(year) : d.getFullYear(), m, Number(date))
    // Late in December it is next year's January.
    return !year && at < now - DAY ? on(d.getFullYear() + 1, m, Number(date)) : at
  }
  const at = on(d.getFullYear(), d.getMonth(), d.getDate() + (/tomorrow/i.test(day ?? '') ? 1 : 0))
  // A time alone is the next time the clock says so.
  return !day && at < now - 5 * MIN ? on(d.getFullYear(), d.getMonth(), d.getDate() + 1) : at
}
/**
 * What Google's own program, `agy usage --json`, says is left: a week and five hours for each group of models, Gemini's the
 * plan's own. It asks no model. The Gemini app has an allowance beside this one, which only its page tells (`geminiUsage`).
 */
export function agyUsage(answer: unknown, at: number): PlanUsage {
  const x = part(answer) ? answer : {}
  const none = usageUnknown('gemini')
  if (x.signed === false) return { ...none, is: 'out' }
  const groups: unknown = part(x.command) && part(x.command.data) ? x.command.data.groups : null
  const limits = (Array.isArray(groups) ? groups : []).flatMap((g): Limit[] => {
    if (!part(g) || !Array.isArray(g.buckets)) return []
    const called = typeof g.name === 'string' ? g.name.slice(0, 30) : ''
    const own = g.buckets.some((b: unknown) => part(b) && /^gemini-/.test(String(b.id)))
    return g.buckets.flatMap((b: unknown): Limit[] => {
      const windowMs = !part(b) ? 0 : b.window === 'weekly' ? WEEK : Number(/^(\d+)h$/.exec(String(b.window))?.[1] ?? 0) * HOUR
      const left = part(b) ? share(typeof b.remaining_fraction === 'number' ? b.remaining_fraction * 100 : null) : null
      if (!part(b) || !windowMs || left === null) return []
      const resets = typeof b.reset_time === 'string' ? Date.parse(b.reset_time) : NaN
      const id = windowMs === WEEK ? 'week' : `${windowMs / HOUR}h`
      return [{ id: own ? id : `${id}-${called.toLowerCase()}`, name: own ? span(windowMs) : `${span(windowMs)}, ${called}`, used: 100 - left, resetsAt: Number.isFinite(resets) ? resets : null, windowMs, main: own && windowMs === WEEK }]
    })
  }).sort((a, b) => Number(b.main) - Number(a.main))
  if (limits.length && !limits[0].main) limits[0].main = true
  return { ...none, is: limits.length ? 'ready' : 'failed', limits, at: limits.length ? at : null }
}

const ofApp = (l: Limit): boolean => l.id.startsWith('app-')
/**
 * Google counts its app apart from its program: on 2026-12-26 the app's page said that nothing was used while the program,
 * which answers in Mayorly's window and works for the others, had used most of its five hours. So the program's word is the
 * plan's and the app's allowance stands beside it, as it was read last (`page` null: not looked at now). Without the program
 * the app's is all there is.
 */
export function geminiOf(program: PlanUsage, page: PlanUsage | null, was: PlanUsage): PlanUsage {
  if (program.is === 'ready') {
    const app = page?.is === 'ready' ? page.limits : was.limits.filter(ofApp)
    return { ...program, plan: page?.plan ?? was.plan, key: page?.key ?? was.key, limits: [...program.limits, ...app.map((l) => ({ ...l, name: l.name.endsWith(APP) ? l.name : l.name + APP, main: false }))] }
  }
  if (!page) return program.is === 'missing' || was.limits.some((l) => l.main && ofApp(l)) ? was : program
  return page.is === 'ready' || program.is === 'missing' ? page : program
}
const APP = ', Gemini app'
/** Said under the figures of both. */
export const APART = 'Google counts the Gemini app apart from what answers in Mayorly and works for your other AIs.'
/** Whether the app's own allowance stands beside the one that Mayorly and the others use. */
export const appApart = (p: PlanUsage): boolean => p.limits.some((l) => ofApp(l) && !l.main) && p.limits.some((l) => l.main && !ofApp(l))

/** What the Gemini app's page of usage limits says, in English: a part for the 5 hours it goes by and one for the week, each with its share used and its reset in either order. */
export function geminiUsage(text: string, at: number): PlanUsage {
  const none = usageUnknown('gemini')
  const from = text.search(/current usage/i)
  if (from < 0) return { ...none, is: /\bsign in\b/i.test(text) ? 'out' : 'failed' }
  const key = text.slice(0, from).match(/usage limits\s+(free|plus|pro|ultra)\b/i)?.[1].toLowerCase() ?? null
  const rest = text.slice(from)
  const cut = rest.search(/weekly limit/i)
  const read = (part: string, l: Omit<Limit, 'used' | 'resetsAt'>): Limit[] => {
    const used = part.match(/(\d+(?:[.,]\d+)?)\s*%\s*used/i)
    return used ? [{ ...l, used: share(Number(used[1].replace(',', '.'))) ?? 0, resetsAt: resetIn(part, at) }] : []
  }
  const limits = [
    ...(cut < 0 ? [] : read(rest.slice(cut), { id: 'app-week', name: 'Week', windowMs: WEEK, main: true })),
    ...read(cut < 0 ? rest : rest.slice(0, cut), { id: 'app-5h', name: '5 hours', windowMs: 5 * HOUR, main: cut < 0 }),
  ]
  return { ...none, key, plan: key && key[0].toUpperCase() + key.slice(1), is: limits.length ? 'ready' : 'failed', limits, at: limits.length ? at : null }
}

/** A drop before the reset, kept until a good reading reaches that window's end. */
export function earlyUsage(was: PlanUsage, is: PlanUsage): PlanUsage {
  if (is.is !== 'ready' || is.at === null || was.at === null || is.at <= was.at || is.id !== was.id || is.key !== was.key) return is
  const at = is.at
  const after = was.at
  return { ...is, limits: is.limits.map((l) => {
    const last = was.limits.find((x) => x.id === l.id)
    if (!last || (last.resetsAt !== null && at >= last.resetsAt)) return l
    // OpenAI gave two such gifts on two days running: the last one is what is on the screen.
    const early = last.resetsAt !== null && last.resetsAt - at > 10 * MIN && last.used - l.used >= 3 ? { at, after, used: last.used } : last.early
    return early ? { ...l, early } : l
  }) }
}

/** A new reading over what was known: one that failed leaves the last good one, which says when it was read. */
export function newer(was: PlanUsage, is: PlanUsage): PlanUsage {
  if (is.is === 'ready') return earlyUsage(was, is)
  // The kept figures still belong to the plan they were read from.
  const keeps = is.is !== 'missing' && was.at !== null
  return { ...is, plan: keeps ? was.plan : is.plan ?? was.plan, key: keeps ? was.key : is.key ?? was.key, limits: is.is === 'missing' ? [] : was.limits, at: is.is === 'missing' ? null : was.at }
}

// ---- the pace ----

export interface Pace {
  used: number
  left: number
  /** Where one should be by now to use all of it, 0 to 100: the flag. Null while no window runs. */
  by: number | null
  /** What goes unused if it goes on like this, 0 to 100. */
  unused: number
  /** When it is used up at this pace, where that is before the reset. */
  dryAt: number | null
  /** How much a day uses up the rest, where there is a day left. */
  aDay: number | null
  resetsAt: number | null
  /** Used up; quicker than the clock; with it; slower; it has only just begun; or nothing was asked since the last reset. */
  is: 'full' | 'ahead' | 'on' | 'behind' | 'new' | 'idle'
}
/** This near the flag is on pace. */
const NEAR = 5
/** Before this much of a window is over nobody can tell how it goes. */
const EARLY = 0.03

export function paceOf(l: Limit, now: number): Pace {
  // Read before a reset that has been since: it began anew, and nobody has said yet when the next one is.
  if (l.resetsAt === null || l.resetsAt <= now) {
    const used = l.resetsAt === null ? l.used : 0
    return { used, left: 100 - used, by: null, unused: 100 - used, dryAt: null, aDay: null, resetsAt: null, is: used >= 99.5 ? 'full' : 'idle' }
  }
  const gone = Math.min(1, Math.max(0, 1 - (l.resetsAt - now) / l.windowMs))
  const by = gone * 100
  const left = 100 - l.used
  const days = (l.resetsAt - now) / DAY
  const at = gone > 0 ? l.used / gone : 0
  const is = l.used >= 99.5 ? 'full' : gone < EARLY && Math.abs(l.used - by) <= NEAR ? 'new' : l.used - by > NEAR ? 'ahead' : by - l.used > NEAR ? 'behind' : 'on'
  return {
    used: l.used, left, by, resetsAt: l.resetsAt, is,
    unused: is === 'full' || is === 'new' ? 0 : Math.min(left, Math.max(0, 100 - at)),
    dryAt: is === 'ahead' && at > 100 ? now + ((100 - l.used) / l.used) * gone * l.windowMs : null,
    aDay: is !== 'full' && days >= 1 ? left / days : null,
  }
}

// ---- in words ----

const pct = (x: number) => `${Math.round(x)}%`
/** "6 d 3 h", "4 h 5 min", "12 min". */
export function howLong(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN))
  if (m < 60) return `${m} min`
  if (m < 48 * 60) return m % 60 && m < 24 * 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 60)} h`
  const h = Math.round(m / 60)
  return h % 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h / 24} d`
}
const clock = (at: number, tz?: string) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(at).replace(/\s/g, ' ').replace(':00 ', ' ')
const dayKey = (at: number, tz?: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(at)
const MAKER: Record<UsageId, string> = { claude: 'Anthropic', chatgpt: 'OpenAI', gemini: 'Google' }
export function earlyWords(id: UsageId, l: Limit, now: number, tz?: string): string {
  if (!l.early) return ''
  const { at, after, used } = l.early
  const day = (time: number) => dayKey(time, tz) === dayKey(now, tz) ? 'today' : new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: tz }).format(time)
  const between = dayKey(after, tz) === dayKey(at, tz)
    ? `${clock(after, tz)} and ${clock(at, tz)} ${day(at)}`
    : `${clock(after, tz)} ${day(after)} and ${clock(at, tz)} ${day(at)}`
  return `${MAKER[id]} started this ${l.windowMs === WEEK ? 'week' : 'window'} over early, between ${between}. ${pct(used)} was used before that.`
}
/** "today 7:50 PM", "tomorrow 3 PM", "Tuesday 3 PM", "Jan 2, 10:54 AM". */
export function whenOf(at: number, now: number, tz?: string): string {
  const day = dayKey(at, tz)
  if (day === dayKey(now, tz)) return `today ${clock(at, tz)}`
  if (day === dayKey(now + DAY, tz)) return `tomorrow ${clock(at, tz)}`
  if (at - now < 6 * DAY && at > now) return `${new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: tz }).format(at)} ${clock(at, tz)}`
  return `${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: tz }).format(at)}, ${clock(at, tz)}`
}
export const resetWords = (p: Pace, now: number, tz?: string): string =>
  p.resetsAt === null ? (p.is === 'full' ? 'No reset is told' : 'Starts with your next question') : `Resets ${whenOf(p.resetsAt, now, tz)}, in ${howLong(p.resetsAt - now)}`

export interface PaceWords { /** Two or three words, beside the bar. */ short: string; /** What to do about it. */ long: string }
export function paceWords(p: Pace, now: number, tz?: string): PaceWords {
  const each = p.aDay !== null ? `${pct(p.aDay)} a day uses it all` : p.resetsAt ? `${pct(p.left)} to use in ${howLong(p.resetsAt - now)}` : ''
  switch (p.is) {
    case 'full': return { short: 'All used', long: p.resetsAt ? `Nothing wasted. It is back ${whenOf(p.resetsAt, now, tz)}` : 'Nothing wasted' }
    case 'idle': return { short: 'Not started', long: 'Nothing used since the last reset' }
    case 'new': return { short: 'Just begun', long: each }
    case 'on': return { short: 'On pace', long: each }
    case 'ahead': return { short: 'Ahead', long: p.dryAt ? `At this pace it runs out ${whenOf(p.dryAt, now, tz)}, ${howLong(p.resetsAt! - p.dryAt)} before the reset` : each }
    case 'behind': return { short: `${pct(p.by! - p.used)} behind`, long: `At this pace ${pct(p.unused)} goes unused. ${each}` }
  }
}

/** A limit on all that a plan does, not one model of it. */
const onAll = (p: PlanUsage) => (l: Limit): boolean => l.main || l.id === '5h' || l.id.startsWith('codex-') || (l.id === 'app-5h' && !appApart(p))
/** Until when a plan answers nothing, one of its limits being used up; null while it does. */
export function spentUntil(p: PlanUsage, now: number): number | null {
  const until = p.limits.filter(onAll(p)).filter((l) => l.used >= 99.5 && l.resetsAt !== null && l.resetsAt > now).map((l) => l.resetsAt!)
  return until.length ? Math.max(...until) : null
}

export interface PlanBar {
  id: UsageId | 'skydive'
  pace: Pace
  /** At a limit until then. */
  until: number | null
  /** Where in the bar each whole day before the reset begins, 0 to 100: so many of them past the flag, so many days are left. */
  days: number[]
  /** Skydive's own line, under ChatGPT's: its part of the week they share. */
  sky?: { took: number; onMs: number; leftMs: number }
}
/** Counted back from the reset, so a mark is a whole day away from it whenever the week began. */
const daysOf = (l: Limit): number[] => Array.from({ length: Math.max(0, Math.ceil(l.windowMs / DAY) - 1) }, (_, i) => 100 - (((i + 1) * DAY) / l.windowMs) * 100).filter((x) => x > 0).reverse()
/** The plans that have something to show under the tomato: those that were read here, by the limit that says how much is left. */
export const planBars = (v: UsageView | null, now: number): PlanBar[] => (v?.plans ?? []).flatMap((p) => {
  const l = p.is === 'missing' || p.is === 'out' ? undefined : p.limits.find((x) => x.main)
  if (!l) return []
  const bar: PlanBar = { id: p.id, pace: paceOf(l, now), until: spentUntil(p, now), days: daysOf(l) }
  // It has no allowance of its own: its line is ChatGPT's week with its flag, and in it how much of that Skydive took.
  const { took, onMs, leftMs } = skydiveOf(p, v!.spells, now)
  return p.id === 'chatgpt' && took !== null && onMs !== null && leftMs !== null ? [bar, { ...bar, id: 'skydive', sky: { took, onMs, leftMs } }] : [bar]
})
/** "Claude: 39% left, on pace. Resets in 2 d 14 h." */
export function barWords({ id, pace, until, sky }: PlanBar, now: number, tz?: string): string {
  if (id === 'skydive') {
    if (!sky) return ''
    if (until !== null || sky.leftMs < MIN) return `Skydive: nothing left${until === null ? '' : ` until ${whenOf(until, now, tz)}`}.`
    // Who used it, since the bar is as full as ChatGPT's while Skydive may not have been on at all.
    const rest = Math.round(pace.used - sky.took)
    const took = Math.round(sky.took)
    const who = took && rest ? `Of the week they share, Skydive used ${took}% and ChatGPT ${rest}%`
      : rest ? `ChatGPT used ${rest}% of the week they share, Skydive none`
        : took ? `It used ${took}% of the week it shares with ChatGPT`
          : 'Nothing is used of the week it shares with ChatGPT'
    return `Skydive: ${howLong(sky.leftMs)} left. ${who}.`
  }
  if (until !== null && pace.is !== 'full') return `${USAGE_NAME[id]}: at its limit until ${whenOf(until, now, tz)}. ${pct(pace.left)} of the week left.`
  const how = paceWords(pace, now, tz).short
  return `${USAGE_NAME[id]}: ${pace.is === 'full' ? '' : `${pct(pace.left)} left, `}${how[0].toLowerCase()}${how.slice(1)}.${pace.resetsAt === null ? '' : ` Resets in ${howLong(pace.resetsAt - now)}.`}`
}

// ---- Skydive ----

/**
 * Skydive has no limit of its own: it draws on the one ChatGPT Work and Codex go by, for as long as it listens. The hours a
 * week that comes to, were all of it spent on Skydive, are OpenAI's own figures, at its Default speed
 * (openai.com/index/meet-skydive, 18 December 2026).
 */
export const SKYDIVE_HOURS: Record<string, number> = { prolite: 5, pro: 10, promax: 25 }
/** The bundle ids its microphone is read by begin so. */
export const isSkydive = (app: string): boolean => /^com\.openai\.sky\.dive\b/i.test(app)

export type Spell = [from: number, to: number]
/** Listening just now: the last spell goes on, or a new one begins, where it was last seen longer ago than `gap`. Older than nine days is of no window any more. */
export function heardOn(spells: Spell[], now: number, every: number): Spell[] {
  const last = spells.at(-1)
  const kept = spells.filter(([, to]) => now - to < 9 * DAY)
  return last && now - last[1] <= every * 2.5 && now >= last[1] ? [...kept.slice(0, -1), [last[0], now]] : [...kept, [Math.max(now - every, last?.[1] ?? 0), now]]
}
export const spentIn = (spells: Spell[], from: number, to: number): number => spells.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0)

export interface Skydive {
  /** What is left of the week comes to this much of it. Null where the plan has none, or OpenAI gives no figure. */
  leftMs: number | null
  /** All of a week is this much. */
  weekMs: number | null
  /** How long it was on since the last reset, on this computer; null where that cannot be told. */
  onMs: number | null
  /** About how much of the week that took, 0 to 100, never more than was used at all. */
  took: number | null
  /** On for this long a day, the rest is used up. */
  aDayMs: number | null
}
export function skydiveOf(chatgpt: PlanUsage, spells: Spell[] | null, now: number): Skydive {
  const l = chatgpt.limits.find((x) => x.main)
  const hours = chatgpt.key ? SKYDIVE_HOURS[chatgpt.key] : undefined
  if (!l || !hours) return { leftMs: null, weekMs: null, onMs: null, took: null, aDayMs: null }
  const p = paceOf(l, now)
  const weekMs = hours * HOUR * (l.windowMs / WEEK)
  const leftMs = (p.left / 100) * weekMs
  // A gift can start it over without moving the reset date. Count from when that was seen.
  const began = Math.max(p.resetsAt === null ? (l.resetsAt ?? now) : p.resetsAt - l.windowMs, l.early?.at ?? 0)
  const onMs = spells && spentIn(spells, began, now)
  const days = p.resetsAt === null ? null : (p.resetsAt - now) / DAY
  return { leftMs, weekMs, onMs, took: onMs === null ? null : Math.min(p.used, (onMs / weekMs) * 100), aDayMs: days !== null && days >= 1 ? leftMs / days : null }
}

// ---- before it is gone ----

/** What has been said of a reset already, by plan and which of the two times it was: the reset it was about. */
export type Said = Record<string, number>
const WARN = [{ id: 'hours', within: 4 * HOUR, least: 10 }, { id: 'day', within: DAY, least: 20 }] as const
/**
 * One line for the pet before a week resets with a good part of it unused: a day before, and four hours before. Only of a
 * plan's main limit where that is days long, since five hours come round again before the next question, and each once.
 */
export function wasteWord(plans: PlanUsage[], said: Said, now: number, tz?: string): { text: string; said: Said } | null {
  for (const w of WARN) {
    const about = plans.flatMap((plan) => {
      const l = plan.limits.find((x) => x.main && x.windowMs > DAY)
      const p = l && paceOf(l, now)
      if (!p?.resetsAt || p.left < w.least || p.resetsAt - now > w.within) return []
      const key = `${plan.id}:${w.id}`
      return Math.abs((said[key] ?? 0) - p.resetsAt) < 6 * HOUR ? [] : [{ plan, p, resetsAt: p.resetsAt, key }]
    }).sort((a, b) => a.resetsAt - b.resetsAt)
    const [x] = about
    if (!x) continue
    const sky = x.plan.id === 'chatgpt' ? skydiveOf(x.plan, null, now).leftMs : null
    return {
      text: `${USAGE_NAME[x.plan.id]} resets ${whenOf(x.resetsAt, now, tz)} with ${pct(x.p.left)} unused${sky ? `, about ${howLong(sky)} of Skydive` : ''}`,
      // Four hours before, the day's is over with as well.
      said: { ...said, [x.key]: x.resetsAt, ...(w.id === 'hours' ? { [`${x.plan.id}:day`]: x.resetsAt } : {}) },
    }
  }
  return null
}

/** Whether a week ends soon enough that a reading should be a fresh one. */
export const endsSoon = (p: PlanUsage, now: number): boolean => p.limits.some((l) => l.main && l.resetsAt !== null && l.resetsAt > now && l.resetsAt - now < DAY + 2 * HOUR)

// ---- what the page is told ----

export interface UsageView {
  plans: PlanUsage[]
  /** When Skydive listened, on this computer; null where nobody can tell. */
  spells: Spell[] | null
  /** Being read now. */
  reading: UsageId[]
}
