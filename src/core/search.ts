import { comesBack, linkOf, nextOn, seriesOf } from './calevents'
import { parseEstimate, placeAsked } from './clerk'
import { choreOver } from './chores'
import { levelWord } from './levels'
import { latest } from './logindex'
import type { CalEvent, Entry, Epoch, ExternalEvent, FileRef, Id, Ledger, Level, MayorlyState, Said, Subtask, TaskPlace, Wait } from './model'
import { placeSaid } from './place'
import { openTasks } from './planner'
import { placeInShelf } from './sections'
import { foldSearch, nearWord, searchWords } from './selectors'

// One search over everything a person has written here: what is open, what was cleared or thrown away, chores, events,
// what is for sale, supersets, recipes, ledgers and house rules, by title and by what is written under it. `findTasks`
// is the one for what can be started, and stays as it is; this one knows where each thing is, so it can be opened there.
//
// The words may come in any order, and capitals, accents and marks do not count (`foldSearch`). What is still to be done
// comes before what is done, and what was used last before the rest.

export type FoundKind = 'entry' | 'couch' | 'cleared' | 'trash' | 'chore' | 'event' | 'market' | 'superset' | 'recipe' | 'ledger' | 'section' | 'rule'

/** Text in pieces, `on` for one that was searched for. */
export interface Piece { text: string; on: boolean }
/** Words that were found under a title: in which part, and that part around the first of them. */
export interface Hit { in: 'notes' | 'checklist' | 'switch' | 'about'; pieces: Piece[] }

export interface Found {
  kind: FoundKind
  id: Id
  title: string
  /** Where it is, as the app calls it: a ledger's name, with the section behind it for a task that stands in one ("Home, Garden"), Tray, Couch, History, Chores. */
  place: string
  /** The ledger it belongs to, for one that can have one; null is the tray. A section's is the one to open. */
  ledgerId?: Id | null
  /** When it was cleared, thrown away, taken off its list, or begins. */
  at: Epoch | null
  /** Taken off the couch list or the market: it is on no page any more, and can be put back. */
  off?: true
  /** Where the words are when the title alone does not have them. */
  hit: Hit | null
}

export interface SearchOptions {
  now: Epoch
  /** So many at most, and so many of a kind. */
  limit?: number
  each?: number
  /** What is shown already. */
  but?: ReadonlySet<Id>
}

// ---- What is written in a thing, folded ----

/**
 * What a text folds to, kept: a page gets a new copy of every task whenever anything changes anywhere, with the same
 * words in it. Folding is what takes the time in a search, so it is done once for a text and not once for a key.
 */
const folds = new Map<string, string>()
const FOLDS_MAX = 40_000
export function foldOnce(text: string): string {
  let is = folds.get(text)
  if (is === undefined) {
    if (folds.size >= FOLDS_MAX) folds.clear()
    folds.set(text, (is = foldSearch(text)))
  }
  return is
}

interface Written { in: Hit['in']; text: string }
interface Text { title: string; rest: string }
/** And kept with the thing itself, so what stays as it is is not even looked up. */
const texts = new WeakMap<object, Text>()

const drawer = (x: { notes?: string; subtasks?: Subtask[]; cues?: string[]; next?: string; tags?: string[]; wait?: Wait; files?: FileRef[]; talk?: Said[]; place?: TaskPlace | null }): Written[] => [
  ...(x.next ? [{ in: 'notes' as const, text: x.next }] : []),
  ...(x.tags?.length ? [{ in: 'about' as const, text: x.tags.map((t) => `#${t}`).join(' ') }] : []),
  ...(x.wait?.said ? [{ in: 'about' as const, text: `waiting for ${x.wait.said}` }] : []),
  ...(x.place ? [{ in: 'about' as const, text: placeSaid(x.place) }] : []),
  ...(x.notes ? [{ in: 'notes' as const, text: x.notes }] : []),
  ...(x.subtasks ?? []).map((t) => ({ in: 'checklist' as const, text: t.text })),
  ...(x.files ?? []).map((f) => ({ in: 'about' as const, text: f.name })),
  ...(x.talk ?? []).map((t) => ({ in: 'about' as const, text: t.by ? `${t.by}: ${t.text}` : t.text })),
  ...(x.cues ?? []).map((text) => ({ in: 'switch' as const, text })),
]
const about = (text: string | undefined): Written[] => (text ? [{ in: 'about', text }] : [])

