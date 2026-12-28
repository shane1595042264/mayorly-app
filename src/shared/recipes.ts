import { daysOf, eventOften } from '../core/calevents'
import { addDays, cleanRepeat } from '../core/chores'
import { dayText, repeatText } from '../core/chorewords'
import { prefixClerk } from '../core/clerk'
import { levelSaid } from '../core/levels'
import { recipeLine } from '../core/reducer'
import { firstFrom, oftenSaid } from '../core/repeats'
import { clockText, dayAt, epochOf, levelIn } from '../core/when'
import type { Epoch, Id, MayorlyState, Recipe, RecipeWhen } from '../core/model'
import { recipeRunsOn, wallClock } from './windows'

// When a recipe runs: which are due now, when one comes next, and how that is said and read. Pure. The days are a task's
// own (ChoreRepeat, in the words of chorewords.ts); only every day, weekdays and work days are kept the way they were
// before a recipe knew weeks and months, so an app from then goes on making those.

/** A day missed by every computer is made up for so many days later at most: the rent of the 1st is there on the 3rd. */
const MAKES_UP = 7
type S = Pick<MayorlyState, 'recipes' | 'entries' | 'trash' | 'settings' | 'calendar'>

const made = (s: S, id: Id, day: string): boolean => ((e) => s.entries.some(e) || s.trash.some(e))((x: { id: Id }) => x.id === `recipe:${id}:${day}`)
const runsOn = (s: S, w: Extract<RecipeWhen, { kind: 'daily' }>, day: string) => recipeRunsOn(s.settings.calendar, s.calendar.workMarks, w, epochOf({ day, min: 12 * 60 }, s.settings.calendar.tz))

/** The day one is due for that has not made its entry yet; null where none is. */
function dueDay(s: S, r: Recipe, now: Epoch): string | null {
  if (!r.enabled || r.when.kind === 'key') return null
  const { tz } = s.settings.calendar
  const today = dayAt(now, tz)
  const come = wallClock(now, tz).minutes >= r.when.at
  if (r.when.kind === 'daily') return come && runsOn(s, r.when, today) && !made(s, r.id, today) ? today : null
  const rule = cleanRepeat(r.when.repeat)
  if (!rule) return null
  // Only the last of its days: what was missed before that would be the same again.
  const day = daysOf(rule, r.when.from, addDays(today, -MAKES_UP), come ? today : addDays(today, -1)).at(-1)
  return day && !made(s, r.id, day) ? day : null
}

/** What the recipes have to make now, each once: any computer may, since the entry's id is the recipe and the day. */
export const recipesDue = (s: S, now: Epoch): { id: Id; day: string }[] => s.recipes.flatMap((r) => ((day) => (day ? [{ id: r.id, day }] : []))(dueDay(s, r, now)))

/** The next entry one would make: for which day, and when. Null where there is none in sight, and for one on a key, which makes today's when it is pressed. */
export function recipeNext(s: S, r: Pick<Recipe, 'id' | 'when'>, now: Epoch): { day: string; at: Epoch } | null {
  const { when } = r
  if (when.kind === 'key') return null
  const { tz } = s.settings.calendar
  const due = dueDay(s, { ...r, enabled: true } as Recipe, now)
  if (due) return { day: due, at: now }
  const today = dayAt(now, tz)
  const rule = when.kind === 'repeat' ? cleanRepeat(when.repeat) : null
  const days = when.kind === 'daily' ? Array.from({ length: 60 }, (_, i) => addDays(today, i)).filter((d) => runsOn(s, when, d)) : rule ? daysOf(rule, when.from, today, addDays(today, 4 * 366)) : []
  const day = days.find((d) => !made(s, r.id, d) && epochOf({ day: d, min: when.at }, tz) > now)
  return day ? { day, at: epochOf({ day, min: when.at }, tz) } : null
}

const DAILY = { workdays: 'Work days', weekdays: 'Weekdays', everyday: 'Every day' }
/** How often it runs: "Every Friday", "Weekdays, not on holidays"; '' for one on a key. */
export const recipeOften = (w: RecipeWhen): string =>
  w.kind === 'key' ? '' : w.kind === 'daily' ? `${DAILY[w.days]}${w.days !== 'everyday' && !w.holidays ? ', not on holidays' : ''}` : repeatText(cleanRepeat(w.repeat))
