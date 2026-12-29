import { findTasks, foldSearch, onDeskId, openFlow, searchWords, type FoundTask, type Id, type Ledger, type MayorlyState } from '../core/index'
import { digitsOf, NUMBER_WORDS, ROMAN } from './numbers'

// Which task a name means: one said out loud (voice.ts, siri.ts), given by an AI agent (the connector) or written in a link
// (deeplink.ts). Pure, and apart from the rest of voice, which is loaded only where a sentence is said.

/** A task offered by name, kept by id so a list still points at the right one a few seconds later. */
export interface Choice {
  id: Id
  title: string
  /** Where it lives: its ledger's name, the tray or the couch. */
  where: string
}

// ---- how it may be written ----

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const ORDINAL_WORDS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth']
/** The day a word or two says: "eighth", "8th", "twenty second", "thirty first", "8". */
export function dayOf(words: string): number | null {
  const [a, b] = words.split(' ')
  const ones = ORDINAL_WORDS.indexOf(b ?? a) + 1
  const n = /^\d{1,2}(?:st|nd|rd|th)?$/.test(words) ? parseInt(words, 10) : b ? (/^(?:20|twenty)$/.test(a) && ones && ones < 10 ? 20 + ones : /^(?:30|thirty)$/.test(a) && ones === 1 ? 31 : 0) : a === 'thirtieth' ? 30 : ones
  return n > 0 && n < 32 ? n : null
}
const MONTH_FIRST = new RegExp(`\\b(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')}) (?:the )?(\\S+(?: \\S+)?)`)
const DAY_FIRST = new RegExp(`(?:\\bthe )?\\b(\\S+(?: \\S+)?) (?:of )?(${MONTHS.join('|')})\\b`)
/** A day of the year as a title may write it, "december eighth" as "12/8", "dec 8" and the like. */
function dated(digits: string): string[] {
  for (const re of [MONTH_FIRST, DAY_FIRST]) {
    const m = digits.match(re)
    if (!m) continue
    const [month, words] = re === MONTH_FIRST ? [m[1], m[2]] : [m[2], m[1]]
    const two = words.split(' ')
    for (const said of re === MONTH_FIRST ? [words, two[0]] : [words, two.at(-1)!]) {
      const day = dayOf(said)
      if (!day) continue
      const i = MONTHS.findIndex((x) => x.startsWith(month.slice(0, 3)))
      const whole = re === MONTH_FIRST ? m[0].slice(0, m[0].length - words.length + said.length) : m[0].slice(m[0].indexOf(said))
      return [`${i + 1}/${day}`, `${MONTHS[i]} ${day}`, `${MONTHS[i].slice(0, 3)} ${day}`].map((as) => digits.replace(whole, as))
    }
  }
  return []
}

/**
 * The ways a title may write these words, as they are searched for: as heard; its numbers as digits, as words or as
 * Roman numerals; a number run into a word or off it ("gta6", "mayor 21"); two numbers in a row as a date, a time or one
 * number ("twelve eight", "one on one", "twenty twenty six"); a day of a month; letters said one by one.
 */
function spellings(words: string): string[] {
  const digits = digitsOf(words)
  const apart = digits.replace(/(\p{L})(\d+)(?= |$)/gu, '$1 $2')
  const as = (list: string[]) => apart.split(' ').map((w) => (/^\d+$/.test(w) && list[+w]) || w).join(' ')
  const out = [digits, words, as(NUMBER_WORDS), as(ROMAN), apart, apart.replace(/(?<=\p{L}) (?=\d)|(?<=\d) (?=\p{L}(?: |$))/gu, '')]
  const TWO = /(?<![^ ])(\d{1,2}) (?:slash |on |to )?(\d{1,2})(?= |$)/
  if (TWO.test(apart)) for (const seam of ['/', ':', '']) out.push(apart.replace(TWO, `$1${seam}$2`))
  else out.push(apart.replace(/(?<![^ ])(1[0-2]|[1-9])(\d\d)(?= |$)/, '$1/$2'))
  out.push(...dated(digits))
  for (const x of [...out]) out.push(x.replace(/(?<![^ ])\p{L}(?: \p{L}(?![^ ]))+/gu, (m) => m.replace(/ /g, '')))
  return [...new Set(out)]
}