function textOf(it: object, title: string, more: () => Written[]): Text {
  let is = texts.get(it)
  if (!is) {
    const under = more()
    texts.set(it, (is = { title: foldOnce(title), rest: under.length ? foldOnce(under.map((w) => w.text).join('\n')) : '' }))
  }
  return is
}

// ---- Everything there is ----

/** `stage`: 0 to be done, 1 here to be used, 2 over, 3 thrown away. `near`: the smaller, the likelier among its own. */
interface Thing extends Omit<Found, 'hit'> { it: object; more: () => Written[]; group: string; level?: Level | null; stage: 0 | 1 | 2 | 3; near: number }

/** One of each series of an outside calendar: the next that comes, else the last there was. */
function series(s: MayorlyState, now: Epoch): ExternalEvent[] {
  const named = new Set(s.calendar.feeds.filter((f) => f.titles).map((f) => f.id))
  const one = new Map<string, ExternalEvent>()
  for (const x of s.calendar.external) {
    if (!named.has(x.feedId)) continue
    const key = `${x.feedId} ${x.title}`
    const had = one.get(key)
    if (!had || (x.end > now ? had.end <= now || x.start < had.start : had.end <= now && x.start > had.start)) one.set(key, x)
  }
  return [...one.values()]
}

const LATELY = 200

