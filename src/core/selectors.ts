import type { Block, Entry, Epoch, Id, Ledger, LeisureItem, MayorlyState, Ms, TokenTx } from './model'
import { couchTomatoes, entryTomatoes } from './accounting'
import { coinsBetween, coinsOf, focusBetween, latest, spentOn } from './logindex'
import { shownChore } from './chores'
import { openFlow, openTasks, peekNext, supersetOf } from './planner'
import { restSession, switchBack, switchSession, type Action } from './reducer'
import { parseEstimate, placeAsked } from './clerk'
import { levelWord } from './levels'
import { COUCH_COINS_PER_TOMATO } from './rules'
import { SOON_MS } from './schedule'
import { startOfDayIn } from './zone'


export type FoundTask = { kind: 'entry'; entry: Entry } | { kind: 'leisure'; item: LeisureItem }

const idOf = (f: FoundTask): Id => (f.kind === 'entry' ? f.entry.id : f.item.id)

/** The tasks last worked on, newest first, read off the interval log. Finished or removed ones are left out. */
export function recentTasks(s: MayorlyState, limit = 10): FoundTask[] {
  const out: FoundTask[] = []
  if (limit <= 0) return out
  // Of years of tasks worked on nearly all are cleared, and each of those was looked for in the whole list.
  const open = new Map<Id, Entry>()
  for (const e of s.entries) if (e.doneAt === null && !open.has(e.id)) open.set(e.id, e)
  for (const { id, couch } of latest(s)) {
    if (couch) {
      const item = s.leisure.find((x) => x.id === id && x.archivedAt === null)
      if (item) out.push({ kind: 'leisure', item })
    } else {
      const entry = open.get(id)
      if (entry) out.push({ kind: 'entry', entry })
    }
    if (out.length >= limit) break
  }
  return out
}

export interface Clearing {
  what: 'chore' | 'couch' | 'entry'
  action: Action
  /** Takes it back. */
  undo: Action
  title: string
}

/**
 * What "done" means now, for the clear key, the swap menu and your voice: the chore a rest asks for,
 * else the couch item, the one behind a rest included, else the entry on the desk. Null when there is
 * nothing, while a chore is yours to pick, and for the moment one you did still shows: a key held down
 * would go on to clear the couch item behind the rest.
 */
export function clearing(s: MayorlyState, now: Epoch): Clearing | null {
  const asked = shownChore(s, now)
  if (asked) {
    const c = asked.chore
    return c && !asked.done ? { what: 'chore', action: { type: 'chore/done', id: c.id }, undo: { type: 'chore/done', id: c.id, done: false }, title: c.title } : null
  }
  const block = s.desk.block
  const couch = block?.kind === 'leisure' ? block.leisureId : block?.kind === 'rest' ? restSession(s)?.block.leisureId : null
  if (couch) return { what: 'couch', action: { type: 'leisure/clear', id: couch }, undo: { type: 'leisure/restore', id: couch }, title: s.leisure.find((l) => l.id === couch)?.title ?? 'it' }
  const id = block?.entryId
  return id ? { what: 'entry', action: { type: 'entry/complete', id }, undo: { type: 'entry/reopen', id }, title: s.entries.find((e) => e.id === id)?.title ?? 'it' } : null
}

/**
 * What the key for another chore does now: the next one on the list, round and round, the first of them where one is
 * yours to pick. Or why there is none, in words; null for the moment one you did still shows, as for the clear key.
 */
export function nextChore(s: MayorlyState, now: Epoch): Action | string | null {
  const asked = shownChore(s, now)
  if (!asked) return 'No chore to change: a rest asks for one'
  if (asked.done) return null
  return asked.others[0] ? { type: 'chore/another', id: asked.others[0].id } : 'That is the only chore on the list'
}

/** The task the desk is on, the one behind a rest included. */
export function onDeskId(s: MayorlyState): Id | null {
  const block = restSession(s)?.block ?? s.desk.block
  return (block?.kind === 'leisure' ? block.leisureId : block?.entryId) ?? null
}

