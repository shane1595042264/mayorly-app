// A pasted list, read as the things on it (pure): out of a note, a mail, a chat or a Markdown file. Whoever takes
// several lines at once goes by this one reader: the chore list, Capture, and the import of a file (shared/import).

/** What stands before a thing on a list, in whatever writing: a bullet or a number. */
const BULLET = String.raw`(?:[-*+\u2013\u2014]\s+|[\u2022\u00b7\u30fb\u25e6\u25aa\u25ab\u25cf\u25cb\u25a0\u25c6\u25c7\u2023\u2043\u2605\u2606]\s*)`
/** 1. 2) (3) and what Chinese lists have: 1、 2． 一、 （三） ①. A dot with nothing behind it but a letter is one there alone, or "1.5 litres" would lose its one. */
const NUMBER = String.raw`(?:\d{1,3}[.)](?:\s+|(?=[\u3400-\u9fff]))|[(\uff08](?:\d{1,3}|[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3})[)\uff09]\s*|(?:\d{1,3}|[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3})[\u3001\uff0e]\s*|[\u2460-\u2473]\s*)`
const BOX = String.raw`(?:\[[ xX]?\](?:\s+|$)|[\u2610\u2611\u2612\u25a1\u2705\u2713\u2714]\ufe0f?(?:\s+|(?=[\u3400-\u9fff])))`
/** What a line begins with in a list copied from somewhere else: a bullet or a number, then a box, ticked or not. */
const MARK = new RegExp(`^\\s*(?:${BULLET}|${NUMBER})?${BOX}?`)
const TICKED = /[xX\u2611\u2612\u2705\u2713\u2714]/
/** A line across the page, or a bullet with nothing after it. */
const RULE = /^[-*+_=\u2022\u2013\u2014\s]*$/

/** Whether pasted text is a list of its own, rather than words that belong in the line being typed. */
export const isList = (text: string): boolean => /\S[^\S\r\n]*\r?\n\s*\S/.test(text)

/** One line without its bullet, number and box; '' for a line that is nothing else. */
export const unmarked = (line: string): string => (RULE.test(line) ? '' : line.replace(MARK, ''))

/** What stands before a line, whether its box is ticked, and the line itself. */
function markOf(line: string): { marked: boolean; box: boolean | null; text: string } {
  const [mark] = MARK.exec(line)!
  const box = new RegExp(`${BOX}$`).exec(mark)
  return { marked: mark.trim().length > 0, box: box ? TICKED.test(box[0]) : null, text: line.slice(mark.length).trim() }
}

export interface Step {
  text: string
  done: boolean
  /** How far it stands under another step: 0 for one right under the thing itself. */
  depth: number
}

/** One thing on a pasted list, with what stood under it. */
export interface Listed {
  title: string
  done: boolean
  steps: Step[]
  /** What was written under it without a bullet, or as a quote. */
  notes: string
  /** The heading over it. */
  group: string | null
  /** The headings between that one and it: "Garden / Beds". */
  section: string | null
  /** Its line in the text, from 1. */
  line: number
}

interface Raw {
  n: number
  indent: number
  /** 0 for no heading, else how far down it is: 1 to 6 as Markdown has them, 7 for a line that only reads as one. */
  level: number
  marked: boolean
  /** Its box: ticked, empty, or none. */
  box: boolean | null
  quote: boolean
  text: string
  /** Nothing was written on the line above. */
  apart: boolean
}

const TAB = 4
const width = (space: string) => [...space].reduce((n, c) => (c === '\t' ? n + TAB - (n % TAB) : n + 1), 0)

function rawOf(line: string, n: number, apart: boolean): Raw {
  const [space] = /^[\s\u3000]*/.exec(line)!
  const rest = line.slice(space.length).trimEnd()
  const raw: Raw = { n, indent: width(space), level: 0, marked: false, box: null, quote: false, text: rest, apart }
  const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(rest)
  if (heading) return { ...raw, level: heading[1].length, text: heading[2] }
  const boxed = /^\u3010([^\u3011]+)\u3011$/.exec(rest)
  if (boxed) return { ...raw, level: 7, text: boxed[1].trim() }
  if (/^>/.test(rest)) return { ...raw, quote: true, text: rest.replace(/^>\s?/, '') }
  return { ...raw, ...markOf(rest) }
}

/** A checklist written one step a line, further in for one under another: every line is a step, whatever it reads as. */
export function stepsOf(text: string): Step[] {
  const over: number[] = []
  return text.split(/\r\n|\n|\r/).flatMap((line) => {
    if (RULE.test(line)) return []
    const indent = width(/^[\s\u3000]*/.exec(line)![0])
    while (over.length && over.at(-1)! >= indent) over.pop()
    over.push(indent)
    const { text: step, box } = markOf(line)
    return step ? [{ text: step, done: box === true, depth: over.length - 1 }] : []
  })
}