function* things(s: MayorlyState, now: Epoch): Generator<Thing> {
  const names = new Map(s.ledgers.map((l) => [l.id, foldOnce(`${l.name} ${l.code}`)]))
  const nameOf = groupsOf(s.ledgers)
  const lately = new Map<Id, number>()
  for (const { id } of latest(s)) if (lately.set(id, lately.size).size >= LATELY) break
  const task = (e: Entry) => ({ id: e.id, it: e, title: e.title, ledgerId: e.ledgerId, level: e.level ?? null, more: () => drawer(e) })

  for (const [i, e] of openTasks(s).entries()) yield { ...task(e), kind: 'entry', place: placeInShelf(s, e), at: null, group: nameOf(e), stage: 0, near: lately.get(e.id) ?? LATELY + i }
  for (const x of s.leisure) {
    const off = x.archivedAt !== null
    yield { kind: 'couch', id: x.id, it: x, title: x.title, place: 'Couch', at: x.archivedAt, ...(off ? { off } : {}), more: () => drawer(x), group: 'couch leisure', stage: off ? 2 : 0, near: off ? -x.archivedAt! : lately.get(x.id) ?? LATELY }
  }
  for (const e of s.entries) if (e.doneAt !== null) yield { ...task(e), kind: 'cleared', place: 'History', at: e.doneAt, group: `${nameOf(e)} cleared done history`, stage: 2, near: -e.doneAt }
  for (const e of s.trash) yield { ...task(e), kind: 'trash', place: 'Trash', at: e.deletedAt, group: `${nameOf(e)} trash deleted`, stage: 3, near: -e.deletedAt }

  for (const [i, c] of s.chores.entries()) if (c.removedAt === null && !choreOver(c)) yield { kind: 'chore', id: c.id, it: c, title: c.title, place: 'Chores', at: null, more: () => [], group: 'chores', stage: 1, near: i }
  const event = (x: CalEvent | ExternalEvent, place: string, more: () => Written[]): Thing => ({ kind: 'event', id: x.id, it: x, title: x.title, place, at: x.start, more, group: 'calendar event', stage: x.end > now ? 1 : 2, near: x.end > now ? x.start : -x.start })
  // A pin is its task, which is here already. One that comes back is found once, where it comes next; one of it that was
  // changed by itself only by words of its own.
  for (const x of s.calendar.events) {
    if (x.entryId !== null) continue
    const of = linkOf(x.id) && seriesOf(s, x.id)
    if (of && of !== x && of.title === x.title && (of.note ?? '') === (x.note ?? '')) continue
    const on = comesBack(x) ? nextOn(s, x, now) ?? x : x
    yield { ...event(on, 'Calendar', () => (x.note ? [{ in: 'notes', text: x.note }] : [])), it: x, title: x.title }
  }
  for (const x of series(s, now)) yield event(x, s.calendar.feeds.find((f) => f.id === x.feedId)?.label || 'Calendar', () => [])

  const page = (kind: FoundKind, i: number, x: { id: Id }, title: string, place: string, group: string, more: () => Written[]): Thing => ({ kind, id: x.id, it: x, title, place, at: null, more, group, stage: 1, near: i })
  for (const [i, l] of s.ledgers.entries()) yield page('ledger', i, l, l.name, 'Shelf', `${names.get(l.id)} ledger`, () => about(l.criterion))
  let i = 0
  for (const l of s.ledgers) for (const x of l.sections ?? []) yield { ...page('section', i++, x, x.name, l.name, `${names.get(l.id)} section`, () => []), ledgerId: l.id }
  for (const [i, x] of s.supersets.entries()) yield page('superset', i, x, x.name, 'Supersets', 'superset', () => [])
  for (const [i, m] of (s.market ?? []).entries()) {
    const off = m.archivedAt !== null
    yield { ...page('market', i, m, m.title, 'Market', 'market', () => about(m.note)), ...(off ? { off, at: m.archivedAt, stage: 2 as const, near: -m.archivedAt! } : {}) }
  }
  for (const [i, r] of s.recipes.entries()) yield page('recipe', i, r, r.name, 'Recipes', 'recipe', () => (r.line === r.name ? [] : about(r.line)))
  for (const [i, r] of s.houseRules.entries()) yield page('rule', i, r, r.text, 'House rules', 'house rule', () => [])
}

/** What a task is found by besides what is written in it: its ledger and the section it stands in, or the tray. */
function groupsOf(ledgers: Ledger[]): (e: Pick<Entry, 'ledgerId' | 'sectionId'>) => string {
  const names = new Map(ledgers.map((l) => [l.id, foldOnce(`${l.name} ${l.code}`)]))
  const under = new Map(ledgers.flatMap((l) => (l.sections ?? []).map((x) => [x.id, foldOnce(x.name)] as const)))
  return (e) => (e.ledgerId === null ? 'tray' : [names.get(e.ledgerId) ?? '', (e.sectionId && under.get(e.sectionId)) ?? ''].join(' ').trim())
}

// ---- The words ----

const UNSPACED = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/u
const NUMBERED = /\p{N}/u
const startsWord = (text: string, w: string): boolean => text.startsWith(w) || text.includes(` ${w}`) || (UNSPACED.test(w[0]) && text.includes(w))

interface Asked { q: string; words: string[]; /** Kept to a ledger, or to the tray (null): "legal: lease", "#legal lease". */ only?: Id | null; /** And to one of its sections: "home/garden: fence". */ under?: Id }
/** Not where it is kept to another place. */
const inPlace = (a: Asked, x: { ledgerId?: Id | null; sectionId?: Id | null }): boolean => a.only === undefined || (x.ledgerId === a.only && (!a.under || x.sectionId === a.under))

/** What was typed, read as `findTasks` reads it: no estimate, a filing in front keeps it to that ledger. Null where it says nothing to look for. */
function asked(query: string, ledgers: Ledger[]): Asked | null {
  const raw = parseEstimate(query.trim()).rest.trim()
  const at = placeAsked(raw, ledgers)
  const q = foldSearch(at?.rest ?? raw)
  return q ? { q, words: searchWords(q), only: at?.ledgerId, under: at?.sectionId } : null
}

