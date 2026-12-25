// The little Markdown an AI writes an answer in (ask.ts), read into pieces a page can show without ever taking HTML
// from it, also while the answer is still being written: a star that has no other yet is bold already.

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'code'; text: string }
  | { t: 'b'; of: Inline[] }
  | { t: 'i'; of: Inline[] }
  | { t: 'link'; href: string; of: Inline[] }
  | { t: 'br' }

export type Block =
  | { t: 'p'; of: Inline[] }
  | { t: 'h'; of: Inline[] }
  | { t: 'code'; text: string }
  | { t: 'list'; start: number | null; items: Block[][] }
  | { t: 'quote'; of: Block[] }
  | { t: 'table'; rows: Inline[][][] }

const ESCAPED = /^\\([\\`*_{}[\]()#+\-.!|>~$])/
const LINK = /^\[((?:[^[\]\\]|\\.|\[[^[\]]*\])*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))*)>?(?:\s+"[^"]*")?\s*\)/
/** One that is still being written: its words count, its address is not all there. */
const HALF_LINK = /^\[((?:[^[\]\\]|\\.)*)(?:\](?:\([^)]*)?)?$/
/** An address by itself. What stands behind it is no part of it: the end of a sentence, a bracket it did not open, words in a script that puts no space between. */
const BARE = /^https?:\/\/(?:[\w~!$&'*+,;=:@%/?#.-]|\([\w~!$&'*+,;=:@%/?#.-]*\)|(?<=[/=_\p{Lo}-])\p{Lo})*(?:[\w~$&+=@%/#-]|\([\w~!$&'*+,;=:@%/?#.-]*\)|(?<=[/=_\p{Lo}-])\p{Lo})(?<![*_])/u

const webLink = (href: string) => /^https?:\/\//i.test(href)
const wordy = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)

/** Words with their bold, code and links. `open`: more of it is still to come. `linked`: they are a link's own words. */
export function inlineOf(text: string, open = false, linked = false): Inline[] {
  const out: Inline[] = []
  const put = (s: string) => {
    const last = out.at(-1)
    if (last?.t === 'text') last.text += s
    else if (s) out.push({ t: 'text', text: s })
  }
  let i = 0
  while (i < text.length) {
    const rest = text.slice(i)
    const c = rest[0]
    const esc = c === '\\' ? ESCAPED.exec(rest) : null
    if (esc) {
      put(esc[1])
      i += 2
      continue
    }
    if (c === '\n') {
      out.push({ t: 'br' })
      i++
      continue
    }
    if (c === '`') {
      const n = /^`+/.exec(rest)![0].length
      const end = text.indexOf('`'.repeat(n), i + n)
      if (end > 0 || open) {
        const code = text.slice(i + n, end > 0 ? end : undefined)
        if (code.trim()) out.push({ t: 'code', text: code.trim() })
        i = end > 0 ? end + n : text.length
        continue
      }
    }
    if (c === '[') {
      const m = LINK.exec(rest)
      if (m) {
        const of = inlineOf(m[1], false, true)
        if (webLink(m[2])) out.push({ t: 'link', href: m[2], of })
        else out.push(...of)
        i += m[0].length
        continue
      }
      const half = open ? HALF_LINK.exec(rest) : null
      if (half) {
        out.push(...inlineOf(half[1], true, true))
        break
      }
    }
    if (c === 'h' && !linked && !(/[\p{Script=Latin}\p{N}]/u.test(text[i - 1] ?? ''))) {
      const m = BARE.exec(rest)
      if (m) {
        out.push({ t: 'link', href: m[0], of: [{ t: 'text', text: m[0].replace(/^https?:\/\/(?:www\.)?/, '') }] })
        i += m[0].length
        continue
      }
    }
    if (c === '*' || c === '_') {
      const n = rest[1] === c ? 2 : 1
      const mark = c.repeat(n)
      const after = rest[n]
      // A star between figures or before a space is one, and a line inside a word is a part of it.
      if (after && !/\s/.test(after) && after !== c && !(c === '_' ? wordy(text[i - 1]) : /\d/.test(text[i - 1] ?? '') && /\d/.test(after))) {
        const end = closing(text, i + n, mark)
        if (end > 0 || (open && !text.slice(i + n).includes('\n'))) {
          const of = inlineOf(text.slice(i + n, end > 0 ? end : undefined), open && end < 0, linked)
          if (of.length) out.push({ t: n === 2 ? 'b' : 'i', of })
          i = end > 0 ? end + n : text.length
          continue
        }
      }
      // The first half of what will be bold.
      if (open && rest.length <= 2 && /^[*_]+$/.test(rest)) break
    }
    put(c)
    i++
  }
  return out
}

/** Where a mark closes: not after a space, and not one of two. */
function closing(text: string, from: number, mark: string): number {
  for (let i = from; (i = text.indexOf(mark, i)) >= 0; i++) {
    if (text[i - 1] === '\\' || /\s/.test(text[i - 1])) continue
    if (mark.length === 1 && (text[i + 1] === mark || text[i - 1] === mark)) {
      i++
      continue
    }
    if (mark[0] === '_' && wordy(text[i + mark.length])) continue
    return i
  }
  return -1
}

