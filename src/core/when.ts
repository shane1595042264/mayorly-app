import { asWritten } from './aswritten'
import { addDays, cleanDay, daysBetween, weekdayOf } from './chores'
import { WEEKDAYS } from './chorewords'
import { parseEstimate, prefixClerk, type Filing } from './clerk'
import { dayTime, saidLike } from './format'
import { levelWord } from './levels'
import type { ChoreRepeat, Entry, Epoch, Ledger, Level } from './model'
import { reminderLine, ringSaid } from './reminders'
import { oftenSaid, repeatLine } from './repeats'
import { DAY_LAST, startOfDayIn, wallClock, zonedEpoch } from './zone'

// When something is to be done, in words, both ways: "send the form by Friday 5pm" typed into any box is read by the one
// reader here, by the clock of the calendar's zone, and so is what is typed into a due box. No AI is asked for it. What
// chores say of how often they come up is chorewords.ts.
//
// It takes words out of a title only where they can hardly be part of a name: at the end of the line or its beginning,
// after a word that says so ("by", "due", "on"), or a day by itself. "QRS 12/7", "the Sunday Times", "get ready for
// tomorrow" and anything in quotes stay as they are.

/** A day, and a time of it in minutes where one was said. */
export interface Moment { day: string; min: number | null }

const MIN = 60_000
const pad = (n: number) => String(n).padStart(2, '0')
const LAST = DAY_LAST
export const dayAt = (t: Epoch, tz: string) => { const w = wallClock(t, tz); return `${w.y}-${pad(w.m)}-${pad(w.d)}` }
/** The epoch of a day's minute in the zone. A due day with no time is all of it: 23:59, as the calendar's box and agents write it. */
export function epochOf(m: Moment, tz: string, whole: 'start' | 'end' = 'end'): Epoch {
  const [y, mo, d] = m.day.split('-').map(Number)
  return zonedEpoch(tz, y, mo, d, m.min ?? (whole === 'end' ? LAST : 0))
}

const DAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)'
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, 'a couple of': 2, 'a few': 3 }
const N = `(\\d{1,3}|${Object.keys(NUMBERS).sort((a, b) => b.length - a.length).join('|')})`
const whole = (re: string) => new RegExp(`^(?:${re})$`)
const RE = {
  weekday: whole(`(?:(this|next|on|this coming) )?(${DAY})`),
  inDays: whole(`(?:in ${N}|\\+(\\d{1,3})) ?(d|days?|w|weeks?|months?)|${N} (days?|weeks?|months?) from (?:now|today)`),
  inMins: whole(`(?:in ${N}|\\+(\\d{1,3})) ?(m|mins?|minutes?|h|hrs?|hours?)|in (half an hour|an hour and a half)`),
  end: whole('(?:the )?(?:end of|eo)(?: ?(?:the |this )?)(day|week|month|year|d|w|m|y)|(eod|eow|eom|eoy)|month ?end|year ?end'),
  monthDay: whole(`(?:on )?(?:the )?(?:(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH}))(?:,? (\\d{4}))?`),
  slash: whole('(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{2}|\\d{4}))?'),
  nth: whole('(?:on )?the (\\d{1,2})(?:st|nd|rd|th)|(?:on )?(\\d{1,2})(?:st|nd|rd|th)'),
  clock: whole('(?:at |@ ?)?(\\d{1,2})(?:[:.](\\d{2}))? ?([ap])\\.?m?\\.?|(?:at |@ ?)?(\\d{1,2}):(\\d{2})|(?:at |@ ?)(\\d{1,2})(?: ?o\'?clock)?'),
}
const PARTS: Record<string, number> = { morning: 9 * 60, noon: 12 * 60, midday: 12 * 60, lunch: 12 * 60, lunchtime: 12 * 60, afternoon: 14 * 60, evening: 18 * 60, tonight: 20 * 60, night: 20 * 60, midnight: LAST }
const num = (x: string) => (/^\d/.test(x) ? Number(x) : NUMBERS[x])

const lastOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const at = y * 12 + (m - 1) + n
  const [ny, nm] = [Math.floor(at / 12), (at % 12) + 1]
  return `${ny}-${pad(nm)}-${pad(Math.min(d, lastOf(ny, nm)))}`
}
/** The next day with that month and day of it, today included. Null for the 31st of February. */
function nextDate(m: number, d: number, today: string, year?: number): string | null {
  if (m < 1 || m > 12 || d < 1) return null
  for (let y = year ?? Number(today.slice(0, 4)); y < Number(today.slice(0, 4)) + 9 || y === year; y++) {
    const day = d <= lastOf(y, m) ? `${y}-${pad(m)}-${pad(d)}` : null
    if (year !== undefined) return day
    if (day && day >= today) return day
  }
  return null
}

/** The Monday of a day's week. */
const monday = (day: string) => addDays(day, -((weekdayOf(day) + 6) % 7))

const AFTER = /^(a|an|one|two|three|four|five|six|\d{1,2}) (day|week)s? (?:from|after) (?!now$)(.+)$/
/** Words that say a day and nothing else; null for any others. */
function dayOf(t: string, today: string): string | null {
  if (/^(?:today|(?:this|the) (?:morning|afternoon|evening)|tonight)$/.test(t)) return today
  if (/^(?:tomorrow|tmrw|tmr|tomorow|tommorow|tommorrow)$/.test(t)) return addDays(today, 1)
  if (/^(?:the )?day after tomorrow$/.test(t)) return addDays(today, 2)
  if (t === 'next week') return addDays(monday(today), 7)
  if (t === 'next month') return `${addMonths(`${today.slice(0, 7)}-01`, 1)}`
  if (/^(?:this |the |on the )?weekend$/.test(t)) return addDays(today, (6 - weekdayOf(today) + 7) % 7)
  if (t === 'next weekend') return addDays(today, ((6 - weekdayOf(today) + 7) % 7) + 7)
  if (cleanDay(t.replace(/^on /, ''))) return t.replace(/^on /, '')
  // "A week from thursday" is not from Thursday on.
  let m = AFTER.exec(t)
  if (m) {
    const [n, day] = [num(m[1]), dayOf(m[3], today)]
    return day && addDays(day, m[2] === 'week' ? 7 * n : n)
  }
  m = RE.weekday.exec(t)
  if (m) {
    const ahead = (WEEKDAYS.findIndex((d) => d.slice(0, 3).toLowerCase() === m![2].slice(0, 3)) - weekdayOf(today) + 7) % 7
    // The one of next week: said on a Monday, "next Friday" is not the one that comes in four days.
    return m[1] === 'next' ? addDays(monday(today), 7 + ((weekdayOf(addDays(today, ahead)) + 6) % 7)) : addDays(today, ahead)
  }
  if ((m = RE.inDays.exec(t))) {
    const [n, of] = [num(m[1] ?? m[2] ?? m[4]), (m[3] ?? m[5])[0]]
    return of === 'd' ? addDays(today, n) : of === 'w' ? addDays(today, 7 * n) : addMonths(today, n)
  }
  if ((m = RE.end.exec(t))) {
    const of = m[1]?.[0] ?? m[2]?.[2] ?? t[0]
    const [y, mo] = today.split('-').map(Number)
    return of === 'd' ? today : of === 'w' ? addDays(today, (5 - weekdayOf(today) + 7) % 7) : of === 'm' ? `${today.slice(0, 7)}-${pad(lastOf(y, mo))}` : `${y}-12-31`
  }
  if ((m = RE.monthDay.exec(t))) return nextDate(MONTHS.indexOf((m[1] ?? m[4]).slice(0, 3)) + 1, Number(m[2] ?? m[3]), today, m[5] ? Number(m[5]) : undefined)
  if ((m = RE.slash.exec(t))) {
    // In the order days are written in here (format.ts); the other way round where that can only be meant.
    const [a, b] = saidLike().dayFirst && Number(m[2]) <= 12 ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])]
    const year = m[3] ? (m[3].length === 2 ? 2000 : 0) + Number(m[3]) : undefined
    return a > 12 ? nextDate(b, a, today, year) : nextDate(a, b, today, year)
  }
  if ((m = RE.nth.exec(t))) {
    const d = Number(m[1] ?? m[2])
    if (d < 1 || d > 31) return null
    for (let i = 0; i < 12; i++) {
      const first = addMonths(`${today.slice(0, 7)}-01`, i)
      const [y, mo] = first.split('-').map(Number)
      const day = `${first.slice(0, 7)}-${pad(d)}`
      if (d <= lastOf(y, mo) && day >= today) return day
    }
  }
  return null
}

