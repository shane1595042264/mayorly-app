import { describe, expect, it } from 'vitest'
import { agyUsage, appApart, barWords, claudeUsage, codexUsage, earlyUsage, earlyWords, endsSoon, geminiOf, geminiUsage, heardOn, howLong, isSkydive, newer, paceOf, paceWords, planBars, resetIn, resetWords, skydiveOf, spentIn, spentUntil, usageUnknown, wasteWord, WEEK, whenOf, type Limit, type PlanUsage, type Spell } from './usage'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 11, 26, 16, 0)
const TZ = 'America/New_York'
const week = (used: number, inMs: number | null, more: Partial<Limit> = {}): Limit => ({ id: 'week', name: 'Week', used, resetsAt: inMs === null ? null : NOW + inMs, windowMs: WEEK, main: true, ...more })
const plan = (id: PlanUsage['id'], ...limits: Limit[]): PlanUsage => ({ ...usageUnknown(id), is: 'ready', limits, at: NOW })

describe('what Claude Code says', () => {
  const answer = { subscription_type: 'max', rate_limits_available: true, rate_limits: { five_hour: { utilization: 12.5, resets_at: '2026-12-26T19:00:00Z' }, seven_day: { utilization: 61, resets_at: '2026-12-29T14:00:00Z' }, seven_day_opus: null, seven_day_sonnet: { utilization: null, resets_at: null }, model_scoped: [{ display_name: 'Fable', utilization: 30, resets_at: '2026-12-29T14:00:00Z' }] } }
  it('is the week, the five hours and the models that have a week of their own', () => {
    const u = claudeUsage(answer, NOW)
    expect(u).toMatchObject({ is: 'ready', plan: 'Max', key: 'max', at: NOW })
    expect(u.limits.map((l) => [l.name, l.used, l.main])).toEqual([['Week', 61, true], ['5 hours', 12.5, false], ['Week, Fable', 30, false]])
    expect(u.limits[0].resetsAt).toBe(Date.UTC(2026, 11, 29, 14))
  })
  it('is told apart from a sign-in that has ended and an answer without the figures', () => {
    expect(claudeUsage({ subscription_type: null, rate_limits_available: false, rate_limits: null }, NOW).is).toBe('out')
    expect(claudeUsage({ subscription_type: 'max', rate_limits_available: true, rate_limits: null }, NOW)).toMatchObject({ is: 'failed', plan: 'Max' })
    expect(claudeUsage(null, NOW).is).toBe('out')
  })
})

describe('what Codex says', () => {
  it('is one week for all, with the plan by its price', () => {
    const l = { limitId: 'codex', limitName: null, primary: { usedPercent: 1, windowDurationMins: 10080, resetsAt: 1798905261 }, secondary: null, planType: 'prolite' }
    const u = codexUsage({ rateLimits: l, rateLimitsByLimitId: { codex: l } }, NOW)
    expect(u).toMatchObject({ is: 'ready', plan: 'Pro, $100', key: 'prolite' })
    expect(u.limits).toEqual([{ id: 'codex-0', name: 'Week', used: 1, windowMs: WEEK, resetsAt: 1798905261000, main: true }])
  })
  it('puts the longest window first, and names a limit of a model of its own', () => {
    const l = { planType: 'plus', primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1 }, secondary: { usedPercent: 20, windowDurationMins: 10080, resetsAt: 2 } }
    const u = codexUsage({ rateLimits: l, rateLimitsByLimitId: { spark: { limitName: 'Spark', primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 3 } }, codex: l } }, NOW)
    expect(u.limits.map((x) => [x.name, x.main])).toEqual([['Week', true], ['5 hours, Spark', false], ['5 hours', false]])
    expect(codexUsage({ rateLimits: l, rateLimitsByLimitId: null }, NOW).limits).toHaveLength(2)
    expect(codexUsage({}, NOW).is).toBe('failed')
  })
})

