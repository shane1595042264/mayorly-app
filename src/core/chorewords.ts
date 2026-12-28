import { addDays, choreLate, choreOwed, choreTitle, cleanDay, cleanRepeat, daysBetween, weekdayOf } from './chores'
import type { Chore, ChoreRepeat } from './model'

// How often a chore comes up, in words, both ways: "clean the bathroom every Sunday" typed into the box, captured as
// "chore: ...", said out loud or sent by an agent is read by the one reader here, which also reads whatever it writes
// itself (`repeatText`). In core since the reducer files a captured chore by it.

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const short = (d: number) => WEEKDAYS[d].slice(0, 3)
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
const joined = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const isDays = (days: number[], of: number[]) => days.length === of.length && of.every((d) => days.includes(d))

/** "Every Sunday", "Every 3 days", "Every other week on Mon and Thu", "Every month on the 1st"; "One time" for none. */
export function repeatText(r: ChoreRepeat | null | undefined): string {
  if (!r) return 'One time'
  if (r.every === 'day') return r.n === 1 ? 'Every day' : r.n === 2 ? 'Every other day' : `Every ${r.n} days`
  if (r.every === 'month') {
    if (r.n === 12) return 'Every year'
    return `Every ${r.n === 1 ? 'month' : r.n === 2 ? 'other month' : `${r.n} months`} on the ${r.day === 31 ? 'last day' : ordinal(r.day)}`
  }
  const days = isDays(r.days, [1, 2, 3, 4, 5]) ? 'weekdays' : isDays(r.days, [0, 6]) ? 'weekends' : r.days.length === 1 ? WEEKDAYS[r.days[0]] : joined(r.days.map(short))
  if (r.n > 1) return r.n === 2 && r.days.length === 1 ? `Every other ${days}` : `Every ${r.n === 2 ? 'other week' : `${r.n} weeks`} on ${days}`
  return r.days.length === 7 ? 'Every day' : days === 'weekdays' ? 'Weekdays' : days === 'weekends' ? 'Weekends' : `Every ${days}`
}

/** "Today", "Tomorrow", "Sunday", "Jan 10". */
export function dayText(day: string, today: string): string {
  const n = daysBetween(today, day)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n > 1 && n < 7) return WEEKDAYS[weekdayOf(day)]
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) || Math.abs(n) < 300 ? {} : { year: 'numeric' }) }).format(Date.parse(`${day}T00:00Z`))
}

/** A day gone by: "yesterday", "Sunday", "Dec 13". */
export function pastText(day: string, today: string): string {
  const n = daysBetween(day, today)
  return n === 1 ? 'yesterday' : n > 1 && n < 7 ? WEEKDAYS[weekdayOf(day)] : dayText(day, today)
}

/** What is said of one whose day has gone by: "Overdue since Sunday", or "3 to do, since Dec 13" where missed ones add up; '' for any other. */
export function lateText(c: Chore, today: string): string {
  const since = choreLate(c, today)
  const owed = since ? choreOwed(c, today) : 1
  return !since ? '' : owed > 1 ? `${owed} to do, since ${pastText(since, today)}` : `Overdue since ${pastText(since, today)}`
}

/** How often and from which day on; `due` null is now, and undefined whenever the repeat first comes up. */
export interface When { repeat: ChoreRepeat | null; due?: string | null }

const DAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)s?'
const DAYS = `(?:${DAY}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*&\\s*|\\s*/\\s*|\\s+)${DAY})*|(?:the )?week ?days?|(?:the )?week ?ends?)`
const NUMBERS: Record<string, number> = { other: 2, second: 2, two: 2, third: 3, three: 3, fourth: 4, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, single: 1 }
const N = `(?:(\\d{1,3})(?:st|nd|rd|th)?|(${Object.keys(NUMBERS).join('|')}))`
const DATE = '(?:the )?(?:(\\d{1,2})(?:st|nd|rd|th)?|(first|last)(?: day)?)(?: of (?:the|every|each) month)?'
const whole = (re: string) => new RegExp(`^(?:${re})$`)
const RE = {
  daily: whole('(?:every|each) (?:single )?(?:day|morning|evening|night)|every ?day|daily|nightly|once a day'),
  days: whole(`(?:every|each) ${N} days?`),
  // Counted from the day it was done, which a number of days always is: "every 3 weeks after it's done", and Todoist's "every! 3 weeks".
  after: whole(`(?:every|each)!? (?:(?:a )?(day|week|month)|${N} (days?|weeks?|months?)) after (?:(?:i(?:'ve| have)? )?(?:did|do|done|doing|finish(?:ed|ing)?|clear(?:ed|ing)?|complet(?:ed|ing|ion))(?: it)?|it(?:['\u2019]s| is| was| has been)? (?:done|finished|cleared|completed)|the last(?: time| one)?)|(?:every|each)! (?:(day|week|month)|${N} (days?|weeks?|months?))`),
  weekdays: whole(`(?:every|each) (?:${N} )?(${DAYS})`),
  weeks: whole(`(?:(?:every|each)(?: ${N})? weeks?|weekly|once a week|(bi-?weekly|fortnightly|every fortnight))(?:,? (?:on )?(${DAYS}))?`),
  plural: whole('(?:on )?((?:(?:sun|mon|tues|wednes|thurs|fri|satur)days(?:,? and |, | & |$)?)+|week ?days|week ?ends)'),
  months: whole(`(?:(?:every|each)(?: ${N})? months?|monthly|once a month|(quarterly|every quarter))(?:,? (?:on )?${DATE})?`),
  date: whole('(?:on )?(?:every|each) (\\d{1,2})(?:st|nd|rd|th)(?: of the month)?|(?:on )?the (?:(\\d{1,2})(?:st|nd|rd|th)?|(first|last)(?: day)?) of (?:every|each|the) month'),
  yearly: whole('(?:every|each) year|yearly|annually|once a year'),
  day: whole(`(?:(on|this|next) )?(${DAY})`),
  inDays: whole(`in (?:a day|${N} days)|in (a week|${N} weeks?)`),
}
const weekday = (w: string) => WEEKDAYS.findIndex((d) => d.slice(0, 3).toLowerCase() === w.slice(0, 3))
const daysIn = (text: string) => (/week ?day/.test(text) ? [1, 2, 3, 4, 5] : /week ?end/.test(text) ? [0, 6] : (text.match(new RegExp(DAY, 'g')) ?? []).map(weekday))
const num = (digits?: string, word?: string) => (digits ? Number(digits) : word ? NUMBERS[word] : 1)
const date = (digits?: string, word?: string, or = 1) => (digits ? Number(digits) : word === 'first' ? 1 : word === 'last' ? 31 : or)

const ZH_DAYS = '日天一二三四五六'
const zhDay = (c: string) => Math.max(0, ZH_DAYS.indexOf(c) - 1)
const ZH = '每[天日晚]|隔天|每(?:个)?(?:周|星期|礼拜)[日天一二三四五六、和]+|每(?:个)?月\\d{1,2}[号日]|明天'
function inChinese(t: string, today: string): When | null {
  if (/^每[天日晚]$/.test(t)) return { repeat: { every: 'day', n: 1 } }
  if (t === '隔天') return { repeat: { every: 'day', n: 2 } }
  if (t === '明天') return { repeat: null, due: addDays(today, 1) }
  const week = /^每个?(?:周|星期|礼拜)([日天一二三四五六、和]+)$/.exec(t)
  if (week) return { repeat: cleanRepeat({ every: 'week', n: 1, days: [...week[1]].filter((c) => ZH_DAYS.includes(c)).map(zhDay) }) }
  const month = /^每个?月(\d{1,2})[号日]$/.exec(t)
  return month ? { repeat: cleanRepeat({ every: 'month', n: 1, day: Number(month[1]) }) } : null
}