/** Words that say a time of the day. `loose`: a bare hour was said ("at 5"), which may be morning or afternoon. */
export function timeOf(t: string): { min: number; loose?: true } | null {
  const part = /^(?:(?:in |at |this )?(?:the )?)?(morning|noon|midday|lunch(?:time)?|afternoon|evening|tonight|night|midnight)$/.exec(t)
  if (part) return { min: PARTS[part[1]] }
  const m = RE.clock.exec(t)
  if (!m) return null
  const [h, mi] = [Number(m[1] ?? m[4] ?? m[6]), Number(m[2] ?? m[5] ?? 0)]
  if (mi > 59) return null
  if (m[3]) return h < 1 || h > 12 ? null : { min: ((h % 12) + (m[3] === 'p' ? 12 : 0)) * 60 + mi }
  if (h > 23) return null
  return h === 0 || h > 12 || (m[4] && m[4].length === 2 && m[4][0] === '0') ? { min: h * 60 + mi } : { min: (h % 12) * 60 + mi, loose: true }
}

/** 今天, 明天下午3点, 下周一, 1月5日: read whole, since Chinese has no spaces to go by. */
const ZH = '(今天|今晚|明天|明晚|后天|大后天|(?:这|本|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|月底|(?:(\\d{4})年)?(\\d{1,2})月(\\d{1,2})[日号]|(\\d{1,3}|[一两二三四五六七八九十])天(?:后|以后|之后))'
const ZH_TIME = '(早上|上午|中午|下午|傍晚|晚上)?(?:(\\d{1,2})(?:[:：](\\d{2})|点(半|(\\d{1,2})分?)?))?'
const ZH_N = '一二三四五六七八九十'
function inChinese(t: string, today: string): Moment | null {
  const m = new RegExp(`^${ZH}?${ZH_TIME}$`).exec(t.replace(/\s+/g, ''))
  if (!m || !(m[1] || m[7]) || !t) return null
  const [w, y, mo, d, n, part, h, mm, half, min] = m.slice(1)
  const days: Record<string, number> = { 今天: 0, 今晚: 0, 明天: 1, 明晚: 1, 后天: 2, 大后天: 3 }
  let day: string | null = today
  if (w) {
    const week = /([一二三四五六日天])$/.exec(w)
    if (w in days) day = addDays(today, days[w])
    else if (w === '月底') day = `${today.slice(0, 7)}-${pad(lastOf(Number(today.slice(0, 4)), Number(today.slice(5, 7))))}`
    else if (mo) day = nextDate(Number(mo), Number(d), today, y ? Number(y) : undefined)
    else if (n) day = addDays(today, /\d/.test(n) ? Number(n) : n === '两' ? 2 : ZH_N.indexOf(n) + 1)
    else if (week) {
      const to = '日天'.includes(week[1]) ? 7 : ZH_N.indexOf(week[1]) + 1
      const is = weekdayOf(today) || 7
      day = addDays(today, w.startsWith('下') ? to - is + 7 : (to - is + 7) % 7)
    }
  }
  if (!day) return null
  const late = part && /下午|傍晚|晚上/.test(part) || w === '今晚' || w === '明晚'
  if (h === undefined) return { day, min: part ? { 早上: 540, 上午: 540, 中午: 720, 下午: 840, 傍晚: 1080, 晚上: 1200 }[part]! : late ? 1200 : null }
  const hour = Number(h)
  if (hour > 24) return null
  return { day, min: Math.min(LAST, (late && hour < 12 ? hour + 12 : hour) * 60 + (half === '半' ? 30 : Number(mm ?? min ?? 0))) }
}