/** What going to this task means: nothing if the desk is on it, the quick switch if that is where it leads, so the clock comes back, otherwise picking it. */
export function switchToAction(s: MayorlyState, f: FoundTask): Action | null {
  const id = idOf(f)
  if (id === onDeskId(s)) return null
  const back = switchBack(s)
  const held = back ? null : switchSession(s)
  if (back?.entryId === id || back?.leisureId === id || held?.block.entryId === id || held?.block.leisureId === id) return { type: 'desk/switch' }
  return f.kind === 'entry' ? { type: 'desk/select', entryId: id, ledgerId: f.entry.ledgerId } : { type: 'desk/select', leisureId: id }
}

/**
 * What starting a task means: going to it, or, when the desk is on it already, starting its clock if that
 * is stopped and ending a rest it waits behind. Null when the desk is running it.
 */
export function startAction(s: MayorlyState, f: FoundTask): Action | null {
  const go = switchToAction(s, f)
  if (go) return go
  if (s.desk.block?.kind === 'rest') return { type: 'desk/skipRest' }
  return s.desk.status === 'paused' || s.desk.status === 'ready' ? { type: 'desk/resume' } : null
}

/**
 * What letting go of the task switcher does: exactly the row it shows, so a tap goes to the task
 * worked on last, as Alt+Tab goes to the last window. The desk's own swap-back can point
 * elsewhere (an entry cleared since, whose ledger it falls back to; nothing at all after a parked
 * session came back), and a tap that followed it took you somewhere the list never showed. The
 * one place the list cannot show is ledger time with no entry, so when that is where the desk
 * came from, a tap left on the first row still takes the plain switch.
 */
export function switcherAction(s: MayorlyState, rows: FoundTask[], start: number, at: number): Action | null {
  const p = s.desk.previous
  if (at === start && p && !p.entryId && !p.leisureId && p.ledgerId && switchBack(s)) return { type: 'desk/switch' }
  const row = rows[at]
  return row ? switchToAction(s, row) : null
}

/** The task switcher's list: the tasks worked on last, and the row it starts on, past the one on the desk. */
export function switcherRows(s: MayorlyState): { rows: FoundTask[]; start: number } {
  const rows = recentTasks(s, 10)
  const start = rows[0] && idOf(rows[0]) === onDeskId(s) ? 1 : 0
  return { rows, start }
}

/**
 * What a tap of Alt+Q does, for a rule that switches on its own: the switcher's first row, or the
 * plain switch when the list has nowhere to go. Null when there is nowhere at all.
 */
export function quickSwitch(s: MayorlyState): Action | null {
  const { rows, start } = switcherRows(s)
  if (start >= rows.length) return switchBack(s) || switchSession(s) || restSession(s) ? { type: 'desk/switch' } : null
  return switcherAction(s, rows, start, start)
}

/** Chinese characters and kana, written with no space between words: any of them may begin a word. */
const UNSPACED = '[\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}]'
const unspaced = new RegExp(UNSPACED, 'u')
/** Where such a word meets another kind of letter or a digit, spaced by some people and not by others. */
const SEAM = /* @__PURE__ */ new RegExp(`(?<=${UNSPACED})(?=(?!${UNSPACED})[\\p{L}\\p{N}])|(?<=(?!${UNSPACED})[\\p{L}\\p{N}])(?=${UNSPACED})`, 'gu')

/**
 * Lower case, with punctuation folded away, so "follow-up" is found by "followup" and "follow up".
 * Digits joined by a slash, a colon or a dot stay one word ("11/20", "7:30", "1.5"): a date is a
 * date, and "11/20" is not "11" and "20". Full-width letters and digits are the plain ones, and
 * "博德之门3" is the same as "博德之门 3".
 */