/** One letter, or two typed alone, count only where a word starts, or "e" would be in every title. */
const holds = (text: string, w: string, a: Asked) => (w.length === 1 || (w.length === 2 && a.words.length === 1) ? startsWord(text, w) : text.includes(w))

/** How well it has them all, 0 the best, and under the title from 4 on; null where it lacks one. p1 to p3 are a task's priority as well as a word. */
function rankOf(a: Asked, t: Text, group: string, level?: Level | null): number | null {
  if (t.title.startsWith(a.q)) return 0
  let rank = 1
  for (const w of a.words) {
    const is = holds(t.title, w, a) ? (startsWord(t.title, w) ? 1 : 2) : holds(group, w, a) || (level && levelWord(w) === level) ? 3 : t.rest && holds(t.rest, w, a) ? 4 : null
    if (is === null) return null
    rank = Math.max(rank, is)
  }
  return rank
}
/** One typo away in the title, or, of three words or more, all but one: said as one says it, a word more than was written. */
function nearly(a: Asked, title: string): number | null {
  if (a.words.every((w) => holds(title, w, a) || nearWord(title, w))) return 0
  if (a.words.length < 3 || a.words.some((w) => NUMBERED.test(w) && !holds(title, w, a))) return null
  return a.words.filter((w) => holds(title, w, a) || nearWord(title, w)).length >= a.words.length - 1 ? 1 : null
}

// ---- Which words, and where ----

/** Where the words stand in a line as it is written, capitals, accents and all. */
function marksOf(line: string, a: Asked): [number, number][] {
  const out: [number, number][] = []
  for (const m of line.matchAll(/\S+/g)) {
    const [token, at] = [m[0], m.index!]
    const is = ` ${foldSearch(token)}`
    const words = a.words.filter((w) => holds(is, w, a))
    if (!words.length) continue
    // Each letter as it folds, and the place it came from.
    let bare = ''
    const from: number[] = []
    for (let i = 0; i < token.length;) {
      const c = String.fromCodePoint(token.codePointAt(i)!)
      for (const x of foldSearch(c)) { bare += x; from.push(i) }
      i += c.length
    }
    for (const w of words) {
      const i = bare.indexOf(w)
      if (i >= 0) out.push([at + from[i], at + from[i + w.length - 1] + 1])
      // A date's marks fold away one by one: then it is all of it, without the comma behind.
      else out.push([at + (/^[^\p{L}\p{N}]*/u.exec(token)![0].length), at + token.replace(/[^\p{L}\p{N}]+$/u, '').length])
    }
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1])
  return out.reduce<[number, number][]>((all, x) => {
    const last = all.at(-1)
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1])
    else all.push([...x])
    return all
  }, [])
}

const [BEFORE, LONG] = [32, 110]
/** A line of the text around the first of the words, in pieces. */
function around(text: string, a: Asked): Piece[] {
  const line = text.replace(/\s+/g, ' ').trim()
  const marks = marksOf(line, a)
  const first = marks[0]?.[0] ?? 0
  let from = first > BEFORE ? line.indexOf(' ', first - BEFORE) + 1 : 0
  if (first > BEFORE && (from === 0 || from > first)) from = first - BEFORE
  let to = Math.min(line.length, from + LONG)
  // Never through the middle of an emoji.
  if (/[\udc00-\udfff]/.test(line[from] ?? '')) from++
  if (/[\ud800-\udbff]/.test(line[to - 1] ?? '')) to--
  const out: Piece[] = []
  const put = (x: string, on: boolean) => { if (x) out.push({ text: x, on }) }
  let at = from
  if (from > 0) put('\u2026', false)
  for (const [b, e] of marks) {
    if (b >= to) break
    put(line.slice(at, b), false)
    put(line.slice(b, Math.min(e, to)), true)
    at = Math.min(e, to)
  }
  put(line.slice(at, to), false)
  if (to < line.length) put('\u2026', false)
  return out
}

