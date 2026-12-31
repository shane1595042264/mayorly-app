import type { BuildNotes } from './bridge'
import { EVERYONE, marksOf, NEWS_MOST, newsFor, unread, type Computer, type NewsLine, type NewsSection } from './notes'

const QUESTION = 'Update now? Mayorly restarts and comes straight back.'

const audience = (name: unknown) => EVERYONE.some((n) => n === name)
const plain = (s: unknown) => typeof s === 'string' && !/<!--|-->|[\r\n]/.test(s)
function validLine(line: NewsLine): boolean {
  return !!line && plain(line.text) && Array.isArray(line.to) && line.to.every(audience) &&
    !!line.words && typeof line.words === 'object' && !Array.isArray(line.words) &&
    Object.entries(line.words).every(([name, words]) => audience(name) && plain(words) && words.trim())
}

/** A broken or different release's file cannot be taken for a release that has nothing to say. */
export function releaseNews(value: unknown, version: string): NewsSection[] | null {
  if (!value || typeof value !== 'object') return null
  const file = value as { version?: unknown; commit?: unknown; sections?: NewsSection[] }
  if (file.version !== version || typeof file.commit !== 'string' || !file.commit.trim()) return null
  if (!Array.isArray(file.sections) || file.sections.length > NEWS_MOST) return null
  for (const section of file.sections) {
    if (!section || !validLine(section.title) || !Array.isArray(section.lines) || !section.lines.length) return null
    if (!section.lines.every((l) => validLine(l) && ((l.text.trim() && l.to.length) || Object.keys(l.words).length))) return null
  }
  return file.sections
}

function short(line: string): string {
  if (line.length <= 140) return line
  const prefix = line.slice(0, 140)
  const at = prefix.lastIndexOf(' ')
  return (at > 0 ? prefix.slice(0, at) : prefix).trimEnd() + '…'
}

/** Null leaves the update for Later. Missing news leaves the usual question alone. */
export function updateDetail(sections: NewsSection[] | null, me: Computer, here: BuildNotes[], seen: string[] | null): string | null {
  if (!sections) return QUESTION
  const news = unread(newsFor(sections, [me]), [...marksOf(here), ...(seen ?? [])])
  const lines = news.flatMap((n) => n.lines)
  if (!lines.length) return null
  const preview = lines.slice(0, 3).map((line) => `• ${short(line)}`)
  if (lines.length > 3) preview.push(`And ${lines.length - 3} more.`)
  return preview.join('\n') + '\n\n' + QUESTION
}