/** "Every Friday at 9:00 AM"; a time of the day goes by no zone. */
export const recipeSaid = (w: Exclude<RecipeWhen, { kind: 'key' }>): string => `${recipeOften(w)}${w.kind === 'daily' && w.days !== 'everyday' && !w.holidays ? ',' : ''} at ${clockText(w.at * 60_000, 'UTC')}`

/** What a recipe on a rule goes by. The three that were there before are kept as they were. */
export function onRule(repeat: Parameters<typeof repeatText>[0], from: string, at: number, holidays = false): Exclude<RecipeWhen, { kind: 'key' }> | null {
  const r = cleanRepeat(repeat)
  if (!r) return null
  const said = repeatText(r)
  if (said === 'Every day') return { kind: 'daily', days: 'everyday', at, holidays: true }
  return said === 'Weekdays' ? { kind: 'daily', days: 'weekdays', at, holidays } : { kind: 'repeat', ...(({ repeat, day }) => ({ repeat, from: day }))(firstFrom(r, from)), at }
}

/**
 * How often a recipe runs, typed: "every friday at 9", "weekdays", "every 2 weeks on mon", "work days at 6". Undefined where
 * it cannot be read, and where it says until when, which a recipe has not. `at` is its time where the words have none.
 */
export function recipeWhen(text: string, now: Epoch, tz: string, at: number, holidays = false): Exclude<RecipeWhen, { kind: 'key' }> | undefined {
  // The days of the work schedule: only a recipe knows those.
  const work = /\b(?:every |each |on )?work(?:ing)? ?days?\b/i
  const x = eventOften(text.replace(work, 'weekdays'), now, tz)
  if (!x?.repeat || x.until || x.times) return undefined
  const w = onRule(x.repeat, dayAt(now, tz), x.min ?? at, holidays)
  return w?.kind === 'daily' && work.test(text) ? { ...w, days: 'workdays' } : w ?? undefined
}

/** How often it runs as somebody would type it, for the box; '' for one on a key. */
export const recipeTyped = (w: RecipeWhen): string => (w.kind === 'key' ? '' : w.kind === 'daily' ? DAILY[w.days].toLowerCase() : oftenSaid(cleanRepeat(w.repeat)))
/** When a changed recipe runs: every other week goes on counting from where it did, unless it is on other days now. */
export function recipeAgain(was: RecipeWhen | undefined, is: Exclude<RecipeWhen, { kind: 'key' }>): Exclude<RecipeWhen, { kind: 'key' }> {
  return was?.kind === 'repeat' && is.kind === 'repeat' && recipeOften(was) === recipeOften(is) ? { ...was, at: is.at } : is
}

/** The next entry a recipe would make, in words: "Next Friday at 9 AM: Water the ferns 1/1, in HOM, 25 min, 3 steps". '' where it would make none. */
export function recipeMakes(s: MayorlyState, r: Pick<Recipe, 'id' | 'when' | 'line' | 'estimateMin' | 'start' | 'steps'>, now: Epoch): string {
  const { tz } = s.settings.calendar
  const today = dayAt(now, tz)
  const next = r.when.kind === 'key' ? { day: today, at: now } : recipeNext(s, r, now)
  if (!next || !r.line.trim()) return ''
  const line = recipeLine(s, r.line.trim(), next.day)
  const lv = levelIn(line, s.ledgers, now, tz, s.settings.reminders.morningMin)
  const f = prefixClerk.file(lv?.text ?? line, s.ledgers)
  const ledger = s.ledgers.find((l) => l.id === f.ledgerId)
  const section = ledger?.sections?.find((x) => x.id === f.sectionId)
  const minutes = r.estimateMin ?? f.estimateMin
  const day = dayText(next.day, today)
  const when = r.when.kind === 'key' ? 'Pressed today' : next.at <= now ? `At once, for ${day === 'Today' ? 'today' : day}` : `Next ${/^To/.test(day) ? day.toLowerCase() : day} at ${clockText(next.at, tz)}`
  const steps = r.steps?.length ?? 0
  return [`${when}: ${f.title}`, ledger ? `in ${ledger.code}${section ? `, ${section.name}` : ''}` : 'in the tray', lv?.level ? levelSaid(lv.level) : '', minutes ? `${minutes} min` : '', steps ? `${steps} ${steps === 1 ? 'step' : 'steps'}` : '', r.when.kind === 'key' && r.start ? 'and started' : ''].filter(Boolean).join(', ')
}