/** Words that say a moment and nothing else: "tomorrow", "fri 5pm", "at 5", "in 2 hours", "end of the month", "明天下午3点"; null for any others. */
export function momentOf(text: string, now: Epoch, tz: string): Moment | null {
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!,;]+$/, '').replace(/^,\s*/, '')
  if (!t) return null
  const today = dayAt(now, tz)
  const clock = wallClock(now, tz).minutes
  const m = RE.inMins.exec(t)
  if (m) {
    const n = m[4] ? (m[4] === 'half an hour' ? 30 : 90) : num(m[1] ?? m[2]) * (m[3][0] === 'h' ? 60 : 1)
    const at = now + n * MIN
    return { day: dayAt(at, tz), min: wallClock(at, tz).minutes }
  }
  if (t === 'now') return { day: today, min: clock }
  /** An hour with nothing said of which half: the one a day is lived in, and today one that is still to come. */
  const settle = (at: { min: number; loose?: true }, day: string): number => {
    if (!at.loose) return at.min
    const [am, pm] = [at.min, at.min + 12 * 60]
    const usual = at.min >= 7 * 60 ? am : pm
    return day === today && usual <= clock && pm > clock ? pm : usual
  }
  const only = timeOf(t)
  if (only && !(t in PARTS && t === 'tonight')) {
    const min = settle(only, today)
    return min > clock ? { day: today, min } : { day: addDays(today, 1), min: settle(only, addDays(today, 1)) }
  }
  const day = dayOf(t, today)
  if (day) return { day, min: t === 'tonight' ? PARTS.tonight : /^(?:this|the) (?:morning|afternoon|evening)$/.test(t) ? PARTS[t.split(' ')[1]] : null }
  // Both, in either order: "friday at 5", "5pm on friday", "tomorrow morning".
  const words = t.split(' ')
  for (let i = 1; i < words.length; i++) {
    const [a, b] = [words.slice(0, i).join(' ').replace(/,$/, ''), words.slice(i).join(' ')]
    for (const [d, at] of [[a, b], [b, a]]) {
      const is = dayOf(d, today)
      const min = is && timeOf(at)
      if (is && min) return { day: is, min: settle(min, is) }
    }
  }
  return inChinese(t, today)
}

/** What a line says of when: `title` without those words. `due`: finished by then; `notBefore`: not before. */
export interface WhenLine { title: string; due?: Epoch; notBefore?: Epoch; /** How often it comes back. */ repeat?: ChoreRepeat; /** The words that were read. */ said?: string }

