import { addDays, cleanDay, cleanRepeat, daysBetween, weekdayOf, type ChoreRepeat } from '../../core/index'
import { repeatText, whenOf } from '../../core/chorewords'
import { wallClock } from '../../core/zone'
import type { Here, Repeating, When } from './rows'

// Days, times and repeats as other apps write them (pure): ISO, 12/30/2026 and 30.12.2026, "Dec 30", 2026年12月30日,
// Todoist's "every Monday at 9am" and the RRULE that TickTick and Reminders keep.

const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (y: number, m: number, d: number) => cleanDay(`${y < 100 ? 2000 + y : y}-${pad(m)}-${pad(d)}`)

/** A moment as a zone's clock shows it. */
export function shownIn(t: number, tz: string): When {
  const w = wallClock(t, tz)
  return { day: `${w.y}-${pad(w.m)}-${pad(w.d)}`, min: w.minutes, zone: tz }
}

/** Whether a zone is one this machine knows: a file may name "Pacific Time (US & Canada)". */
export function realZone(tz: string | null | undefined): string | null {
  if (!tz?.trim()) return null
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).resolvedOptions().timeZone ? tz.trim() : null
  } catch {
    return null
  }
}

const TIME = String.raw`(\d{1,2})(?:[:.\uff1a](\d{2})(?::\d{2}(?:\.\d+)?)?)?\s*([ap])?\.?(?:m\b\.?)?`
const PART: [RegExp, 'a' | 'p'][] = [[/^(?:\u4e0a\u5348|\u65e9\u4e0a|\uc624\uc804)\s*/, 'a'], [/^(?:\u4e0b\u5348|\u665a\u4e0a|\uc624\ud6c4)\s*/, 'p']]

/** A time of day in minutes: "14:00", "2pm", "2:00 PM", 下午2:00; null for anything else, a bare number too. */
export function timeOf(text: string): number | null {
  let t = text.trim().toLowerCase().replace(/^(?:at|@|um|\u00e0|a las|\u00e0s|alle)\s+/, '')
  let half: string | undefined
  for (const [re, is] of PART) if (re.test(t)) [t, half] = [t.replace(re, ''), is]
  const m = new RegExp(`^${TIME}$`).exec(t)
  if (!m || (m[2] === undefined && !m[3] && !half)) return null
  half ??= m[3]
  let h = Number(m[1])
  if (h > 24 || Number(m[2] ?? 0) > 59 || (half && h > 12)) return null
  if (half === 'p' && h < 12) h += 12
  if (half === 'a' && h === 12) h = 0
  const min = h * 60 + Number(m[2] ?? 0)
  return min < 1440 ? min : null
}

/** The names of the months in a language, long and short, as Intl has them. */
const months = new Map<string, Map<string, number>>()
function monthNames(lang: string): Map<string, number> {
  const known = months.get(lang)
  if (known) return known
  const names = new Map<string, number>()
  for (const month of ['long', 'short'] as const) {
    let f: Intl.DateTimeFormat
    try {
      // With the day beside it: some languages bend the name then.
      f = new Intl.DateTimeFormat(lang.replace('_', '-'), { month, day: 'numeric', timeZone: 'UTC' })
    } catch {
      f = new Intl.DateTimeFormat('en-US', { month, day: 'numeric', timeZone: 'UTC' })
    }
    for (let m = 0; m < 12; m++) {
      const name = f.formatToParts(Date.UTC(2026, m, 5)).find((p) => p.type === 'month')?.value.toLowerCase().replace(/\.$/, '')
      if (name && !/^\d+$/.test(name)) names.set(name, m + 1)
    }
  }
  if (lang === 'en') names.set('sept', 9)
  months.set(lang, names)
  return names
}
const LANGS = ['en', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'sv', 'da', 'nb', 'pl', 'ru']

/** A day without its year: the one nearest to today, since a file is full of what was due last week and next month. */
function nearest(m: number, d: number, today: string): string | null {
  const y = Number(today.slice(0, 4))
  const days = [y - 1, y, y + 1].map((x) => dayOf(x, m, d)).filter((x): x is string => x !== null)
  return days.sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0] ?? null
}

