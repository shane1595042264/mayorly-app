import { asWritten } from './aswritten'
import { choreLine } from './chorewords'
import { parseEstimate, prefixClerk, type Filing } from './clerk'
import { tagsIn } from './facts'
import { levelSaid } from './levels'
import type { Epoch, Ledger } from './model'
import { ringSaid } from './reminders'
import { oftenSaid } from './repeats'
import { clockText, dayAt, dayIn, dueText, fromText, lengthIn, levelIn, onItsDay, readLine } from './when'
import { DAY_LAST, wallClock } from './zone'

// A line as it is typed, taken apart: what each word in it was read as, for the chips under a box. One chip a reading,
// with the very words it came from, so that whoever meant them as they are written can say so (aswritten.ts). It goes
// through the same readers as the line itself will (`readLine`), so a chip never says what the task would not be. Pure.

export type PartKind = 'length' | 'ledger' | 'couch' | 'chore' | 'tray' | 'often' | 'ring' | 'when' | 'level' | 'tag'
export interface LinePart {
  kind: PartKind
  /** What was read: "Fri", "every Friday", "20 min", "Legal", "Home, Garden" for a ledger with its section, "Priority 1", "#errands". */
  label: string
  /** The words it was read from, as typed: more than one where they stand apart, "remind me to" and "at 5pm". */
  words: string[]
}

const tidy = (x: string) => x.replace(/\s+/g, ' ').trim()
const bare = (x: string) => x.toLowerCase().replace(/^[\s,;:()\u2013\u2014-]+|[\s,;:()\u2013\u2014-]+$/g, '')
const clean = (x: string) => x.replace(/^[\s,;]+|[\s,;]+$/g, '')
/** The words that are gone from `before` in `after`, each run of them by itself. */
export function takenOut(before: string, after: string): string[] {
  const [b, a] = [tidy(before), tidy(after)]
  if (b === a) return []
  // In one piece, as it is nearly always, and as it has to be looked for where words have no spaces between them.
  const at = a ? b.indexOf(a) : -1
  if (at >= 0) return [b.slice(0, at), b.slice(at + a.length)].map(clean).filter(Boolean)
  const [x, y] = [b.split(' '), a.split(' ')]
  const like = (i: number, j: number) => (x[i] === y[j] ? 3 : bare(x[i]) && bare(x[i]) === bare(y[j]) ? 2 : 0)
  const best = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like(i, j) && best[i + 1][j + 1] + like(i, j))
  const runs: string[][] = [[]]
  for (let i = 0, j = 0; i < x.length; ) {
    if (j < y.length && like(i, j) && best[i][j] === best[i + 1][j + 1] + like(i, j)) { i++; j++; runs.push([]) }
    else if (j < y.length && best[i][j] === best[i][j + 1]) j++
    else runs.at(-1)!.push(x[i++])
  }
  return runs.map((r) => clean(r.join(' '))).filter(Boolean)
}

/** 20 min, 1 h, 1 h 30 min. */
export const lengthSaid = (min: number): string => [min >= 60 ? `${Math.floor(min / 60)} h` : '', min % 60 || min < 60 ? `${min % 60} min` : ''].filter(Boolean).join(' ')