describe("what Google's program says", () => {
  // As `agy usage --json` put it on 2026-12-26.
  const bucket = (id: string, window: string, remaining_fraction: number, reset_time?: string) => ({ id, name: 'Limit Remaining', window, remaining_fraction, reset_time })
  const answer = (...groups: object[]) => ({ status: 'SUCCESS', response: '', command: { name: 'usage', data: { groups } } })
  const own = { name: 'Gemini Models', buckets: [bucket('gemini-5h', '5h', 0.297, '2026-12-26T18:00:00Z'), bucket('gemini-weekly', 'weekly', 0.8178, '2027-01-02T23:12:03Z')] }
  it('is what is used of the week and the five hours, from what is left of them', () => {
    const u = agyUsage(answer(own), NOW)
    expect(u).toMatchObject({ id: 'gemini', is: 'ready', at: NOW })
    expect(u.limits.map((l) => [l.id, l.name, Math.round(l.used), l.main])).toEqual([['week', 'Week', 18, true], ['5h', '5 hours', 70, false]])
    expect(u.limits[0].resetsAt).toBe(Date.UTC(2027, 0, 2, 23, 12, 3))
  })
  it("names other makers' models apart, and never takes theirs for Gemini's", () => {
    const u = agyUsage(answer({ name: 'Other Models', buckets: [bucket('other-weekly', 'weekly', 0)] }, own), NOW)
    expect(u.limits.map((l) => [l.name, l.main])).toEqual([['Week', true], ['Week, Other Models', false], ['5 hours', false]])
    expect(spentUntil(u, NOW)).toBeNull()
  })
  it('knows a sign-in that has ended, and an answer it cannot read', () => {
    expect(agyUsage({ signed: false }, NOW).is).toBe('out')
    for (const odd of [null, {}, { status: 'ERROR', response: 'Not now' }, answer({ name: 'Gemini Models', buckets: [null, { window: 'weekly' }, bucket('gemini-x', 'soon', 1)] })]) expect(agyUsage(odd, NOW)).toMatchObject({ is: 'failed', limits: [] })
  })
})

describe('Gemini, which Google counts twice', () => {
  const both = (program: PlanUsage, page: PlanUsage | null, was = usageUnknown('gemini')) => geminiOf(program, page, was)
  const app = (used: number): PlanUsage => ({ ...plan('gemini', week(used, 6 * DAY, { id: 'app-week' }), week(0, HOUR, { id: 'app-5h', name: '5 hours', windowMs: 5 * HOUR, main: false })), plan: 'Pro', key: 'pro' })
  const program = plan('gemini', week(18, 6 * DAY), week(70, HOUR, { id: '5h', name: '5 hours', windowMs: 5 * HOUR, main: false }))
  it("goes by the program, with the app's own allowance beside it", () => {
    const u = both(program, app(3))
    expect(u).toMatchObject({ is: 'ready', plan: 'Pro', key: 'pro' })
    expect(u.limits.map((l) => [l.name, l.used, l.main])).toEqual([['Week', 18, true], ['5 hours', 70, false], ['Week, Gemini app', 3, false], ['5 hours, Gemini app', 0, false]])
    expect(appApart(u)).toBe(true)
    // Not looked at, or closed: what the app's page said last stays, under the same names.
    for (const page of [null, { ...usageUnknown('gemini'), is: 'failed' as const }]) expect(both({ ...program, at: NOW + HOUR }, page, u)).toMatchObject({ is: 'ready', plan: 'Pro', at: NOW + HOUR, limits: u.limits })
  })
  it("is not at its limit where only the app is", () => {
    const full = { ...app(3), limits: app(3).limits.map((l) => ({ ...l, used: 100 })) }
    expect(spentUntil(both(program, full), NOW)).toBeNull()
    expect(spentUntil({ ...full, limits: [app(3).limits[0], full.limits[1]] }, NOW)).toBe(NOW + HOUR)
  })
  it('is the app alone where there is no program, and says of the program why it is silent', () => {
    const missing: PlanUsage = { ...usageUnknown('gemini'), is: 'missing' }
    const out: PlanUsage = { ...missing, is: 'out' }
    expect(both(missing, app(3))).toEqual(app(3))
    expect(both(out, app(3)).limits[0]).toMatchObject({ id: 'app-week', name: 'Week', main: true })
    expect(both(missing, null, app(3))).toEqual(app(3))
    expect(both(out, null, app(3))).toEqual(app(3))
    expect(both(out, missing).is).toBe('out')
    expect(both(missing, { ...missing, is: 'failed', why: 'Aside is closed' }).why).toBe('Aside is closed')
    // It had the word once: that it has none now is news.
    expect(both(out, null, both(program, app(3))).is).toBe('out')
  })
  it('never takes the one for the other beginning anew', () => {
    const was = app(64)
    expect(newer(was, both({ ...program, at: NOW + HOUR }, null, was)).limits.some((l) => l.early)).toBe(false)
  })
})

