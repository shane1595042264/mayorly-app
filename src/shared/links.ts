// The addresses in what somebody wrote, in a title, a note or a checklist (pure): where each begins and ends, whether it may
// be opened at all, and what is shown of it. A page makes elements of the pieces and never HTML of the words
// (renderer/src/lib/Linked.tsx).

export type Piece = { t: 'text'; text: string } | { t: 'link'; href: string; text: string }

/** What may be opened: a page, a mail to somebody, and Mayorly itself (deeplink.ts). Never javascript, a file, or another app's own. */
const OPENS = new Set(['http:', 'https:', 'mailto:', 'mayorly:'])
/** What stands behind an address is no part of it: the end of a sentence, a bracket it did not open, words in a script that puts no space between. As in an AI's answer (markdown.ts). */
const BODY = String.raw`(?:[\w~!$&'*+,;=:@%/?#.|-]|\([\w~!$&'*+,;=:@%/?#.|-]*\)|(?<=[/=_\p{Lo}-])\p{Lo})*(?:[\w~$&+=@%/#-]|\([\w~!$&'*+,;=:@%/?#.|-]*\)|(?<=[/=_\p{Lo}-])\p{Lo})`
const ADDRESS = new RegExp(String.raw`(?<![\p{Script=Latin}\p{N}])(?:https?:\/\/|mayorly:\/\/|mailto:)${BODY}`, 'giu')

/** The address as it is opened, or null for one that is not: whoever opens a link asks this first, wherever it came from. */
export function openable(raw: string): string | null {
  // A tab or a line in the middle is left out by every reader of addresses, which makes another one of it.
  if (raw.length > 8000 || /[\p{Cc}\s]/u.test(raw)) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (!OPENS.has(u.protocol)) return null
  if (u.protocol === 'mailto:') return /^[^@?]+@[^@?]+/.test(u.pathname) ? u.href : null
  return u.hostname ? u.href : null
}

/** The words, and the addresses among them. */
export function piecesOf(text: string): Piece[] {
  const out: Piece[] = []
  let from = 0
  for (const m of text.matchAll(ADDRESS)) {
    if (!openable(m[0])) continue
    if (m.index > from) out.push({ t: 'text', text: text.slice(from, m.index) })
    out.push({ t: 'link', href: m[0], text: m[0] })
    from = m.index + m[0].length
  }
  if (from < text.length || !out.length) out.push({ t: 'text', text: text.slice(from) })
  return out
}

/** Each address in these, once, in the order they stand. */
export const linksIn = (...texts: (string | null | undefined)[]): string[] => [...new Set(texts.flatMap((t) => (t ? piecesOf(t) : []).flatMap((p) => (p.t === 'link' ? [p.href] : []))))]

/** The path as a person reads it, but not where that would hide what it is: a letter that turns the line round, a space, a slash that was none. */
const readable = (path: string) => path.replace(/(?:%[0-9a-f]{2})+/gi, (x) => {
  try {
    const said = decodeURIComponent(x)
    return /^[\p{L}\p{M}\p{N}]+$/u.test(said) ? said : x
  } catch {
    return x
  }
})
/** Cut in the middle: whose page it is stands first, which one of theirs last. */
const middle = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, Math.ceil(max * 0.6) - 1)}…${text.slice(-Math.floor(max * 0.4))}`)

/** An address as it is shown: "example.com/garden/ferns", a mail's own, or what a link of Mayorly's does. */
export function linkName(href: string, max = 60): string {
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return middle(href, max)
  }
  if (u.protocol === 'mailto:') return middle(readable(u.pathname), max)
  if (u.protocol === 'mayorly:') {
    // A task goes by its id there, which says nothing to anybody.
    const on = ['tab', 'ledger', 'title', 'text'].map((k) => u.searchParams.get(k)).find(Boolean) ?? (u.hostname === 'task' || u.searchParams.has('task') ? 'a task' : '')
    return middle(`Mayorly: ${[u.hostname === 'task' ? 'open' : u.hostname || 'link', on].filter(Boolean).join(' ')}`, max)
  }
  // What tells two pages of one site apart may be the question alone: a video, a search.
  const path = `${readable(u.pathname).replace(/\/+$/, '')}${u.pathname.length < 12 && u.search.length > 1 ? readable(u.search) : ''}`
  return middle(`${u.host.replace(/^www\./, '')}${path}`, max)
}

/** The address, where a title is that and nothing else. */
export function onlyLink(title: string): string | null {
  const [p, ...more] = piecesOf(title.trim())
  return p?.t === 'link' && !more.length ? p.href : null
}
/** A title as it is shown where nothing in it can be pressed: one that is only an address by its site and page. */
export const titleShown = (title: string, max = 60): string => ((href) => (href ? linkName(href, max) : title))(onlyLink(title))