const BY = '(?:due by|due on|due|by|no later than|deadline:?|until|till|before|ddl:?)'
const FROM = '(?:not before|starting on|starting|start on|starts on|from|after)'
const MARK = new RegExp(`^(?:(${BY})|(${FROM})|on|at|@)\\s+(?=\\S)`, 'i')
/** What a title does not end with: "get ready for tomorrow" is one title. */
const OPEN = /(?:^|\s)(?:for|of|the|a|an|to|with|about|and|or|like|than|not|every|each|last|this|next|since|between|during|vs|versus|is|was|happy|good|black|ash|cyber|super|palm|easter|fat|giving|'s)$/i
/** Of these alone, the day is what it is about: "plan tomorrow". */
const ABOUT = /^(?:plan|schedule|review|prep|prepare|organi[sz]e|about|what|when)$/i
/** Days that say when with nothing in front of them. A date in numbers does not: it is as often a name ("QRS 12/7"). */
const BARE = new RegExp(`^(?:today|tonight|tomorrow|tmrw|tmr|(?:the )?day after tomorrow|(?:this|next) ?(?:week|weekend|month|${DAY})|${DAY}|in .+|(?:an?|one|two|three|four|five|six|\\d{1,2}) (?:day|week)s? (?:from|after) .+|eod|eow|eom|end of .+)$`, 'i')
const trimmed = (x: string) => x.replace(/^[\s,:;\u2013\u2014-]+|[\s,:;(\u2013\u2014-]+$/g, '')

/** The words say a moment, and in a way that is hardly a name. `mark`: what stood in front of them. */
function said(words: string, now: Epoch, tz: string): { m: Moment; by: string | null; from: string | null } | null {
  words = words.replace(/^\(/, '')
  const mark = MARK.exec(words)
  const rest = trimmed(mark ? words.slice(mark[0].length) : words).replace(/\)$/, '')
  // "at 5" keeps its word: a number alone is no time.
  const m = momentOf(mark && /^(?:at|@)/i.test(mark[0]) ? `at ${rest}` : rest, now, tz)
  if (!m) return null
  if (!mark && !BARE.test(rest) && !/[\u4e00-\u9fff]/.test(rest)) {
    // A time in it, with "am", "pm" or a day beside it, is plain enough; and "17:00" where that is how 5 PM is written.
    if (m.min === null || !(/\d ?[ap]\.?m\b/i.test(rest) || (saidLike().h24 && /\b(?:1[3-9]|2[0-3]):[0-5]\d$/.test(rest)) || new RegExp(`\\b(?:today|tonight|tomorrow|tmrw|${DAY})\\b`, 'i').test(rest))) return null
  }
  return { m, by: mark?.[1]?.toLowerCase() ?? null, from: mark?.[2]?.toLowerCase() ?? null }
}

/** `text` with the words that say when taken out of it, and what they say. The title alone where it says nothing. */
export function whenLine(text: string, now: Epoch, tz: string): WhenLine {
  const all = text.replace(/\s+/g, ' ').trim()
  const words = all.split(' ')
  const take = (title: string, phrase: string, s: NonNullable<ReturnType<typeof said>>): WhenLine | null => {
    const left = trimmed(title)
    if (!left || !/[\p{L}\p{N}]/u.test(left) || OPEN.test(left) || (!s.by && !s.from && ABOUT.test(left)) || (left.match(/"/g)?.length ?? 0) % 2) return null
    const { day, min } = s.m
    const whenIs = { said: trimmed(phrase) }
    // "Before Friday" is Thursday's end, and "after Friday" Saturday's beginning.
    if (s.by) return { title: left, ...whenIs, due: epochOf(min === null && s.by === 'before' ? { day: addDays(day, -1), min } : { day, min }, tz) }
    if (s.from) return { title: left, ...whenIs, notBefore: epochOf(min === null && s.from === 'after' ? { day: addDays(day, 1), min } : { day, min }, tz, 'start') }
    // On that day: not earlier, and done by its end or by the time said. "Next week" and "next month" only begin then.
    const starts = /^next (?:week|month)$/i.test(trimmed(phrase))
    const from = day > dayAt(now, tz) ? { notBefore: startOfDayIn(epochOf({ day, min: 0 }, tz), tz) } : {}
    return { title: left, ...whenIs, ...from, ...(starts ? {} : { due: epochOf({ day, min }, tz) }) }
  }
  // The most words that say when, at the end first: "next Friday at 5" before "at 5".
  for (let i = Math.max(1, words.length - 8); i < words.length; i++) {
    const phrase = words.slice(i).join(' ')
    const s = said(phrase, now, tz)
    const x = s && take(words.slice(0, i).join(' '), phrase, s)
    if (x) return x
    if (s) break
  }
  // At its beginning: "tomorrow call the plumber", "by Friday send the form", "Friday: ...".
  for (let i = Math.min(7, words.length - 1); i >= 1; i--) {
    const phrase = words.slice(0, i).join(' ')
    if (!MARK.test(`${phrase} `) && !/[:,]$/.test(phrase) && !/^(?:today|tonight|tomorrow|tmrw)\b/i.test(phrase)) continue
    const s = said(phrase.replace(/[:,]$/, ''), now, tz)
    const x = s && take(words.slice(i).join(' '), phrase, s)
    if (x) return x
  }
  const zh = new RegExp(`^(${ZH}${ZH_TIME})(?:之?前|以前)?[\\s,，:：]*(.+)$`).exec(all)
  const tail = new RegExp(`^(.+?)[\\s,，]*(${ZH}${ZH_TIME})(之?前|以前)?$`).exec(all)
  for (const [title, phrase] of [zh && [zh.at(-1)!, zh[1]], tail && [tail[1], tail[2]]].flatMap((x) => (x ? [x] : []))) {
    const m = inChinese(phrase, dayAt(now, tz))
    const x = m && take(title, phrase, { m, by: all.includes(`${phrase}前`) || all.includes(`${phrase}之前`) || all.includes(`${phrase}以前`) ? 'by' : null, from: null })
    if (x) return x
  }
  return { title: all }
}

/** "5 PM", "5:30 PM", or 17:00 where that is how this device says it (format.ts). */
export const clockText = (t: Epoch, tz: string): string => dayTime(wallClock(t, tz).minutes)
/** The same by this device's own clock and in full, for a list of when things were: "5:00 PM". */
export const clockHere = (t: Epoch): string => dayTime(wallClock(t, '').minutes, true)

export type DueTone = 'late' | 'today' | 'soon' | 'later'
/** A due as a row says it: "today", "Fri 5 PM", "Jan 10", and one gone by "late, since Fri". Plain, and no scolding. */
export function dueText(due: Epoch, now: Epoch, tz: string): { text: string; tone: DueTone } {
  const [day, today] = [dayAt(due, tz), dayAt(now, tz)]
  const n = daysBetween(today, day)
  const time = wallClock(due, tz).minutes === LAST ? '' : ` ${clockText(due, tz)}`
  const date = () => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) || Math.abs(n) < 300 ? {} : { year: 'numeric' }) }).format(Date.parse(day))
  const name = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : Math.abs(n) < 7 ? WEEKDAYS[weekdayOf(day)].slice(0, 3) : date()
  if (due < now) return { text: n === 0 ? `late, since${time}` : `late, since ${name}`, tone: 'late' }
  return { text: `${name}${time}`, tone: n === 0 ? 'today' : n <= 2 ? 'soon' : 'later' }
}

/** From when on, as a row says it: "Mon", "Fri 5 PM". Midnight is the day itself. */
export const fromText = (t: Epoch, now: Epoch, tz: string): string => (wallClock(t, tz).minutes === 0 ? dueText(t, now, tz).text.replace(` ${clockText(t, tz)}`, '') : dueText(t, now, tz).text)

/** What a box says of a line as it is typed: ", due Fri 5 PM", ", from Mon"; '' where it says no day. */
export function whenSaid(w: { due?: Epoch | null; notBefore?: Epoch | null; remindAt?: Epoch | null; alarm?: boolean; repeat?: ChoreRepeat | null }, now: Epoch, tz: string): string {
  if (w.repeat) return `, ${oftenSaid(w.repeat)}, ${w.remindAt ? ringSaid(w.remindAt, now, tz, w.alarm).slice(2) : `first ${dueText(w.due ?? now, now, tz).text}`}`
  if (w.remindAt) return ringSaid(w.remindAt, now, tz, w.alarm)
  if (w.due) return `, due ${dueText(w.due, now, tz).text}`
  return w.notBefore && w.notBefore > now ? `, from ${fromText(w.notBefore, now, tz)}` : ''
}

/** A due box's words as a moment: '' or "none" takes it away (null); undefined for what is no time. A day alone is all of it. */
export function dueOf(text: string, now: Epoch, tz: string): Epoch | null | undefined {
  const t = text.trim()
  if (!t || /^(?:none|no|never|off|clear|no due)$/i.test(t)) return null
  const m = momentOf(t.replace(/^(?:due|by|on)\s+/i, ''), now, tz)
  return m ? epochOf(m, tz) : undefined
}

/** Tags at the very end of a line, words of it kept as they are written (aswritten.ts), and what ends a sentence: "call the vet friday #errands", "send the form by friday." */
const TAIL = /(?:\s+(?:#\p{L}[\p{L}\p{N}_-]*|[\ua840-\ua84f]))+\s*$/u
const ENDED = /[.!]+$/
/** How long a line without its place says it takes, also right before its tags: "call the vet 20m #errands". */
export function lengthIn(title: string): { title: string; minutes: number } | null {
  const tags = TAIL.exec(title)?.[0].trim() ?? ''
  const est = parseEstimate(title.replace(TAIL, ''))
  const rest = est.rest.replace(/\s+/g, ' ').trim()
  return est.minutes && rest ? { title: tags ? `${rest} ${tags}` : rest, minutes: est.minutes } : null
}
/** What a line with its place and its estimate taken out says of when, and what is left of it. */
export function dayIn(text: string, now: Epoch, tz: string, morningMin: number | null): WhenLine & { remindAt?: Epoch | null; alarm?: true } {
  const read = (line: string): WhenLine & { remindAt?: Epoch | null; alarm?: true } => {
    const asked = reminderLine(line, now, tz, morningMin)
    return (asked?.repeat ? null : repeatLine(line, now, tz)) ?? asked ?? whenLine(line, now, tz)
  }
  const whole = read(text)
  if (whole.said) return whole
  // The day is looked for at the end of a line: what stands behind it and says something else steps aside.
  const tags = TAIL.exec(text)?.[0].trim() ?? ''
  const line = text.replace(TAIL, '').trim()
  for (const l of tags ? [line, line.replace(ENDED, '')] : [line.replace(ENDED, '')]) {
    const w = l && l !== text ? read(l) : null
    if (w?.said) return { ...w, title: tags ? `${w.title} ${tags}` : w.title }
  }
  return whole
}

/** A word that says how much a task matters, by itself: "p1". */
const LEVEL = /(?<=^|\s)p[1-4](?=$|[\s.,;!])/gi
/** What such a word is still about: "a bug in p1", "the call with p2". */
const INTO = /(?:^|\s)(?:in|on|at|from|by|under|via)$/i
/**
 * How much a line says it matters, and the line without that word. It is read only in the last part of a line, among what
 * else is no title: "fix the gate p1 friday ~20" says so, "p1 bug in the gate" and "fix the p1 bug friday" are titles.
 */
export function levelIn(text: string, ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null): { text: string; level: Level | null } | null {
  // The last one: before another of its kind there is more than a day and a length.
  const m = [...text.matchAll(LEVEL)].at(-1)
  if (!m) return null
  const before = text.slice(0, m.index).replace(/[\s,;]+$/, '')
  const after = text.slice(m.index + 2).replace(/^[.,;!]+/, '').trim()
  const title = prefixClerk.file(before, ledgers).title
  if (!title || OPEN.test(title) || INTO.test(title) || (title.match(/"/g)?.length ?? 0) % 2) return null
  // Behind a word nobody knows, all of that has to be a day, a length, a place or tags.
  const rest = after && readRest(`x ${after.replace(/[\ua840-\ua84f]/g, ' ')}`, ledgers, now, tz, morningMin).title.replace(/(?:^|\s)#\p{L}[\p{L}\p{N}_-]*/gu, '').replace(ENDED, '').trim()
  return rest && rest !== 'x' ? null : { text: after ? `${before} ${after}` : before, level: levelWord(m[0]) ?? null }
}

/**
 * A line as it lands with no AI asked: where by its prefix, how long, when, and how much it matters. What every box shows as it is typed.
 * `asIs`: the words in it that are meant as they are written.
 */
export function readLine(text: string, ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null = 9 * 60, asIs: readonly string[] = []): Filing & { said?: string } {
  const kept = asWritten(asIs)
  const f = readAll(kept.hide(text), ledgers, now, tz, morningMin)
  return { ...f, title: kept.back(f.title), log: kept.back(f.log) }
}
function readAll(text: string, ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null): Filing & { said?: string } {
  const lv = levelIn(text, ledgers, now, tz, morningMin)
  const is = lv && readRest(lv.text, ledgers, now, tz, morningMin)
  // The couch and the chores have none: there it is a word like any other.
  return is && !is.leisure && !is.chore ? { ...is, level: lv.level } : readRest(text, ledgers, now, tz, morningMin)
}
/** The line without what says how much it matters. */
function readRest(text: string, ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null): Filing & { said?: string } {
  const f = prefixClerk.file(text, ledgers)
  if (f.leisure || f.chore) return f
  const long = f.estimateMin === null ? lengthIn(f.title) : null
  const w = dayIn(long?.title ?? f.title, now, tz, morningMin)
  // "Send the form 30m by Friday": how long stands at the end once the day is out.
  const later = w.said && f.estimateMin === null && !long ? lengthIn(w.title) : null
  const is = { ...f, title: later?.title ?? w.title, estimateMin: f.estimateMin ?? long?.minutes ?? later?.minutes ?? null }
  return w.said ? { ...is, due: w.due ?? null, notBefore: w.notBefore ?? null, ...(w.remindAt ? { remindAt: w.remindAt } : {}), ...(w.alarm ? { alarm: true as const } : {}), ...(w.repeat ? { repeat: w.repeat } : {}), said: w.said } : is
}

/** To be done on its very day, not only by then: another due day takes that along. */
export const onItsDay = (e: Pick<Entry, 'due' | 'notBefore'>, tz: string): boolean => !!e.due && !!e.notBefore && dayAt(e.due, tz) === dayAt(e.notBefore, tz)
/** The first moment of a due's day. */
export const dayOfDue = (due: Epoch, tz: string): Epoch => startOfDayIn(due, tz)

/** Put off to `day`: not before it begins, and what was due by then goes along, at its time. */
export function putOffTo(e: Pick<Entry, 'due' | 'notBefore'>, day: string, tz: string): { due?: Epoch; notBefore: Epoch } {
  const notBefore = epochOf({ day, min: null }, tz, 'start')
  return { notBefore, ...(e.due && e.due < notBefore ? { due: epochOf({ day, min: wallClock(e.due, tz).minutes }, tz) } : {}) }
}
/** The day after today, by the calendar's clock. */
export const tomorrowIn = (now: Epoch, tz: string): string => addDays(dayAt(now, tz), 1)

/**
 * A task with its day in its words again, as somebody would say it: "call mom on Sunday", "send the form by Friday at
 * 5 PM". Read by `whenLine`, it is the same task, on any device: so its time is always written in this one way.
 */
export function titleSaid(e: Pick<Entry, 'title' | 'due' | 'notBefore' | 'repeat'>, now: Epoch, tz: string): string {
  const writes = (t: Epoch) => dayTime(wallClock(t, tz).minutes, false, false)
  if (e.repeat) return `${e.title} ${oftenSaid(e.repeat)}${e.due && wallClock(e.due, tz).minutes !== LAST ? ` at ${writes(e.due)}` : ''}`
  const name = (day: string) => {
    const n = daysBetween(dayAt(now, tz), day)
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 && n < 7 ? WEEKDAYS[weekdayOf(day)] : new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' }).format(Date.parse(day))
  }
  if (!e.due) return e.notBefore && e.notBefore > now ? `${e.title} not before ${name(dayAt(e.notBefore, tz))}` : e.title
  const day = dayAt(e.due, tz)
  const [is, time] = [name(day), ((m) => (m === LAST ? '' : m === 12 * 60 ? ' at noon' : ` at ${writes(e.due)}`))(wallClock(e.due, tz).minutes)]
  // To be done on that very day, or only by then.
  if (is === 'today') return `${e.title}${time || ' today'}`
  if (e.notBefore && dayAt(e.notBefore, tz) === day) return `${e.title} ${is === 'tomorrow' ? '' : 'on '}${is}${time}`
  return `${e.title} by ${is}${time}`
}
