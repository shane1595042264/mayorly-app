import type { BuildNotes } from './bridge'

// The same file supplies the app bundles and the release (scripts/news.mjs). Keep this module usable by Node alone.
export const COMPUTERS = ['mac', 'windows', 'linux'] as const
export const PHONE_PAGE = ['iphone', 'duo', 'android', 'web', 'watch'] as const
export const EVERYONE = [...COMPUTERS, ...PHONE_PAGE, 'vision'] as const
export type Audience = typeof EVERYONE[number]
export type Computer = typeof COMPUTERS[number]

/** The base wording goes to `to`. A device's own wording also includes it in the audience. */
export interface NewsLine {
  text: string
  to: Audience[]
  words: Partial<Record<Audience, string>>
}
export interface NewsSection {
  title: NewsLine
  lines: NewsLine[]
}

export const NEWS_MOST = 8
export const AGAIN = 3

function names(raw: string): readonly Audience[] {
  const name = raw.trim()
  if (name === 'computers') return COMPUTERS
  if (name === 'phones') return ['iphone', 'android']
  if (name === 'all') return EVERYONE
  const known = EVERYONE.find((n) => n === name)
  if (!known) throw new Error(`Unknown news audience "${name}"`)
  return [known]
}

function parseLine(raw: string, usual: readonly Audience[]): NewsLine {
  const [plain, ...comments] = raw.split('<!--')
  const text = plain.trim()
  const to = new Set<Audience>()
  const words: NewsLine['words'] = {}
  for (const part of comments) {
    const end = part.indexOf('-->')
    if (end < 0 || part.slice(end + 3).trim()) throw new Error(`Bad news comment in "${raw}"`)
    const comment = part.slice(0, end)
    const colon = comment.indexOf(':')
    const list = colon < 0 ? comment : comment.slice(0, colon)
    const other = colon < 0 ? null : comment.slice(colon + 1).trim()
    if (other === '') throw new Error(`Missing news wording in "${raw}"`)
    for (const name of list.split(',').flatMap(names)) {
      if (other) words[name] = other
      else to.add(name)
    }
  }
  return { text, to: text ? [...(to.size ? to : usual)] : [], words }
}

/** The number in front of the title belongs to scripts/version.mjs. An unmarked title goes with its lines. */
export function parseSections(md: string): NewsSection[] {
  const out: NewsSection[] = []
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('## ')) out.push({ title: parseLine(line.slice(3).replace(/^\d+\.\d+ /, ''), EVERYONE), lines: [] })
    else if (line.startsWith('- ')) out.at(-1)?.lines.push(parseLine(line.slice(2), COMPUTERS))
  }
  return out
}

/** Leave the other apps' words out of a bundle. Count sections only after dropping the empty ones. */
export function newest(sections: NewsSection[], forWhom: readonly Audience[] = EVERYONE): NewsSection[] {
  const keep = (line: NewsLine): NewsLine => {
    const to = line.to.filter((name) => forWhom.includes(name) && !line.words[name])
    const words: NewsLine['words'] = {}
    for (const name of forWhom) if (line.words[name]) words[name] = line.words[name]
    return { text: to.length ? line.text : '', to, words }
  }
  const out: NewsSection[] = []
  for (const section of sections) {
    const lines = section.lines.map(keep).filter((l) => l.text || Object.keys(l.words).length)
    if (lines.length) out.push({ title: keep(section.title), lines })
    if (out.length === NEWS_MOST) break
  }
  return out
}

/** One wording per line, even on an iPhone that is also a Duo or has a watch. */
export function wordsFor(line: NewsLine, me: readonly Audience[]): string {
  const here = me.includes('duo') ? ['duo', 'iphone', ...me] as const : me
  for (const name of here) {
    const words = line.words[name]
    if (words) return words
  }
  return line.to.some((name) => here.includes(name)) ? line.text : ''
}

export function newsFor(sections: NewsSection[], me: readonly Audience[]): BuildNotes[] {
  const say = (line: NewsLine) => wordsFor(line, me)
  return sections.map(({ title, lines }) => ({ title: say(title), lines: lines.map(say).filter(Boolean) })).filter((n) => n.lines.length)
}

/** A line by a few letters of its own, to remember that it was read. */
export function markOf(line: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < line.length; i++) h = Math.imul(h ^ line.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}
export const marksOf = (news: BuildNotes[]): string[] => news.flatMap((n) => n.lines.map(markOf))

/** Keep earlier marks too. A folded phone may have already shown a line while unfolded. */
export const remembered = (seen: string[] | null, news: BuildNotes[]) => [...new Set([...(seen ?? []), ...marksOf(news)])]

/** Older notes.json held only a commit (seen or commit). The phone keeps the array itself. */
export function seenMarks(value: unknown): string[] | null {
  const marks = value && typeof value === 'object' && 'marks' in value ? value.marks : value
  return Array.isArray(marks) && marks.every((m) => typeof m === 'string') ? marks : null
}

/** Before marks, only the newest section counts. A repeated line goes under its newest title. */
export function unread(news: BuildNotes[], seen: string[] | null): BuildNotes[] {
  const known = new Set(seen)
  const fresh = (line: string) => {
    const mark = markOf(line)
    if (known.has(mark)) return false
    known.add(mark)
    return true
  }
  return (seen ? news : news.slice(0, 1)).map((n) => ({ title: n.title, lines: n.lines.filter(fresh) })).filter((n) => n.lines.length)
}