describe("what the Gemini app's page says", () => {
  // A time on that page is by the computer's own clock.
  const now = new Date(2026, 11, 26, 11, 5).getTime()
  const page = 'Usage limits\nPRO\n\nYour plan\'s limits determine how much you can use Gemini over time.\n\nCurrent usage\ninfo\n7% used\nResets at 11:50 AM\nWeekly limit\nResets Dec 26 at 7:50 PM\n64% used\nGet 5x more usage with AI Ultra'
  it('is five hours and a week, whichever way round each is written', () => {
    const u = geminiUsage(page, now)
    expect(u).toMatchObject({ is: 'ready', plan: 'Pro' })
    expect(u.limits.map((l) => [l.name, l.used, l.main])).toEqual([['Week', 64, true], ['5 hours', 7, false]])
    expect(u.limits[0].resetsAt).toBe(new Date(2026, 11, 26, 19, 50).getTime())
    expect(u.limits[1].resetsAt).toBe(new Date(2026, 11, 26, 11, 50).getTime())
  })
  it('reads a time as the next one there is', () => {
    expect(resetIn('Resets at 2:10\u202fAM', now)).toBe(new Date(2026, 11, 27, 2, 10).getTime())
    expect(resetIn('Resets tomorrow at 9:00 AM', now)).toBe(new Date(2026, 11, 27, 9).getTime())
    expect(resetIn('Resets Jan 2 at 12:05 AM', now)).toBe(new Date(2027, 0, 2, 0, 5).getTime())
    expect(resetIn('Resets at 14:30', now)).toBe(new Date(2026, 11, 26, 14, 30).getTime())
    expect(resetIn('Resets soon', now)).toBeNull()
  })
  it('knows a page that wants a sign-in, and one it cannot read', () => {
    expect(geminiUsage('Meet Gemini\nSign in', now).is).toBe('out')
    expect(geminiUsage('Something went wrong', now).is).toBe('failed')
  })
})

it('keeps the last good reading where a new one fails, but not of a program that is gone', () => {
  const was = { ...plan('claude', week(10, DAY)), plan: 'Max', key: 'max' }
  expect(newer(was, { ...usageUnknown('claude'), is: 'out' })).toMatchObject({ is: 'out', plan: 'Max', limits: was.limits, at: NOW })
  expect(newer(was, { ...usageUnknown('claude'), is: 'missing' })).toMatchObject({ is: 'missing', limits: [], at: null })
})

