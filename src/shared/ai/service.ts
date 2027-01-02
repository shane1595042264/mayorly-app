import { ARRANGE_SYSTEM } from './arrange'
import { chooseThreshold, describeTrials, TRIAL_LEDGERS, TRIALS, type Trial } from './tuning'
import { addDays, brief, cleanDay, cleanLevel, cleanTags, epochOf, FILL_KINDS, FILL_STEPS, FILL_TAGS, levelText, prefixClerk, sectionNamed, whenOf, type Fill, type FillKind, type Filing, type Ledger } from '@core/index'
import type { AiKeyPublic, AiKeySync, AiPublic } from '../bridge'
import { ask, type AnswerBit, type Answered, type Asking, type Question } from './answer'
import { betterModel, costMicroUsd, pickable, quickModel, rankModels } from './catalog'
import { AI_PROVIDERS, PROVIDER_LABEL, detectProvider, keyHint, type AiProvider } from './detect'
import { ProviderError, generate, listModels, type GenerateResult } from './providers'
import type { VaultSecret } from './keysync'
import { MORE_HEDGE_MS, MORE_MS, MORE_TOKENS, type Room } from '../meaning'
import { askAround, notThatModel, readRoom, type Reading, type ReadOptions } from './reader'
import type { LocalKey, LocalRemoval } from './vault'
import { dayKey, wallClock, zonedEpoch } from '../windows'
import { oftenText } from '../chores'
import type { By } from '../ask'
import { asOf, hasHouse, HOUSE, locked, lockedWords, paidAs, premiumOf, PREMIUM, spent, type Premium, type PremiumId } from '../premium'

// The AI clerk, the same on every platform. Keys are the user's own, any number per provider,
// kept where the platform's ClerkStore puts them: on a computer sealed in ai.bin beside the state
// file (src/main/ai/store.ts, seal.ts), on the phone in the iPhone's keychain (src/phone/shared.ts). They leave the machine only to call their provider, and, when the user
// sets a sync passphrase, sealed again with a key made from it for their other computers
// (keysync.ts); the server never sees a key. Adding a key proves it the shanejli.com way: detect
// the provider from its shape, list its models, then spend one token on the cheapest until one
// answers. Filing an entry is one small call.

interface KeyRecord extends AiKeyPublic {
  key: string
  /** Not a key at all but a plan of theirs (`planKeys`): made anew each time, and never kept with the keys. */
  plan?: ClerkPlan
  /** Nor a key: Mayorly's own AI, for an account with Premium (`house`). */
  house?: true
  ask?: (input: { system: string; prompt: string; maxTokens: number }, signal: AbortSignal) => Promise<GenerateResult>
}

/** Nothing heard from the server for so long, and there is no answer coming. */
const HOUSE_IDLE_MS = 45_000

/** An AI plan the person pays for by the month, asked through its maker's own program on this computer (src/main/plans.ts). */
export interface ClerkPlan {
  id: string
  provider: AiProvider
  /** "your Claude plan". */
  name: string
  /** Its quick model. */
  model: string
  ask(input: { system: string; prompt: string }, signal: AbortSignal): Promise<GenerateResult>
}

interface UsageEvent {
  at: number
  provider: AiProvider
  model: string
  /** `voice`: what was said in a room and read, summed over a day for each model, since there are hundreds a day: `n` of them. */
  feature: 'validate' | 'file' | 'voice' | 'ask'
  inputTokens: number
  outputTokens: number
  costMicroUsd: number
  n?: number
}

interface Saved {
  keys: KeyRecord[]
  preferredProvider: AiProvider | null
  usage: UsageEvent[]
  /** The sync passphrase's keys, once typed on this computer. Never the passphrase. */
  vault: VaultSecret | null
  /** Keys removed here that the server has not heard about yet. */
  removed: LocalRemoval[]
  /** The level for starting a ledger, found by trial for each provider and model (tuning.ts). */
  tuning: Record<string, { model: string; threshold: number; correct: number; total: number; at: number; v?: number }>
  /** What the server said of Premium last, and when: a device that cannot reach it goes by this. */
  premium?: { at: number; view: Premium } | null
}

/** Bumped when the trial changes enough that an older result should be tried again. 2: paced, one line at a time. */
const TUNING_VERSION = 2

/**
 * A key a provider turned away rests; it is not dropped. `heal` tries it again on its own when the
 * rest is over, the way a monitor keeps cycling its inputs, so nobody has to press Check again.
 * A rate limit rests ten minutes (Gemini answers a per-minute limit with "You exceeded your current
 * quota" too); anything else, such as no credit, a key switched off or no model answering, rests a day.
 */
const BRIEF = /quota|exceeded|rate.?limit|resource.?exhausted|too many requests|overloaded|high demand/i
const BRIEF_REST_MS = 10 * 60_000
const DAY_REST_MS = 24 * 3_600_000

/** What an answer to `understand` usually takes, for a key that has given none yet. */
const UNDERSTAND_USUAL_MS = 900
/** So many times one thing said is asked again of a key that failed on it, at most: each takes its time, and may cost more than the one before. */
const MOST_READERS = 3

/** Who is asked a question first where nobody was picked in Settings: whose answers and searches are the best told. */
const ASKED_FIRST: AiProvider[] = ['anthropic', 'openai', 'gemini', 'xai']
/** So many models are tried for one question, and none is begun on after so long. */
const MOST_ASKED = 6
const ASK_ANEW_MS = 45_000
/** What a search costs at most of them, in millionths of a dollar. */
const SEARCH_COST = 10_000
/** What a key may not do is not tried at every question. */
const ASK_REST_MS = 60 * 60_000
/** Stands for the status of an answer that is a refusal: it is not asked again of anybody. */
const REFUSED = -1

/** One way to ask a question: of this model with this key, with the web or without. */
interface Try { k: KeyRecord; model: string; web: boolean }
const tryId = ({ k, model, web }: Try) => `${k.id} ${model}${web ? ' web' : ''}`

/** When a failing key is tried again on its own. */
export function retryAt(k: { lastError: string | null; lastCheckedAt: number }): number {
  return (k.lastCheckedAt ?? 0) + (BRIEF.test(k.lastError ?? '') ? BRIEF_REST_MS : DAY_REST_MS)
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** A tray entry as the clerk filed it. */
export interface TrayFiling {
  ledgerId: string | null
  estimateMin: number | null
  log: string
  model: string
  confidence: 'sure' | 'unsure'
  leisure?: boolean
  newLedger?: { name: string; criterion: string; confidence: number }
  sessionMin?: number | null
  /** Something at a set time: it becomes an event of yours on the calendar. */
  event?: { start: number; end: number }
  /** The event's name, without the day or the time. */
  title?: string
  /** Something for the calendar with no time said: it waits in the tray until one is. */
  eventAsk?: EventAsk
  /** A chore: it goes on the chore list, so often, under the name in `title`. */
  chore?: NonNullable<Filing['chore']>
  /** The day its words say, where no reader of ours could make one out (`dayRead`). */
  due?: number
  notBefore?: number
  /** What its words leave out (settings.clerk.fill). */
  fill?: Fill
}

/** A line the clerk read as something for the calendar on a day, with no time said. */
export interface EventAsk {
  /** The day, YYYY-MM-DD, in the calendar's zone. */
  day: string
  /** How long, said or an hour. */
  minutes: number
}

/** A captured line as the clerk filed it: a filing, or a day on the calendar still wanting its time. */
export type ClerkFiling = Filing & { eventAsk?: EventAsk }

/** What the filing calls may do beyond picking a ledger. */
export interface FileOptions {
  /** The clerk may propose a ledger when none fits. */
  newLedgers?: boolean
  /** The calendar's shortest and longest session: the clerk picks one sitting's length between them. */
  sessions?: { min: number; max: number }
  /** Where the person's earlier lines with the same first word went (`precedent.ts`). */
  precedents?: string[]
  /** The calendar's clock: with it, a line at a set time may go on the calendar instead of a ledger. */
  calendar?: { now: number; tz: string }
  /** With it a line may go on the chore list. `today`: the chores' day, which "tomorrow" is told by. `list`: what is on the list, each with how often. */
  chores?: { today: string; list: string[] }
  /** With it the clerk says which day a line is for, in the account's zone. Only where `readLine` found none: what it reads is never asked about. */
  days?: { now: number; tz: string }
  /** How long tasks like a line took before, in minutes, by the line: what the clerk picks its sitting by. */
  usual?: Map<string, { min: number; n: number }>
  /** What it fills in of a task beside its ledger where the line leaves it out (settings.clerk.fill), and the tags the person uses. */
  fill?: { what: readonly FillKind[]; tags: string[] }
}

// ---- what a line leaves out ----

/** The most of a person's tags a prompt is told of, and of a ledger's headings: what it is told of is all it may name. */
export const TAGS_TOLD = 40
const mayFill = (o: FileOptions, kind: FillKind, ledgers: Ledger[]): boolean =>
  !!o.fill?.what.includes(kind) && (kind !== 'tags' || o.fill.tags.length > 0) && (kind !== 'section' || ledgers.some((l) => l.sections?.length))
const FILL_FIELD: Record<FillKind, string> = {
  level: ', "level": 1, 2, 3 or null', section: ', "heading": string or null', tags: ', "tags": array of strings', estimate: ', "takesMin": number or null', steps: ', "steps": array of strings or null',
}
const FILL_RULE: Record<FillKind, string> = {
  level: 'level: how much it matters, for a line that gives a sign of it, else null. 1: something bad follows soon if it is not done, such as a bill, a deadline that is close, health, or somebody who cannot go on without it. 2: it matters and can wait some days. 3: an idea, a wish, some day. Most lines give no sign: null.',
  section: 'heading: one of the headings listed with the ledger you chose, copied letter for letter, when the line plainly belongs under it, else null.',
  tags: 'tags: those of the user\'s own tags listed below that plainly fit, three at most, copied letter for letter; never a new one, and [] when none does.',
  estimate: 'takesMin: how long all of it takes an ordinary person, in minutes, a number between 5 and 480; null when it could be ten minutes or a week, or when the line itself says how long.',
  steps: 'steps: for a task that plainly has several parts, three to six short steps in the language of the line, each beginning with what to do; null for anything done in one go.',
}
const FILL_TOKENS: Record<FillKind, number> = { level: 8, section: 14, tags: 18, estimate: 9, steps: 110 }
const filling = (o: FileOptions, ledgers: Ledger[]) => FILL_KINDS.filter((k) => mayFill(o, k, ledgers))
const fillFields = (o: FileOptions, ledgers: Ledger[]) => filling(o, ledgers).map((k) => FILL_FIELD[k]).join('')
const fillRules = (o: FileOptions, ledgers: Ledger[]) => filling(o, ledgers).map((k) => FILL_RULE[k])
const fillTokens = (o: FileOptions, ledgers: Ledger[]) => filling(o, ledgers).reduce((n, k) => n + FILL_TOKENS[k], 0)
const tagList = (o: FileOptions, ledgers: Ledger[]) => (mayFill(o, 'tags', ledgers) ? `\nThe user's tags: ${o.fill!.tags.slice(0, TAGS_TOLD).join(', ')}\n` : '')
/** What a model said of the rest of a line, held to what it was told of; and how the log says it. */
function fillOf(raw: Record<string, unknown>, ledger: Ledger | null, ledgers: Ledger[], o: FileOptions): { fill?: Fill; log: string } {
  const may = filling(o, ledgers)
  const fill: Fill = {}
  const level = cleanLevel(Number(raw.level))
  if (may.includes('level') && level) fill.level = level
  const heading = may.includes('section') && typeof raw.heading === 'string' && raw.heading.trim() ? sectionNamed(ledger?.sections ?? [], raw.heading.trim()) : undefined
  if (heading) fill.sectionId = heading.id
  const tags = may.includes('tags') ? cleanTags(raw.tags).filter((t) => o.fill!.tags.includes(t)).slice(0, FILL_TAGS) : []
  if (tags.length) fill.tags = tags
  const takes = typeof raw.takesMin === 'number' || typeof raw.takesMin === 'string' ? Number(raw.takesMin) : NaN
  if (may.includes('estimate') && takes >= 1 && takes <= 480) fill.estimateMin = Math.max(5, Math.round(takes / 5) * 5)
  const steps = may.includes('steps') && Array.isArray(raw.steps) ? raw.steps.flatMap((x) => (typeof x === 'string' && x.trim() ? [x.trim().replace(/^(?:\d+[.)]|[-*])\s+/, '')] : [])).slice(0, FILL_STEPS) : []
  if (steps.length > 1) fill.steps = steps
  const said = [fill.level && levelText(fill.level), heading && `under ${heading.name}`, tags.map((t) => `#${t}`).join(' '), fill.estimateMin && `about ${fill.estimateMin}m`, steps.length > 1 && `${steps.length} steps`].filter(Boolean).join(', ')
  return said ? { fill, log: ` (${said})` } : { log: '' }
}

