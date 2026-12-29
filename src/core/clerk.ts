import { brief } from './format'
import type { ChoreRepeat, Epoch, Id, Ledger, Level, Section } from './model'
import { matchSection } from './sections'

// The clerk is mute. It files and tags; it never asks. Its only voice is the log.
// This is the deterministic stand-in for the classifier the spec describes as a
// swappable interface: anything that implements Clerk can replace it later.

export interface Filing {
  title: string
  ledgerId: Id | null
  /** The section of that ledger the line names with it: "home/garden: mend the fence". */
  sectionId?: Id | null
  /** How much it matters, where the line says so: "p1"; null for "p4", which is none (`readLine`). */
  level?: Level | null
  estimateMin: number | null
  /** Machine-log voice. No feelings, no advice. */
  log: string
  /** The model that filed it, when the AI clerk did; the prefix clerk leaves it out. */
  model?: string
  /** The AI clerk's own confidence; the prefix clerk is always sure of a prefix. */
  confidence?: 'sure' | 'unsure'
  /** The line is entertainment: it goes to the couch list, not a ledger. */
  leisure?: boolean
  /** No ledger fits, and the clerk proposes one; `ledgerId` is then the closest existing one. Capture decides whether to start it. */
  newLedger?: { name: string; criterion: string; confidence: number }
  /** When it is to be done, where the line says so. The reducer reads that itself (`readLine`), so a clerk that leaves it out loses nothing. */
  due?: Epoch | null
  /** It was asked to be reminded of: when it rings. */
  remindAt?: Epoch | null
  /** And that by an alarm: "wake me at 6:30". */
  alarm?: true
  notBefore?: Epoch | null
  /** How often it comes back, where the line says so. */
  repeat?: ChoreRepeat | null
  /** The AI clerk's pick for one sitting on it, minutes: the entry's longest session on the calendar. */
  sessionMin?: number | null
  /** The line is something at a set time (an appointment, a meeting): it goes on the calendar as an event of yours, not into a ledger. */
  event?: { start: Epoch; end: Epoch }
  /**
   * The line is a chore: it goes on the chore list, which rests ask from. From the AI clerk with how often it comes up and
   * whether missed ones add up; from `chore:` typed by hand empty, since then how often is what the line itself says.
   */
  chore?: { repeat?: ChoreRepeat | null; due?: string | null; adds?: boolean }
  /** What else the AI clerk would have it be, where the line leaves that out (settings.clerk.fill). */
  fill?: Fill
}

/** What the clerk made of the rest of a line. The reducer takes each only where the task has none, and the person lets it (core/fill.ts). */
export interface Fill {
  level?: Level
  sectionId?: Id
  /** Only tags the person uses already. */
  tags?: string[]
  /** How long all of it takes. */
  estimateMin?: number
  steps?: string[]
}

export interface Clerk {
  file(text: string, ledgers: Ledger[]): Filing
}

const ESTIMATE = /(?:^|\s)~\s*(\d+(?:\.\d+)?)\s*(h|hr|hrs|m|min|mins)?(?=\s|$)/i
/** Without the tilde an estimate needs its unit and the end of the line: "call mom 15m", "read 1 h". */
/** At the start of the line, with its unit: "1 h freestyle", "30m call mom". */
/** A line that is nothing but an estimate ("30m", "~2h") is an estimate with no title. */
const WHOLE = /^\s*~?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes)\s*$/i
const LEADING = /^\s*~?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes)\s+(?:of\s+)?/i
const TRAILING = /\s(?:for\s+)?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes)\s*$/i
/** "Check the oven in 10 minutes" says when, not how long. */
const UNTIL = /(?:^|\s)in$/i
const PREFIX = /^\s*([a-z][\w-]{0,23}|家务)\s*[:：]\s*/i
/** The same with one of its sections behind it, "home/garden:" or "Home > Garden:"; and as a tag, "#home/garden". */
const PREFIX_IN = /^\s*([a-z][\w-]{0,23})\s*[/>]\s*([^:：]{1,60}?)\s*[:：]\s*/i
const TAG = /(?:^|\s)#([a-z][\w-]{0,23}|家务)(?:[/>]([^\s#]{1,60}?)[.,;!?]*)?(?=\s|$)/gi

