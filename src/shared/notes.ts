import type { BuildNotes } from './bridge'

// What changed, read out of NOTES.md as a build is made (build-info.ts). A computer's card shows the top section. A
// phone's shows only what is new on a phone (MAYOR-92): a line that ends in <!-- phone --> goes along with it, one that
// ends in <!-- phone: other words --> in those words, and a line that is nothing but such a note is for phones alone. The
// same goes for a section's title. Neither note is ever seen: on GitHub it is a comment, and a computer's card drops it.
// The number in front of a title is the version that section came with (scripts/version.mjs), which the card says already.

const PHONE = /\s*<!--\s*phone(?::\s*([\s\S]*?))?\s*-->\s*$/
const plain = (line: string): string => line.replace(PHONE, '').trim()
/** What a line says on a phone; null for one that is for computers alone. */
const onPhone = (line: string): string | null => {
  const m = line.match(PHONE)
  return m ? (m[1] ?? '').trim() || plain(line) || null : null
}

/** Every `## ` section, the newest first, with its lines as they are written. */
function sections(md: string): BuildNotes[] {
  const out: BuildNotes[] = []
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('## ')) out.push({ title: line.slice(3).replace(/^\d+\.\d+ /, '').trim(), lines: [] })
    else if (line.startsWith('- ')) out.at(-1)?.lines.push(line.slice(2).trim())
  }
  return out
}

/** The first section, as a computer's card shows it. */
export function parseNotes(md: string): BuildNotes | null {
  const top = sections(md)[0]
  return top ? { title: plain(top.title), lines: top.lines.map(plain).filter(Boolean) } : null
}

/** So many of the newest sections with something for a phone go along with a phone's build. */
export const NEWS_MOST = 8

export function parseNews(md: string): BuildNotes[] {
  return sections(md)
    .map(({ title, lines }) => ({ title: onPhone(title) ?? plain(title), lines: lines.map(onPhone).filter((l): l is string => l !== null) }))
    .filter((n) => n.lines.length > 0)
    .slice(0, NEWS_MOST)
}

/** A line by a few letters of its own, to remember that it was read. */
export function markOf(line: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < line.length; i++) h = Math.imul(h ^ line.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}
export const marksOf = (news: BuildNotes[]): string[] => news.flatMap((n) => n.lines.map(markOf))

/**
 * What of it was not read here yet, however many builds were skipped. `seen`: the marks of the lines there were when the
 * card was last closed; null when there never was one, as on an app from before the card: that is told of the newest only.
 */
export function unread(news: BuildNotes[], seen: string[] | null): BuildNotes[] {
  if (!seen) return news.slice(0, 1)
  return news.map((n) => ({ title: n.title, lines: n.lines.filter((l) => !seen.includes(markOf(l))) })).filter((n) => n.lines.length > 0)
}