// ---- tasks ----

export const idOf = (f: FoundTask): Id => (f.kind === 'entry' ? f.entry.id : f.item.id)
export const titleOf = (f: FoundTask): string => (f.kind === 'entry' ? f.entry.title : f.item.title)

export function choiceOf(s: MayorlyState, f: FoundTask): Choice {
  const where = f.kind === 'leisure' ? 'Couch' : f.entry.ledgerId ? (s.ledgers.find((l) => l.id === f.entry.ledgerId)?.name ?? 'Tray') : 'Tray'
  return { id: idOf(f), title: titleOf(f), where }
}

/** An open entry or a couch item still on the list, by id. */
export function foundById(s: MayorlyState, id: Id): FoundTask | null {
  const entry = s.entries.find((e) => e.id === id && e.doneAt === null)
  if (entry) return { kind: 'entry', entry }
  const item = s.leisure.find((l) => l.id === id && l.archivedAt === null)
  return item ? { kind: 'leisure', item } : null
}

/** Folded, with numbers as digits and a leading "the" dropped: how a name and a title are compared. */
export const key = (text: string) => digitsOf(foldSearch(text)).replace(/^the /, '')
/** The ways a name may be written, each as a title's `key` is. */
export const ways = (name: string) => [...new Set(spellings(foldSearch(name)).map((x) => x.replace(/^the /, '')))]
export const isTitle = (title: string, name: string) => ways(name).includes(key(title))
/** Whether a title starts with this, no number of its cut in two: "chapter 2" does not begin "Chapter 21". */
const begins = (title: string, q: string) => title.startsWith(q) && !/^\d\d/.test(q.slice(-1) + title.slice(q.length))
export const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? []

/** Where a task lives, as findTasks searches it: its ledger's name and code, the tray, or the couch. */
export function homeOf(s: MayorlyState, f: FoundTask): string {
  if (f.kind === 'leisure') return 'couch leisure'
  const l = s.ledgers.find((x) => x.id === f.entry.ledgerId)
  return l ? key(`${l.name} ${l.code}`) : 'tray'
}

/** Whether two folded texts put different numbers to the same thing: "day 3" and "day 2 of 3", "pack 2 boxes" and "pack 3 boxes". */
function otherNumber(a: string, b: string): boolean {
  const beside = (text: string) => {
    const by = new Map<string, Set<string>>()
    text.split(' ').forEach((n, i, all) => {
      if (!/^\d/.test(n)) return
      for (const word of [i > 0 && `${all[i - 1]} _`, i < all.length - 1 && `_ ${all[i + 1]}`]) if (word) by.set(word, (by.get(word) ?? new Set()).add(n))
    })
    return by
  }
  const there = beside(b)
  return [...beside(a)].some(([word, ns]) => there.has(word) && [...ns].some((n) => !there.get(word)!.has(n)))
}

/**
 * The tasks these words could mean, best first, however the numbers in them are written. A number says
 * which one: "chapter three" is never Chapter 2, nor "day 3" Day 2 of 3.
 */
export function matchesFor(s: MayorlyState, words: string): FoundTask[] {
  const seen = new Set<Id>()
  const out: FoundTask[] = []
  for (const q of spellings(words)) {
    const said = key(q)
    // Letters said one by one are a word: apart, each would be found at the start of any.
    const letters = q.match(/(?<![^ ])\p{L}(?: \p{L}(?![^ ]))+/u)?.[0]
    // And a numeral: the I that "one" may be is not the start of IEM.
    const numerals = q.split(' ').filter((w) => /^[ivx]$/.test(w))
    for (const f of findTasks(s, q, 20)) {
      if (seen.has(idOf(f))) continue
      const title = key(titleOf(f))
      if (letters && !` ${title} `.includes(` ${letters} `)) continue
      if (numerals.some((w) => !foldSearch(titleOf(f)).split(' ').includes(w))) continue
      const there = numbersIn(`${title} ${homeOf(s, f)}`)
      if (!numbersIn(said).every((n) => there.includes(n)) || otherNumber(said, title)) continue
      seen.add(idOf(f))
      out.push(f)
    }
  }
  return out
}

