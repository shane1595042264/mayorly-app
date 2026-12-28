import type { Ways } from '../core/format'
import type { Settings } from '../core/model'

// How a time and a date are said on this device, before core is told of it (sayLike in core/format.ts): what the
// system was set to, where the shell could ask it (main/ways.ts), what the language and region say where it could not,
// and what somebody chose in Settings over both. Pure.

/** What a system says of itself; what it does not say is not there. */
export type SystemSays = Partial<Ways>

/**
 * The weekday a week begins on by the language and region, 0 for Sunday (Monday in Germany, Saturday in Egypt), and
 * Sunday where nothing says. Browsers have it as a method, or as a property before that.
 */
export function regionWeek(locale?: string): number {
  try {
    const l = new Intl.Locale(locale ?? new Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    // Theirs is 1 for Monday to 7 for Sunday.
    const first = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay
    return first && first >= 1 && first <= 7 ? first % 7 : 0
  } catch {
    return 0
  }
}

const regions = new Map<string | undefined, Ways>()
/** What the language and region of a page or a process say. Asked at every change of the state, and worked out once. */
export function byLocale(locale?: string): Ways {
  let is = regions.get(locale)
  if (!is) regions.set(locale, (is = regionSays(locale)))
  return is
}
function regionSays(locale?: string): Ways {
  const firstDay = regionWeek(locale)
  try {
    const parts = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(0).map((p) => p.type)
    const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle
    return { h24: cycle === 'h23' || cycle === 'h24', dayFirst: parts.indexOf('day') < parts.indexOf('month'), firstDay }
  } catch {
    return { h24: false, dayFirst: false, firstDay }
  }
}

const BEGINS = { sunday: 0, monday: 1, saturday: 6 }
/** How things are said here: the settings before the system, the system before the region. */
export function waysOf(says: SystemSays | null, { clock, calendar }: Pick<Settings, 'clock' | 'calendar'>, locale?: string): Ways {
  const region = byLocale(locale)
  return {
    h24: clock === 'system' ? says?.h24 ?? region.h24 : clock === '24',
    dayFirst: says?.dayFirst ?? region.dayFirst,
    firstDay: calendar.weekBegins === 'system' ? says?.firstDay ?? region.firstDay : BEGINS[calendar.weekBegins],
  }
}

/** Whether the day comes before the month in a date pattern of a system's: "dd/MM/y", "M/d/yy". Undefined for one without both. */
export function dayBefore(pattern: unknown): boolean | undefined {
  if (typeof pattern !== 'string') return undefined
  const [d, m] = [pattern.search(/d/), pattern.search(/M/)]
  return d < 0 || m < 0 ? undefined : d < m
}

/**
 * The language and region a Mac goes by, out of its AppleLocale: "en_US@rg=dezzzz" is English as Germany has it, which
 * no list of languages says.
 */
export function macLocale(apple: unknown): string | null {
  const m = typeof apple === 'string' ? /^([a-z]{2,3}(?:[_-][A-Z][a-z]{3})?)(?:[_-]([A-Z]{2}|\d{3}))?(?:@(.*))?$/.exec(apple) : null
  if (!m) return null
  const region = /(?:^|;)rg=([a-z]{2})zzzz/.exec(m[3] ?? '')?.[1].toUpperCase() ?? m[2]
  return `${m[1].replace('_', '-')}${region ? `-${region}` : ''}`
}

/** A Mac's settings, General, Language & Region: each beats what the region would have. `first`: 1 is Sunday, by calendar. */
export function macSays(x: { locale: string | null; force24: boolean; force12: boolean; first: unknown; short: unknown }): SystemSays {
  const region = x.locale ? byLocale(x.locale) : {}
  const first = (x.first as { gregorian?: unknown } | null)?.gregorian
  const day = dayBefore((x.short as Record<string, unknown> | null)?.['1'])
  return {
    ...region,
    ...(x.force24 ? { h24: true } : x.force12 ? { h24: false } : {}),
    ...(typeof first === 'number' && first >= 1 && first <= 7 ? { firstDay: first - 1 } : {}),
    ...(day === undefined ? {} : { dayFirst: day }),
  }
}

/** Windows' own, as `reg query "HKCU\Control Panel\International"` prints them: "sShortTime    REG_SZ    HH:mm". Its week counts from Monday, 0. */
export function windowsSays(out: string): SystemSays {
  const value = (name: string) => new RegExp(`^\\s*${name}\\s+REG_SZ\\s+(.*?)\\s*$`, 'm').exec(out)?.[1]
  const [time, first, day] = [value('sShortTime'), value('iFirstDayOfWeek'), dayBefore(value('sShortDate'))]
  return {
    ...(time && /h/i.test(time) ? { h24: /H/.test(time) } : {}),
    ...(first && /^[0-6]$/.test(first) ? { firstDay: (Number(first) + 1) % 7 } : {}),
    ...(day === undefined ? {} : { dayFirst: day }),
  }
}