export interface Reading extends Here {
  /** 30/12 rather than 12/30, where both could be meant. */
  dayFirst?: boolean
  /** The language of the names of months, as "de" or "zh_CN". */
  lang?: string | null
}

const SLASHED = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/

/** Whether dates written with slashes can only be read one way: true for 30/12, false for 12/30; null when none of them says. */
export function dayFirstOf(cells: string[]): boolean | null {
  let any = false
  for (const c of cells) {
    const m = SLASHED.exec(c.trim().split(/[\sT,]/)[0])
    if (!m) continue
    if (m[2] === '.' || Number(m[1]) > 12) return true
    if (Number(m[3]) > 12) return false
    any = true
  }
  return any ? null : false
}
/** Whether any of them could be read both ways. */
export const bothWays = (cells: string[]): boolean => dayFirstOf(cells) === null

function dayIn(text: string, how: Reading): string | null {
  const t = text.replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
  let m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(t)
  if (m) return dayOf(Number(m[1]), Number(m[3]), Number(m[4]))
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(t)
  if (m) return dayOf(Number(m[1]), Number(m[2]), Number(m[3]))
  m = SLASHED.exec(t)
  if (m) {
    const [a, b, y] = [Number(m[1]), Number(m[3]), Number(m[4])]
    const first = m[2] === '.' || a > 12 || (how.dayFirst === true && b <= 12)
    return first ? dayOf(y, b, a) : dayOf(y, a, b)
  }
  m = /^(?:(\d{4})\s*[\u5e74\ub144])?\s*(\d{1,2})\s*[\u6708\uc6d4]\s*(\d{1,2})\s*[\u65e5\u53f7\u865f\uc77c]?$/.exec(t)
  if (m) return m[1] ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : nearest(Number(m[2]), Number(m[3]), how.today)
  // "Wed Dec 30 2026", "30 Dec", "30. Dezember 2026", "30 de diciembre de 2026".
  const words = t.toLowerCase().split(' ').map((w) => w.replace(/\.$/, '')).filter((w) => w && w !== 'de' && w !== 'of' && w !== 'the')
  for (const lang of how.lang ? [how.lang, ...LANGS] : LANGS) {
    const names = monthNames(lang)
    const at = words.findIndex((w) => names.has(w))
    if (at < 0) continue
    const month = names.get(words[at])!
    const rest = words.filter((_, i) => i !== at).filter((w, i) => !(i === 0 && /^\p{L}+$/u.test(w)))
    const year = rest.find((w) => /^\d{4}$/.test(w))
    const day = rest.find((w) => /^\d{1,2}(?:st|nd|rd|th)?$/.test(w))
    if (!day || rest.length !== (year ? 2 : 1)) return null
    return year ? dayOf(Number(year), month, parseInt(day, 10)) : nearest(month, parseInt(day, 10), how.today)
  }
  return null
}