/**
 * The one task the words mean, when they settle it: the only match, the only title that is the
 * words exactly, or the only title that starts with them (findTasks' first tier). Otherwise null,
 * and the person chooses.
 */
function settle(words: string, matches: FoundTask[]): FoundTask | null {
  if (matches.length === 1) return matches[0]
  const exact = matches.filter((f) => isTitle(titleOf(f), words))
  if (exact.length === 1) return exact[0]
  const starts = matches.filter((f) => ways(words).some((q) => begins(key(titleOf(f)), q)))
  return starts.length === 1 ? starts[0] : null
}

/** What a name comes to: one task, the one already on the desk, several to choose from, or nothing. */
export type Named = { kind: 'one'; task: FoundTask } | { kind: 'already'; task: FoundTask } | { kind: 'many'; tasks: FoundTask[] } | { kind: 'none' }

/**
 * The task a person means by a name said to voice ("Baldur's Gate three", "the stream"). The one on the
 * desk is no place to switch to, so it counts only when nothing else has the name, or when the name is
 * its very title.
 */
export function taskNamed(s: MayorlyState, name: string): Named {
  const words = foldSearch(name)
  if (!words) return { kind: 'none' }
  const found = matchesFor(s, words)
  // Whole words beat a part of one and a slip of a letter: "the report" is Quarterly report, and never Repot the plants.
  const held = found.filter((f) => titled(titleOf(f), words, homeOf(s, f)))
  return meantBy(s, words, held.length ? held : found)
}

/** Of the tasks a name fits, the one it means. */
export function meantBy(s: MayorlyState, words: string, all: FoundTask[]): Named {
  const desk = onDeskId(s)
  const exact = all.filter((f) => isTitle(titleOf(f), words))
  if (exact.length === 1 && idOf(exact[0]) === desk) return { kind: 'already', task: exact[0] }
  const others = all.filter((f) => idOf(f) !== desk)
  if (others.length === 0) return all.length ? { kind: 'already', task: all[0] } : { kind: 'none' }
  const one = settle(words, others)
  return one ? { kind: 'one', task: one } : { kind: 'many', tasks: others }
}

export const SPACELESS = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/u