describe('a window that began anew early', () => {
  const was = { ...plan('chatgpt', week(36, WEEK)), key: 'prolite' }
  const read = (used: number, at = NOW + HOUR, more: Partial<Limit> = {}): PlanUsage => ({ ...was, at, limits: [week(used, WEEK, more)] })
  const early = { at: NOW + HOUR, after: NOW, used: 36 }
  it('notices a drop of at least three points, by limit id, without changing either reading', () => {
    const is = read(0)
    expect(earlyUsage(was, is).limits[0].early).toEqual(early)
    expect(earlyUsage(was, read(33)).limits[0].early).toEqual(early)
    expect(was.limits[0].early).toBeUndefined()
    expect(is.limits[0].early).toBeUndefined()
    const before = { ...was, limits: [...was.limits, week(80, DAY, { id: 'other', main: false })] }
    const after = { ...read(0), limits: [week(75, DAY, { id: 'other', main: false }), week(0, WEEK), week(0, DAY, { id: 'new', main: false })] }
    expect(earlyUsage(before, after).limits.map((l) => l.early?.used)).toEqual([80, 36, undefined])
  })
  it('ignores a small wobble, a normal reset and the ten minutes before it', () => {
    expect(earlyUsage(was, read(35)).limits[0].early).toBeUndefined()
    expect(earlyUsage(was, read(33.1)).limits[0].early).toBeUndefined()
    for (const at of [NOW + WEEK - 10 * 60_000, NOW + WEEK - 1, NOW + WEEK, NOW + WEEK + HOUR]) {
      expect(earlyUsage(was, read(0, at)).limits[0].early).toBeUndefined()
    }
    expect(earlyUsage(was, read(0, NOW + WEEK - 10 * 60_000 - 1)).limits[0].early).toBeDefined()
  })
  it('needs an earlier reading, a reset date and the same plan', () => {
    expect(earlyUsage(usageUnknown('chatgpt'), read(0)).limits[0].early).toBeUndefined()
    expect(earlyUsage(was, read(0, NOW)).limits[0].early).toBeUndefined()
    expect(earlyUsage(was, read(0, NOW - HOUR)).limits[0].early).toBeUndefined()
    expect(earlyUsage({ ...was, limits: [week(36, null)] }, read(0)).limits[0].early).toBeUndefined()
    expect(earlyUsage(was, { ...read(0), key: 'pro' }).limits[0].early).toBeUndefined()
    expect(earlyUsage(was, { ...read(0), at: null }).limits[0].early).toBeUndefined()
  })
  it('uses the last good reading across a failure and never treats a failure as a drop', () => {
    const failed = newer(was, { ...read(0), is: 'failed' })
    expect(failed).toMatchObject({ is: 'failed', at: NOW, limits: was.limits })
    expect(earlyUsage(was, { ...read(0), is: 'failed' }).limits[0].early).toBeUndefined()
    expect(newer(failed, read(0, NOW + 2 * HOUR)).limits[0].early).toEqual({ ...early, at: NOW + 2 * HOUR })
  })
  it('keeps the identity of the last good reading when a changed plan fails to give figures', () => {
    const failed = newer(was, { ...read(0), key: 'pro', plan: 'Pro, $200', is: 'failed' })
    expect(failed.key).toBe('prolite')
    expect(newer(failed, { ...read(0, NOW + 2 * HOUR), key: 'pro' }).limits[0].early).toBeUndefined()
  })
  it('keeps the note over readings and failures, until that window resets normally', () => {
    const first = newer(was, read(0))
    const next = newer(first, read(5, NOW + 2 * HOUR))
    const lower = newer(next, read(0, NOW + 3 * HOUR))
    const failed = newer(lower, { ...usageUnknown('chatgpt'), is: 'failed' })
    const later = newer(failed, read(10, NOW + WEEK - 1))
    for (const p of [first, next]) expect(p.limits[0].early).toEqual(early)
    // A second gift the same week is the one that is said.
    for (const p of [lower, failed, later]) expect(p.limits[0].early?.used).toBe(5)
    expect(newer(later, read(0, NOW + WEEK, { resetsAt: NOW + 2 * WEEK })).limits[0].early).toBeUndefined()
    expect(newer(first, { ...read(0, NOW + 2 * HOUR), key: 'pro' }).limits[0].early).toBeUndefined()
  })
  it('follows the reset of the new window when its end moved', () => {
    const first = newer(was, read(0, NOW + HOUR, { resetsAt: NOW + WEEK + HOUR }))
    const next = newer(first, read(5, NOW + WEEK, { resetsAt: NOW + WEEK + HOUR }))
    expect(next.limits[0].early).toEqual(early)
    expect(newer(next, read(0, NOW + WEEK + HOUR, { resetsAt: NOW + 2 * WEEK + HOUR })).limits[0].early).toBeUndefined()
  })
  it('says who started it over and the two times, today or on a weekday', () => {
    const l = week(0, WEEK, { early: { at: Date.UTC(2026, 11, 26, 22, 39), after: Date.UTC(2026, 11, 26, 21, 31), used: 36 } })
    expect(earlyWords('chatgpt', l, l.early!.at, TZ)).toBe('OpenAI started this week over early, between 4:31 PM and 5:39 PM today. 36% was used before that.')
    expect(earlyWords('claude', l, NOW + DAY, TZ)).toBe('Anthropic started this week over early, between 4:31 PM and 5:39 PM Saturday. 36% was used before that.')
    expect(earlyWords('gemini', { ...l, windowMs: 5 * HOUR }, NOW + DAY, TZ)).toBe('Google started this window over early, between 4:31 PM and 5:39 PM Saturday. 36% was used before that.')
    expect(earlyWords('chatgpt', week(0, WEEK), NOW, TZ)).toBe('')
  })
  it('dates both ends when the readings straddle midnight, using the usual clock', () => {
    const at = Date.UTC(2026, 11, 27, 5)
    const l = week(0, WEEK, { early: { at, after: at - HOUR, used: 36 } })
    expect(earlyWords('chatgpt', l, at, TZ)).toBe('OpenAI started this week over early, between 11 PM Saturday and 12 AM today. 36% was used before that.')
  })
})

