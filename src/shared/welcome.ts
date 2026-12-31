import { LEDGER_CAP, type Action, type HoursWindow, type LedgerTheme, type MayorlyState, type Settings } from '../core/index'
import { distinctTheme } from './themes'

// What a first run offers, the same on a computer and on the phone: a few ledgers, hours to plan in, a first line to
// write, and who is to be shown it at all. Pure; the cards are deck/Welcome.tsx and src/phone/ui/Welcome.tsx, and what
// they say of Mayorly's own words is words.ts.

/** A ledger offered on a first run, one press each. */
export interface Offer {
  name: string
  belongs: string
  glyph: string
  theme: LedgerTheme
  /** A first task there, without its prefix. */
  task: string
}
export const OFFERS: readonly Offer[] = [
  { name: 'Work', belongs: 'Meetings, reports, invoices, mail to answer.', glyph: 'briefcase', theme: 'blue', task: 'send the invoice ~20' },
  { name: 'Home', belongs: 'Repairs, cleaning, groceries, anything about the house.', glyph: 'house', theme: 'amber', task: 'fix the kitchen tap ~30' },
  { name: 'Study', belongs: 'Courses, reading, essays, practice.', glyph: 'graduation-cap', theme: 'magenta', task: 'outline the essay ~45' },
  { name: 'Health', belongs: 'Doctors, sport, sleep, food.', glyph: 'heartbeat', theme: 'green', task: 'book the dentist ~15' },
  { name: 'Money', belongs: 'Bills, bank, taxes, anything to pay or to claim.', glyph: 'wallet', theme: 'coral', task: 'pay the phone bill ~10' },
]

/** A ledger of somebody's own: its name, and what belongs in it. */
export interface Own { name: string; belongs: string }

/** What was picked, as ledgers: never a name that is there already, each in a colour of its own, and no more than the shelf has room for. */
export function startLedgers(s: Pick<MayorlyState, 'ledgers'>, offers: readonly string[], own: readonly Own[], glyph: (o: Own, worn: string[]) => string): Action[] {
  const names = new Set(s.ledgers.map((l) => l.name.trim().toLowerCase()))
  const colours: (LedgerTheme | undefined)[] = s.ledgers.map((l) => l.theme)
  const worn = s.ledgers.map((l) => l.glyph)
  const out: Action[] = []
  const start = (o: Own, icon: string, theme: LedgerTheme) => {
    const key = o.name.trim().toLowerCase()
    if (!key || names.has(key) || names.size >= LEDGER_CAP) return
    names.add(key)
    colours.push(theme)
    worn.push(icon)
    out.push({ type: 'ledger/create', name: o.name.trim(), criterion: o.belongs.trim(), glyph: icon, theme })
  }
  for (const o of OFFERS) if (offers.includes(o.name)) start(o, o.glyph, colours.includes(o.theme) ? distinctTheme(colours) : o.theme)
  for (const o of own) start(o, glyph(o, worn), distinctTheme(colours))
  return out
}

/** A first line to write, in a ledger they have. */
export function firstLine(ledgers: readonly { name: string }[]): string {
  const known = ledgers.map((l) => OFFERS.find((o) => o.name.toLowerCase() === l.name.toLowerCase())).find(Boolean)
  if (known) return `${known.name.toLowerCase()}: ${known.task}`
  return ledgers[0] ? `${ledgers[0].name.toLowerCase()}: book the dentist ~15` : 'book the dentist ~15'
}

const at = (from: number, to: number): HoursWindow[] => [{ start: from * 60, end: to * 60 }]
/** A window on each weekday, and one on Saturday and Sunday. */
const week = (weekday: HoursWindow[], weekend: HoursWindow[]) => [weekend, weekday, weekday, weekday, weekday, weekday, weekend].map((d) => d.map((w) => ({ ...w })))

/** When Mayorly may plan, as one choice. `work`: the hours of a job, where nothing is planned. */
export interface HoursChoice {
  id: string
  title: string
  says: string
  hours: HoursWindow[][]
  work?: HoursWindow[][]
}
export const HOURS: readonly HoursChoice[] = [
  { id: 'days', title: 'Weekdays, 9 to 5', says: 'Everything by day, evenings and weekends free.', hours: week(at(9, 17), []) },
  { id: 'job', title: 'A job by day', says: 'Nothing is planned from 9 to 5. It all goes into the evening and the weekend.', hours: week(at(18, 21), at(10, 18)), work: week(at(9, 17), []) },
  { id: 'evenings', title: 'Evenings and weekends', says: 'From 6 to 9, and by day on Saturday and Sunday.', hours: week(at(18, 21), at(10, 18)) },
  { id: 'all', title: 'Any day, any time', says: 'From 9 in the morning to 9 at night, all week.', hours: week(at(9, 21), at(9, 21)) },
]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const NO_WORK = week([], [])

/** Which of the choices the calendar has now; null for hours of one's own. */
export function hoursNow(s: Pick<MayorlyState, 'settings'>): string | null {
  const c = s.settings.calendar
  return HOURS.find((h) => same(h.hours, c.hours) && same(h.work ?? NO_WORK, c.work.hours))?.id ?? null
}