/** The part under a title that has the most of the words. */
function hitIn(parts: Written[], a: Asked): Hit | null {
  let [best, most]: [Written | null, number] = [null, 0]
  for (const p of parts) {
    const has = foldOnce(p.text)
    const n = a.words.filter((w) => holds(has, w, a)).length
    if (n > most) [best, most] = [p, n]
  }
  return best && { in: best.in, pieces: around(best.text, a) }
}

// ---- Asking ----

const KIND_ORDER: FoundKind[] = ['entry', 'couch', 'chore', 'event', 'ledger', 'section', 'superset', 'market', 'recipe', 'rule', 'cleared', 'trash']

/**
 * Everything that has the words, the likeliest first, and how many of each kind there are. What has them all comes
 * before what only nearly does, and only where nothing has them is a typo forgiven. Of those what is to be done leads,
 * then what is here to be used, then what is over, then what was thrown away; then by how well the title has them, and
 * what was used, or was over, last.
 */
export function searchAll(s: MayorlyState, query: string, { now, limit = 40, each = limit, but }: SearchOptions): { found: Found[]; total: Partial<Record<FoundKind, number>> } {
  const a = asked(query, s.ledgers)
  if (!a) return { found: [], total: {} }
  let hits: { t: Thing; rank: number }[] = []
  const close: typeof hits = []
  for (const t of things(s, now)) {
    if (but?.has(t.id) || !inPlace(a, 'sectionId' in t.it ? { ...t, sectionId: (t.it as Entry).sectionId } : t)) continue
    const text = textOf(t.it, t.title, t.more)
    const rank = rankOf(a, text, t.group, t.level)
    if (rank !== null) hits.push({ t, rank })
    else if (!hits.length) {
      const n = nearly(a, text.title)
      if (n !== null) close.push({ t, rank: 5 + n })
    }
  }
  if (!hits.length) hits = close
  hits.sort((x, y) => x.t.stage - y.t.stage || x.rank - y.rank || (x.t.stage === 1 ? KIND_ORDER.indexOf(x.t.kind) - KIND_ORDER.indexOf(y.t.kind) : 0) || x.t.near - y.t.near)
  const total: Partial<Record<FoundKind, number>> = {}
  const found: Found[] = []
  for (const { t, rank } of hits) {
    const n = (total[t.kind] = (total[t.kind] ?? 0) + 1)
    if (n > each || found.length >= limit) continue
    const { it: _it, more, group: _group, level: _level, stage: _stage, near: _near, ...is } = t
    found.push({ ...is, hit: rank === 4 ? hitIn(more(), a) : null })
  }
  return { found, total }
}

/** Those of a list of tasks that have the words, in the order they stand, by the same rules. All of them where nothing is asked for. */
export function searchEntries<T extends Entry>(list: T[], query: string, ledgers: Ledger[]): T[] {
  const a = asked(query, ledgers)
  if (!a) return query.trim() ? [] : list
  const nameOf = groupsOf(ledgers)
  const mine = a.only === undefined ? list : list.filter((e) => inPlace(a, e))
  const has = mine.filter((e) => rankOf(a, textOf(e, e.title, () => drawer(e)), nameOf(e), e.level) !== null)
  return has.length ? has : mine.filter((e) => nearly(a, textOf(e, e.title, () => drawer(e)).title) !== null)
}

/** Which words of a search stand under this task's title, and where; null where the title has them all. */
export function hitOf(e: Entry, query: string, ledgers: Ledger[]): Hit | null {
  const a = asked(query, ledgers)
  return a && a.words.some((w) => !holds(foldOnce(e.title), w, a)) ? hitIn(drawer(e), a) : null
}