/** Whether a word one of them marks, "C++" or "C#", stands in the other without that mark: another name, though a search drops both. */
function otherMark(a: string, b: string): boolean {
  const marks = (text: string) => new Map([...text.toLowerCase().matchAll(/(\p{L}+)([+#]+)/gu)].map((m) => [m[1], m[2]]))
  const differs = (x: string, y: string) => [...marks(x)].some(([w, m]) => key(y).split(' ').includes(w) && marks(y).get(w) !== m)
  return differs(a, b) || differs(b, a)
}

let segmenter: Intl.Segmenter | null = null
/** Where the words of a text with no spaces begin and end. */
const seamsOf = (text: string): Set<number> => new Set([0, text.length, ...[...(segmenter ??= new Intl.Segmenter('zh', { granularity: 'word' })).segment(text)].map((x) => x.index)])

/**
 * Whether a run of Chinese or Japanese stands in the text as words of its own: "日语" is not in "明日语音", nor "作业三"
 * in "作业三十". `anywhere`: wherever its characters do, since where a word begins with no space before it is a guess.
 */
function standsIn(text: string, run: string, anywhere: boolean, seams: (text: string) => Set<number>): boolean {
  const NUMERAL = /[零〇一二两三四五六七八九十百千万]/
  for (let i = text.indexOf(run); i >= 0; i = text.indexOf(run, i + 1)) {
    const end = i + run.length
    const goesOn = [[i - 1, i], [end - 1, end]].some((pair) => pair.every((n) => NUMERAL.test(text[n] ?? '')))
    if (!goesOn && (anywhere || (seams(text).has(i) && seams(text).has(end)))) return true
  }
  return false
}

/** Small words a title may lack: "review the lease" is "Review lease renewal". Not "in" and "on", which can be all that tells two apart. */
const UNSAID = /^(?:the|my|an|to|for|of|and|at|with)$/

/**
 * Whether a title holds a name: every word of it is a word of the title, but for an article or the like that is not
 * its last word ("Part A" is not "Part B", nor is "turn on" "turn off"), and for where the task lives, said at the
 * end ("the report in work") or before its whole title ("work report"). No typo, no missing word and no word
 * inside another ("rest" is not in "Restaurant booking"), but "follow up" is "follow-up", a plural is its
 * singular when that is no other word ("news" is not two of "new"), and Chinese and Japanese, written with no
 * spaces, may stand anywhere a word begins and ends (`anywhere`: or in the middle of what looks like one).
 */
export function titled(title: string, name: string, home = '', anywhere = false): boolean {
  return !otherMark(title, name) && ways(name).some((q) => holds(key(title), q, home, anywhere))
}

export const plural = (one: string, many: string) => one.length > 2 && many !== 'news' && (many === `${one}s` || (/(?:s|x|z|ch|sh|o)$/.test(one) && many === `${one}es`))
/** One word of a title and one that was said: the same, or the other's plural. */
export const sameWord = (a: string, b: string) => a === b || plural(a, b) || plural(b, a)

function holds(t: string, q: string, home: string, anywhere: boolean): boolean {
  if (otherNumber(q, t)) return false
  // Each text's once: a name of many words asks of them over and over.
  const known = new Map<string, Set<number>>()
  const seams = (text: string) => known.get(text) ?? known.set(text, seamsOf(text)).get(text)!
  const has = (text: string, w: string) => (SPACELESS.test(w) ? standsIn(text, w, anywhere, seams) : text.split(' ').some((x) => sameWord(x, w)))
  const said = q.split(' ')
  const place = (words: string[]) => words.length > 0 && words.some((w) => has(home, w)) && words.every((w) => /^(?:the|my)$/.test(w) || has(home, w))
  if (said.some((_, i) => place(said.slice(0, i)) && said.slice(i).join(' ') === t)) return true
  const lives = said.findIndex((w, i) => i > 0 && /^(?:in|on|at|from|under|for)$/.test(w) && place(said.slice(i + 1)))
  const words = lives < 0 ? said : said.slice(0, lives)
  // "Write a letter" is "Write letter to Bob", but "plan a trip" is not "Plan B trip", nor is the A of a Chinese name an article.
  const letter = t.split(' ').some((x) => /^(?:[b-z]|\d+)$/.test(x) && !words.includes(x))
  const small = (w: string, i: number) => i < words.length - 1 && (w === 'a' ? !letter && !SPACELESS.test(words[i + 1]) : UNSAID.test(w))
  if (words.some((w, i) => !small(w, i) && has(t, w)) && words.every((w, i) => has(t, w) || small(w, i))) return true
  const run = q.replace(/ /g, '')
  const parts = t.split(' ')
  return parts.some((_, i) => parts.slice(i).some((_x, n) => parts.slice(i, i + n + 1).join('') === run))
}

/** Said of a task and not its name: "the resume task", "working on the resume". */
export const ABOUT = /^(?:task|entry|game|thing|item|doing|going|playing|working)$/

/**
 * Open tasks with a word that begins as one of these does ("taxes", "Tax return"), or for Chinese and Japanese two
 * characters in a row, or whose first letters they are ("BG3"), the most alike first.
 */
function alike(s: MayorlyState, words: string): FoundTask[] {
  const said = searchWords(key(words)).filter((w) => !ABOUT.test(w))
  const runs = said.filter((w) => SPACELESS.test(w)).flatMap((w) => [...w].slice(1).map((c, i) => `${[...w][i]}${c}`))
  const begins = (a: string, b: string) => {
    const n = Math.min(4, a.length, b.length)
    return n > 2 && !/^\d/.test(a) && a.slice(0, n) === b.slice(0, n)
  }
  return findTasks(s, '', 500).map((f) => {
    const title = key(titleOf(f))
    const first = title.split(' ').map((x) => (/^\d/.test(x) ? x : x[0])).join('')
    const n = said.filter((w) => title.split(' ').some((x) => begins(w, x))).length + runs.filter((r) => title.includes(r)).length
    return { f, n: first.length > 1 && said.includes(first) ? n + 1 : n }
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.f)
}

/** The ledger this is the name or the code of, said on its own or as time in it ("back to work", "ledger time in Garden"). */
function ledgerCalled(s: MayorlyState, words: string): Ledger | null {
  const name = key(words.replace(/^(?:back to |ledger time (?:in|on) |time (?:in|on) )/, '').replace(/ ledger$/, '')).replace(/^my /, '')
  return s.ledgers.find((l) => key(l.name) === name || foldSearch(l.code) === name) ?? null
}

/**
 * What a name an agent passed on comes to: as `Named`, or `ledger`, one whose name it is, with its open entries, or
 * `near`, only tasks somewhat like it. `also`: others whose title holds the name too, though only one begins with it.
 */
export type Asked = (Named & { also?: FoundTask[] }) | { kind: 'ledger'; ledger: Ledger; tasks: FoundTask[] } | { kind: 'near'; tasks: FoundTask[] }

/**
 * The task a person means by a name they gave an AI agent (the connector's mayorly_start). Nobody sees what
 * was found before it starts, and a model spells names right, so only a title that holds the whole name
 * settles it; "Email Sarah" never starts "Email Mike". The task on the desk counts like any other: sending the
 * agent the prompt may just have put it there (the AI prompt rule).
 */
export function taskAsked(s: MayorlyState, name: string): Asked {
  const words = foldSearch(name)
  if (!words) return { kind: 'none' }
  const all = matchesFor(s, words)
  const held = all.filter((f) => titled(titleOf(f), name, homeOf(s, f)))
  const exact = held.filter((f) => isTitle(titleOf(f), words))
  const ledger = exact.length ? null : ledgerCalled(s, words)
  if (ledger) return { kind: 'ledger', ledger, tasks: openFlow(s).filter((e) => e.ledgerId === ledger.id).map((entry) => ({ kind: 'entry', entry })) }
  if (!held.length) {
    const tasks = [...all, ...alike(s, words).filter((f) => !all.some((x) => idOf(x) === idOf(f)))]
    return tasks.length ? { kind: 'near', tasks } : { kind: 'none' }
  }
  // Where words are cut in Chinese is a guess: a title with the name's characters anywhere may be the one meant.
  const maybe = exact.length ? [] : all.filter((f) => !held.includes(f) && titled(titleOf(f), name, homeOf(s, f), true))
  if (maybe.length) return { kind: 'many', tasks: [...held, ...maybe] }
  const first = held.filter((f) => ways(words).some((q) => `${key(titleOf(f))} `.startsWith(`${q} `)))
  const one = [exact, held, first].find((x) => x.length === 1)?.[0]
  if (!one) return { kind: 'many', tasks: exact.length > 1 ? exact : held }
  const also = exact.length ? [] : held.filter((f) => f !== one)
  return { kind: idOf(one) === onDeskId(s) ? 'already' : 'one', task: one, ...(also.length ? { also } : {}) }
}

/** A task as a list offers it: its id, its title and where it lives. */
export const offered = (s: MayorlyState, f: FoundTask): Choice => choiceOf(s, f)