/** The words for the couch list and for the chores, as a prefix or a tag. A ledger with exactly that name keeps it. */
const COUCH_WORDS = new Set(['couch', 'leisure'])
const CHORE_WORDS = new Set(['chore', 'chores', '家务'])
const means = (words: Set<string>, word: string, ledgers: Ledger[]) => {
  const w = word.toLowerCase()
  return words.has(w) && !ledgers.some((l) => l.name.toLowerCase() === w || l.code.toLowerCase() === w)
}
const isCouch = (word: string, ledgers: Ledger[]) => means(COUCH_WORDS, word, ledgers)
const isChore = (word: string, ledgers: Ledger[]) => means(CHORE_WORDS, word, ledgers)

export function matchLedger(word: string, ledgers: Ledger[]): Ledger | null {
  const w = word.toLowerCase()
  return (
    ledgers.find((l) => l.code.toLowerCase() === w) ??
    ledgers.find((l) => l.name.toLowerCase() === w) ??
    ledgers.find((l) => w.length >= 3 && l.name.toLowerCase().startsWith(w)) ??
    null
  )
}

/** A ledger with one of its sections, by the words typed for both. Null where either is not there: then they are words like any others. */
function matchPlace(word: string, under: string, ledgers: Ledger[]): { ledger: Ledger; section: Section } | null {
  const ledger = matchLedger(word, ledgers)
  const section = ledger && matchSection(under, ledger.sections ?? [])
  return ledger && section ? { ledger, section } : null
}

/**
 * A search that begins with a place is kept to it, as the line that would add a task there: "legal: lease", "#legal lease",
 * "home/garden: fence", "tray:". Null where it names none.
 */