/** The words of a heading: without the colon it ends in, and what a Markdown file makes it bold with. */
const headed = (text: string) => text.replace(/^(\*\*|__)(.+)\1(:|\uff1a)?$/, '$2').replace(/\s*[:\uff1a]$/, '').trim()

/** The lines that read as headings though nothing marks them as one, and whether plain lines are what the bullets hang under. */
function readAs(raws: Raw[]): { raws: Raw[]; plain: boolean } {
  const ticks = raws.some((r) => r.box !== null)
  // "Call the vet", bullets, then another plain line right behind them: the plain ones are the things to do.
  const plain = !ticks && raws.some((r, i) => i > 0 && !r.level && !r.marked && !r.quote && !r.apart && raws[i - 1].marked && r.indent <= raws[i - 1].indent && !/[:\uff1a]$/.test(r.text))
  return {
    plain,
    raws: raws.map((r, i) => {
      const next = raws[i + 1]
      if (r.level || r.marked || r.quote || !next || next.level) return r
      // "Groceries:", unless that is a task's own words with nothing under it.
      if (/[^:\uff1a][:\uff1a]$/.test(r.text) || /^(\*\*|__).+\1$/.test(r.text)) return { ...r, level: 7 }
      // A plain line by itself over a list with bullets: its name.
      if (!plain && (i === 0 || r.apart) && next.marked && next.indent === r.indent) return { ...r, level: 7 }
      return r
    }),
  }
}

/** The headings over a line, as a group and what is inside it. One heading of the first rank over all the others is the page's title, not a group. */
function grouping(raws: Raw[]): (path: { level: number; text: string }[]) => { group: string | null; section: string | null } {
  const levels = [...new Set(raws.filter((r) => r.level).map((r) => r.level))].sort((a, b) => a - b)
  const [top, under] = levels
  const at = raws.findIndex((r) => r.level === top)
  const title = top === 1 && under !== undefined && raws.filter((r) => r.level === top).length === 1 && raws.filter((r) => r.level === under).length > 1 && raws[at + 1]?.level === under
  return (path) => {
    const names = path.filter((h) => !(title && h.level === top)).map((h) => h.text)
    return { group: names[0] ?? null, section: names.slice(1).join(' / ') || null }
  }
}

/**
 * The things on a pasted list. Lines standing further in than the one above are its checklist, or its notes where the
 * list has bullets and they have none; a quote under a thing is its notes whatever is in it. A heading, "Home:" and a
 * plain line over bullets are the group of what follows.
 */
export function listOf(text: string): Listed[] {
  const all: Raw[] = []
  let apart = true
  let lines = text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)
  // Out of a mail that was answered: every line of it is a quote, so none is.
  if (lines.every((l) => !l.trim() || /^\s*>/.test(l))) lines = lines.map((l) => l.replace(/^\s*>\s?/, ''))
  lines.forEach((line, i) => {
    // The line under a title in the older way of writing Markdown.
    if (/^={3,}\s*$/.test(line) && all.length && !apart && !all.at(-1)!.marked) all.at(-1)!.level = 1
    // A quote mark with nothing behind it is an empty line of the notes.
    if (RULE.test(line)) apart = true
    else {
      const raw = rawOf(line, i + 1, apart)
      if (raw.text || raw.quote) all.push(raw)
      apart = false
    }
  })
  const { raws, plain } = readAs(all)
  const place = grouping(raws)
  const out: Listed[] = []
  let path: { level: number; text: string }[] = []
  /** The thing the next lines may belong to, and the lines above that are still open. */
  let it: { item: Listed; indent: number; marked: boolean; box: boolean; steps: number[] } | null = null
  const note = (r: Raw) => {
    const { item } = it!
    item.notes += `${item.notes ? (r.apart && !r.quote ? '\n\n' : '\n') : ''}${r.text}`
  }
  for (const r of raws) {
    if (r.level) {
      path = [...path.filter((h) => h.level < r.level), { level: r.level, text: headed(r.text) }]
      it = null
      continue
    }
    if (it && r.quote) {
      note(r)
      continue
    }
    const under = it !== null && (r.indent > it.indent || (plain && r.marked && !it.marked))
    // Under a thing with a bullet a line without one is written about it; right behind a box, wherever it stands.
    if (it && !r.marked && ((under && it.marked) || (it.box && !r.apart))) {
      note(r)
      continue
    }
    if (it && under) {
      while (it.steps.length && it.steps.at(-1)! >= r.indent) it.steps.pop()
      it.item.steps.push({ text: r.text, done: r.box === true, depth: it.steps.length })
      it.steps.push(r.indent)
      continue
    }
    const item: Listed = { title: r.text, done: r.box === true, steps: [], notes: '', ...place(path), line: r.n }
    out.push(item)
    it = { item, indent: r.indent, marked: r.marked, box: r.box !== null, steps: [] }
  }
  // "Groceries:" with its things under it is "Groceries".
  return out.filter((x) => x.title).map((x) => (x.steps.length ? { ...x, title: x.title.replace(/\s*[:\uff1a]$/, '') || x.title } : x))
}