/** How often a chore is done, in words `whenOf` reads: whatever else a model says is once. */
const CHORE_RULE = [
  'CHORE is the chore list, which the user\'s rests ask from. It is for a small job of a few minutes to do between other work: dishes, laundry, taking the bins out, cleaning or tidying something, watering plants, checking, filling or fixing some small thing around the home. It is also for any small thing the line says to do again and again, such as one practice problem every week, and for a line that calls itself a chore. Such a job is CHORE even where a ledger covers the home, unless a house rule says otherwise. Not CHORE: a project or a job that takes a sitting of work, an errand with a deadline, anything with other people, a job\'s or a school\'s own work.',
  'For CHORE give chore: {"repeat": string, "addsUp": boolean}. repeat is one of these forms: "once", "every day", "every 3 days", "every week", "every Sunday", "every Mon and Thu", "every other Friday", "every month", "every month on the 1st", "every 3 months", "tomorrow", "on 2026-12-30". Use what the line says. When it says nothing: for a job that plainly has to be done again in every home, its usual rhythm (laundry "every week", vacuuming "every week", changing the sheets "every 2 weeks"), and "once" for everything else, also for a job named with one certain thing or a reason.',
  'addsUp: what missing it means. true only when each one missed still has to be done by itself, as with practice, study or a weekly exercise; false when doing it once makes up for all that were missed, as with laundry, cleaning and any upkeep. false for "once".',
].join(' ')
const choreField = (o: FileOptions) => (o.chores ? ', "chore": {"repeat": string, "addsUp": boolean} or null' : '')
const choreList = (o: FileOptions) => (o.chores?.list.length ? `\nOn the chore list already, with how often:\n${o.chores.list.map((c) => `- ${c}`).join('\n')}\n` : '')
/** The model's chore as the list keeps it; a repeat nobody can read is once. */
function choreOf(v: unknown, today: string): NonNullable<Filing['chore']> {
  const j = v && typeof v === 'object' ? (v as { repeat?: unknown; addsUp?: unknown }) : {}
  const when = typeof j.repeat === 'string' ? whenOf(j.repeat, today) : null
  return { repeat: when?.repeat ?? null, due: when?.due ?? null, adds: !!when?.repeat && j.addsUp === true }
}

const CALENDAR_RULE =
  'CALENDAR is for something that happens at a set time, not a task to work on: an appointment, a meeting, a call booked for a time, a class, a dinner, a flight, a haircut, or a line that asks to put something on the calendar. For CALENDAR give event: {"date": "YYYY-MM-DD", "time": "HH:MM" or null, "minutes": number or null} on the user\'s clock: the day it is on (today when none is said), the time when one is said, else null, and how long when said. Something to get done by a day or a time is a task with a deadline, in a ledger, not CALENDAR.'
const calendarField = (o: FileOptions) => (o.calendar ? ', "event": {"date": string, "time": string or null, "minutes": number or null} or null' : '')
/** In a sweep, a calendar row names its event: the entry's title is the line as typed. */
const calendarTitle = (o: FileOptions) => (o.calendar ? `, "title": for CALENDAR the event\'s short name without the day, the time or the words about the calendar, ${o.chores ? 'for CHORE what to do without how often, ' : ''}else null` : '')
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** The day and time now, as the clerk reads a line's "tomorrow at 3"; and where it says a line's day, the next three weeks, since small models count weekdays badly. */
const calendarNow = (o: FileOptions) => {
  const at = o.calendar ?? o.days
  if (!at) return ''
  const { now, tz } = at
  const w = wallClock(now, tz)
  const today = dayKey(now, tz)
  const ahead = o.days ? `\nThe days ahead: ${Array.from({ length: 21 }, (_, i) => `${DAY_NAMES[(w.weekday + i + 1) % 7]} ${addDays(today, i + 1).slice(5)}`).join(', ')}.` : ''
  return `\nNow: ${DAY_NAMES[w.weekday]} ${today} ${String(Math.floor(w.minutes / 60)).padStart(2, '0')}:${String(w.minutes % 60).padStart(2, '0')} (${tz || 'local time'}).${ahead}`
}

/** A day no reader of ours knows ("before the end of the quarter", "el viernes"). It has to show the words it read it from, or a small model finds a day in anything. */
const DAY_RULE = [
  'when: null, unless the line itself names the day, the date or the days on which or by which the thing is to be done, in any language. Most lines name none.',
  'words: the very words of the line that name it, copied letter for letter. due: the last day it may be done, worked out from Now. from: the first day it may be begun. time: "HH:MM" when a time of day is said, else null.',
  'On a day, both due and from are that day; on several days or a weekend, from is the first and due the last of them. By a day, or before the end of a week, a month, a quarter or a year, due is that last day and from is null; before anything else, due is the day before it. Only once or after something begins, from is that day and due is null.',
  'It is null for a name or a title with a day, a month or a season in it, for what the thing is about or comes from (a report on last year, the notes of Tuesday), for a day gone by, for how long it takes or how often it is done, and for words that name no day, such as soon, later or when there is time: never guess a day for those.',
].join(' ')
/** Words that say no day, whatever a model makes of them. */
const VAGUE = /^(?:(?:very|quite|as) )?(?:soon|asap|later|eventually|some ?day|sometime|some time|at some point|when(?:ever)? (?:there is|i have) time)(?: as possible)?$/
const dayField = (o: FileOptions) => (o.days ? ', "when": {"words": string, "due": "YYYY-MM-DD" or null, "from": "YYYY-MM-DD" or null, "time": "HH:MM" or null} or null' : '')
const plain = (x: string) => x.toLowerCase().replace(/[\s"'\u2018\u2019\u201c\u201d]+/g, ' ').replace(/^[ ,.;:!()-]+|[ ,.;:!()-]+$/g, '')
/** No further off than anybody plans a task. */
const FAR_DAYS = 5 * 366
/**
 * The day the clerk read in a line, checked: its words are the line's own and not all of it, it is a real day, today or
 * later, by the clock of the account's zone. Null for anything else, and the line stays as it was written.
 */
export function dayRead(v: unknown, line: string, days: { now: number; tz: string }): { due?: number; notBefore?: number; words: string } | null {
  const j = v && typeof v === 'object' ? (v as { words?: unknown; due?: unknown; from?: unknown; time?: unknown }) : null
  const words = typeof j?.words === 'string' ? j.words.trim() : ''
  const [said, all] = [plain(words), plain(line)]
  if (!j || !said || said === all || !all.includes(said) || VAGUE.test(said)) return null
  const today = dayKey(days.now, days.tz)
  const real = (x: unknown) => ((d) => (d && d >= today && d <= addDays(today, FAR_DAYS) ? d : null))(typeof x === 'string' ? cleanDay(x.trim()) : null)
  const [due, from] = [real(j.due), real(j.from)]
  const t = /^(\d{1,2}):(\d{2})$/.exec(typeof j.time === 'string' ? j.time.trim() : '')
  const min = t && Number(t[1]) < 24 && Number(t[2]) < 60 ? Number(t[1]) * 60 + Number(t[2]) : null
  const at = due ? epochOf({ day: due, min }, days.tz) : null
  const begins = from && from > today && (!due || from <= due) ? epochOf({ day: from, min: due ? null : min }, days.tz, 'start') : null
  // A time gone by today already is no due.
  if ((at !== null && at <= days.now) || (at === null && begins === null)) return null
  return { ...(at !== null ? { due: at } : {}), ...(begins !== null ? { notBefore: begins } : {}), words }
}
/** A title without the words its day was read from, where they stand at its end or its beginning. */
function withoutWords(title: string, words: string): string {
  const [t, w] = [title.toLowerCase(), words.toLowerCase()]
  const rest = t.endsWith(w) ? title.slice(0, title.length - words.length) : t.startsWith(w) ? title.slice(words.length) : title
  const left = rest.replace(/^[\s,;:.()\u2013\u2014-]+|[\s,;:(\u2013\u2014-]+$/g, '')
  return /[\p{L}\p{N}]/u.test(left) ? left : title
}
/** What the clerk made of a line's day, and the title that goes with it: one whose day does not hold has its words back. */
function dayAndTitle(when: unknown, title: string, text: string, ledgers: Ledger[], o: FileOptions): { title: string; day: { due?: number; notBefore?: number }; log: string } {
  if (!o.days || !when) return { title, day: {}, log: '' }
  const read = dayRead(when, text, o.days)
  if (!read) {
    const words = plain(String((when as { words?: unknown }).words ?? ''))
    return { title: words && plain(text).includes(words) && !plain(title).includes(words) ? prefixClerk.file(text, ledgers).title || title : title, day: {}, log: '' }
  }
  const { words, ...day } = read
  return { title: withoutWords(title, words), day, log: `${day.due ? ` due ${eventStamp(day.due, o.days.tz)}` : ''}${day.notBefore ? ` from ${dayKey(day.notBefore, o.days.tz)}` : ''}` }
}
const SAYS_OFTEN = /\b(?:every|each|daily|weekly|biweekly|fortnightly|monthly|quarterly|yearly|annually)\b/i
/** A chore whose day the clerk gave as a task's is for the first of them, once: a rhythm the line does not say itself is only its guess, and the day is not. */
const choreOn = (c: NonNullable<Filing['chore']>, day: { due?: number; notBefore?: number }, line: string, o: FileOptions): NonNullable<Filing['chore']> =>
  c.due || (c.repeat && SAYS_OFTEN.test(line)) || !o.days || !(day.notBefore ?? day.due) ? c : { repeat: null, due: dayKey((day.notBefore ?? day.due)!, o.days.tz), adds: false }
/** How long tasks like this one took, told with the line it is for. */
const usualOf = (line: string, o: FileOptions) => {
  const u = o.usual?.get(line)
  const so = [o.sessions && 'sessionMin is near that', o.fill?.what.includes('estimate') && 'takesMin is that'].filter(Boolean).join(', ')
  return u && so ? ` (${u.n} done like it took about ${u.min} minutes each: ${so})` : ''
}

/** The model's event, as an event in the calendar's zone, or a day still wanting a time; null when it named no day. */
export function eventOf(v: unknown, tz: string): { event: { start: number; end: number } } | { ask: EventAsk } | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { date?: unknown; time?: unknown; minutes?: unknown }
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(o.date ?? '').trim())
  if (!d || Number(d[2]) < 1 || Number(d[2]) > 12 || Number(d[3]) < 1 || Number(d[3]) > 31) return null
  const n = Number(o.minutes)
  const minutes = o.minutes !== null && o.minutes !== undefined && Number.isFinite(n) && n > 0 ? Math.min(24 * 60, Math.max(5, Math.round(n / 5) * 5)) : 60
  const day = `${d[1]}-${d[2]}-${d[3]}`
  const t = /^(\d{1,2}):(\d{2})/.exec(String(o.time ?? '').trim())
  if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) return { ask: { day, minutes } }
  const start = zonedEpoch(tz, Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]) * 60 + Number(t[2]))
  return { event: { start, end: start + minutes * 60_000 } }
}

const sessionField = (o: FileOptions) => (o.sessions ? `, "sessionMin": number from ${o.sessions.min} to ${o.sessions.max}` : '')
const SESSION_RULE = 'sessionMin: how long one sitting on it should last in minutes, within the range: short for errands and admin, longer for deep work such as study, writing or building.'
/** The model's session length kept inside the calendar's range, on the five-minute grid; null when it gave none. */
const sessionOf = (v: unknown, o: FileOptions): number | null => {
  const n = Number(v)
  if (!o.sessions || v === null || v === undefined || !Number.isFinite(n) || n <= 0) return null
  return Math.min(o.sessions.max, Math.max(o.sessions.min, Math.round(n / 5) * 5))
}

const NEW_LEDGER_RULE =
  'Prefer an existing ledger. Only when no ledger fits and the line belongs to a lasting area of the user\'s life that would keep collecting entries (not a one-off that fits loosely somewhere), answer ledgerCode NEW with newLedger: {"name": one or two words, "criterion": one sentence of what belongs in it}, and fallbackCode: the closest existing ledger. For NEW, confidence is how sure you are that a new ledger is right.'

const REMOVED_KEEP = 50

const MAX_PROBES = 4
const USAGE_KEEP = 500
const HEARD_SAVE_MS = 5 * 60_000
/** How soon the server is asked again how the account stands, while nothing has been heard of it yet. */
const ACCOUNT_AGAIN_MS = 60_000
/** How long after Mayorly's own AI was asked the server is asked what is left of the share. */
const SHARE_AGAIN_MS = 15_000
const FILE_TIMEOUT_MS = 9_000
/** How long a capture waits on the clerk across every model and key it tries. */
const FILE_BUDGET_MS = 15_000
/** How many tray entries go into one question. */
export const TRAY_BATCH = 20
const MAX_FILE_TRIES = 4
/** A plan's program may have to start first. All of the plans together have this long before the keys are asked. */
const PLAN_MS = 10_000