/** A day, and its time and zone where they are there, in whatever way a file writes it; null for words that are none. */
export function dateOf(text: string, how: Reading): When | null {
  const t = text.trim().replace(/\u3000/g, ' ')
  if (!t) return null
  // A moment: with its offset, or Z.
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):?(\d{2})(?::?(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(t)
  if (iso) {
    const day = cleanDay(iso[1])
    const min = Number(iso[2]) * 60 + Number(iso[3])
    if (!day || min >= 1440) return null
    if (!iso[5]) return { day, min, zone: null }
    const off = /^z$/i.test(iso[5]) ? 0 : (iso[5][0] === '-' ? -1 : 1) * (Number(iso[5].slice(1, 3)) * 60 + Number(iso[5].slice(-2)))
    return { ...shownIn(Date.parse(`${day}T00:00Z`) + (min - off) * 60_000, 'UTC') }
  }
  const basic = /^(\d{8})T(\d{2})(\d{2})(?:\d{2})?(Z)?$/i.exec(t)
  if (basic) {
    const day = dayIn(basic[1], how)
    return day ? { day, min: Number(basic[2]) * 60 + Number(basic[3]), zone: basic[4] ? 'UTC' : null } : null
  }
  const whole = dayIn(t, how)
  if (whole) return { day: whole, min: null, zone: null }
  // The day, then the time: the longest time at its end that leaves a day before it, "2 PM" before "PM".
  const words = t.split(/\s+/)
  for (let i = 1; i < words.length; i++) {
    const min = timeOf(words.slice(i).join(' '))
    const day = min === null ? null : dayIn(words.slice(0, i).join(' '), how) ?? near(words.slice(0, i).join(' '), how.today)
    if (day) return { day, min, zone: null }
  }
  const day = near(t, how.today)
  return day ? { day, min: null, zone: null } : null
}

/** "tomorrow", "next Friday", "in 3 days", 明天. */
function near(text: string, today: string): string | null {
  const t = text.trim().toLowerCase()
  if (/^(?:today|heute|aujourd'hui|hoy|hoje|oggi|\u4eca\u5929|\u4eca\u65e5|\uc624\ub298)$/.test(t)) return today
  if (t === 'yesterday' || t === '\u6628\u5929') return addDays(today, -1)
  const when = whenOf(t, today)
  return when && !when.repeat && when.due !== undefined ? when.due ?? today : null
}

// ---- What repeats ----

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const ORDINALS: Record<string, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', '-1': 'last' }
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * An RRULE (RFC 5545) as a chore repeats, and in words. TickTick writes it with keys of its own beside, or an ERULE for
 * days it lists one by one, which no chore can do. `due` is the day it was next for: a week's rule may name none.
 */
export function ruleOf(text: string, due: string | null, today: string): Repeating | null {
  const line = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean)
  if (!line) return null
  const parts = Object.fromEntries(line.replace(/^(?:RRULE|ERULE)[:;]?/i, '').split(';').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.toUpperCase(), v.toUpperCase()]))
  const freq = parts.FREQ
  if (!freq) return { words: 'on days of its own', as: null }
  const n = Math.max(1, Number(parts.INTERVAL) || 1)
  const from = due ?? today
  const by = (parts.BYDAY ?? '').split(',').filter(Boolean)
  const days = by.map((d) => DAYS.indexOf(d.slice(-2))).filter((d) => d >= 0)
  const nth = by.length === 1 ? /^([+-]?\d)([A-Z]{2})$/.exec(by[0]) ?? (parts.BYSETPOS ? [by[0], parts.BYSETPOS, by[0]] : null) : null
  const dates = (parts.BYMONTHDAY ?? '').split(',').filter(Boolean).map(Number)
  // One that comes more seldom than a chore can is none.
  const kept = (r: ChoreRepeat | null, wanted: number) => (r?.n === wanted ? r : null)
  let as: ChoreRepeat | null = null
  if (freq === 'DAILY') as = kept(cleanRepeat({ every: 'day', n }), n)
  else if (freq === 'WEEKLY') as = kept(cleanRepeat({ every: 'week', n, days: days.length ? days : [weekdayOf(from)] }), n)
  else if ((freq === 'MONTHLY' || freq === 'YEARLY') && !by.length && dates.length < 2 && (!parts.BYMONTH || freq === 'YEARLY')) {
    const every = freq === 'YEARLY' ? 12 * n : n
    as = kept(cleanRepeat({ every: 'month', n: every, day: dates[0] === -1 ? 31 : dates[0] ?? Number(from.slice(8)) }), every)
  }
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[freq] ?? freq.toLowerCase()
  const every = n === 1 ? `every ${unit}` : `every ${n} ${unit}s`
  let words = as ? (freq === 'YEARLY' ? every : repeatText(as).toLowerCase().replace(/\b(sun|mon(?!th)|tue|wed|thu|fri|sat)/g, (d) => d[0].toUpperCase() + d.slice(1))) : nth && ORDINALS[Number(nth[1])] ? `${every} on the ${ORDINALS[Number(nth[1])]} ${LONG[DAYS.indexOf(nth[2].slice(-2))]}` : dates.length ? `${every} on the ${dates.join(', ')}` : every
  // One that ends some day would go on for ever as a chore.
  if (parts.COUNT || parts.UNTIL) {
    as = null
    words += parts.UNTIL ? ` until ${parts.UNTIL.replace(/^(\d{4})(\d{2})(\d{2}).*/, '$1-$2-$3')}` : `, ${parts.COUNT} times`
  }
  return { words, as }
}

