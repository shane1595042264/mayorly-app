import type { Birthday, BirthdayBook, Epoch } from './model'

/**
 * Birthdays read from Contacts on a Mac or an iPhone (MAYOR-58). Each device keeps its own list in
 * the account (`state.birthdays`, by device id) and replaces it whole when it reads again, so a
 * contact deleted there leaves. The calendar shows them all, each person once however many devices
 * read them, every year on their day. A name and a day only, never the year of birth.
 *
 * Pure: the calendar's days come in as numbers, worked out in its zone outside core.
 */

/** People one device's list keeps at most. */
export const BIRTHDAYS_CAP = 3000
/** A name's length at most. */
export const BIRTHDAY_NAME_MAX = 80
/** The days a birthday kept in another calendar carries at most. */
export const BIRTHDAY_DATES_CAP = 8
/** A list read again unchanged this long after its stamp is stamped again, so a device still reading never ages out. */
export const BIRTHDAYS_RESTAMP_MS = 7 * 86_400_000
/** A device's list not read again for this long has stopped (a phone replaced, an app reinstalled): a reading device empties it. */
export const BIRTHDAYS_KEEP_MS = 60 * 86_400_000
/** A device's name, as kept beside its list. */
const FROM_MAX = 60

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const daysIn = (y: number, m: number) => [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
const int = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar day, YYYY-MM-DD. */
function realDate(s: unknown): s is string {
  const m = typeof s === 'string' ? DATE.exec(s) : null
  if (!m) return false
  const [y, mo, d] = [+m[1], +m[2], +m[3]]
  return y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(y, mo)
}

/**
 * Text as JSON and the server's database keep it: on one line, cut to `max` whole characters (code
 * points), never half of an emoji. A lone half of a surrogate pair, from anywhere, is dropped: the
 * server's database refuses a document holding one, and every push after it would fail.
 */
function text(s: string, max: number): string {
  let whole = ''
  for (const ch of s) {
    // A whole pair comes as one code point above 0xFFFF; a lone half comes as itself.
    const c = ch.codePointAt(0) ?? 0
    if (c < 0xd800 || c > 0xdfff) whole += ch
  }
  return Array.from(whole.replace(/\s+/g, ' ').trim()).slice(0, max).join('').trim()
}

const pad = (n: number) => String(n).padStart(2, '0')
/** The day a birthday falls on every year, MM-DD; '' for one kept in another calendar. */
const yearly = (b: Birthday) => (b.month && b.day ? `${pad(b.month)}-${pad(b.day)}` : '')
const order = (a: Birthday, b: Birthday) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : yearly(a) < yearly(b) ? -1 : yearly(a) > yearly(b) ? 1 : (a.dates ?? []).join() < (b.dates ?? []).join() ? -1 : 1

/**
 * One device's list as it is kept: names on one line and cut to BIRTHDAY_NAME_MAX, real days only
 * (29 February included), each birthday once, in order, at most BIRTHDAYS_CAP. A birthday with a
 * month and day is kept that way; otherwise its `dates`, the days a birthday kept in another
 * calendar (a lunar one) falls on, as the device that read it worked them out.
 */
export function cleanBirthdays(raw: unknown): Birthday[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Birthday[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const r = x as Partial<Birthday>
    const name = typeof r.name === 'string' ? text(r.name, BIRTHDAY_NAME_MAX) : ''
    if (!name) continue
    let b: Birthday | null = null
    if (int(r.month, 1, 12) && int(r.day, 1, daysIn(2000, r.month))) b = { name, month: r.month, day: r.day }
    else if (Array.isArray(r.dates)) {
      const dates = [...new Set(r.dates.filter(realDate))].sort().slice(0, BIRTHDAY_DATES_CAP)
      if (dates.length) b = { name, dates }
    }
    if (!b) continue
    const key = `${name}\n${yearly(b)}\n${(b.dates ?? []).join()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(b)
  }
  return out.sort(order).slice(0, BIRTHDAYS_CAP)
}

/**
 * Lists from devices gone quiet (a phone replaced, an app reinstalled): not read again for
 * BIRTHDAYS_KEEP_MS by the clock of the device reading now. Each is emptied, not dropped, and
 * stamped one later, so a merge empties it in every copy that still has it (the later reading wins)
 * instead of bringing it back; a device that does read again stamps its list above that. Measured
 * from this clock, never from another device's stamp: a device whose clock runs far ahead can make
 * no other list look old, and its own list is never old. An account with no device reading keeps
 * every list.
 */
export function pruneBooks(books: Record<string, BirthdayBook>, now: Epoch): Record<string, BirthdayBook> {
  let out: Record<string, BirthdayBook> | null = null
  for (const [device, b] of Object.entries(books)) {
    if (b.people.length === 0 || now - b.at <= BIRTHDAYS_KEEP_MS) continue
    out ??= { ...books }
    out[device] = { at: b.at + 1, people: [] }
  }
  return out ?? books
}

/** Every device's list as it may be kept, from a document that may be old, partial or written by anyone. */
export function cleanBooks(raw: unknown): Record<string, BirthdayBook> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, BirthdayBook> = {}
  for (const [device, x] of Object.entries(raw as Record<string, unknown>)) {
    if (!device || device.length > 100 || !x || typeof x !== 'object') continue
    const b = x as Partial<BirthdayBook>
    if (typeof b.at !== 'number' || !Number.isFinite(b.at)) continue
    const from = typeof b.from === 'string' ? text(b.from, FROM_MAX) : ''
    out[device] = { at: b.at, ...(from ? { from } : {}), people: cleanBirthdays(b.people) }
  }
  return out
}

const sameList = (a: Birthday[], b: Birthday[]) => a.length === b.length && JSON.stringify(a) === JSON.stringify(b)

/**
 * This device's reading (`people`, from Contacts, already in hand), or null when it changes nothing:
 * the same list, stamped less than BIRTHDAYS_RESTAMP_MS ago (or later than this clock says it is now),
 * and no other device's list gone quiet, so reading again and again never writes to the account. An
 * empty list takes this device's birthdays back out (turned off, or Contacts refused); a device that
 * never had a list makes none. A stamp only rises, so this device's later reading wins every merge
 * even after its clock went back.
 */
export function readBirthdays(books: Record<string, BirthdayBook> | undefined, device: string, people: unknown, from: unknown, now: Epoch): Record<string, BirthdayBook> | null {
  const list = cleanBirthdays(people)
  const name = (typeof from === 'string' && text(from, FROM_MAX)) || undefined
  const all = books ?? {}
  const had = all[device]
  const same = had ? sameList(had.people, list) && had.from === name && now - had.at < BIRTHDAYS_RESTAMP_MS : list.length === 0
  const mine = same ? all : { ...all, [device]: { at: Math.max(now, (had?.at ?? 0) + 1), ...(name ? { from: name } : {}), people: list } }
  const next = pruneBooks(mine, now)
  return next === all ? null : next
}

/** Two copies' lists as one: per device, the later reading wins, the incoming one on a tie. */
export function mergeBirthdays(local: Record<string, BirthdayBook> | undefined, incoming: Record<string, BirthdayBook> | undefined): Record<string, BirthdayBook> {
  const out: Record<string, BirthdayBook> = { ...(incoming ?? {}) }
  for (const [device, book] of Object.entries(local ?? {})) {
    const theirs = out[device]
    if (!theirs || book.at > theirs.at) out[device] = book
  }
  return out
}

/** A name as one person is known by on every device: case, accents, punctuation and spacing aside. */
export function personKey(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Who has a birthday on each day, each person once: by MM-DD for every year, and by YYYY-MM-DD for one kept in another calendar. */
export interface BirthdayIndex {
  yearly: Map<string, Map<string, string>>
  dated: Map<string, Map<string, string>>
}

/** The calendar's index of every device's birthdays; the newest list's spelling of a name wins. */
export function birthdayIndex(books: Record<string, BirthdayBook> | undefined): BirthdayIndex {
  const ix: BirthdayIndex = { yearly: new Map(), dated: new Map() }
  const put = (map: Map<string, Map<string, string>>, day: string, name: string) => {
    const names = map.get(day) ?? new Map<string, string>()
    const key = personKey(name) || name
    if (!names.has(key)) names.set(key, name)
    map.set(day, names)
  }
  const lists = Object.entries(books ?? {}).sort(([a, x], [b, y]) => y.at - x.at || (a < b ? -1 : 1))
  for (const [, book] of lists) {
    for (const b of book.people) {
      if (b.month && b.day) put(ix.yearly, yearly(b), b.name)
      else for (const d of b.dates ?? []) put(ix.dated, d, b.name)
    }
  }
  return ix
}

/**
 * Who has a birthday on this day of the calendar (year, month 1 to 12, day, in the calendar's zone),
 * each person once, in order: 29 February falls on the 28th in a common year.
 */
export function birthdaysOn(ix: BirthdayIndex, y: number, m: number, d: number): string[] {
  const names = new Map<string, string>()
  const add = (from: Map<string, string> | undefined) => {
    for (const [k, v] of from ?? []) if (!names.has(k)) names.set(k, v)
  }
  add(ix.yearly.get(`${pad(m)}-${pad(d)}`))
  if (m === 2 && d === 28 && !leap(y)) add(ix.yearly.get('02-29'))
  add(ix.dated.get(`${y}-${pad(m)}-${pad(d)}`))
  return [...names.values()].sort((a, b) => (personKey(a) < personKey(b) ? -1 : 1))
}

/**
 * How many birthdays the account holds, and the devices they came from: each once however many devices
 * read it. A birthday kept in another calendar counts once whatever years its reading covered, and a
 * person with one in each calendar has two.
 */
export function birthdayCount(books: Record<string, BirthdayBook> | undefined): { people: number; from: { device: string; from?: string; people: number; at: Epoch }[] } {
  const people = new Set<string>()
  const from: { device: string; from?: string; people: number; at: Epoch }[] = []
  for (const [device, book] of Object.entries(books ?? {})) {
    for (const b of book.people) people.add(`${personKey(b.name)}\n${yearly(b) || 'other'}`)
    if (book.people.length) from.push({ device, ...(book.from ? { from: book.from } : {}), people: book.people.length, at: book.at })
  }
  return { people: people.size, from: from.sort((a, b) => b.at - a.at) }
}