/** Where the clerk's keys and usage live. The text is the clerk's own JSON; the store seals it. */
export interface ClerkStore {
  /** What was saved, or null; `reseal` asks for it to be written again in the store's current form. */
  load(): { text: string; reseal?: boolean } | null
  /** False when nothing can keep a secret here: the keys then live for this run only. */
  available(): boolean
  save(text: string): void
}

export class KeyCheckError extends Error {
  constructor(readonly code: 'unknown_provider' | 'auth' | 'quota' | 'no_models' | 'unreachable', message: string) {
    super(message)
    this.name = 'KeyCheckError'
  }
}

/** Where Mayorly's own AI is asked and the account's standing comes from: the server, and the session that names the account. */
export interface AccountLink {
  apiUrl: string
  token: () => string | null
}

export class AiClerk {
  /** The account is an admin's (server/src/admin.ts): null until asked, or when no one is signed in. */
  private admin: boolean | null = null
  private link: AccountLink | null = null
  private accountAgain: ReturnType<typeof setTimeout> | undefined
  private data: Saved = { keys: [], preferredProvider: null, usage: [], vault: null, removed: [], tuning: {} }
  private tuningNow: Promise<void> | null = null
  private tuningDone = 0
  /** The trial's pace: one line at a time, this far apart, so a free tier's per-minute limit is never met; a refused line waits and is tried once more. */
  pace = { gapMs: 4_500, retryMs: 30_000 }
  /** Set by the shell: the trial run finished; one line for the log, then one per trial. */
  onTuned: ((lines: string[]) => void) | null = null
  private sync: AiKeySync = { phase: 'off', at: null, message: null }
  /** Set by KeySync: a key was added or removed here. */
  onKeysChanged: (() => void) | null = null

  constructor(private readonly store: ClerkStore, private readonly onChange: (pub: AiPublic) => void) {
    this.load()
    this.trialEnds()
    // Keys that came from another computer and were still being checked when the app quit.
    void this.checkArrivals(this.data.keys.filter((k) => k.status === 'checking').map((k) => k.id))
  }

  /** The person's plans come before any key (MAYOR-131): they are paid for already. Told by the shell, which knows what is signed in on this computer. */
  private plans: () => ClerkPlan[] = () => []
  /** One of theirs is signed in somewhere, though it may be at its limit just now, or nobody has looked yet. On a phone: on a computer of theirs. */
  private signedIn: () => boolean = () => false
  /** The same for a question of the person's own, which Gemini's plan answers as well. It reads nothing for the clerk. */
  private answers: () => boolean = () => false
  setPlans(plans: () => ClerkPlan[], signedIn: () => boolean = () => plans().length > 0, answers = signedIn) {
    this.plans = plans
    this.signedIn = signedIn
    this.answers = answers
    this.plansChanged()
  }
  plansChanged() {
    this.onChange(this.public())
  }
  /** Each plan that answers now, in the shape of a key, so that whoever asks need not know which it is. */
  private planKeys(): KeyRecord[] {
    return this.plans().map((plan) => ({
      id: `plan:${plan.id}`, provider: plan.provider, keyHint: '', createdAt: 0, models: [plan.model], defaultModel: plan.model, preferredModel: null,
      status: 'ok' as const, lastError: null, lastCheckedAt: 0, key: '', plan, ask: (input, signal) => plan.ask(input, signal),
    }))
  }
  /** The person's keys that work. */
  private okKeys(): KeyRecord[] {
    return this.data.keys.filter((k) => k.status === 'ok')
  }
  /** Mayorly's own AI, the one that waits for Premium, while there is something left of the month. Asked last: what they pay for elsewhere comes first. */
  private house(): KeyRecord[] {
    if (!hasHouse(this.premium(), this.data.premium?.at ?? 0, Date.now()) || !this.link?.token()) return []
    return [{
      id: 'house', provider: 'gemini', keyHint: '', createdAt: 0, models: [HOUSE], defaultModel: HOUSE, preferredModel: null,
      status: 'ok', lastError: null, lastCheckedAt: 0, key: '', house: true, ask: async (input, signal) => (await this.viaServer(input, signal)).r,
    }]
  }
  /** Mayorly's own AI answers for this account now. */
  get ours(): boolean {
    return this.house().length > 0
  }
  /** Everything that answers for this person, in the order it is asked. */
  private own(): KeyRecord[] {
    return [...this.planKeys(), ...this.okKeys(), ...this.house()]
  }

  // ---- Premium (shared/premium.ts) ----