describe('the pace', () => {
  it('puts the flag where the week is', () => {
    expect(paceOf(week(50, 3.5 * DAY), NOW)).toMatchObject({ by: 50, is: 'on', left: 50, unused: 0 })
    expect(paceOf(week(47, 3.5 * DAY), NOW).is).toBe('on')
  })
  it('says what goes unused, and what a day it would take', () => {
    const p = paceOf(week(20, 3.5 * DAY), NOW)
    expect(p).toMatchObject({ is: 'behind', by: 50, unused: 60, dryAt: null })
    expect(p.aDay).toBeCloseTo(80 / 3.5)
    expect(paceWords(p, NOW, TZ)).toEqual({ short: '30% behind', long: 'At this pace 60% goes unused. 23% a day uses it all' })
  })
  it('says when it runs out before the reset', () => {
    const p = paceOf(week(80, 3.5 * DAY), NOW)
    expect(p.is).toBe('ahead')
    expect(p.dryAt! - NOW).toBeCloseTo((20 / 80) * 3.5 * DAY, -2)
    expect(paceWords(p, NOW, TZ).long).toBe('At this pace it runs out tomorrow 8 AM, 2 d 15 h before the reset')
  })
  it('does not judge a window that has only just begun, unless much is gone already', () => {
    expect(paceOf(week(1, WEEK - HOUR), NOW)).toMatchObject({ is: 'new', unused: 0 })
    expect(paceOf(week(20, WEEK - HOUR), NOW).is).toBe('ahead')
  })
  it('knows one that is used up, one that nothing was asked in, and one read before its last reset', () => {
    expect(paceOf(week(100, DAY), NOW)).toMatchObject({ is: 'full', unused: 0, aDay: null })
    expect(paceOf(week(0, null), NOW)).toMatchObject({ is: 'idle', by: null })
    expect(paceOf(week(90, -HOUR), NOW)).toMatchObject({ is: 'idle', used: 0, left: 100, resetsAt: null })
    expect(resetWords(paceOf(week(0, null), NOW), NOW, TZ)).toBe('Starts with your next question')
  })
  it('never says more than all or less than nothing', () => {
    for (let used = 0; used <= 100; used += 7) for (let left = 0.01; left < 9; left += 0.31) {
      const p = paceOf(week(used, left * DAY), NOW)
      expect(p.by).toBeGreaterThanOrEqual(0)
      expect(p.by).toBeLessThanOrEqual(100)
      expect(p.unused).toBeGreaterThanOrEqual(0)
      expect(p.unused).toBeLessThanOrEqual(100 - used)
      if (p.dryAt) expect(p.dryAt).toBeLessThanOrEqual(p.resetsAt!)
      expect(paceWords(p, NOW, TZ).long).not.toMatch(/NaN|Infinity|undefined|\u2014/)
    }
  })
})