const FENCE = /^ {0,3}(```+|~~~+)/
const ITEM = /^(\s*)(?:[-*+•]|(\d{1,4})[.)])\s+/
const HEAD = /^ {0,3}#{1,6}\s+/
const RULE = /^ {0,3}(?:-\s*){3,}$|^ {0,3}(?:\*\s*){3,}$|^ {0,3}(?:_\s*){3,}$/
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((x) => x.trim())

/** The blocks of an answer. `open`: it is still being written. */
export function blocksOf(text: string, open = false): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: Block[] = []
  let i = 0
  /** Whether what ends on this line may go on. */
  const goes = (to: number) => open && to >= lines.length
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim() || RULE.test(line)) {
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      let j = i + 1
      while (j < lines.length && !lines[j].trim().startsWith(fence[1])) j++
      out.push({ t: 'code', text: lines.slice(i + 1, j).join('\n') })
      i = j + 1
      continue
    }
    if (HEAD.test(line)) {
      out.push({ t: 'h', of: inlineOf(line.replace(HEAD, '').replace(/\s+#+\s*$/, ''), goes(i + 1)) })
      i++
      continue
    }
    if (/^ {0,3}>/.test(line)) {
      let j = i
      while (j < lines.length && /^ {0,3}>/.test(lines[j])) j++
      out.push({ t: 'quote', of: blocksOf(lines.slice(i, j).map((l) => l.replace(/^ {0,3}> ?/, '')).join('\n'), goes(j)) })
      i = j
      continue
    }
    if (line.includes('|') && /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/.test(lines[i + 1] ?? '')) {
      let j = i + 2
      while (j < lines.length && lines[j].includes('|') && lines[j].trim()) j++
      out.push({ t: 'table', rows: [line, ...lines.slice(i + 2, j)].map((l) => cells(l).map((x) => inlineOf(x))) })
      i = j
      continue
    }
    const item = ITEM.exec(line)
    if (item) {
      const items: string[][] = []
      const deep = item[1].length
      let j = i
      for (; j < lines.length; j++) {
        const l = lines[j]
        const m = ITEM.exec(l)
        if (m && m[1].length <= deep + 1 && !!m[2] === !!item[2]) items.push([l.slice(m[0].length)])
        // Its next line, or a list within it; an empty line ends the list unless it goes on after that.
        else if (/^\s+\S/.test(l)) items.at(-1)!.push(l.replace(new RegExp(`^\\s{1,${deep + 4}}`), ''))
        else if (!l.trim() && (ITEM.exec(lines[j + 1] ?? '') || /^\s{2,}\S/.test(lines[j + 1] ?? ''))) items.at(-1)!.push('')
        else if (l.trim() && !m && !HEAD.test(l) && !FENCE.test(l) && lines[j - 1]?.trim()) items.at(-1)!.push(l)
        else break
      }
      const start = item[2] ? Number(item[2]) : null
      out.push({ t: 'list', start, items: items.map((x, k) => blocksOf(x.join('\n'), k === items.length - 1 && goes(j))) })
      i = j
      continue
    }
    let j = i + 1
    while (j < lines.length && lines[j].trim() && !FENCE.test(lines[j]) && !HEAD.test(lines[j]) && !ITEM.test(lines[j]) && !/^ {0,3}>/.test(lines[j]) && !RULE.test(lines[j])) j++
    const of = inlineOf(lines.slice(i, j).map((l) => l.trim()).join('\n'), goes(j))
    if (of.length) out.push({ t: 'p', of })
    i = j
  }
  return out
}

const plainInline = (of: Inline[]): string => of.map((x) => (x.t === 'br' ? ' ' : 'text' in x ? x.text : plainInline(x.of))).join('')
/** The same without the numbers that lead to where it was read. */
const saidInline = (of: Inline[]): string => of.map((x) => (x.t === 'br' ? ' ' : 'text' in x ? x.text : ((words) => (x.t === 'link' && /^\[?\^?\d+\]?$/.test(words) ? '' : words))(saidInline(x.of)))).join('')

/** What a voice says of it, one sentence or so at a time; code and tables are for the eye. */
export function sentencesOf(text: string): string[] {
  const said = (b: Block): string[] => {
    if (b.t === 'code' || b.t === 'table') return []
    if (b.t === 'quote') return b.of.flatMap(said)
    if (b.t === 'list') return b.items.flatMap((x, i) => x.flatMap(said).map((s, k) => (k === 0 && b.start !== null ? `${b.start + i}: ${s}` : s)))
    return split(saidInline(b.of).replace(/\s+/g, ' ').trim())
  }
  return blocksOf(text).flatMap(said)
}

const LONG = 220
/** At the ends of sentences, never after a figure, an initial or a short form. */
function split(text: string): string[] {
  const parts = text.split(/(?<=[.!?]["'”’)]?)(?<!\b(?:\p{Lu}|e\.g|i\.e|etc|vs|approx|Dr|Mr|Mrs|Ms|St|No|U\.S)\.)\s+(?=["'“‘(]?[\p{Lu}\p{Lo}\d])|(?<=[。！？][”’）]?)(?![”’）])/u).filter((x) => /[\p{L}\p{N}]/u.test(x))
  return parts.flatMap((p) => (p.length <= LONG ? [p] : p.match(/.{1,220}(?:[,;:]\s|\s|$)/g)?.map((x) => x.trim()) ?? [p]))
}