const EVERY = /^(?:every!?|ev!?|each|after|daily|weekly|monthly|yearly|annually|quarterly|nightly|biweekly|fortnightly|weekdays|weekends|jeden|jede|jedes|chaque|tous|toutes|cada|todos|todas|ogni|elke|iedere|varje|hver|co)(?![\p{L}])|^(?:\u6bcf|\u9694|\ub9e4)/iu
/** Whether words say that something comes again. */
export const comesAgain = (text: string): boolean => EVERY.test(text.trim())

/** "every Monday at 9am starting Dec 30", the way Todoist keeps it: how often, and the day and time it is next for. */
export function everyOf(text: string, how: Reading): { repeat: Repeating; due: When | null } {
  const words = text.trim().replace(/\s+/g, ' ')
  let t = words.toLowerCase().replace(/^(every|ev)!/, 'every').replace(/^ev\b/, 'every')
  let first: string | null = null
  let ends = false
  t = t.replace(/\s+(?:starting|start|from)(?: on)? (.+?)(?=\s+(?:until|ending|for)\b|$)/, (all, day: string) => ((first = dateOf(day, how)?.day ?? null) ? '' : all))
  t = t.replace(/\s+(?:until|ending|for) .+$/, () => ((ends = true), ''))
  let min: number | null = null
  // The time stands at the end mostly, and before the days sometimes: "every day at 9am", "every 9am".
  const time = /\s(?:at |@ ?)?(\d{1,2}(?::\d{2})?\s*(?:[ap]m)?|\d{1,2}:\d{2})$/.exec(t)
  if (time && (min = timeOf(time[1]) ?? (/\sat /.test(time[0]) ? timeOf(`${time[1]}:00`) : null)) !== null) t = t.slice(0, time.index)
  if (/^after \d+ days?$/.test(t)) t = t.replace('after', 'every')
  let as = whenOf(t.replace(/^every (morning|evening|night|afternoon)$/, 'every day').replace(/^every (?:work|business) ?day$/, 'every weekday'), how.today)?.repeat ?? null
  if (!as) {
    // "every 30 December": once a year.
    const day = dateOf(t.replace(/^every /, ''), how)?.day
    if (day && /\p{L}/u.test(t.replace(/^every /, ''))) {
      as = cleanRepeat({ every: 'month', n: 12, day: Number(day.slice(8)) })
      first ??= day < how.today ? dayOf(Number(day.slice(0, 4)) + 1, Number(day.slice(5, 7)), Number(day.slice(8))) : day
    }
  }
  return { repeat: { words, as: ends ? null : as }, due: first ? { day: first, min, zone: null } : null }
}

/** How long, in minutes: "45", "45m", "1h 30m", "1:30", "0.5 hours", 30分钟. `unit` is what a bare number counts. */
export function minutesOf(text: string, unit: 'm' | 'h' | 'd' = 'm'): number | null {
  const t = text.trim().toLowerCase().replace(',', '.')
  const clean = (n: number) => (Number.isFinite(n) && n > 0 ? Math.min(1440, Math.max(1, Math.round(n))) : null)
  if (/^\d+(?:\.\d+)?$/.test(t)) return clean(Number(t) * { m: 1, h: 60, d: 480 }[unit])
  const clock = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t)
  if (clock) return clean(Number(clock[1]) * 60 + Number(clock[2]))
  const iso = /^pt?(?:(\d+)h)?(?:(\d+)m)?(?:\d+s)?$/.exec(t)
  if (iso && (iso[1] || iso[2])) return clean(Number(iso[1] ?? 0) * 60 + Number(iso[2] ?? 0))
  let sum = 0
  const rest = t.replace(/(\d+(?:\.\d+)?)\s*(d(?:ays?)?|h(?:(?:ou)?rs?)?|std\.?|stunden?|heures?|horas?|ore|uur|\u5c0f\u65f6|\u5c0f\u6642|\u6642\u9593|m(?:in(?:ute)?[sn]?)?\.?|\u5206\u949f|\u5206\u9418|\u5206)(?=[\s\d,]|$)/g, (_, n: string, u: string) => {
    sum += Number(n) * (/^d/.test(u) ? 480 : /^(?:h|std|stund|ora|ore|uur|\u5c0f|\u6642)/.test(u) ? 60 : 1)
    return ''
  })
  return sum && !/[\p{L}\d]/u.test(rest) ? clean(sum) : null
}