it('says times as somebody would', () => {
  expect([12 * 60_000, HOUR * 4 + 300_000, HOUR * 30, DAY * 6 + HOUR * 3, DAY * 2].map(howLong)).toEqual(['12 min', '4 h 5 min', '30 h', '6 d 3 h', '2 d'])
  expect(whenOf(NOW + 2 * HOUR, NOW, TZ)).toBe('today 1 PM')
  expect(whenOf(NOW + 20 * HOUR, NOW, TZ)).toBe('tomorrow 7 AM')
  expect(whenOf(NOW + 3 * DAY, NOW, TZ)).toBe('Tuesday 11 AM')
  expect(whenOf(NOW + 7 * DAY, NOW, TZ)).toBe('Jan 2, 11 AM')
})

describe('Skydive', () => {
  const pro = (used: number, inMs: number): PlanUsage => ({ ...plan('chatgpt', week(used, inMs)), key: 'prolite' })
  it('has what is left of the week, in hours, and a day', () => {
    const s = skydiveOf(pro(40, 4 * DAY), null, NOW)
    expect(s.leftMs).toBeCloseTo(3 * HOUR)
    expect(s.aDayMs).toBeCloseTo(0.75 * HOUR)
    expect(s.onMs).toBeNull()
  })
  it('counts the time it was on since the reset, and never more of the week than was used', () => {
    const began = NOW + 4 * DAY - WEEK
    const spells: Spell[] = [[began - HOUR, began + HOUR / 2], [NOW - HOUR, NOW - HOUR / 2]]
    expect(skydiveOf(pro(40, 4 * DAY), spells, NOW)).toMatchObject({ onMs: HOUR, took: 20 })
    expect(skydiveOf(pro(10, 4 * DAY), spells, NOW).took).toBe(10)
  })
  it('counts only listening since the early reset, whether or not its end moved', () => {
    const at = NOW - HOUR
    const spells: Spell[] = [[NOW - 3 * HOUR, NOW - 2 * HOUR], [at - HOUR / 2, at + HOUR / 2], [NOW - HOUR / 4, NOW]]
    for (const resetsAt of [NOW + 4 * DAY, at + WEEK]) {
      const before = { ...pro(36, 4 * DAY), at: at - HOUR }
      const first = newer(before, { ...pro(0, 4 * DAY), at, limits: [week(0, 4 * DAY, { resetsAt })] })
      const after = newer(first, { ...pro(30, 4 * DAY), limits: [week(30, 4 * DAY, { resetsAt })] })
      expect(skydiveOf(after, spells, NOW)).toMatchObject({ onMs: 0.75 * HOUR, took: 15 })
    }
  })
  it('says nothing of a plan OpenAI gives no hours for', () => {
    expect(skydiveOf({ ...pro(40, DAY), key: 'plus' }, [], NOW).leftMs).toBeNull()
    expect(skydiveOf(usageUnknown('chatgpt'), [], NOW).leftMs).toBeNull()
  })
  it('is a spell for as long as it is heard', () => {
    let s: Spell[] = []
    for (let i = 0; i < 6; i++) s = heardOn(s, NOW + i * 10_000, 10_000)
    expect(s).toEqual([[NOW - 10_000, NOW + 50_000]])
    s = heardOn(s, NOW + HOUR, 10_000)
    expect(s).toHaveLength(2)
    expect(spentIn(s, 0, NOW + DAY)).toBe(70_000)
    expect(heardOn(s, NOW + 10 * DAY, 10_000)).toHaveLength(1)
    expect([isSkydive('com.openai.sky.dive'), isSkydive('com.openai.sky.dive.helper'), isSkydive('com.openai.codex')]).toEqual([true, true, false])
  })
})