/** The calendar with a choice put in. The job's hours are for the ledgers chosen for them, else the one called Work, else those paid in money. */
export function withHours(s: Pick<MayorlyState, 'settings' | 'ledgers'>, id: string): Settings['calendar'] | null {
  const h = HOURS.find((x) => x.id === id)
  if (!h) return null
  const c = s.settings.calendar
  const work = s.ledgers.filter((l) => /^work$/i.test(l.name.trim()))
  const forWork = c.work.ledgerIds.length ? c.work.ledgerIds : (work.length ? work : s.ledgers.filter((l) => l.pays === false)).map((l) => l.id)
  return { ...c, hours: h.hours, work: { ...c.work, hours: h.work ?? NO_WORK, ledgerIds: h.work ? forWork : c.work.ledgerIds } }
}

/** What was picked and is not made yet. `job`: what the job is filed under, by its name; null while nobody said. */
export interface Picked { offers: string[]; own: Own[]; job: string | null }
export const NOTHING_PICKED: Picked = { offers: [], own: [], job: null }

const called = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const JOB_LEDGER = 'Work'

/**
 * Where the job's tasks are planned in its hours, somebody has to say which those are. A job by day was chosen and nothing there or picked
 * says which ledger that is, these are what to choose from: one called Work first, which is started for it, then the
 * others. Empty where there is nothing to ask.
 */
export function jobChoices(s: Pick<MayorlyState, 'settings' | 'ledgers'>, { offers, own }: Pick<Picked, 'offers' | 'own'>): string[] {
  if (hoursNow(s) !== 'job' || s.settings.calendar.work.tasks !== 'inside' || withHours(s, 'job')!.work.ledgerIds.length) return []
  const names = [...s.ledgers.map((l) => l.name), ...offers, ...own.map((o) => o.name.trim())].filter((x, i, all) => all.findIndex((y) => called(x, y)) === i)
  return names.some((x) => called(x, JOB_LEDGER)) ? [] : [...(names.length < LEDGER_CAP ? [JOB_LEDGER] : []), ...names]
}
/** The one of them that stands while nobody chose another. */
export const jobNow = (choices: readonly string[], job: string | null): string | undefined => choices.find((x) => job !== null && called(x, job)) ?? choices[0]

/** All of what was picked, as what it comes to: the ledgers, one for the job where none was, and the job's hours given to it. Said once more, it comes to nothing. */
export function setUp(s: Pick<MayorlyState, 'settings' | 'ledgers'>, picked: Picked, glyph: (o: Own, worn: string[]) => string, newId: () => string): Action[] {
  const job = jobNow(jobChoices(s, picked), picked.job)
  const offers = job === JOB_LEDGER ? [...picked.offers, JOB_LEDGER] : picked.offers
  const made = startLedgers(s, offers, picked.own, glyph).flatMap((a) => (a.type === 'ledger/create' ? [{ ...a, id: newId() }] : []))
  if (hoursNow(s) !== 'job') return made
  // Those just made are not in the state yet, but their ids are known.
  const ledgers = [...s.ledgers, ...made.map((a) => ({ id: a.id, name: a.name, pays: true }) as MayorlyState['ledgers'][number])]
  const calendar = withHours({ settings: s.settings, ledgers }, 'job')!
  const ledgerIds = job ? ledgers.filter((l) => called(l.name, job)).map((l) => l.id) : calendar.work.ledgerIds
  return same(ledgerIds, s.settings.calendar.work.ledgerIds) ? made : [...made, { type: 'settings/update', patch: { calendar: { ...calendar, work: { ...calendar.work, ledgerIds } } } }]
}

/** Nothing has been put into this account: whoever sees it has everything to hear yet. */
export function nothingHere(s: MayorlyState): boolean {
  return [s.ledgers, s.entries, s.leisure, s.trash, s.chores, s.market, s.supersets, s.segments, s.calendar.events].every((x) => x.length === 0)
}

/** Whether the welcome is to be shown, and at which step: one begun here and not ended, or nothing in the account and none seen here. */
export function welcomeAt<Step extends string>(s: MayorlyState, seen: string | null, steps: readonly Step[]): Step | null {
  if (seen === WELCOME_OVER) return null
  return steps.find((x) => x === seen) ?? (nothingHere(s) ? steps[0] : null)
}
/** What a device keeps once it has had its welcome; before that, the step it stands at. */
export const WELCOME_OVER = 'over'

/** What was written down first, and where it went. */
export interface First {
  kind: 'entry' | 'couch' | 'chore' | 'event'
  id: string
  title: string
}
const written = (s: MayorlyState): First[] => [
  ...s.entries.map((x): First => ({ kind: 'entry', id: x.id, title: x.title })),
  ...s.leisure.map((x): First => ({ kind: 'couch', id: x.id, title: x.title })),
  ...s.chores.map((x): First => ({ kind: 'chore', id: x.id, title: x.title })),
  ...s.calendar.events.map((x): First => ({ kind: 'event', id: x.id, title: x.title })),
]
/** Every id of what somebody could write down, to know later what is new. */
export const allThings = (s: MayorlyState): Set<string> => new Set(written(s).map((x) => x.id))
/** The first thing that was not there before; null while there is none. */
export const firstNew = (s: MayorlyState, had: ReadonlySet<string>): First | null => written(s).find((x) => !had.has(x.id)) ?? null