  /** What the server said of it last, as that stands now; null where nobody said anything yet, and then nothing waits for it. */
  premium(): Premium | null {
    const p = this.data.premium?.view
    return p ? asOf(p, Date.now()) : null
  }
  /** What has an AI in it waits here, for the screens to say so: nobody of theirs is there to do it, and Premium would. */
  get locked(): boolean {
    const p = this.data.premium
    return !!p && locked(p.view, p.at, Date.now(), this.data.keys.length > 0 || this.signedIn())
  }
  /** Why nobody can be asked just now, in a sentence; null where there is only nobody to ask yet. */
  waitsFor(part: PremiumId): string | null {
    if (this.enabled()) return null
    if (this.locked) return lockedWords(PREMIUM.find((x) => x.id === part)!, this.away)
    if (this.data.keys.length && !this.okKeys().length) return `Your AI key does not work just now: Settings, ${this.away ? 'AI clerk' : 'Clerk'}, says why.`
    if (!this.away && this.signedIn()) return 'Your AI is at its limit just now, or Mayorly is still looking for it. Try again in a few minutes.'
    const p = this.premium()
    return p?.on && spent(p) ? 'This month\'s share of Mayorly\'s own AI is used up. It begins again on the 1st.' : null
  }
  /** A phone or a browser: no maker's program runs here, so the ways to an AI are others. */
  away = false
  /** Asks the server how it stands for whoever is signed in. Quiet when it cannot reach it. */
  async refreshPremium(): Promise<Premium | null> {
    const { link } = this
    if (!link) return null
    const token = link.token()
    const had = this.premium()
    // Whoever signed out no longer has what their account has, whether or not the server can be asked.
    if (!token && (had?.via || had?.trial)) this.hearPremium({ ...had, on: false, via: null, until: null, ends: false, late: false, trial: null })
    try {
      const res = await fetch(`${link.apiUrl}/premium`, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(10_000) })
      const view = res.ok ? premiumOf(await res.json()) : null
      // Signed in or out meanwhile: that was said of somebody else.
      if (view && link.token() === token) this.hearPremium(view)
    } catch {
      // Out of reach: what was said last stands.
    }
    return this.premium()
  }
  private hearPremium(view: Premium) {
    const had = this.data.premium
    const same = !!had && JSON.stringify(had.view) === JSON.stringify(view)
    // Written down as it changes, and once a day, since what was said long ago no longer counts.
    if (same && Date.now() - had.at < DAY_REST_MS) return
    this.data.premium = { at: Date.now(), view }
    this.save()
    this.trialEnds()
    if (!same) this.onChange(this.public())
  }
  private ends: ReturnType<typeof setTimeout> | undefined
  /** A trial is over by the clock, with nobody pressing anything: the screens are told then. */
  private trialEnds() {
    clearTimeout(this.ends)
    const p = this.premium()
    if (!p?.on || p.via !== 'trial' || !p.until) return
    this.ends = setTimeout(() => {
      this.onChange(this.public())
      void this.refreshPremium()
    }, Math.min(Date.parse(p.until) - Date.now() + 1000, 2 ** 31 - 1))
  }
  private shareAgain: ReturnType<typeof setTimeout> | undefined
  /** What is left of the share is asked a little after some of it was used, once for all that was asked in that time. */
  private usedShare() {
    this.shareAgain ??= setTimeout(() => {
      this.shareAgain = undefined
      void this.refreshPremium()
    }, SHARE_AGAIN_MS)
  }
  /** Asked of the server for this account, by a press. Throws with why not, in words. */
  private async askPremium(which: 'checkout' | 'portal' | 'trial'): Promise<unknown> {
    const token = this.link?.token()
    if (!this.link || !token) throw new Error('Sign in first: Premium belongs to your account')
    let res: Response
    try {
      res = await fetch(`${this.link.apiUrl}/premium/${which}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) })
    } catch {
      throw new Error('Mayorly\'s server could not be reached. Try again in a moment.')
    }
    const b = (await res.json().catch(() => null)) as { error?: string } | null
    if (this.link?.token() !== token) throw new Error('You signed out meanwhile')
    // Bought or begun on another device a moment ago: then it is on here, too.
    if (res.status === 409) await this.refreshPremium()
    if (!res.ok || !b) throw new Error(b?.error ?? 'Mayorly\'s server did not say how that went. Try again in a moment.')
    return b
  }
  /** The page to pay on, or to look after it on: Stripe's own, made for this account. Throws with why there is none. */
  async premiumPage(which: 'checkout' | 'portal'): Promise<string> {
    const url = ((await this.askPremium(which)) as { url?: string }).url ?? ''
    if (!/^https:\/\//.test(url)) throw new Error('The page could not be opened. Try again in a moment.')
    return url
  }
  /** Begins to try it: no page and no card, and it is on with the answer. Throws with why not. */
  async tryPremium(): Promise<void> {
    const view = premiumOf(await this.askPremium('trial'))
    if (view) this.hearPremium(view)
    else await this.refreshPremium()
  }
  /** Somebody went to pay, or to end it: asked every few seconds until something changed, a quarter of an hour at most. */
  async watchPremium(forMs = 15 * 60_000, everyMs = 4_000): Promise<Premium | null> {
    const was = paidAs(this.premium())
    const mine = (this.watching = Symbol('premium'))
    for (const until = Date.now() + forMs; Date.now() < until && this.watching === mine; ) {
      await sleep(everyMs)
      if (paidAs(await this.refreshPremium()) !== was) break
    }
    return this.premium()
  }
  private watching: symbol | null = null

  enabled(): boolean {
    return this.own().length > 0
  }

  /** The shell says where the account lives; how it stands is asked now and on every sign-in. */
  setAccount(link: AccountLink | null) {
    this.link = link
    void this.refreshAccount()
  }

  /** Asks the server how this account stands. Quiet when it cannot reach it. */
  async refreshAccount(): Promise<void> {
    clearTimeout(this.accountAgain)
    void this.refreshPremium()
    const token = this.link?.token()
    if (!this.link || !token) {
      this.admin = null
      this.onChange(this.public())
      return
    }
    try {
      const res = await fetch(`${this.link.apiUrl}/ai/allowance`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
      if (res.status >= 500) throw new Error(`The server answered ${res.status}`)
      if (!res.ok) return
      this.admin = ((await res.json()) as { admin?: boolean }).admin === true
      this.onChange(this.public())
    } catch {
      // Out of reach: what was said last stands. With nothing yet, as on a computer that started before its network did, it is
      // asked again, or what an admin sees would stay away until the next start.
      if (this.admin === null) this.accountAgain = setTimeout(() => void this.refreshAccount(), ACCOUNT_AGAIN_MS)
    }
  }

  /** One prompt to Mayorly's own AI, by way of the server, out of the month's share. */
  private async viaServer(input: { system: string; prompt: string; maxTokens: number }, signal: AbortSignal): Promise<{ r: GenerateResult; model: string }> {
    const token = this.link?.token()
    if (!this.link || !token) throw new ProviderError('auth', 401, 'Sign in to use Mayorly\'s own AI')
    let res: Response
    try {
      res = await fetch(`${this.link.apiUrl}/ai/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ system: input.system, prompt: input.prompt, maxTokens: input.maxTokens }),
        signal,
      })
    } catch (err) {
      throw new ProviderError('other', 0, `Could not reach Mayorly: ${(err as Error).message}`)
    }
    const b = (await res.json().catch(() => null)) as { text?: string; inputTokens?: number; outputTokens?: number; model?: string; error?: string } | null
    if (res.status === 402) {
      // It ended, or the month's share is used up: heard of here first.
      void this.refreshPremium()
      throw new ProviderError('quota', 402, b?.error ?? 'Mayorly\'s own AI is part of Premium')
    }
    if (!res.ok || typeof b?.text !== 'string') throw new ProviderError(res.status === 401 ? 'auth' : res.status === 429 ? 'rate' : 'other', res.status, b?.error ?? 'Mayorly\'s AI did not answer')
    this.usedShare()
    return { r: { text: b.text, inputTokens: b.inputTokens ?? 0, outputTokens: b.outputTokens ?? 0 }, model: b.model ?? 'mayorly' }
  }

  /** A question of their own to Mayorly's own AI, told as it is written: a line of JSON for each bit of the answer (server/src/ai.ts). */
  private async houseAnswers(q: Asking, how: 'quick' | 'better', tell: (b: AnswerBit) => void, signal: AbortSignal): Promise<Answered> {
    const token = this.link?.token()
    if (!this.link || !token) throw new ProviderError('auth', 401, 'Sign in to use Mayorly\'s own AI')
    const idle = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => idle.abort(), HOUSE_IDLE_MS)
    }
    wait()
    try {
      const res = await fetch(`${this.link.apiUrl}/ai/ask`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ ...q, how }), signal: AbortSignal.any([signal, idle.signal]),
      })
      if (!res.ok || !res.body) {
        const why = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Mayorly\'s AI did not answer'
        if (res.status === 402) void this.refreshPremium()
        throw new ProviderError(res.status === 402 ? 'quota' : res.status === 429 ? 'rate' : 'other', res.status, why)
      }
      const reader = res.body.getReader()
      const text = new TextDecoder()
      let had = ''
      let end: Answered = { inputTokens: 0, outputTokens: 0, searches: 0, end: 'lost' }
      for (;;) {
        const { done, value } = await reader.read()
        wait()
        had += done ? text.decode() : text.decode(value, { stream: true })
        const lines = had.split('\n')
        had = done ? '' : lines.pop()!
        for (const line of lines) {
          if (!line.trim()) continue
          const b = JSON.parse(line) as AnswerBit | { kind: 'by' } | { kind: 'failed'; error: string } | ({ kind: 'end' } & Answered)
          if (b.kind === 'end') end = { inputTokens: b.inputTokens, outputTokens: b.outputTokens, searches: b.searches, end: b.end }
          else if (b.kind === 'failed') throw new ProviderError('other', 502, b.error)
          else if (b.kind !== 'by') tell(b)
        }
        if (done) return end
      }
    } catch (err) {
      if (idle.signal.aborted && !signal.aborted) throw new ProviderError('other', 0, 'Mayorly\'s AI took too long')
      throw err
    } finally {
      clearTimeout(timer)
      this.usedShare()
    }
  }

  public(): AiPublic {
    const since = Date.now() - 30 * 86_400_000
    const recent = this.data.usage.filter((u) => u.at >= since)
    return {
      keys: this.data.keys.map(({ key: _k, ...pub }) => ({ ...pub, retryAt: pub.status === 'failing' ? retryAt(pub) : null })),
      preferredProvider: this.data.preferredProvider,
      providers: PROVIDER_LABEL,
      sync: this.sync,
      admin: this.admin === true,
      reads: this.reads(),
      premium: this.premium(),
      locked: this.locked,
      askLocked: this.locked && !this.answers(),
      tuning: this.tuned(),
      tuningNow: this.tuningNow !== null,
      tuningDone: this.tuningNow !== null ? this.tuningDone : undefined,
      usage: {
        days: 30,
        calls: recent.filter((u) => u.feature === 'file').length,
        heard: recent.reduce((n, u) => n + (u.feature === 'voice' ? (u.n ?? 1) : 0), 0),
        asked: recent.filter((u) => u.feature === 'ask').length,
        costMicroUsd: recent.reduce((n, u) => n + u.costMicroUsd, 0),
      },
    }
  }

  async addKey(raw: string): Promise<AiPublic> {
    const key = raw.trim()
    const d = detectProvider(key)
    if (!d.provider) throw new KeyCheckError('unknown_provider', d.reason)
    const provider = d.provider
    const { models, defaultModel } = await this.checkKey(provider, key)
    const now = Date.now()
    // The same key again is the same key, checked again. Another key, even for a provider that
    // already has one, is kept beside it: the clerk moves on to it when the first one fails.
    const existing = this.data.keys.find((k) => k.provider === provider && k.key === key)
    const record: KeyRecord = {
      id: existing?.id ?? globalThis.crypto.randomUUID(),
      provider,
      key,
      keyHint: keyHint(key),
      models,
      defaultModel,
      preferredModel: existing?.preferredModel && models.includes(existing.preferredModel) ? existing.preferredModel : null,
      status: 'ok',
      lastError: null,
      lastCheckedAt: now,
      createdAt: existing?.createdAt ?? now,
    }
    this.data.keys = existing ? this.data.keys.map((k) => (k === existing ? record : k)) : [...this.data.keys, record]
    this.data.removed = this.data.removed.filter((r) => !(r.provider === provider && r.key === key))
    this.save()
    this.onKeysChanged?.()
    return this.public()
  }

  async recheckKey(id: string): Promise<AiPublic> {
    const k = this.data.keys.find((x) => x.id === id)
    if (!k) return this.public()
    try {
      const { models, defaultModel } = await this.checkKey(k.provider, k.key)
      Object.assign(k, { models, defaultModel, preferredModel: k.preferredModel && models.includes(k.preferredModel) ? k.preferredModel : null, status: 'ok', lastError: null, lastCheckedAt: Date.now() })
    } catch (err) {
      Object.assign(k, { status: 'failing', lastError: err instanceof Error ? err.message : 'Check failed', lastCheckedAt: Date.now() })
    }
    this.save()
    return this.public()
  }

  removeKey(id: string): AiPublic {
    const gone = this.data.keys.find((k) => k.id === id)
    if (!gone) return this.public()
    this.data.keys = this.data.keys.filter((k) => k !== gone)
    // Remembered until the server has it, so the key does not come back from another computer.
    this.data.removed = [...this.data.removed, { provider: gone.provider, key: gone.key, at: Date.now() }].slice(-REMOVED_KEEP)
    this.save()
    this.onKeysChanged?.()
    return this.public()
  }

  // ---- key sync (keysync.ts) ----

  localKeys(): LocalKey[] {
    return this.data.keys.map((k) => ({ provider: k.provider, key: k.key, addedAt: k.createdAt }))
  }

  pendingRemovals(): LocalRemoval[] {
    return [...this.data.removed]
  }

  vaultSecret(): VaultSecret | null {
    return this.data.vault
  }

  setVaultSecret(v: VaultSecret | null) {
    this.data.vault = v
    this.save()
  }

  keySync(): AiKeySync {
    return this.sync
  }

  setKeySync(s: AiKeySync) {
    this.sync = s
    this.onChange(this.public())
  }

  /**
   * The server's merged list, applied here: keys from other computers arrive and are checked
   * on this one (their models and status are this computer's own), keys removed elsewhere go,
   * and the removals the server now has are forgotten.
   */
  applySync(add: LocalKey[], drop: LocalKey[], told: LocalRemoval[]) {
    if (add.length === 0 && drop.length === 0 && told.length === 0) return
    const same = (a: { provider: AiProvider; key: string }, b: { provider: AiProvider; key: string }) => a.provider === b.provider && a.key === b.key
    this.data.keys = this.data.keys.filter((k) => !drop.some((d) => same(d, k)))
    const arrived: KeyRecord[] = add
      .filter((a) => !this.data.keys.some((k) => same(a, k)))
      .map((a) => ({
        id: globalThis.crypto.randomUUID(),
        provider: a.provider,
        key: a.key,
        keyHint: keyHint(a.key),
        models: [],
        defaultModel: '',
        preferredModel: null,
        status: 'checking' as const,
        lastError: null,
        lastCheckedAt: 0,
        createdAt: a.addedAt,
      }))
    this.data.keys = [...this.data.keys, ...arrived]
    this.data.removed = this.data.removed.filter((r) => !told.some((t) => same(t, r) && t.at === r.at))
    this.save()
    void this.checkArrivals(arrived.map((k) => k.id))
  }

  /** One at a time, so a handful of arriving keys is a handful of tiny calls, not a burst. */
  private async checkArrivals(ids: string[]) {
    for (const id of ids) await this.recheckKey(id)
  }

  setPreferredModel(id: string, model: string | null): AiPublic {
    const k = this.data.keys.find((x) => x.id === id)
    if (k && (model === null || k.models.includes(model))) {
      k.preferredModel = model
      this.save()
    }
    return this.public()
  }

  setPreferredProvider(provider: AiProvider | null): AiPublic {
    this.data.preferredProvider = provider && AI_PROVIDERS.includes(provider) ? provider : null
    this.save()
    return this.public()
  }

  /** Which AI the next line goes to, and by what: the capture box says so. */
  private reads(): AiPublic['reads'] {
    const k = this.pick()
    if (k?.house) return { model: '', by: HOUSE, kind: 'house' }
    if (k) return { model: k.preferredModel ?? k.defaultModel, by: k.plan ? k.plan.name : `your ${PROVIDER_LABEL[k.provider]} key`, kind: k.plan ? 'plan' : 'key' }
    return null
  }

  /**
   * One prompt, given up on after `timeoutMs`; a plan's program has a little longer, and is told to stop. What it took
   * is written down: a plan's costs nothing beyond the plan.
   */
  private async put(k: KeyRecord, model: string, input: { system: string; prompt: string; maxTokens: number }, timeoutMs: number, why = 'The clerk took too long'): Promise<GenerateResult> {
    const stop = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const r = await Promise.race([
        k.ask ? k.ask(input, stop.signal) : generate(k.provider, k.key, model, input),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ProviderError('other', 0, why)), k.plan ? Math.max(timeoutMs, PLAN_MS) : timeoutMs) }),
      ])
      this.record({ at: Date.now(), provider: k.provider, model, feature: 'file', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: k.plan || k.house ? 0 : costMicroUsd(k.provider, model, r.inputTokens, r.outputTokens) })
      return r
    } finally {
      clearTimeout(timer)
      stop.abort()
    }
  }

  /**
   * Files one captured line. Null when there is nobody to ask or the answer makes no sense;
   * throws when no model could be reached. The caller then files by prefix as before.
   */
  async fileEntry(text: string, ledgers: Ledger[], rules: string[] = [], opts: FileOptions = {}): Promise<ClerkFiling | null> {
    if (!this.enabled()) return null
    const codes = ledgers.map((l) => l.code).join(', ')
    const sess = sessionField(opts) + calendarField(opts) + choreField(opts) + dayField(opts) + fillFields(opts, ledgers)
    const cal = `${opts.calendar ? ', CALENDAR' : ''}${opts.chores ? ', CHORE' : ''}`
    const system = [
      'You are the clerk of Mayorly, a personal ledger system. The user typed one line into the capture tray.',
      `Decide which ledger it belongs to from the list, by each ledger\'s criterion. ${opts.newLedgers ? NEW_LEDGER_RULE : 'Never invent a ledger.'}`,
      'Always pick the best-fitting ledger, even when the fit is poor; say how sure you are with the confidence field instead of leaving it out.',
      'Entertainment is not a ledger: games, shows, streams, films, scrolling, anything with no productive value gets ledgerCode LEISURE. Exercise, study and work are not entertainment.',
      'The house rules are the user\'s own corrections and come before the criteria.',
      opts.newLedgers
        ? `Reply with JSON only, no prose: {"ledgerCode": one of ${codes}, LEISURE${cal} or NEW, "confidence": number from 0 to 1, "title": string, "estimateMin": number or null${sess}, "newLedger": {"name": string, "criterion": string} or null, "fallbackCode": one of ${codes} or null}. ledgerCode is never null.`
        : `Reply with JSON only, no prose: {"ledgerCode": one of ${codes}, LEISURE${cal}, "confidence": number from 0 to 1, "title": string, "estimateMin": number or null${sess}}. ledgerCode is never null.`,
      opts.calendar ? CALENDAR_RULE : '',
      opts.chores ? CHORE_RULE : '',
      CONFIDENCE_RULE,
      `title: the entry as a short line in the user\'s own words and in the language of the line, never translated, without the ledger name, tags such as #dance, or the time estimate${opts.calendar ? ', and for CALENDAR without the day, the time or the words about the calendar' : ''}${opts.chores ? ', and for CHORE without how often it is done or that it is a chore' : ''}${opts.days ? ', and without the words of when' : ''}.`,
      'estimateMin: the minutes if the line states a duration (~20, 20 min, 1h), otherwise null.',
      opts.sessions ? SESSION_RULE : '',
      opts.days ? DAY_RULE : '',
      ...fillRules(opts, ledgers),
    ].join(' ')
    const prompt = `${ledgerList(ledgers, opts)}${tagList(opts, ledgers)}${houseRules(rules)}${precedentList(opts)}${choreList(opts)}${calendarNow(opts)}\nLine: ${text}${usualOf(text, opts)}`
    const { r, model } = await this.ask({ system, prompt, maxTokens: (opts.newLedgers ? 260 : 160) + (opts.sessions ? 20 : 0) + (opts.calendar ? 40 : 0) + (opts.chores ? 30 : 0) + (opts.days ? 50 : 0) + 3 * fillTokens(opts, ledgers) }, FILE_TIMEOUT_MS, FILE_BUDGET_MS, (t) => parseFiling(t) !== null)
    {
      const parsed = parseFiling(r.text)
      if (!parsed) return null
      const sessionMin = sessionOf(parsed.sessionMin, opts)
      const { title, day, log: dayLog } = dayAndTitle(parsed.when, parsed.title.trim() || text.trim(), text, ledgers, opts)
      const quoted = `'${brief(title)}'`
      if (parsed.ledgerCode?.toUpperCase() === 'LEISURE') {
        return { title, ledgerId: null, estimateMin: parsed.estimateMin, log: `couch ${quoted}: entertainment (clerk, ${model})`, model, confidence: confidenceOf(parsed.confidence), leisure: true }
      }
      if (parsed.ledgerCode?.toUpperCase() === 'CHORE' && opts.chores) {
        const chore = choreOn(choreOf(parsed.chore, opts.chores.today), day, text, opts)
        return { title, ledgerId: null, estimateMin: null, log: `chore ${quoted}: ${oftenText(chore)} (clerk, ${model})`, model, confidence: confidenceOf(parsed.confidence), chore }
      }
      // On the calendar, at its time: an event, never an entry. With no day the clerk could read, it is filed as a task.
      const when = parsed.ledgerCode?.toUpperCase() === 'CALENDAR' && opts.calendar ? eventOf(parsed.event, opts.calendar.tz) : null
      if (when) {
        const base = { title, ledgerId: null, estimateMin: null, model, confidence: confidenceOf(parsed.confidence) }
        return 'event' in when
          ? { ...base, log: `calendar ${quoted} at ${eventStamp(when.event.start, opts.calendar!.tz)} for ${Math.round((when.event.end - when.event.start) / 60_000)}m (clerk, ${model})`, event: when.event }
          : { ...base, log: `calendar ${quoted} on ${when.ask.day}, no time said (clerk, ${model})`, eventAsk: when.ask }
      }
      const proposal = opts.newLedgers && parsed.ledgerCode?.toUpperCase() === 'NEW' ? proposedLedger(parsed.newLedger, parsed.confidence) : null
      if (proposal) {
        const fallback = (parsed.fallbackCode ? ledgers.find((l) => l.code.toLowerCase() === parsed.fallbackCode!.toLowerCase()) : null) ?? bestGuess(text, ledgers)
        const est = parsed.estimateMin ? ` est ${parsed.estimateMin}m` : ''
        return {
          title,
          ledgerId: fallback?.id ?? null,
          estimateMin: parsed.estimateMin,
          log: `${fallback ? `filed ${quoted} -> ${fallback.code}` : `tray ${quoted}`} (clerk, ${model}, unsure; proposes ledger ${proposal.name})${est}${dayLog}`,
          model,
          confidence: 'unsure',
          newLedger: proposal,
          sessionMin,
          ...day,
          fill: fillOf(parsed.raw, null, ledgers, opts).fill,
        }
      }
      const named = parsed.ledgerCode ? ledgers.find((l) => l.code.toLowerCase() === parsed.ledgerCode!.toLowerCase()) ?? null : null
      const ledger = named ?? bestGuess(text, ledgers)
      const est = parsed.estimateMin ? ` est ${parsed.estimateMin}m` : ''
      const confidence = named ? confidenceOf(parsed.confidence) : 'unsure'
      const { fill, log: fillLog } = fillOf(parsed.raw, ledger, ledgers, opts)
      return {
        title,
        ledgerId: ledger?.id ?? null,
        estimateMin: parsed.estimateMin,
        log: ledger ? `filed ${quoted} -> ${ledger.code} (clerk, ${model}${confidence === 'unsure' ? ', unsure' : ''})${est}${sessionMin ? ` sessions ${sessionMin}m` : ''}${dayLog}${fillLog}` : `tray ${quoted}: clerk found no ledger (${model})${est}${dayLog}${fillLog}`,
        model,
        confidence,
        sessionMin,
        ...day,
        ...(fill ? { fill } : {}),
      }
    }
  }

  /** What is left out of tasks somebody put into their ledgers themselves (settings.clerk.fill): one question for up to `TRAY_BATCH` of them. */
  async fillMany(tasks: { id: string; title: string; ledgerId: string }[], ledgers: Ledger[], rules: string[], opts: FileOptions): Promise<Map<string, { fill: Fill; log: string }>> {
    const out = new Map<string, { fill: Fill; log: string }>()
    const theirs = ledgers.filter((l) => tasks.some((t) => t.ledgerId === l.id))
    if (!this.pick() || !tasks.length || !fillFields(opts, theirs)) return out
    const system = [
      'You are the clerk of Mayorly, a personal ledger system. Here are tasks the user has just written down, each with a number and the code of the ledger it is in. Say what each one leaves out.',
      "The house rules are the user's own corrections and come first.",
      `Reply with JSON only, no prose and no wrapper object: an array of {"n": number${fillFields(opts, theirs)}}, one per task.`,
      ...fillRules(opts, theirs),
    ].join(' ')
    const prompt = `${ledgerList(theirs, opts)}${tagList(opts, theirs)}${houseRules(rules)}\nTasks:\n${tasks.map((t, i) => `- ${i + 1}: ${theirs.find((l) => l.id === t.ledgerId)?.code ?? ''}: ${t.title}${usualOf(t.title, opts)}`).join('\n')}`
    const { r, model } = await this.ask({ system, prompt, maxTokens: 120 + (20 + 2 * fillTokens(opts, theirs)) * tasks.length }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2, (t) => parseRows(t) !== null)
    for (const row of parseRows(r.text) ?? []) {
      const task = tasks[Number(row.n) - 1]
      const { fill, log } = task ? fillOf(row, theirs.find((l) => l.id === task.ledgerId) ?? null, theirs, opts) : { fill: undefined, log: '' }
      if (task && fill) out.set(task.id, { fill, log: `filled in '${brief(task.title)}' (clerk, ${model})${log}` })
    }
    return out
  }

  /**
   * Files several existing tray entries in one call. Titles are kept as they are;
   * only the ledger and a missing estimate come back. Entries the model leaves out
   * or answers nonsense for stay where they are. A tray is handed over `TRAY_BATCH`
   * at a time (`readTray` in `shared/capture.ts`): three hundred in one answer were cut
   * in the middle or came too late, and none of them was filed.
   */
  async fileMany(entries: { id: string; title: string }[], ledgers: Ledger[], rules: string[] = [], opts: FileOptions = {}): Promise<Map<string, TrayFiling>> {
    const out = new Map<string, TrayFiling>()
    if (!this.pick() || entries.length === 0) return out
    const codes = ledgers.map((l) => l.code).join(', ')
    const sess = sessionField(opts) + calendarField(opts) + choreField(opts) + calendarTitle(opts) + dayField(opts) + fillFields(opts, ledgers)
    const cal = `${opts.calendar ? ', CALENDAR' : ''}${opts.chores ? ', CHORE' : ''}`
    const system = [
      'You are the clerk of Mayorly, a personal ledger system. Here are entries waiting in the tray, each with a number.',
      `For each, decide which ledger it belongs to by each ledger\'s criterion. ${opts.newLedgers ? `${NEW_LEDGER_RULE} Entries that need the same new ledger give it the same name.` : 'Never invent a ledger.'}`,
      'Always pick the best-fitting ledger, even when the fit is poor; say how sure you are with the confidence field instead of leaving it out.',
      'Entertainment is not a ledger: games, shows, streams, films, scrolling, anything with no productive value gets ledgerCode LEISURE. Exercise, study and work are not entertainment.',
      'The house rules are the user\'s own corrections and come before the criteria.',
      opts.newLedgers
        ? `Reply with JSON only, no prose and no wrapper object: an array of {"n": number, "ledgerCode": one of ${codes}, LEISURE${cal} or NEW, "confidence": number from 0 to 1, "estimateMin": number or null${sess}, "newLedger": {"name": string, "criterion": string} or null, "fallbackCode": one of ${codes} or null}, one per entry. ledgerCode is never null.`
        : `Reply with JSON only, no prose and no wrapper object: an array of {"n": number, "ledgerCode": one of ${codes}, LEISURE${cal}, "confidence": number from 0 to 1, "estimateMin": number or null${sess}}, one per entry. ledgerCode is never null.`,
      opts.calendar ? CALENDAR_RULE : '',
      opts.chores ? CHORE_RULE : '',
      CONFIDENCE_RULE,
      'estimateMin: the minutes if the entry states a duration, otherwise null.',
      opts.sessions ? SESSION_RULE : '',
      opts.days ? DAY_RULE : '',
      ...fillRules(opts, ledgers),
    ].join(' ')
    const prompt = `${ledgerList(ledgers, opts)}${tagList(opts, ledgers)}${houseRules(rules)}${precedentList(opts)}${choreList(opts)}${calendarNow(opts)}\nEntries:\n${entries.map((e, i) => `- ${i + 1}: ${e.title}${usualOf(e.title, opts)}`).join('\n')}`
    // An answer with no rows in it (an empty one, prose) hands over to the next model, as a single line's does.
    const { r, model } = await this.ask({ system, prompt, maxTokens: 200 + ((opts.newLedgers ? 80 : 40) + (opts.sessions ? 12 : 0) + (opts.calendar ? 30 : 0) + (opts.chores ? 25 : 0) + (opts.days ? 30 : 0) + 2 * fillTokens(opts, ledgers)) * entries.length }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2, (t) => parseRows(t) !== null)
    {
      if (process.env.MAYORLY_DEBUG) console.error('[clerk] sweep answer:', r.text.slice(0, 600))
      const rows = parseRows(r.text)
      if (!rows) {
        console.error('[clerk] the sweep answer had no usable JSON:', r.text.slice(0, 200))
        return out
      }
      for (const row of rows) {
        const n = typeof row.n === 'number' ? row.n : typeof row.n === 'string' ? Number(row.n) : NaN
        const entry = entries[n - 1]
        if (!entry) continue
        const code = typeof row.ledgerCode === 'string' ? row.ledgerCode : null
        if (code?.toUpperCase() === 'LEISURE') {
          out.set(entry.id, { ledgerId: null, estimateMin: null, log: `couch '${brief(entry.title)}': entertainment (clerk, ${model}, from the tray)`, model, confidence: 'sure', leisure: true })
          continue
        }
        if (code?.toUpperCase() === 'CHORE' && opts.chores) {
          const chore = choreOn(choreOf(row.chore, opts.chores.today), dayAndTitle(row.when, entry.title, entry.title, ledgers, opts).day, entry.title, opts)
          out.set(entry.id, { ledgerId: null, estimateMin: null, log: `chore '${brief(entry.title)}': ${oftenText(chore)} (clerk, ${model}, from the tray)`, model, confidence: 'sure', chore, title: typeof row.title === 'string' && row.title.trim() ? row.title.trim().slice(0, 160) : undefined })
          continue
        }
        const when = code?.toUpperCase() === 'CALENDAR' && opts.calendar ? eventOf(row.event, opts.calendar.tz) : null
        if (when) {
          const quoted = `'${brief(entry.title)}'`
          out.set(entry.id, 'event' in when
            ? { ledgerId: null, estimateMin: null, log: `calendar ${quoted} at ${eventStamp(when.event.start, opts.calendar!.tz)} for ${Math.round((when.event.end - when.event.start) / 60_000)}m (clerk, ${model}, from the tray)`, model, confidence: confidenceOf(row.confidence), event: when.event, title: typeof row.title === 'string' && row.title.trim() ? row.title.trim().slice(0, 160) : undefined }
            : { ledgerId: null, estimateMin: null, log: `calendar ${quoted} on ${when.ask.day}, no time said (clerk, ${model}, from the tray)`, model, confidence: confidenceOf(row.confidence), eventAsk: when.ask })
          continue
        }
        const proposal = opts.newLedgers && code?.toUpperCase() === 'NEW' ? proposedLedger(row.newLedger, row.confidence) : null
        const { day, log: dayLog } = dayAndTitle(row.when, entry.title, entry.title, ledgers, opts)
        if (proposal) {
          const fb = typeof row.fallbackCode === 'string' ? row.fallbackCode.toLowerCase() : ''
          const fallback = ledgers.find((l) => l.code.toLowerCase() === fb) ?? bestGuess(entry.title, ledgers)
          const quoted = `'${brief(entry.title)}'`
          out.set(entry.id, { ledgerId: fallback?.id ?? null, estimateMin: null, log: `${fallback ? `filed ${quoted} -> ${fallback.code}` : `tray ${quoted}`} (clerk, ${model}, from the tray, unsure; proposes ledger ${proposal.name})${dayLog}`, model, confidence: 'unsure', newLedger: proposal, sessionMin: sessionOf(row.sessionMin, opts), ...day, fill: fillOf(row, null, ledgers, opts).fill })
          continue
        }
        const named = code ? ledgers.find((l) => l.code.toLowerCase() === code.toLowerCase()) ?? null : null
        const ledger = named ?? bestGuess(entry.title, ledgers)
        if (!ledger) continue
        const est = typeof row.estimateMin === 'number' && row.estimateMin > 0 ? Math.round(row.estimateMin) : null
        const confidence = named ? confidenceOf(row.confidence) : 'unsure'
        const quoted = `'${brief(entry.title)}'`
        const { fill, log: fillLog } = fillOf(row, ledger, ledgers, opts)
        out.set(entry.id, { ledgerId: ledger.id, estimateMin: est, log: `filed ${quoted} -> ${ledger.code} (clerk, ${model}, from the tray${confidence === 'unsure' ? ', unsure' : ''})${est ? ` est ${est}m` : ''}${dayLog}${fillLog}`, model, confidence, sessionMin: sessionOf(row.sessionMin, opts), ...day, ...(fill ? { fill } : {}) })
      }
      return out
    }
  }

  /**
   * One short, natural question about an entry the user just corrected or confirmed,
   * so the answer can sharpen the house rule. Null when there is nobody to ask, or no answer in time.
   */
  async askAbout(title: string, to: string, from: string | null, reason: 'moved' | 'confirmed'): Promise<string | null> {
    const k = this.pick()
    if (!k) return null
    const model = k.preferredModel ?? k.defaultModel
    const system = 'You are the clerk of Mayorly, a personal ledger system, and you file the user\'s entries. You were just corrected or confirmed. Ask the user one short, natural question, at most twelve words, about what the entry means or why it belongs there, so you file better next time. Plain words, no preamble, no quotation marks, just the question.'
    const prompt = reason === 'moved'
      ? `You filed "${title}" under ${from ?? 'the tray'}; the user moved it to ${to}.`
      : `You filed "${title}" under ${to} but were not sure; the user said it is right.`
    try {
      const r = await this.put(k, model, { system, prompt, maxTokens: 60 }, 6_000)
      const q = r.text.trim().split('\n')[0].replace(/^["'\s]+|["'\s]+$/g, '')
      return q && q.length <= 140 ? q : null
    } catch {
      return null
    }
  }

  /** An instruction typed into Alt+N, read into the clerk's own JSON (`shared/instruct.ts`), by whoever can be asked. Null with nobody there. */
  async instruct(system: string, prompt: string): Promise<{ text: string; model: string } | null> {
    if (!this.enabled()) return null
    const { r, model } = await this.ask({ system, prompt, maxTokens: 700 }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2)
    return { text: r.text, model }
  }

  async arrange(request: string, context: string, rules: string[]): Promise<{ text: string; model: string } | null> {
    const k = this.pick()
    if (!k) return null
    const model = k.preferredModel ?? k.defaultModel
    const system = `${ARRANGE_SYSTEM}${houseRules(rules)}`
    const prompt = `${context}\n\nRequest: ${request.trim().slice(0, 500)}`
    try {
      const r = await this.put(k, model, { system, prompt, maxTokens: 600 }, 15_000)
      return r.text.trim() ? { text: r.text, model } : null
    } catch (err) {
      console.error('[clerk] could not arrange:', err instanceof Error ? err.message : err)
      return null
    }
  }

  /**
   * A glyph for a ledger: the clerk picks one name from the catalogue, the way a person would
   * choose an icon, never drawing one. Names other ledgers wear are off the table. Null when
   * there is nobody to ask, the call is slow, or the answer is not in the list.
   */
  /**
   * Ledgers the clerk started that cover the same ground as another and would be better folded
   * into it. Only codes in `movable` may be folded away. Throws when no model could be reached.
   */
  async consolidate(ledgers: Ledger[], movable: Set<string>, samples: Map<string, string[]>): Promise<{ from: string; into: string; confidence: number; reason: string }[]> {
    if (!this.pick() || movable.size === 0 || ledgers.length < 2) return []
    const system = [
      'You keep the shelf of Mayorly, a personal ledger system, tidy. Some ledgers were started by the clerk and are marked clerk-made.',
      'Find clerk-made ledgers that cover the same ground as another ledger, or that belong inside one, so their entries would be better kept there. Ledgers that are only related stay apart.',
      'Reply with JSON only: an array of {"from": the clerk-made ledger\'s code, "into": the code to fold it into, "confidence": number from 0 to 1, "reason": a few words}. An empty array when nothing should be folded.',
      'confidence: how sure you are the fold is right. A fold you would argue for is 0.7 or more.',
    ].join(' ')
    const lines = ledgers.map((l) => {
      const seen = (samples.get(l.id) ?? []).slice(0, 5).map((t) => `"${t}"`).join(', ')
      return `- ${l.code}${movable.has(l.id) ? ' (clerk-made)' : ''}: ${l.name}. ${l.criterion || '(no criterion)'}${seen ? ` Holds: ${seen}.` : ''}`
    })
    const { r } = await this.ask({ system, prompt: `Ledgers:\n${lines.join('\n')}`, maxTokens: 300 }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2)
    const rows = parseRows(r.text) as { from?: unknown; into?: unknown; confidence?: unknown; reason?: unknown }[] | null
    if (!rows) return []
    const byCode = (c: unknown) => (typeof c === 'string' ? ledgers.find((l) => l.code.toLowerCase() === c.toLowerCase()) : undefined)
    const out: { from: string; into: string; confidence: number; reason: string }[] = []
    for (const row of rows) {
      const from = byCode(row.from)
      const into = byCode(row.into)
      const confidence = confidenceValue(row.confidence)
      if (!from || !into || from.id === into.id || !movable.has(from.id) || confidence === null) continue
      out.push({ from: from.id, into: into.id, confidence, reason: typeof row.reason === 'string' ? row.reason.slice(0, 80) : '' })
    }
    return out
  }

  /** The level tuned by trial for the model this machine would file with, or null before it has been tried. */
  tuned(): { model: string; threshold: number; correct: number; total: number; at: number } | null {
    const k = this.pick()
    const t = k ? this.data.tuning[tuneKey(k)] : undefined
    return t && (t.v ?? 1) >= TUNING_VERSION ? t : null
  }

  /**
   * Tries again every failing key whose rest is over (`retryAt`). `now` cuts a rate limit's ten
   * minutes short (a fresh launch, or the trial waiting out a limit), never a day's rest. A key still
   * refused rests again from now. Resolves to how many keys came back.
   */
  async heal(now = false): Promise<number> {
    const t = Date.now()
    const due = this.data.keys.filter((k) => k.status === 'failing' && (t >= retryAt(k) || (now && BRIEF.test(k.lastError ?? ''))))
    if (due.length === 0) return 0
    const day = new Set(due.filter((k) => !BRIEF.test(k.lastError ?? '')))
    for (const k of due) await this.recheckKey(k.id)
    let back = 0
    for (const k of due) {
      const name = `${PROVIDER_LABEL[k.provider]} key …${k.keyHint}`
      if (k.status === 'ok') {
        back++
        console.warn(`[clerk] ${name} rested and is working again`)
      } else if (day.has(k)) {
        console.warn(`[clerk] ${name} rested a day and is still refused, trying again ${new Date(retryAt(k)).toISOString()}: ${k.lastError}`)
      }
    }
    this.onChange(this.public())
    return back
  }

  /** Tries the model once, in the background, if it has not been tried. Not out of the little there is of a trial. */
  ensureTuned(): void {
    if (this.tuningNow || !this.enabled() || this.tuned() || (this.pick()?.house && this.premium()?.via === 'trial')) return
    void this.calibrate().catch((err) => console.warn('[clerk] could not tune:', err instanceof Error ? err.message : String(err)))
  }

  /**
   * Trial and error: files the trial lines against the sample ledgers with new ledgers allowed,
   * then keeps the level that does best (tuning.ts). One line at a time (`pace`); a line nothing answered
   * for is left out, and too few answers keep whatever level there was.
   */
  async calibrate(): Promise<AiPublic> {
    if (this.tuningNow) {
      await this.tuningNow
      return this.public()
    }
    const k = this.pick()
    if (!k) return this.public()
    const model = k.preferredModel ?? k.defaultModel
    this.tuningDone = 0
    this.tuningNow = (async () => {
      this.onChange(this.public())
      const trials: Trial[] = []
      // Undefined: the call was refused (busy, rate, quota); null: the model answered nonsense.
      const once = async (t: (typeof TRIALS)[number]): Promise<Trial | null | undefined> => {
        try {
          const f = await this.fileEntry(t.line, TRIAL_LEDGERS, [], { newLedgers: true })
          return f ? { line: t.line, wantsNew: t.wantsNew, proposed: !!f.newLedger, confidence: f.newLedger?.confidence ?? 0 } : null
        } catch {
          return undefined
        }
      }
      // What another one answers says nothing of this model, and would be at that one's cost.
      const there = () => this.pick()?.id === k.id
      for (const t of TRIALS) {
        const started = Date.now()
        let r = there() ? await once(t) : undefined
        if (r === undefined) {
          await sleep(this.pace.retryMs)
          await this.heal(true)
          if (there()) r = await once(t)
        }
        if (r) trials.push(r)
        this.tuningDone++
        this.onChange(this.public())
        if (!there()) break
        await sleep(Math.max(0, this.pace.gapMs - (Date.now() - started)))
      }
      if (trials.length < TRIALS.length / 2) {
        this.onTuned?.([`tuning ${model}: only ${trials.length} of ${TRIALS.length} trial lines answered, level unchanged`])
        return
      }
      const best = chooseThreshold(trials)
      this.data.tuning = { ...this.data.tuning, [tuneKey(k)]: { model, ...best, at: Date.now(), v: TUNING_VERSION } }
      this.save()
      this.onTuned?.([`tuned ${model}: starts a ledger at ${Math.round(best.threshold * 100)}% sure, ${best.correct} of ${best.total} trial lines right`, ...describeTrials(trials, best.threshold)])
    })()
    try {
      await this.tuningNow
    } finally {
      this.tuningNow = null
      this.onChange(this.public())
    }
    return this.public()
  }

  async pickGlyph(name: string, criterion: string, options: string[], taken: string[]): Promise<string | null> {
    const k = this.pick()
    if (!k || options.length === 0) return null
    const model = k.preferredModel ?? k.defaultModel
    const free = options.filter((o) => !taken.includes(o))
    const system = 'You choose one icon for a ledger in a personal ledger system. The icons are minimalist line icons named in the list. Pick the one that depicts what this ledger is about most specifically, not the most generic match. Reply with the icon name only, exactly as written in the list, nothing else.'
    const prompt = `Ledger: ${name}\nWhat belongs in it: ${criterion || '(not written)'}\nIcons: ${free.join(', ')}`
    try {
      const r = await this.put(k, model, { system, prompt, maxTokens: 20 }, 8_000)
      const said = r.text.trim().toLowerCase().replace(/[^a-z0-9-]+/g, ' ').trim().split(/\s+/)
      return said.find((w) => free.includes(w)) ?? null
    } catch {
      return null
    }
  }

  /**
   * Which task a spoken name means, when the words matched none (voice, MAYOR-80): speech
   * recognition writes "BG three" for Baldur's Gate 3. The index of the one it means, or null when
   * none is a clear match or nothing answered. Only ever asked after "switch to", never with what
   * else was said in the room.
   */
  async pickTask(words: string, options: { title: string; where: string }[]): Promise<number | null> {
    if (options.length === 0) return null
    const system = 'You hear a spoken command to switch to one task in a personal task list. Speech recognition may have misheard the name: words that sound alike, numbers written as words, initials, a name cut short. Reply with the number of the one task it clearly means, or 0 when none is a clear match. The number only.'
    const prompt = `Heard: ${words}\nTasks:\n${options.map((o, i) => `${i + 1}. ${o.title} (${o.where})`).join('\n')}`
    try {
      const { r } = await this.ask({ system, prompt, maxTokens: 10 }, FILE_TIMEOUT_MS, FILE_BUDGET_MS, (t) => /\d/.test(t))
      const n = Number(r.text.match(/\d+/)?.[0] ?? 0)
      return n >= 1 && n <= options.length ? n - 1 : null
    } catch {
      return null
    }
  }

  /** What may read the person's own words (`understand`), by keys or a plan of theirs: each model and whose it is, the first to be asked in front. `limited`: every key that works is at its limit for now. */
  readers(): { names: string[]; limited: boolean } {
    const keys = this.ears()
    const names = keys.flatMap((k) => ((m) => (m ? [k.house ? HOUSE : `${m} (${k.plan ? k.plan.name : PROVIDER_LABEL[k.provider]})`] : []))(this.quick(k)))
    return { names: [...new Set(names)], limited: !keys.length && this.okKeys().length > 0 }
  }
  /**
   * Who reads what is said: a key where there is one that works, since a room says hundreds of things a day and each is
   * wanted within a second or two; a plan where there is none; Mayorly's own AI where there is neither.
   */
  private ears(): KeyRecord[] {
    const keys = this.earKeys()
    if (keys.length) return keys
    const free = (k: KeyRecord) => Date.now() >= (this.limits.get(k.id)?.till ?? 0)
    const plans = this.planKeys().filter(free)
    return plans.length ? plans : this.house().filter(free)
  }
  /** The keys that may be asked, in this order: the provider picked in Settings, then the quickest lately; what failed a moment ago comes last. */
  private earKeys(): KeyRecord[] {
    const now = Date.now()
    const late = (k: KeyRecord) => Number(now - (this.stumbled.get(k.id) ?? -Infinity) < BRIEF_REST_MS)
    const picked = (k: KeyRecord) => Number(k.provider === this.data.preferredProvider)
    const took = (k: KeyRecord) => this.took(k) ?? UNDERSTAND_USUAL_MS
    return this.okKeys().filter((k) => now >= (this.limits.get(k.id)?.till ?? 0)).sort((a, b) => late(a) - late(b) || picked(b) - picked(a) || took(a) - took(b))
  }
  /** Forgotten after ten minutes, or one slow quarter of an hour would keep the quicker key last until the next launch. */
  private took(k: KeyRecord): number | null {
    const t = this.tookLately.get(k.id)
    return t && Date.now() - t.at < BRIEF_REST_MS ? t.ms : null
  }

  /**
   * What something said in the room means for the timer (meaning.ts, voice): soon, or not at all, since an act seconds
   * late comes as a surprise. One key is asked first (`ears`); when it takes longer than most answers do, the next is
   * asked as well, and the first that can be read counts. Not at the cost of a key the clerk files with, since a room says
   * a hundred things a day: at its limit, voice alone leaves it be for a while.
   */
  async understand(room: Room): Promise<Reading | null> {
    const keys = this.ears()
    for (const k of keys) void this.listAnew(k)
    return readRoom(room, keys, this.askingFor((k, ms) => this.tookLately.set(k.id, { ms: Math.round(0.7 * (this.took(k) ?? ms) + 0.3 * ms), at: Date.now() })))
  }

  /**
   * And what a longer request comes to (more.ts), of which `understand` has said that it is one: all there is in Mayorly
   * goes along, and the answer has a few lines, so it may take longer, unless Siri is waiting (`withinMs`). The same keys
   * and the same small models.
   */
  async more<T>(q: { system: string; prompt: string }, read: (text: string) => T | null, withinMs = MORE_MS): Promise<{ answer: T; model: string; ms: number } | null> {
    return askAround({ ...q, read, maxTokens: MORE_TOKENS }, this.ears(), { ...this.askingFor(), withinMs: Math.min(MORE_MS, withinMs), hedgeMs: MORE_HEDGE_MS })
  }

  /**
   * A question of the person's own ("ask AI", answer.ts), told as it is written; `by` says which model is at it. The
   * provider picked in Settings comes first. For as long as nothing is written it is asked again elsewhere: without the
   * web, then of the key's quick model, then of the next key. What broke off in the middle stays as it is, and what an AI
   * would not answer is not carried on to the next one. Throws with why.
   *
   * What goes wrong here says nothing of the key as the clerk and voice use it: the bigger model, the web search and the
   * road they are asked by each have limits and rights of their own. So each of these rests by itself, and whether a key
   * that was turned away works at all is asked the ordinary way.
   */
  async answer(q: Question, how: 'quick' | 'better', tell: (b: AnswerBit | By) => void, signal: AbortSignal, only: string | null = null): Promise<Answered & { model: string; ms: number }> {
    const started = Date.now()
    const keys = [...this.toAnswer(how).filter((k) => !only || k.models.includes(only)), ...(only ? [] : this.house())]
    for (const k of keys) void this.listAnew(k)
    // A trial looks nothing up (server/src/house.ts), and the one that answers has to know.
    const looks = (k: KeyRecord) => q.web && !(k.house && this.premium()?.via === 'trial')
    const all = keys.flatMap((k) => (only ? [only] : this.answering(k, how)).flatMap((model) => (looks(k) ? [true, false] : [false]).map((web) => ({ k, model, web }))))
    // All of it at its limit: somebody is waiting for an answer, so those whose rest is over first are asked all the same.
    const free = all.filter((t) => this.restsTill(t) <= started)
    const tries = free.length ? free : all.sort((a, b) => this.restsTill(a) - this.restsTill(b)).slice(0, 2)
    const none = !this.data.keys.length ? `Nobody can answer yet: sign in to an AI of yours on the AI tab${this.locked ? ', or get Premium' : ''}` : only && !keys.length ? `None of your AI keys that works has ${only}` : 'None of your AI keys works right now: Settings, Clerk says why'
    let why: unknown = new ProviderError('other', 0, none)
    let asked = 0
    const over = new Set<string>()
    for (const t of tries) {
      const { k, model, web } = t
      if (over.has(k.id)) continue
      if (asked >= MOST_ASKED || (asked && Date.now() - started > ASK_ANEW_MS)) break
      asked++
      let wrote = false
      tell({ kind: 'by', model, by: k.house ? 'with Premium' : 'your API key' })
      try {
        const bits = (b: AnswerBit) => {
          wrote = b.kind === 'anew' ? false : wrote || (b.kind === 'text' && !!b.text.trim())
          tell(b)
        }
        const asking = { ...q, system: q.system(web), web }
        const r = k.house ? await this.houseAnswers(asking, how, bits, signal) : await ask(k.provider, k.key, model, asking, bits, signal)
        this.record({ at: Date.now(), provider: k.provider, model, feature: 'ask', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: k.house ? 0 : costMicroUsd(k.provider, model, r.inputTokens, r.outputTokens) + r.searches * SEARCH_COST })
        if (!wrote) {
          if (r.end === 'refused') throw new ProviderError('other', REFUSED, 'It would not answer that')
          throw new ProviderError('other', 200, `${model} gave no answer`)
        }
        for (const id of [tryId(t), k.id, ...(web ? [`${k.id} web`] : [])]) this.askRests.delete(id)
        return { ...r, model, ms: Date.now() - started }
      } catch (err) {
        if (signal.aborted) throw err
        console.error('[clerk]', `asked ${k.provider} ${model}${web ? ' with the web' : ''}:`, err instanceof Error ? err.message : err)
        why = err
        if (wrote || (err instanceof ProviderError && err.status === REFUSED)) throw err
        if (this.givesUp(t, err)) over.add(k.id)
      }
    }
    throw why
  }

  /** Until when each way of asking a question rests (`tryId`), a key's web search, or the whole key. */
  private readonly askRests = new Map<string, { till: number; ms: number }>()
  private restsTill(t: Try): number {
    const of = (id: string) => this.askRests.get(id)?.till ?? 0
    // The quick model is the one voice asks: what that has learned of its limit holds here as well.
    return Math.max(of(tryId(t)), of(t.k.id), t.web ? of(`${t.k.id} web`) : 0, t.model === this.quick(t.k) ? this.limits.get(t.k.id)?.till ?? 0 : 0)
  }
  /** What a failure says of this way of asking is kept. Whether the rest of the key's need not be tried now. */
  private givesUp(t: Try, err: unknown): boolean {
    const { kind, status, message } = err instanceof ProviderError ? err : { kind: 'other', status: 0, message: '' }
    const rest = (id: string, ms: number) => void this.askRests.set(id, { till: Date.now() + ms, ms })
    // Out of reach, or too slow: the same again would be no quicker.
    if (status === 0) return true
    if (kind === 'rate' || kind === 'quota') {
      // A minute, and twice as long each time it is met again. Without credit the whole key has none; Gemini says "exceeded your quota" of one model's minute as well.
      const all = kind === 'quota' && t.k.provider !== 'gemini'
      const id = all ? t.k.id : tryId(t)
      rest(id, Math.min(BRIEF_REST_MS, 2 * (this.askRests.get(id)?.ms ?? 30_000)))
      return all
    }
    if (kind === 'auth' && /invalid|incorrect|expired|revoked|not valid/i.test(message)) {
      // Whether that is so for the clerk and voice too is asked the way those go.
      rest(t.k.id, ASK_REST_MS)
      void this.recheckKey(t.k.id)
      return true
    }
    // It may not look things up, may not use this model, or not by this road: for an hour, since that is changed on the provider's pages.
    if (t.web && status === 400 && /search|tool|ground/i.test(message)) rest(`${t.k.id} web`, ASK_REST_MS)
    else if (kind === 'auth' || kind === 'model') rest(tryId(t), ASK_REST_MS)
    return false
  }

  /** The keys a question goes to, in this order. */
  private toAnswer(how: 'quick' | 'better'): KeyRecord[] {
    if (how === 'quick') {
      const first = this.earKeys()
      return [...first, ...this.okKeys().filter((k) => !first.includes(k))]
    }
    const first = (k: KeyRecord) => (k.provider === this.data.preferredProvider ? -1 : ASKED_FIRST.indexOf(k.provider))
    return this.okKeys().sort((a, b) => first(a) - first(b))
  }
  /** And which of a key's models, one after the other. */
  private answering(k: KeyRecord, how: 'quick' | 'better'): string[] {
    if (k.house) return [HOUSE]
    return [...new Set([...(how === 'better' ? [betterModel(k.provider, k.models.length ? k.models : [k.defaultModel])] : []), this.quick(k)])].filter((m): m is string => !!m)
  }

  /** Every model the keys that work could be asked with, for a pick of one's own. */
  models(): string[] {
    return [...new Set(this.toAnswer('better').flatMap((k) => pickable(k.provider, k.models)))]
  }

  /** What a failure says of the key itself is kept: turned away it rests until it is checked again, at its limit for a while. */
  private rests(k: KeyRecord, err: unknown): boolean {
    const kind = err instanceof ProviderError ? err.kind : 'other'
    if (kind === 'auth') {
      Object.assign(k, { status: 'failing', lastError: (err as Error).message, lastCheckedAt: Date.now() })
      this.save()
      return true
    }
    if (kind !== 'quota' && kind !== 'rate') return false
    // A minute, and twice as long each time it is met again.
    const ms = Math.min(BRIEF_REST_MS, 2 * (this.limits.get(k.id)?.ms ?? 30_000))
    this.limits.set(k.id, { till: Date.now() + ms, ms })
    return true
  }

  /** How the keys are asked, and what each answer says of them. `took`: how long one needed. */
  private askingFor(took?: (k: KeyRecord, ms: number) => void): ReadOptions<KeyRecord> {
    const tried = new Set<string>()
    let tries = 0
    return {
      model: (k) => this.quick(k, tried),
      paid: (k, model, r) => this.recordHeard(k, model, r),
      read: (k, ms) => {
        this.stumbled.delete(k.id)
        this.limits.delete(k.id)
        took?.(k, ms)
      },
      failed: (k, model, err, last) => {
        console.error('[clerk]', `${k.plan?.name ?? k.provider} ${model}:`, err instanceof Error ? err.message : err)
        if (this.rests(k, err)) return false
        const never = notThatModel(err)
        if (never) this.refused.add(`${k.id} ${model}`)
        else this.stumbled.set(k.id, Date.now())
        // Another of its models at once where this one is none for it, and where it is busy with nobody else to ask;
        // the same once more where the key has no other.
        const own = !never && last && k.models.length < 2
        if (!own) tried.add(`${k.id} ${model}`)
        return (never || last) && ++tries < MOST_READERS && this.quick(k, tried) !== null
      },
    }
  }

  /** What a key reads with: not what it files with, which may cost twenty times as much and take twice as long. Null when all of its models were `tried`; when all have refused before, it may have been the question, and they are asked again. */
  private quick(k: KeyRecord, tried?: Set<string>): string | null {
    if (k.plan || k.house) return tried?.has(`${k.id} ${k.defaultModel}`) ? null : k.defaultModel
    const own = (k.models.length ? k.models : [k.defaultModel]).filter((m) => !tried?.has(`${k.id} ${m}`))
    return quickModel(k.provider, own.filter((m) => !this.refused.has(`${k.id} ${m}`))) ?? quickModel(k.provider, own)
  }
  /** A key's models that would not answer `understand`: another is asked for the day. */
  private readonly refused = new Set<string>()
  /** A key's models are listed once, as it is added; a small one that came out since is worth knowing of. Once a day, and free. */
  private async listAnew(k: KeyRecord) {
    if (k.plan || k.house || Date.now() - (this.listed.get(k.id) ?? 0) < DAY_REST_MS) return
    this.listed.set(k.id, Date.now())
    for (const m of k.models) this.refused.delete(`${k.id} ${m}`)
    const models = rankModels(k.provider, await listModels(k.provider, k.key).catch(() => []))
    if (!models.length || models.join() === k.models.join() || !this.data.keys.includes(k)) return
    k.models = models
    this.save()
    this.onChange(this.public())
  }
  private readonly listed = new Map<string, number>()
  /** How long each key's answers to `understand` have taken lately, in ms, and when one last failed. */
  private readonly tookLately = new Map<string, { ms: number; at: number }>()
  private readonly stumbled = new Map<string, number>()
  /** Until when voice leaves a key alone that was at its limit, and for how long that is. */
  private readonly limits = new Map<string, { till: number; ms: number }>()

  // ---- internals ----

  /**
   * One prompt for the filing calls, through every way this machine has of answering it: the
   * person's plans, then the key's own model, then its next cheapest, then each other working key, then Mayorly's own AI. A model that is busy
   * or slow (Gemini's "high demand", a 5xx, a rate limit) hands over to the next; a key the
   * provider refuses is marked failing and skipped. Throws the last error when nothing answered
   * within the budget, so the caller knows the clerk was unreachable rather than undecided.
   */
  private async ask(input: { system: string; prompt: string; maxTokens: number }, timeoutMs: number, budgetMs: number, readable: (text: string) => boolean = () => true): Promise<{ r: GenerateResult; model: string }> {
    const ok = this.own()
    const first = this.pickKey()
    const keys = [...ok.filter((k) => k.plan), ...(first ? [first] : []), ...ok.filter((k) => !k.plan && k !== first)]
    const tries: { k: KeyRecord; model: string }[] = []
    for (const k of keys) {
      const own = k.preferredModel ?? k.defaultModel
      tries.push({ k, model: own })
      if (k === first) {
        const next = k.models.find((m) => m !== own)
        if (next) tries.push({ k, model: next })
      }
    }
    let started = Date.now()
    let last: unknown = new ProviderError('other', 0, 'No working AI key')
    const refused = new Set<KeyRecord>()
    const some = [...tries.filter((t) => !t.k.house).slice(0, MAX_FILE_TRIES + keys.filter((k) => k.plan).length), ...tries.filter((t) => t.k.house)]
    let byKey = false
    for (const [i, { k, model }] of some.entries()) {
      if (refused.has(k)) continue
      // The keys have a time of their own: a program that never came up is no reason to leave the line in the tray.
      if (k.house || (!k.plan && !byKey)) [byKey, started] = [true, Date.now()]
      if (k.plan ? i > 0 && Date.now() - started > PLAN_MS / 2 : Date.now() - started > budgetMs) continue
      try {
        const r = await this.put(k, model, input, timeoutMs)
        // An answer that is not the JSON asked for is a miss like a busy model: the next one tries.
        if (!readable(r.text)) throw new ProviderError('other', 200, `${model} answered something that is not a filing: ${r.text.slice(0, 80)}`)
        return { r, model }
      } catch (err) {
        last = err
        console.error('[clerk]', `${k.plan?.name ?? k.provider} ${model}:`, err instanceof Error ? err.message : err)
        // Its shell knows by now that it is out, or at its limit, and leaves it off the list.
        if (k.plan || k.house) continue
        // A limit may be the model's own, as Gemini's are: another of the key's still files the line.
        if (err instanceof ProviderError && err.status === 429 && some[i + 1]?.k === k) continue
        if (err instanceof ProviderError && (err.kind === 'auth' || err.kind === 'quota')) {
          Object.assign(k, { status: 'failing', lastError: err.message, lastCheckedAt: Date.now() })
          this.save()
          refused.add(k)
        }
      }
    }
    throw last
  }

  private pick(): KeyRecord | null {
    return this.planKeys()[0] ?? this.pickKey() ?? this.house()[0] ?? null
  }
  private pickKey(): KeyRecord | null {
    // With several keys for one provider, the first that still works; one that fails is marked
    // failing, so the next call moves on to the next.
    const ok = this.okKeys()
    return ok.find((k) => k.provider === this.data.preferredProvider) ?? ok[0] ?? null
  }

  private async checkKey(provider: AiProvider, key: string) {
    let listed: string[]
    try {
      listed = await listModels(provider, key)
    } catch (err) {
      if (err instanceof ProviderError && err.kind === 'auth') throw new KeyCheckError('auth', `The provider rejected this key: ${err.message}`)
      throw new KeyCheckError('unreachable', err instanceof Error ? err.message : 'Could not reach the provider')
    }
    const models = rankModels(provider, listed)
    if (models.length === 0) throw new KeyCheckError('no_models', 'This key cannot use any text model.')
    let last: ProviderError | null = null
    for (const model of models.slice(0, MAX_PROBES)) {
      try {
        const r = await generate(provider, key, model, { system: 'Reply with one word.', prompt: 'ok', maxTokens: 8 })
        if (!r.text.trim()) throw new ProviderError('model', 200, `${model} returned no answer.`)
        this.record({ at: Date.now(), provider, model, feature: 'validate', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(provider, model, r.inputTokens, r.outputTokens) })
        return { models, defaultModel: model }
      } catch (err) {
        if (!(err instanceof ProviderError)) throw err
        last = err
        if (err.kind === 'auth') throw new KeyCheckError('auth', `The provider rejected this key: ${err.message}`)
        if (err.kind === 'quota') throw new KeyCheckError('quota', `The key is valid but the account cannot run models: ${err.message}`)
      }
    }
    throw new KeyCheckError('no_models', `None of the cheapest models answered${last ? `: ${last.message}` : '.'}`)
  }

  /** One sum a day for each model, and saved every few minutes: each save seals the keys anew. */
  private recordHeard({ provider, plan, house }: KeyRecord, model: string, r: { inputTokens: number; outputTokens: number }) {
    const now = Date.now()
    const cost = plan || house ? 0 : costMicroUsd(provider, model, r.inputTokens, r.outputTokens)
    const day = this.data.usage.find((u) => u.feature === 'voice' && u.provider === provider && u.model === model && now - u.at < DAY_REST_MS)
    if (day) Object.assign(day, { n: (day.n ?? 1) + 1, inputTokens: day.inputTokens + r.inputTokens, outputTokens: day.outputTokens + r.outputTokens, costMicroUsd: day.costMicroUsd + cost })
    else this.data.usage = [...this.data.usage.slice(-(USAGE_KEEP - 1)), { at: now, provider, model, feature: 'voice', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: cost, n: 1 }]
    if (now - this.heardSaved < HEARD_SAVE_MS) return
    this.heardSaved = now
    this.save()
  }
  private heardSaved = 0
  private record(u: UsageEvent) {
    this.data.usage = [...this.data.usage.slice(-(USAGE_KEEP - 1)), u]
    this.save()
  }

  private load() {
    try {
      const opened = this.store.load()
      if (!opened) return
      const d = JSON.parse(opened.text) as Partial<Saved>
      this.data = {
        keys: Array.isArray(d.keys) ? d.keys : [],
        preferredProvider: d.preferredProvider ?? null,
        usage: Array.isArray(d.usage) ? d.usage : [],
        vault: d.vault && typeof d.vault === 'object' ? d.vault : null,
        removed: Array.isArray(d.removed) ? d.removed : [],
        tuning: d.tuning && typeof d.tuning === 'object' ? d.tuning : {},
        premium: ((view) => (view ? { at: Number(d.premium?.at) || 0, view } : null))(premiumOf(d.premium?.view)),
      }
      // Sealed by the keychain before: move it to the local seal so it never asks again.
      if (opened.reseal) this.store.save(JSON.stringify(this.data))
    } catch (err) {
      console.error('[clerk] could not read the AI keys:', err)
    }
  }

  private save() {
    try {
      const text = JSON.stringify(this.data)
      if (!this.store.available()) {
        // Keys in the clear on disk would break the promise in Settings; they live for this run only.
        console.warn('[ai] nothing to seal with; keys are kept for this run only')
        return
      }
      this.store.save(text)
    } catch (err) {
      console.error('[clerk] could not save the AI keys:', err)
    }
    this.onChange(this.public())
  }
}

/**
 * When the model will not choose, the ledger whose name or criterion shares the most
 * words with the line, or the first ledger. Always reported as unsure: the point is
 * that nothing is left in the tray and the doubt is visible.
 */
/** An event's start for the log: YYYY-MM-DD HH:MM in the calendar's zone. */
function eventStamp(t: number, tz: string): string {
  const w = wallClock(t, tz)
  return `${dayKey(t, tz)} ${String(Math.floor(w.minutes / 60)).padStart(2, '0')}:${String(w.minutes % 60).padStart(2, '0')}`
}

function bestGuess(text: string, ledgers: Ledger[]): Ledger | null {
  if (ledgers.length === 0) return null
  const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))
  let best = ledgers[0]
  let score = -1
  for (const l of ledgers) {
    const bag = `${l.name} ${l.criterion}`.toLowerCase().split(/[^a-z0-9]+/)
    const n = bag.filter((w) => w.length > 2 && words.has(w)).length
    if (n > score) {
      score = n
      best = l
    }
  }
  return best
}