describe('the word before a reset', () => {
  it('comes a day before and four hours before, each once', () => {
    const at = (inMs: number, used = 40) => [{ ...plan('chatgpt', week(used, inMs)), key: 'prolite' }]
    expect(wasteWord(at(30 * HOUR), {}, NOW, TZ)).toBeNull()
    const a = wasteWord(at(20 * HOUR), {}, NOW, TZ)!
    expect(a.text).toBe('ChatGPT resets tomorrow 7 AM with 60% unused, about 3 h of Skydive')
    // A reset told a second otherwise the next time is the same one.
    expect(wasteWord(at(20 * HOUR + 900), a.said, NOW, TZ)).toBeNull()
    const b = wasteWord(at(3 * HOUR), {}, NOW, TZ)!
    expect(b.text).toMatch(/^ChatGPT resets today 2 PM/)
    expect(wasteWord(at(3 * HOUR), b.said, NOW, TZ)).toBeNull()
    expect(wasteWord(at(20 * HOUR), a.said, NOW + 0, TZ)).toBeNull()
  })
  it('is of what is worth it, the nearest first, and never of the five hours', () => {
    expect(wasteWord([plan('claude', week(85, 20 * HOUR))], {}, NOW, TZ)).toBeNull()
    expect(wasteWord([plan('claude', week(85, 3 * HOUR))], {}, NOW, TZ)!.text).toBe('Claude resets today 2 PM with 15% unused')
    expect(wasteWord([plan('claude', { ...week(0, 2 * HOUR), windowMs: 5 * HOUR })], {}, NOW, TZ)).toBeNull()
    expect(wasteWord([plan('claude', week(10, 20 * HOUR)), plan('gemini', week(10, 10 * HOUR))], {}, NOW, TZ)!.text).toMatch(/^Gemini/)
    expect(wasteWord([plan('claude', week(10, -HOUR))], {}, NOW, TZ)).toBeNull()
  })
  it('wants a fresh reading as a week ends', () => {
    expect([endsSoon(plan('claude', week(10, 20 * HOUR)), NOW), endsSoon(plan('claude', week(10, 3 * DAY)), NOW), endsSoon(plan('claude', week(10, -HOUR)), NOW)]).toEqual([true, false, false])
  })
})