export function placeAsked(raw: string, ledgers: Ledger[]): { ledgerId: Id | null; sectionId?: Id; rest: string } | null {
  const inside = raw.match(/^#([^\s/>]+)[/>](\S+)\s*(.*)$/) ?? raw.match(/^([^\s:/>]+)\s*[/>]\s*([^:]+?)\s*:\s*(.*)$/)
  const at = inside && matchPlace(inside[1], inside[2], ledgers)
  if (at) return { ledgerId: at.ledger.id, sectionId: at.section.id, rest: inside[3] }
  const m = raw.match(/^#(\S+)\s*(.*)$/) ?? raw.match(/^([^\s:]+):\s*(.*)$/)
  const ledger = m && matchLedger(m[1], ledgers)
  return ledger ? { ledgerId: ledger.id, rest: m[2] } : m && m[1].toLowerCase() === 'tray' ? { ledgerId: null, rest: m[2] } : null
}

/** Hours and minutes together, at either end: "1h30m", "1h 30m", "~1 hr 30 min". */
const COMPOUND = /(^\s*|\s)~?(\d+)\s*(?:h|hr|hrs|hours?)\s*(\d+)\s*(?:m|min|mins|minutes)\b\s*/i

export function parseEstimate(text: string): { rest: string; minutes: number | null } {
  const c = text.match(COMPOUND)
  if (c && (c.index === 0 || text.slice((c.index ?? 0) + c[0].length).trim() === '')) {
    const minutes = Number(c[2]) * 60 + Number(c[3])
    return { rest: text.replace(c[0], ' '), minutes: minutes > 0 ? minutes : null }
  }
  const m = text.match(WHOLE) ?? text.match(ESTIMATE) ?? text.match(TRAILING) ?? text.match(LEADING)
  if (!m || UNTIL.test(text.slice(0, m.index))) return { rest: text, minutes: null }
  const n = Number(m[1])
  const unit = (m[2] ?? 'm').toLowerCase()
  const minutes = Math.round(unit.startsWith('h') ? n * 60 : n)
  return { rest: text.replace(m[0], ' '), minutes: minutes > 0 ? minutes : null }
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim()

export const prefixClerk: Clerk = {
  file(text, ledgers) {
    const { rest, minutes } = parseEstimate(text)
    let title = rest
    let ledger: Ledger | null = null
    let section: Section | null = null
    let how = ''
    let leisure = false
    let chore = false

    const inside = title.match(PREFIX_IN)
    const at = inside && matchPlace(inside[1], inside[2], ledgers)
    const prefix = at ? null : title.match(PREFIX)
    if (at) {
      ;({ ledger, section } = at)
      how = 'prefix'
      title = title.slice(inside![0].length)
    } else if (prefix && isCouch(prefix[1], ledgers)) {
      leisure = true
      title = title.slice(prefix[0].length)
    } else if (prefix && isChore(prefix[1], ledgers)) {
      chore = true
      title = title.slice(prefix[0].length)
    } else if (prefix && prefix[1].toLowerCase() === 'tray' && !matchLedger('tray', ledgers)) {
      // "tray:" says where it goes, the tray, and is not part of the title.
      title = title.slice(prefix[0].length)
    } else if (prefix) {
      const hit = matchLedger(prefix[1], ledgers)
      if (hit) {
        ledger = hit
        how = 'prefix'
        title = title.slice(prefix[0].length)
      }
    }
    if (!ledger && !leisure && !chore) {
      // The first that says where it goes; any other is a tag of the task's own (facts.ts).
      const says = (w: string) => w.toLowerCase() === 'tray' || isCouch(w, ledgers) || isChore(w, ledgers) || !!matchLedger(w, ledgers)
      const tag = [...title.matchAll(TAG)].find((m) => (m[2] ? !!matchPlace(m[1], m[2], ledgers) : says(m[1])))
      const under = tag?.[2] ? matchPlace(tag[1], tag[2], ledgers) : null
      if (tag && under) {
        ;({ ledger, section } = under)
        how = 'tag'
        title = title.replace(tag[0], ' ')
      } else if (tag && tag[1].toLowerCase() === 'tray' && !matchLedger('tray', ledgers)) {
        title = title.replace(tag[0], ' ')
      } else if (tag && isCouch(tag[1], ledgers)) {
        leisure = true
        title = title.replace(tag[0], ' ')
      } else if (tag && isChore(tag[1], ledgers)) {
        chore = true
        title = title.replace(tag[0], ' ')
      } else if (tag) {
        const hit = matchLedger(tag[1], ledgers)
        if (hit) {
          ledger = hit
          how = 'tag'
          title = title.replace(tag[0], ' ')
        }
      }
    }

    title = tidy(title)
    // A line of nothing but marks ("#", "--") is not a task.
    if (!/[\p{L}\p{N}]/u.test(title)) title = ''
    const quoted = `'${brief(title)}'`
    const est = minutes ? ` est ${minutes}m` : ''
    if (leisure) return { title, ledgerId: null, estimateMin: minutes, log: `couch ${quoted}: named`, leisure: true }
    if (chore) return { title, ledgerId: null, estimateMin: null, log: `chore ${quoted}: named`, chore: {} }
    const log = ledger
      ? `filed ${quoted} -> ${ledger.code}${section ? `/${section.name}` : ''} (${how})${est}`
      : `tray ${quoted}: no ledger named${est}`
    return { title, ledgerId: ledger?.id ?? null, ...(section ? { sectionId: section.id } : {}), estimateMin: minutes, log }
  },
}

/** Derive a free 3-letter callsign from a ledger name: LEGAL -> LGL, DANCE -> DNC. */
export function deriveCode(name: string, taken: string[]): string {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, '')
  if (!letters) return uniq('LDG', taken)
  const consonants = letters[0] + letters.slice(1).replace(/[AEIOU]/g, '')
  const base = (consonants.length >= 3 ? consonants : letters).slice(0, 3).padEnd(3, 'X')
  return uniq(base, taken)
}

function uniq(base: string, taken: string[]): string {
  const set = new Set(taken.map((t) => t.toUpperCase()))
  if (!set.has(base)) return base
  for (let i = 2; i < 10; i++) {
    const c = base.slice(0, 2) + i
    if (!set.has(c)) return c
  }
  return base + set.size
}