export function foldSearch(text: string): string {
  const folded = text.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
    // Letters with dots between them are one word: "n.d.a." is "nda".
    .replace(/(?<![\p{L}\p{N}])((?:\p{L}\.){2,}\p{L}?)/gu, (m) => m.replace(/\./g, ''))
    .toLowerCase().replace(/[\u2018\u2019'\-]/g, '')
    .replace(/(\p{N})([/:.])(?=\p{N})/gu, (_m, d: string, sep: string) => `${d}${JOIN[sep as keyof typeof JOIN]}`)
    .replace(/[^\p{L}\p{N}\s\u0001-\u0003]/gu, ' ').replace(/\s+/g, ' ').trim()
    .replace(/[\u0001-\u0003]/g, (c) => UNJOIN[c])
  return unspaced.test(folded) ? folded.replace(SEAM, ' ') : folded
}

const JOIN = { '/': '\u0001', ':': '\u0002', '.': '\u0003' } as const
const UNJOIN: Record<string, string> = { '\u0001': '/', '\u0002': ':', '\u0003': '.' }
/** A word with a digit in it: a date, a time, a count. It says which task, so it is never a typo nor the word too many. */
const NUMBERED = /\p{N}/u

/** One letter wrong, missing, extra or two swapped: "fotwork" is near "footwork". */
export function oneEdit(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

/** A search word of four letters or more that is one edit from a word in the text, or from its start. */
export function nearWord(text: string, w: string): boolean {
  if (w.length < 4 || NUMBERED.test(w)) return false
  // Against the word, and against its start one letter either side, so a letter dropped from
  // "followup" (folow) or added still lands.
  return text.split(' ').some((t) => oneEdit(w, t) || (t.length > w.length && (oneEdit(w, t.slice(0, w.length)) || oneEdit(w, t.slice(0, w.length + 1)))))
}

const STOP = new Set(['the', 'a', 'an', 'to', 'for', 'of', 'and', 'my', 'on', 'in', 'at', 'with'])

/**
 * The words of a folded search that say which task. Small words ("the", "a") are left out, since a title
 * that lacks them is no less the one: "review the lease" finds "Review lease renewal". Small words
 * alone are all there is to go by, and stay.
 */
export function searchWords(folded: string): string[] {
  const all = folded.split(' ')
  const big = all.filter((w) => !STOP.has(w))
  return big.length ? big : all
}

/** Whether some word of the text starts with this. */
function startsWord(text: string, w: string): boolean {
  if (text.startsWith(w) || text.includes(` ${w}`)) return true
  return unspaced.test(w[0]) && text.includes(w)
}

/**
 * Open tasks for a search, best first: the flow, then the couch list. Every word has to appear in
 * the title or in the name of what the task belongs to, its ledger, the tray or the couch.
 * Punctuation does not count. A first word written as a filing (`legal:` or `#legal`) keeps the
 * search to that ledger, so the line that would add a task also finds it. A title that starts with
 * the search comes first, then titles where every word starts a word, then any title holding them,
 * then matches on the group alone, then titles one typo away; most recently used first within each.
 * No search: what was used last, then the top of the list.
 */
export function findTasks(s: MayorlyState, query: string, limit = 8): FoundTask[] {
  const recent = new Map(recentTasks(s).map((f, i) => [idOf(f), i]))
  const soonest = (f: FoundTask) => recent.get(idOf(f)) ?? recent.size
  const ledgers = new Map(s.ledgers.map((l) => [l.id, foldSearch(`${l.name} ${l.code}`)]))
  // With the section it stands in, and p1 to p3 asks for what stands at that priority, unless a title has the word.
  const sections = new Map(s.ledgers.flatMap((l) => (l.sections ?? []).map((x) => [x.id, foldSearch(x.name)] as const)))
  const groupOf = (e: Entry) => (e.ledgerId ? [ledgers.get(e.ledgerId) ?? '', (e.sectionId && sections.get(e.sectionId)) ?? ''].join(' ').trim() : 'tray')
  // An estimate at the end ("~20m") is how long, not what: it is not searched for.
  const typed = parseEstimate(query.trim()).rest.trim()
  const filing = placeAsked(typed, s.ledgers)
  const [raw, only] = [filing?.rest ?? typed, filing?.ledgerId]
  const all = [
    ...openTasks(s).map((entry) => ({ found: { kind: 'entry', entry } as FoundTask, ledgerId: entry.ledgerId as Id | null | undefined, title: foldSearch(entry.title), group: groupOf(entry), level: entry.level ?? null })),
    ...leisureList(s).map((item) => ({ found: { kind: 'leisure', item } as FoundTask, ledgerId: undefined as Id | null | undefined, title: foldSearch(item.title), group: 'couch leisure', level: null })),
  ]
    .filter((x) => only === undefined || (x.found.kind === 'entry' && x.ledgerId === only && (!filing?.sectionId || x.found.entry.sectionId === filing.sectionId)))
    .sort((a, b) => soonest(a.found) - soonest(b.found))
  const q = foldSearch(raw)
  // Nothing typed lists what was used last. Something typed that folds to nothing (only an
  // estimate, only marks) is not a search for everything: it finds nothing, unless a filing
  // ("legal:") chose a ledger to list.
  if (!q) return query.trim() && only === undefined ? [] : all.slice(0, limit).map((x) => x.found)
  const words = searchWords(q)
  return all
    .flatMap((x) => {
      // One letter, or two typed alone, count only where a word starts, so "e" or "le" does not
      // match every title; "up" in "folow up" still finds "follow-up".
      const has = (text: string, w: string) => (w.length === 1 || (w.length === 2 && words.length === 1) ? startsWord(text, w) : text.includes(w))
      const theirs = (w: string) => has(x.group, w) || (x.level !== null && levelWord(w) === x.level)
      const exact = words.every((w) => has(x.title, w) || theirs(w))
      const near = exact || words.every((w) => has(x.title, w) || theirs(w) || nearWord(x.title, w))
      // Said the way you would say it, one word more than the title holds ("book haircut
      // tomorrow"): of three words or more, all but one is enough, ranked last.
      const matched = words.filter((w) => has(x.title, w) || nearWord(x.title, w))
      const loose = !near && words.length >= 3 && matched.length >= words.length - 1 && words.every((w) => !NUMBERED.test(w) || has(x.title, w))
      if (!near && !loose) return []
      const rank = loose ? 5 : !exact ? 4 : x.title.startsWith(q) ? 0 : words.every((w) => startsWord(x.title, w)) ? 1 : words.every((w) => x.title.includes(w)) ? 2 : 3
      return [{ found: x.found, rank }]
    })
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.found)
    .slice(0, limit)
}

export interface BlockView {
  block: Block
  ledger: Ledger | null
  entry: Entry | null
  elapsedMs: Ms
  /** null for count-up blocks. */
  remainingMs: Ms | null
  overtimeMs: Ms
  /** 0..1, or null when there is no length to measure against. */
  progress: number | null
  status: MayorlyState['desk']['status']
}

export function blockElapsed(s: MayorlyState, now: number): Ms {
  const d = s.desk
  return d.bankMs + (d.status === 'running' && d.runStartedAt !== null ? Math.max(0, now - d.runStartedAt) : 0)
}

export function blockView(s: MayorlyState, now: number): BlockView | null {
  const d = s.desk
  if (!d.block) return null
  const elapsedMs = blockElapsed(s, now)
  const dur = d.block.durationMs
  const remainingMs = dur === null ? null : Math.max(0, dur - elapsedMs)
  return {
    block: d.block,
    ledger: s.ledgers.find((l) => l.id === d.block!.ledgerId) ?? null,
    entry: s.entries.find((e) => e.id === d.block!.entryId) ?? null,
    elapsedMs,
    remainingMs,
    overtimeMs: dur === null ? 0 : Math.max(0, elapsedMs - dur),
    progress: dur ? Math.min(1, elapsedMs / dur) : null,
    status: d.status,
  }
}


/** How long until the block's clock shows another second, null while it stands: whatever shows it looks again then, and not before. */
export function nextSecond(s: MayorlyState, now: number): Ms | null {
  const v = blockView(s, now)
  if (!v || blockElapsed(s, now + 1000) === v.elapsedMs) return null
  // What is left is rounded up, what counts up is rounded down (clock).
  if (v.remainingMs !== null && !v.overtimeMs) return v.remainingMs % 1000 || 1000
  return 1000 - ((v.remainingMs === null ? v.elapsedMs : v.overtimeMs) % 1000)
}

/** Planned block time inside [from, to): what the plan still holds for today, say. */
export function plannedMs(s: MayorlyState, from: number, to: number): Ms {
  let ms = 0
  for (const b of s.calendar.blocks) ms += Math.max(0, Math.min(b.end, to) - Math.max(b.start, from))
  return ms
}

/** The next planned block that has not ended, or null. */
/**
 * What the calendar has you on at `now`: a pin of yours covering it, else the plan's block. A
 * fresh plan starts on the next five minutes, so a block that starts that soon counts as now.
 * Null between blocks and outside your hours.
 */
export function scheduledNow(s: MayorlyState, now: number): { entryId: Id; start: number; end: number } | null {
  const open = new Set(openFlow(s).map((e) => e.id))
  const pin = s.calendar.events.find((e) => e.entryId !== null && open.has(e.entryId) && e.start <= now && now < e.end)
  if (pin) return { entryId: pin.entryId!, start: pin.start, end: pin.end }
  // A block placed at now only because the desk is on its entry is no schedule: the plan as it goes
  // on without it (`unpulled`) is.
  const blocks = s.calendar.blocks.filter((x) => open.has(x.entryId))
  const atNow = blocks.find((x) => x.start <= now && now < x.end)
  const plan = atNow?.pulled ? (s.calendar.unpulled ?? []).filter((x) => open.has(x.entryId)) : blocks.filter((x) => !x.pulled)
  const b = (atNow?.pulled ? plan.find((x) => x.start <= now && now < x.end) : atNow) ?? plan.find((x) => x.start > now && x.start <= now + SOON_MS)
  return b ? { entryId: b.entryId, start: b.start, end: b.end } : null
}

/**
 * Alt+I with nothing on the calendar: an open task at random, never the one already on the desk,
 * so pressing again offers another. `r` is a random number in [0, 1), from the caller.
 */
export function randomTask(s: MayorlyState, r: number): Entry | null {
  const desk = onDeskId(s)
  const open = openFlow(s).filter((e) => e.id !== desk)
  if (open.length === 0) return null
  return open[Math.min(open.length - 1, Math.floor(Math.max(0, r) * open.length))]
}

export function nextBlock(s: MayorlyState, now: number) {
  let best: MayorlyState['calendar']['blocks'][number] | null = null
  for (const b of s.calendar.blocks) if (b.end > now && !b.pulled && (!best || b.start < best.start)) best = b
  return best
}

/** Tomatoes a coin record stands for. Older records say nothing, so a harvest's coins are its crop and a tomato is one. */
export function tomatoesOf(t: TokenTx): number {
  if (t.tomatoes !== undefined) return t.tomatoes
  return t.reason === 'tomato' ? 1 : t.reason === 'harvest' ? Math.max(0, t.amount) : 0
}

export function balance(s: MayorlyState): number {
  return s.tokens.reduce((n, t) => n + t.amount, 0)
}

export function currentSitting(s: MayorlyState) {
  return s.sittings.find((x) => x.id === s.desk.sittingId) ?? null
}

/** Focus time in the current sitting, including the open segment. */
export function sittingFocus(s: MayorlyState, now: number): Ms {
  const sitting = currentSitting(s)
  if (!sitting) return 0
  const open = s.segments.find((x) => x.end === null && x.sittingId === sitting.id)
  return sitting.focusMs + (open?.kind === 'focus' ? Math.max(0, now - open.start) : 0)
}

/** 0..1 progress toward the next tomato in this sitting. */
export function tomatoProgress(s: MayorlyState, now: number): number {
  const sitting = currentSitting(s)
  if (!sitting) return 0
  return (sittingFocus(s, now) % sitting.tomatoMs) / sitting.tomatoMs
}

export { couchTomatoes, entryTomatoes } from './accounting'

/** What the quick switch brings back: the entry before the last swap, else the parked session. Null when nothing. */
export function switchTarget(s: MayorlyState): string | null {
  const back = switchBack(s)
  if (back?.leisureId) return s.leisure.find((x) => x.id === back.leisureId)?.title ?? null
  if (back) {
    const e = back.entryId ? s.entries.find((x) => x.id === back.entryId) : null
    return e?.title ?? s.ledgers.find((l) => l.id === back.ledgerId)?.name ?? null
  }
  const held = switchSession(s) ?? restSession(s)
  if (!held) return null
  return s.entries.find(e => e.id === held.block.entryId)?.title ?? held.block.label
}

export function tray(s: MayorlyState): Entry[] {
  return openFlow(s).filter((e) => e.ledgerId === null)
}

export function ledgerEntries(s: MayorlyState, ledgerId: Id): Entry[] {
  return openTasks(s).filter((e) => e.ledgerId === ledgerId)
}

export function startOfDay(t: number): number {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** When today began, by the account's own zone: the same day on a computer that travels as in the calendar, the record and on the phone. */
export const todayFrom = (s: MayorlyState, now: number): number => (s.settings.calendar.tz ? startOfDayIn(now, s.settings.calendar.tz) : startOfDay(now))

export interface DayStats {
  focusMs: Ms
  tomatoes: number
  tokens: number
  cleared: number
  byLedger: { ledgerId: Id | null; focusMs: Ms }[]
}

export function dayStats(s: MayorlyState, dayStart: number, now: number): DayStats {
  const dayEnd = dayStart + 86_400_000
  const by = new Map<Id | null, Ms>()
  let focusMs = 0
  for (const seg of focusBetween(s, dayStart, dayEnd)) {
    const a = Math.max(seg.start, dayStart)
    const b = Math.min(seg.end ?? now, dayEnd)
    if (b <= a) continue
    focusMs += b - a
    by.set(seg.ledgerId, (by.get(seg.ledgerId) ?? 0) + (b - a))
  }
  const inDay = (t: number) => t >= dayStart && t < dayEnd
  const txs = coinsBetween(s, dayStart, dayEnd)
  return {
    focusMs,
    tomatoes: txs.reduce((n, t) => n + tomatoesOf(t), 0),
    tokens: txs.reduce((n, t) => n + t.amount, 0),
    cleared: s.entries.filter((e) => e.doneAt !== null && inDay(e.doneAt)).length,
    byLedger: [...by.entries()]
      .map(([ledgerId, ms]) => ({ ledgerId, focusMs: ms }))
      .sort((x, y) => y.focusMs - x.focusMs),
  }
}

export function lastDays(s: MayorlyState, now: number, n: number): { day: number; focusMs: Ms }[] {
  const out: { day: number; focusMs: Ms }[] = []
  // Twelve hours before a day began is the one before it, whatever the clocks did in the night.
  for (let i = 0, day = todayFrom(s, now); i < n; i++, day = todayFrom(s, day - 12 * 3_600_000)) out.unshift({ day, focusMs: dayStats(s, day, now).focusMs })
  return out
}

/** Superset objective strip for the HUD: each slot, in this round's order. */
export function objectives(s: MayorlyState) {
  const ss = supersetOf(s, s.desk.plan)
  const plan = s.desk.plan
  if (!ss || !plan) return null
  const resting = s.desk.block?.kind === 'rest'
  return {
    name: ss.name,
    round: plan.round,
    rounds: ss.rounds,
    slots: plan.sequence.flatMap((slotIndex, i) => {
      const slot = ss.slots[slotIndex]
      if (!slot) return []
      const ledgerId =
        slot.target.kind === 'ledger'
          ? slot.target.ledgerId
          : s.entries.find((e) => e.id === (slot.target as { entryId: Id }).entryId)?.ledgerId ?? null
      const ledger = s.ledgers.find((l) => l.id === ledgerId) ?? null
      return [{
        key: slot.id,
        letter: String.fromCharCode(65 + i),
        code: ledger?.code ?? '---',
        minutes: slot.minutes,
        state: i < plan.step ? 'done' : i === plan.step ? (resting ? 'next' : 'active') : 'queued',
      } as const]
    }),
  }
}

/** Time consumed on the couch for one entertainment, all time. */
export function leisureSpentMs(s: MayorlyState, leisureId: Id, now: number): Ms {
  // One begun by a clock that runs ahead of this one has not run yet.
  return spentOn(s, { couch: leisureId }, now)
}

/** Coins paid for one entertainment, net of refunds. */
export function leisureTokensSpent(s: MayorlyState, leisureId: Id): number {
  return -coinsOf(s, leisureId).reduce((n, t) => n + t.amount, 0)
}

/**
 * What the desk goes on to when the rest it is on ends: the same task in a pomodoro and on the
 * couch, the next slot in a superset. `title` is the task's, or the ledger's name with no task. Null off a
 * rest, and when nothing follows it (a couch with no coin left).
 */
export function afterRest(s: MayorlyState, now?: number): { block: Block; title: string } | null {
  if (s.desk.block?.kind !== 'rest') return null
  const block = peekNext(s, now)
  if (!block || block.kind === 'rest') return null
  if (block.kind === 'leisure' && balance(s) < COUCH_COINS_PER_TOMATO) return null
  return { block, title: s.entries.find((e) => e.id === block.entryId)?.title ?? block.label }
}

/**
 * Tomatoes on the task the desk is on, over its whole life and counting the one ripening now: an
 * entry's focus time in tomatoes; a couch item's time in tomatoes too, the coins it has cost and is costing. A rest has
 * none of its own: the number is the task's that comes after it, the one the sign names beside it.
 * Null when the desk is on no task (idle, or ledger time with no entry).
 */
export function taskTomatoes(s: MayorlyState, now: number): number | null {
  const block = afterRest(s, now)?.block ?? s.desk.block
  if (!block || block.kind === 'rest') return null
  if (block.kind === 'leisure') return block.leisureId ? couchTomatoes(s, block.leisureId, now) : null
  return block.entryId ? entryTomatoes(s, block.entryId, now) : null
}

/** Entertainment on the list, newest first. */
/** The market's items for sale, cheapest first. */
export function marketList(s: MayorlyState) {
  return (s.market ?? []).filter((x) => x.archivedAt === null).sort((a, b) => a.price - b.price || a.title.localeCompare(b.title))
}

/** Purchases, newest first, each with whether it was refunded and the title it had when bought. */
export function purchases(s: MayorlyState) {
  const refunded = new Set(s.tokens.filter((t) => t.reason === 'refund' && t.refundOf).map((t) => t.refundOf))
  const title = (id: string | undefined) => (s.market ?? []).find((m) => m.id === id)?.title ?? 'Something from the market'
  return s.tokens
    .filter((t) => t.reason === 'purchase')
    .sort((a, b) => b.at - a.at)
    .map((t) => ({ id: t.id, at: t.at, price: -t.amount, marketId: t.marketId ?? null, title: t.marketTitle ?? title(t.marketId), refunded: refunded.has(t.id) }))
}

/** How many times an item was bought (refunds taken off) and when last. */
export function marketBought(s: MayorlyState, id: string): { count: number; lastAt: number | null } {
  const mine = purchases(s).filter((p) => p.marketId === id && !p.refunded)
  return { count: mine.length, lastAt: mine[0]?.at ?? null }
}

export function leisureList(s: MayorlyState) {
  return s.leisure.filter((x) => x.archivedAt === null).sort((a, b) => b.createdAt - a.createdAt)
}