/** Words that say when and nothing else: "every Sunday", "every 3 days", "monthly on the 1st", "tomorrow", "once"; null for any others. */
export function whenOf(text: string, today: string): When | null {
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!]$/, '')
  const repeat = (r: unknown): When | null => ((x) => x && { repeat: x })(cleanRepeat(r))
  if (/^(?:once|one[ -]time|just once|only once|never|no repeat|none)$/.test(t)) return { repeat: null }
  if (t === 'today' || t === 'now') return { repeat: null, due: null }
  if (t === 'tomorrow') return { repeat: null, due: addDays(today, 1) }
  if (t === 'next week') return { repeat: null, due: addDays(today, 7) }
  if (cleanDay(t.replace(/^on /, ''))) return { repeat: null, due: t.replace(/^on /, '') }
  if (RE.daily.test(t)) return repeat({ every: 'day', n: 1 })
  if (RE.yearly.test(t)) return repeat({ every: 'month', n: 12, day: Number(today.slice(8)) })
  let m = RE.after.exec(t)
  if (m) {
    const unit = (m[1] ?? m[4] ?? m[5] ?? m[8])[0]
    return repeat({ every: 'day', n: (m[4] ? num(m[2], m[3]) : m[8] ? num(m[6], m[7]) : 1) * (unit === 'm' ? 30 : unit === 'w' ? 7 : 1) })
  }
  if ((m = RE.days.exec(t))) return repeat({ every: 'day', n: num(m[1], m[2]) })
  if ((m = RE.weekdays.exec(t))) return repeat({ every: 'week', n: num(m[1], m[2]), days: daysIn(m[3]) })
  if ((m = RE.weeks.exec(t))) return repeat({ every: 'week', n: m[3] ? 2 : num(m[1], m[2]), days: m[4] ? daysIn(m[4]) : [weekdayOf(today)] })
  if ((m = RE.plural.exec(t))) return repeat({ every: 'week', n: 1, days: daysIn(m[1]) })
  if ((m = RE.months.exec(t))) return repeat({ every: 'month', n: m[3] ? 3 : num(m[1], m[2]), day: date(m[4], m[5], Number(today.slice(8))) })
  if ((m = RE.date.exec(t))) return repeat({ every: 'month', n: 1, day: date(m[1] ?? m[2], m[3]) })
  if ((m = RE.inDays.exec(t))) return { repeat: null, due: addDays(today, m[3] ? 7 * num(m[4], m[5]) : num(m[1], m[2])) }
  if ((m = RE.day.exec(t))) {
    const ahead = (weekday(m[2]) - weekdayOf(today) + 7) % 7
    return { repeat: null, due: ahead === 0 && m[1] !== 'next' ? null : addDays(today, ahead || 7) }
  }
  return inChinese(t, today)
}

/** A chore as somebody writes one: what it is, and when it comes up where the line says that at its end or its beginning. */
export interface ChoreLine { title: string; when: When | null }

/** What a title cannot end with: "get ready for tomorrow" is one title. */
const OPEN = /(?:^|\s)(?:for|by|until|till|before|after|of|the|a|an|from|since|to|with|about|and|or|like|than|not|'s)$/i
const trimmed = (x: string) => x.replace(/^[\s,:;\u2013\u2014-]+|[\s,:;\u2013\u2014-]+$/g, '')
const plainly = (x: string) => {
  const m = /^(?:i (?:need|have|want|got|gotta|should|must)(?: to)?|(?:please )?remind me to|remember to|need to|have to) (.+)$/i.exec(x)
  return choreTitle(m ? m[1][0].toUpperCase() + m[1].slice(1) : x)
}
export function choreLine(text: string, today: string): ChoreLine {
  const all = text.replace(/\s+/g, ' ').trim()
  const words = all.split(' ')
  const take = (title: string, when: When): ChoreLine | null => (trimmed(title) && !OPEN.test(trimmed(title)) ? { title: plainly(trimmed(title)), when } : null)
  // The most words that say when, at the end first: "every other Sunday" before "Sunday".
  for (let i = Math.max(1, words.length - 12); i < words.length; i++) {
    const [title, when] = [words.slice(0, i).join(' '), whenOf(trimmed(words.slice(i).join(' ')), today)]
    // A day by itself may be a name: only "on Sunday" is when.
    if (!when || new RegExp(`^${DAY}$`, 'i').test(trimmed(words.slice(i).join(' '))) || /^(?:once|now|never|none)$/i.test(words.slice(i).join(' '))) continue
    const x = take(title, when)
    if (x) return x
    break
  }
  if (/^(?:every|each|on|tomorrow)\b/i.test(all)) {
    for (let i = Math.min(12, words.length - 1); i >= 1; i--) {
      const when = whenOf(trimmed(words.slice(0, i).join(' ')), today)
      const x = when && take(words.slice(i).join(' '), when)
      if (x) return x
    }
  }
  const zh = new RegExp(`^(${ZH})[\\s,，:：]*(.+)$`).exec(all) ?? ((m) => m && [m[0], m[2], m[1]])(new RegExp(`^(.+?)[\\s,，]*(${ZH})$`).exec(all))
  const when = zh && inChinese(zh[1], today)
  return (when && take(zh![2], when)) || { title: plainly(all), when: null }
}