const ledgerList = (ledgers: Ledger[], o: FileOptions = {}) => `Ledgers:\n${ledgers.map((l) => `- ${l.code}: ${l.name}. ${l.criterion}${mayFill(o, 'section', ledgers) && l.sections?.length ? ` Headings: ${l.sections.map((x) => x.name).join('; ')}.` : ''}`).join('\n')}\n`
const houseRules = (rules: string[]) => (rules.length ? `\nHouse rules:\n${rules.map((r) => `- ${r}`).join('\n')}\n` : '')
const precedentList = (o: FileOptions) => (o.precedents?.length ? `\nEarlier lines filed by the user that start the same way; file alike unless a house rule says otherwise:\n${o.precedents.map((p) => `- ${p}`).join('\n')}\n` : '')

/** The array of rows, whether it came bare, wrapped in an object, or fenced in markdown. */
function parseRows(text: string): { n?: unknown; ledgerCode?: unknown; estimateMin?: unknown; confidence?: unknown; newLedger?: unknown; fallbackCode?: unknown; sessionMin?: unknown; event?: unknown; chore?: unknown; when?: unknown; title?: unknown; [more: string]: unknown }[] | null {
  const body = text.replace(/```(?:json)?/gi, '').trim()
  const start = body.search(/[[{]/)
  if (start < 0) return null
  try {
    const j = JSON.parse(body.slice(start, Math.max(body.lastIndexOf(']'), body.lastIndexOf('}')) + 1)) as unknown
    if (Array.isArray(j)) return j as { n?: unknown }[]
    if (j && typeof j === 'object') {
      const inner = Object.values(j as Record<string, unknown>).find((v) => Array.isArray(v))
      if (inner) return inner as { n?: unknown }[]
    }
  } catch {
    /* fall through */
  }
  // An answer that was cut, or has something behind it: the rows that are whole count, the one it broke off in does not.
  const whole = wholeRows(body)
  return whole.length ? whole : null
}

/** The objects of the first array in a text, each one that is there from its first brace to its last. */
function wholeRows(body: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  let [depth, from, quoted] = [0, -1, false]
  for (let i = body.indexOf('['); i >= 0 && i < body.length; i++) {
    const c = body[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{' && depth++ === 0) from = i
    else if (c === '}' && --depth === 0) {
      try {
        out.push(JSON.parse(body.slice(from, i + 1)) as Record<string, unknown>)
      } catch {
        /* that one is not a row */
      }
    } else if (c === ']' && depth === 0) break
  }
  return out
}

/**
 * The clerk says how sure it is, 0 to 1. A question mark is for a line it is nearly guessing
 * at, not for every loose fit: below this it shows, above it the filing stands.
 */
const UNSURE_BELOW = 0.2
const CONFIDENCE_RULE =
  'confidence: how sure you are of the ledger. A line that plainly belongs somewhere is 0.7 or more, even when the fit is loose. Below 0.2 only when it could belong to any ledger and you are guessing.'

/** A number from the model, or the old "sure"/"unsure" words from one that ignored the format. */
function confidenceOf(v: unknown): 'sure' | 'unsure' {
  const t = typeof v === 'number' ? v : String(v ?? '').trim().toLowerCase()
  if (t === 'unsure') return 'unsure'
  const n = typeof t === 'number' ? t : t === '' ? NaN : Number(t)
  return Number.isFinite(n) && n < UNSURE_BELOW ? 'unsure' : 'sure'
}

const tuneKey = (k: { id: string; plan?: ClerkPlan; provider: string; preferredModel?: string | null; defaultModel: string }) => `${k.plan ? k.id : k.provider}:${k.preferredModel ?? k.defaultModel}`

/** The model's confidence as a number from 0 to 1, or null when it gave none. */
function confidenceValue(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return null
  return Math.min(1, Math.max(0, n > 1 ? n / 100 : n))
}

/** A ledger the model proposed, tidied: a short name and a criterion, or null when it gave neither. */
function proposedLedger(raw: unknown, confidence: unknown): { name: string; criterion: string; confidence: number } | null {
  const j = raw && typeof raw === 'object' ? (raw as { name?: unknown; criterion?: unknown }) : null
  const name = typeof j?.name === 'string' ? j.name.replace(/["'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) : ''
  if (!name) return null
  const criterion = typeof j?.criterion === 'string' ? j.criterion.trim().slice(0, 200) : ''
  return { name: name.charAt(0).toUpperCase() + name.slice(1), criterion, confidence: confidenceValue(confidence) ?? 0 }
}

function parseFiling(text: string): { ledgerCode: string | null; title: string; estimateMin: number | null; confidence: unknown; newLedger?: unknown; fallbackCode?: string; sessionMin?: unknown; event?: unknown; chore?: unknown; when?: unknown; raw: Record<string, unknown> } | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { ledgerCode?: unknown; title?: unknown; estimateMin?: unknown; confidence?: unknown; newLedger?: unknown; fallbackCode?: unknown; sessionMin?: unknown; event?: unknown; chore?: unknown; when?: unknown }
    if (typeof j.title !== 'string') return null
    const est = typeof j.estimateMin === 'number' && j.estimateMin > 0 ? Math.round(j.estimateMin) : null
    return { ledgerCode: typeof j.ledgerCode === 'string' ? j.ledgerCode : null, title: j.title, estimateMin: est, confidence: j.confidence, newLedger: j.newLedger, fallbackCode: typeof j.fallbackCode === 'string' ? j.fallbackCode : undefined, sessionMin: j.sessionMin, event: j.event, chore: j.chore, when: j.when, raw: j as Record<string, unknown> }
  } catch {
    return null
  }
}