/** What a line says, a chip for each: what `readLine` makes of it, in the order they are read out. `today`: the chores' day. */
export function partsOf(line: string, ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null = 9 * 60, asIs: readonly string[] = [], today: string = dayAt(now, tz)): LinePart[] {
  const kept = asWritten(asIs)
  const whole = tidy(kept.hide(line))
  if (!whole) return []
  const out: LinePart[] = []
  const add = (kind: PartKind, label: string, before: string, after: string) => {
    const words = takenOut(before, after).map((w) => kept.back(w))
    if (label && words.length) out.push({ kind, label: kept.back(label), words })
  }
  // How much it matters is taken out first, as `readLine` does, and said behind the day. On the couch and among the chores it is a word like any other.
  const lv = ((x) => (x && !((f) => f.leisure || f.chore)(prefixClerk.file(x.text, ledgers)) ? x : null))(levelIn(whole, ledgers, now, tz, morningMin))
  const text = lv ? tidy(lv.text) : whole
  const est = parseEstimate(text)
  const placed = prefixClerk.file(text, ledgers)
  // A line that is nothing but this is no line yet.
  if (!placed.title) return []
  const from = tidy(est.minutes ? est.rest : text)
  if (est.minutes) add('length', lengthSaid(est.minutes), text, from)
  if (from !== placed.title) {
    const ledger = ledgers.find((l) => l.id === placed.ledgerId)
    const section = ledger?.sections?.find((x) => x.id === placed.sectionId)
    add(placed.leisure ? 'couch' : placed.chore ? 'chore' : ledger ? 'ledger' : 'tray', placed.leisure ? 'Couch' : placed.chore ? 'Chore' : ledger ? [ledger.name, section?.name].filter(Boolean).join(', ') : 'Tray', from, placed.title)
  }
  if (placed.leisure) return out
  if (placed.chore) {
    const often = choreLine(placed.title, today)
    if (often.when) add('often', often.when.repeat ? oftenSaid(often.when.repeat) : often.when.due ? dueText(Date.parse(`${often.when.due}T12:00:00Z`), Date.parse(`${today}T12:00:00Z`), 'UTC').text.replace(/ .*$/, '') : 'once', placed.title, often.title)
    return out
  }
  let title = placed.title
  const length = () => {
    const x = est.minutes || out.some((p) => p.kind === 'length') ? null : lengthIn(title)
    if (!x) return
    add('length', lengthSaid(x.minutes), title, x.title)
    title = x.title
  }
  length()
  const w = dayIn(title, now, tz, morningMin)
  if (w.said) {
    const time = w.due && wallClock(w.due, tz).minutes !== DAY_LAST ? ` at ${clockText(w.due, tz)}` : ''
    const label = w.repeat ? `${oftenSaid(w.repeat)}${w.remindAt ? ringSaid(w.remindAt, now, tz) : time}`
      : w.remindAt ? ringSaid(w.remindAt, now, tz).slice(2).replace(/^rings/, w.alarm ? 'alarm' : 'rings')
      : w.due ? `${onItsDay({ due: w.due, notBefore: w.notBefore ?? null }, tz) || dayAt(w.due, tz) === dayAt(now, tz) ? '' : 'by '}${dueText(w.due, now, tz).text}`
      : w.notBefore ? `from ${w.notBefore > now ? fromText(w.notBefore, now, tz) : 'today'}` : ''
    add(w.repeat ? 'often' : w.remindAt ? 'ring' : 'when', label, title, w.title)
  }
  title = tidy(w.title)
  if (w.said) length()
  if (lv) add('level', ((x) => x[0].toUpperCase() + x.slice(1))(levelSaid(lv.level)), whole, text)
  for (const m of title.matchAll(/(?:^|\s)(#\p{L}[\p{L}\p{N}_-]*)/gu)) {
    const [tag] = tagsIn(m[1], ledgers).tags
    if (tag && !out.some((p) => p.label === `#${tag}`)) out.push({ kind: 'tag', label: `#${tag}`, words: [m[1]] })
  }
  return out
}

/** What of a line's kept words would have been read: its day (and how often it comes back), and how long it takes. */
export function keptOf(line: string, asIs: readonly string[], ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null = 9 * 60): { day: boolean; length: boolean } {
  if (!asIs.length) return { day: false, length: false }
  const kinds = (words: readonly string[]) => partsOf(line, ledgers, now, tz, morningMin, words).map((p) => p.kind)
  const [open, own] = [kinds([]), kinds(asIs)]
  const gone = (...k: PartKind[]) => open.some((x) => k.includes(x)) && !own.some((x) => k.includes(x))
  return { day: gone('when', 'often', 'ring'), length: gone('length') }
}

/**
 * What the AI clerk made of a line some words of which are meant as they are written. It was asked about the whole line
 * and may have read them all the same, so the title is the line's own; its day, its length and how often it comes back
 * are the line's too where it was those that were meant so.
 */
export function asMeant<F extends Filing>(f: F, line: string, asIs: readonly string[], ledgers: Ledger[], now: Epoch, tz: string, morningMin: number | null = 9 * 60): F {
  if (!asIs.length) return f
  const kept = keptOf(line, asIs, ledgers, now, tz, morningMin)
  const title = readLine(line, ledgers, now, tz, morningMin, asIs).title || f.title
  const is: F = { ...f, title, ...(kept.length ? { estimateMin: null } : {}), ...(kept.day && f.chore ? { chore: {} } : {}) }
  if (kept.day) for (const k of ['due', 'notBefore', 'event'] as const) delete is[k]
  return is
}