describe('the bars under the tomato', () => {
  const five = (used: number, inMs: number): Limit => week(used, inMs, { id: '5h', name: '5 hours', windowMs: 5 * HOUR, main: false })
  it('are of the plans that were read here, each by the limit that says how much is left', () => {
    const v = { plans: [plan('claude', five(10, HOUR), week(61, 2.6 * DAY)), { ...plan('chatgpt', week(24, 3 * DAY)), is: 'failed' as const }, usageUnknown('gemini')], spells: null, reading: [] }
    expect(planBars(v, NOW).map((b) => [b.id, b.pace.used, b.until])).toEqual([['claude', 61, null], ['chatgpt', 24, null]])
    // Signed out, or its program gone: nothing to show, whatever was read before.
    expect(planBars({ ...v, plans: [{ ...plan('claude', week(61, DAY)), is: 'out' }, { ...plan('chatgpt', week(24, DAY)), is: 'missing' }] }, NOW)).toEqual([])
    expect(planBars(null, NOW)).toEqual([])
  })
  it('has Skydive under ChatGPT, with its part of the week they share, where that can be told', () => {
    const chatgpt: PlanUsage = { ...plan('chatgpt', week(31, 6 * DAY)), key: 'prolite' }
    const v = { plans: [plan('claude', week(22, 3 * DAY)), chatgpt, plan('gemini', week(3, 3 * DAY))], spells: [[NOW - 3 * HOUR, NOW - 1.75 * HOUR]] as Spell[], reading: [] }
    const bars = planBars(v, NOW)
    expect(bars.map((b) => b.id)).toEqual(['claude', 'chatgpt', 'skydive', 'gemini'])
    expect(bars[2].sky).toEqual({ took: 25, onMs: 1.25 * HOUR, leftMs: 0.69 * 5 * HOUR })
    expect(barWords(bars[2], NOW, TZ)).toBe('Skydive: 3 h 27 min left. Of the week they share, Skydive used 25% and ChatGPT 6%.')
    // The founder took ChatGPT's use for Skydive's: it says whose it was.
    expect(barWords(planBars({ ...v, spells: [] }, NOW)[2], NOW, TZ)).toBe('Skydive: 3 h 27 min left. ChatGPT used 31% of the week they share, Skydive none.')
    const alone = (used: number, spells: Spell[]) => barWords(planBars({ plans: [{ ...chatgpt, limits: [week(used, 6 * DAY)] }], spells, reading: [] }, NOW)[1], NOW, TZ)
    expect(alone(25, v.spells)).toBe('Skydive: 3 h 45 min left. It used 25% of the week it shares with ChatGPT.')
    expect(alone(0, [])).toBe('Skydive: 5 h left. Nothing is used of the week it shares with ChatGPT.')
    // It goes by ChatGPT's own pace, and stops with it.
    expect(bars[2].pace).toEqual(bars[1].pace)
    expect(barWords(planBars({ ...v, plans: [plan('chatgpt', week(100, DAY))].map((p) => ({ ...p, key: 'prolite' })) }, NOW)[1], NOW, TZ)).toBe('Skydive: nothing left until tomorrow 11 AM.')
    // Nobody knows on Windows when it listens, and a plan without it has no hours of it.
    expect(planBars({ ...v, spells: null }, NOW).map((b) => b.id)).toEqual(['claude', 'chatgpt', 'gemini'])
    expect(planBars({ ...v, plans: [{ ...chatgpt, key: 'plus' }] }, NOW).map((b) => b.id)).toEqual(['chatgpt'])
  })
  it('have a mark at each whole day before the reset', () => {
    const [b] = planBars({ plans: [plan('claude', week(61, 2.6 * DAY))], spells: null, reading: [] }, NOW)
    expect(b.days.map((d) => Math.round(d))).toEqual([14, 29, 43, 57, 71, 86])
    // Two of them are past the flag: two whole days are left.
    expect(b.days.filter((d) => d > b.pace.by!)).toHaveLength(2)
    expect(planBars({ plans: [plan('gemini', { ...five(10, HOUR), main: true })], spells: null, reading: [] }, NOW)[0].days).toEqual([])
  })
  it('say what is left, how that stands and when it starts over', () => {
    const say = (p: PlanUsage) => barWords(planBars({ plans: [p], spells: null, reading: [] }, NOW)[0], NOW, TZ)
    expect(say(plan('claude', week(61, 2.6 * DAY)))).toBe('Claude: 39% left, on pace. Resets in 2 d 14 h.')
    expect(say(plan('chatgpt', week(24, 3 * DAY)))).toBe('ChatGPT: 76% left, 33% behind. Resets in 3 d.')
    expect(say(plan('gemini', week(0, null)))).toBe('Gemini: 100% left, not started.')
    expect(say(plan('claude', week(100, DAY)))).toBe('Claude: all used. Resets in 24 h.')
    expect(say(plan('claude', week(40, 3 * DAY), five(100, 2 * HOUR)))).toBe('Claude: at its limit until today 1 PM. 60% of the week left.')
  })
  it('know a plan that answers nothing for now, and not by the limit of one model of it', () => {
    expect(spentUntil(plan('claude', week(40, DAY), five(100, HOUR)), NOW)).toBe(NOW + HOUR)
    expect(spentUntil(plan('claude', week(100, DAY), five(100, HOUR)), NOW)).toBe(NOW + DAY)
    expect(spentUntil(plan('claude', week(40, DAY), week(100, DAY, { id: 'week-opus', name: 'Week, Opus', main: false })), NOW)).toBeNull()
    // It has started over since.
    expect(spentUntil(plan('claude', week(40, DAY), five(100, -HOUR)), NOW)).toBeNull()
  })
})
