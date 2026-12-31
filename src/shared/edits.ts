import {
  askedChore, balance, choreComes, choreDue, choreLate, choreNamed, choreOwed, CHORES_CAP, choresNow, choresOf, choreTitle, choreToday, cleanDay, dayOfDue, LEDGER_CAP, LEDGER_THEMES, OFTEN_HOW, oftenOf, MARKET_UNDO_MS, marketBought, onItsDay, openFlow, purchases, reduce, restSession, switchBack, switchSession, switchToAction, timersOf,
  type Action, type Chore, type Ctx, type Ledger, type LedgerTheme, type MayorlyState, type Mode, type Recipe, type Section, type Superset, cleanTags, levelOf, newSectionId, NOTES_MAX, placeInShelf, placesKnown, ringable, sectionName, sectionNamed, SECTIONS_MAX, typedPlace, typedSection, typedWait,
} from '../core/index'
import { choreLine, dayFor, nextText, oftenText, repeatText, whenOf, type When } from './chores'
import { afterChange, comesText, eventAt, eventOften, seriesOf, type EventOn, type EventPatch, type Reach } from '../core/calevents'
import { dayAt } from '../core/when'
import { GLYPH_NAMES } from './glyph-names'
import { recipeAgain, recipeTyped, recipeWhen } from './recipes'
import { couchFull, entryFull, findLedger, ledgerOf, local, minutes, taskTitle, ToolError, when, zoneOf } from './views'
import { choresOut } from './settingsform'
import { dayKey, startOfDayIn, zonedEpoch } from './windows'

// Changing what is already in Mayorly for somebody who says so from outside its screens: an AI agent through the
// connector (server/src/connector/), or a longer request said out loud (more.ts). Entries, ledgers, the couch, the
// market, supersets, the calendar, chores, house rules and recipes: all of it is the actions the app itself dispatches,
// one after another on a draft. The reducer skips what it will not do without saying so; here that is an error that can
// be read.

/** What the actions run against. */
export interface Draft {
  readonly s: MayorlyState
  readonly ctx: Ctx
  /** Asked for on a phone, which has none of a computer's own settings: those go there as an order. */
  readonly phone?: boolean
  /** At a Mac, whose Alt key says Option. */
  readonly mac?: boolean
  do(a: Action): void
}

/** One to try them on. */
export class Sketch implements Draft {
  constructor(public s: MayorlyState, readonly ctx: Ctx, readonly phone = false, readonly mac = false) {}
  do(a: Action): void {
    this.s = reduce(this.s, a, this.ctx).state
  }
}

/** No computer has run the desk yet, so there is none to start anything on. */
export const noDesk = 'No computer has run the desk on this account yet. Start something once in the Mayorly app, then the connector can work the desk.'

// ---- What the agent names ----

/** "2026-12-14T17:00" in the person's zone, a full ISO time with an offset, or a day alone. */
export function parseTime(text: string, tz: string, dayMeans: 'start' | 'end' = 'start'): number {
  const bad = () => new ToolError(`"${text}" is not a time Mayorly can read. Use YYYY-MM-DDTHH:MM in the person's time zone (${tz}), for example 2026-12-14T17:00, or a day alone, 2026-12-14.`)
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text.trim())
  if (!m) throw bad()
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const real = new Date(Date.UTC(y, mo - 1, d))
  if (real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) throw bad()
  if (m[6]) {
    const t = m[4] ? Date.parse(text.trim().replace(' ', 'T')) : NaN
    if (!Number.isFinite(t)) throw bad()
    return t
  }
  const mins = m[4] ? Number(m[4]) * 60 + Number(m[5]) : dayMeans === 'end' ? 24 * 60 - 1 : 0
  if (mins >= 24 * 60 || Number(m[5] ?? 0) > 59) throw bad()
  return zonedEpoch(tz, y, mo, d, mins)
}

const openOr = (s: MayorlyState, id: string) => {
  const key = id.replace(/^entry:/, '')
  const e = s.entries.find((x) => x.id === key)
  if (e) return e
  if (s.trash.some((x) => x.id === key)) throw new ToolError('That entry is in the trash. Put it back with mayorly_restore_entry first.')
  throw new ToolError(`No entry has the id ${id}. mayorly_list_entries or search gives ids.`)
}
const couchOr = (s: MayorlyState, id: string) => {
  const x = s.leisure.find((i) => i.id === id.replace(/^couch:/, ''))
  if (!x) throw new ToolError(`No couch item has the id ${id}. mayorly_list_couch gives ids.`)
  return x
}
/** A ledger by code, name or id; null is the tray. */
const ledgerIdOr = (s: MayorlyState, name: string): string | null => {
  const l = findLedger(s, name.replace(/^ledger:/, ''))
  if (!l) throw new ToolError(`No ledger is called "${name}". mayorly_list_ledgers lists them; mayorly_create_ledger makes one.`)
  return l === 'tray' ? null : l.id
}
const realLedger = (s: MayorlyState, name: string) => {
  const id = ledgerIdOr(s, name)
  if (!id) throw new ToolError('The tray is not a ledger: it holds what is filed nowhere.')
  return s.ledgers.find((l) => l.id === id)!
}

// ---- Entries and couch items ----

export interface DrawerEdit {
  notes?: string
  append_notes?: string
  checklist?: { text: string; done?: boolean }[]
  add_checklist?: string[]
  check?: string[]
  uncheck?: string[]
  remove_checklist?: string[]
  switch_rules?: string[]
  add_switch_rules?: string[]
  remove_switch_rules?: string[]
  watch_stream?: boolean | null
  /** Where they left off, or what comes next on it; "" takes it away. */
  next_step?: string
}

export interface EntryEdit extends DrawerEdit {
  title?: string
  ledger?: string
  /** The heading it stands under in its ledger, by name; null or "" for none. */
  section?: string | null
  /** 1 the most, 2 or 3; null for none. As a number, or as somebody says it: "p1", "high". */
  priority?: number | string | null
  estimate_min?: number | null
  due?: string | null
  not_before?: string | null
  /** A day alone is that morning. */
  remind_at?: string | null
  /** What it rings by is an alarm: loud on an iPhone, and until it is answered. */
  alarm?: boolean
  /** Where it rings on the iPhone, by the name of a place a task has had: "Home", "leaving Home"; null or "" for nowhere. */
  place?: string | null
  /** "every friday", "every 2 weeks on mon at 9am"; "once" or null: it does not come back. */
  repeat?: string | null
  /** Not this time: one that comes back is on its next day. */
  skip?: boolean
  up_next?: boolean
  one_piece?: boolean
  session_min?: number | null
  session_max?: number | null
  off_calendar?: boolean
  position?: 'first' | 'last' | number
  /** All of its tags, in place of what is there. */
  tags?: string[]
  add_tags?: string[]
  remove_tags?: string[]
  /** "the bank's reply", the title of another task, "someday"; null or "" and it is in the flow again. */
  waiting_for?: string | null
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The quick drawer, the same on an entry and a couch item: notes, a checklist, context switch rules. */
function editDrawer(d: Draft, id: string, p: DrawerEdit) {
  const it = () => (d.s.entries.find((x) => x.id === id) ?? d.s.leisure.find((x) => x.id === id))!
  if (p.notes !== undefined || p.append_notes !== undefined) {
    const base = p.notes ?? it().notes ?? ''
    const text = [base.trim(), p.append_notes?.trim()].filter(Boolean).join('\n')
    if (text.length > NOTES_MAX) throw new ToolError(`Notes hold ${NOTES_MAX} characters; that would be ${text.length}. Shorten them.`)
    d.do({ type: 'entry/note', id, text })
  }
  const subs = () => it().subtasks ?? []
  const subOr = (ref: string) => {
    const hit = subs().find((t) => t.id === ref) ?? subs().find((t) => same(t.text, ref))
    if (!hit) throw new ToolError(`Nothing on the checklist is "${ref}". It has: ${subs().map((t) => t.text).join('; ') || 'nothing'}.`)
    return hit
  }
  if (p.checklist) {
    // The whole list, in this order. An item that stays keeps its tick, unless one is given, and its id, or a tick made on
    // a computer meanwhile would have nothing to land on; from the first new one on they are made again, to stand after it.
    const [was, want] = [subs(), p.checklist.filter((t) => t.text.trim())]
    const stay: typeof was = []
    for (const t of want) {
      const hit = was.slice(was.indexOf(stay.at(-1)!) + 1).find((x) => same(x.text, t.text))
      if (!hit) break
      stay.push(hit)
    }
    for (const t of was) if (!stay.includes(t)) d.do({ type: 'entry/subtask-delete', id, subId: t.id })
    want.forEach((t, i) => {
      if (i >= stay.length) d.do({ type: 'entry/subtask-add', id, text: t.text })
      else if (stay[i].text !== t.text.trim()) d.do({ type: 'entry/subtask-edit', id, subId: stay[i].id, text: t.text })
      if (subs()[i].done !== (t.done ?? was.find((x) => same(x.text, t.text))?.done ?? false)) d.do({ type: 'entry/subtask-toggle', id, subId: subs()[i].id })
    })
  }
  for (const text of p.add_checklist ?? []) d.do({ type: 'entry/subtask-add', id, text })
  for (const ref of p.check ?? []) if (!subOr(ref).done) d.do({ type: 'entry/subtask-toggle', id, subId: subOr(ref).id })
  for (const ref of p.uncheck ?? []) if (subOr(ref).done) d.do({ type: 'entry/subtask-toggle', id, subId: subOr(ref).id })
  for (const ref of p.remove_checklist ?? []) d.do({ type: 'entry/subtask-delete', id, subId: subOr(ref).id })
  const cues = () => it().cues ?? []
  if (p.switch_rules) {
    while (cues().length) d.do({ type: 'entry/cue-delete', id, index: 0 })
    for (const text of p.switch_rules) d.do({ type: 'entry/cue-add', id, text })
  }
  for (const text of p.add_switch_rules ?? []) d.do({ type: 'entry/cue-add', id, text })
  for (const ref of p.remove_switch_rules ?? []) {
    const index = cues().findIndex((c) => same(c, ref))
    if (index < 0) throw new ToolError(`No switch rule says "${ref}". It has: ${cues().join('; ') || 'none'}.`)
    d.do({ type: 'entry/cue-delete', id, index })
  }
  if (p.watch_stream !== undefined) d.do({ type: 'entry/watch', id, watch: p.watch_stream })
  if (p.next_step !== undefined) d.do({ type: 'entry/next', id, text: p.next_step })
}

function editEntry(d: Draft, id: string, p: EntryEdit) {
  const tz = zoneOf(d.s)
  const cur = openOr(d.s, id)
  const patch: Extract<Action, { type: 'entry/update' }>['patch'] = {}
  if (p.title !== undefined) patch.title = p.title
  if (p.ledger !== undefined) {
    const to = ledgerIdOr(d.s, p.ledger)
    // Filing it where it already is settles the clerk's question mark; only a move teaches a rule.
    patch.ledgerId = to
  }
  if (p.estimate_min !== undefined) patch.estimateMin = p.estimate_min
  if (p.due !== undefined) patch.due = p.due === null ? null : parseTime(p.due, tz, 'end')
  if (p.not_before !== undefined) patch.notBefore = p.not_before === null ? null : parseTime(p.not_before, tz)
  if (p.remind_at !== undefined) patch.remindAt = p.remind_at === null ? null : /^\s*\d{4}-\d{2}-\d{2}\s*$/.test(p.remind_at) ? parseTime(p.remind_at, tz) + (d.s.settings.reminders.morningMin ?? 9 * 60) * 60_000 : parseTime(p.remind_at, tz)
  if (p.repeat !== undefined) {
    const often = oftenOf(p.repeat ?? 'once', d.ctx.now, tz)
    if (!often) throw new ToolError(`"${p.repeat}" is not a repeat Mayorly can read. Say it as ${OFTEN_HOW}.`)
    patch.repeat = often.repeat
    // Its time of the day goes with it, where no day was given beside it.
    if (often.due && patch.due === undefined) Object.assign(patch, { due: often.due, notBefore: often.notBefore ?? null })
  }
  if (patch.remindAt && patch.remindAt <= d.ctx.now) throw new ToolError(`${local(patch.remindAt, tz)} has passed, so it cannot ring then.`)
  if (p.alarm !== undefined) {
    if (p.alarm && !ringable({ remindAt: patch.remindAt !== undefined ? patch.remindAt : cur.remindAt, due: patch.due !== undefined ? patch.due : cur.due }, tz)) throw new ToolError('An alarm needs a time to ring at. Give remind_at, or a due with a time.')
    patch.alarm = p.alarm
  }
  if (p.place !== undefined) {
    const place = typedPlace(d.s, p.place ?? '')
    if (place === undefined) {
      const known = placesKnown(d.s).map((x) => x.name)
      throw new ToolError(`No place is called "${p.place}". A new one is picked on the iPhone, on a task there. ${known.length ? `Known by name: ${known.join(', ')}.` : 'None is known yet.'}`)
    }
    patch.place = place
  }
  // One to be done on its day is, on another day, to be done on that.
  if (patch.due !== undefined && patch.notBefore === undefined && onItsDay(cur, tz)) patch.notBefore = patch.due && dayOfDue(patch.due, tz)
  const due = patch.due !== undefined ? patch.due : cur.due
  const from = patch.notBefore !== undefined ? patch.notBefore : cur.notBefore
  if (due && from && from > due) throw new ToolError(`not_before (${local(from, tz)}) is after due (${local(due, tz)}). Change or clear one of them.`)
  if (p.up_next !== undefined) patch.rush = p.up_next
  if (p.priority !== undefined) {
    const level = p.priority === null ? null : levelOf(String(p.priority))
    if (level === undefined) throw new ToolError(`"${p.priority}" is no priority. It is 1, 2 or 3, 1 the most, or null for none.`)
    patch.level = level
  }
  if (p.section !== undefined) {
    const l = ledgerOf(d.s, patch.ledgerId !== undefined ? patch.ledgerId : cur.ledgerId)
    const to = typedSection(l?.sections ?? [], p.section ?? '')
    if (to === undefined) throw new ToolError(l ? noSection(l, p.section!) : 'The tray has no sections. Give the ledger with it.')
    patch.sectionId = to
  }
  if (p.one_piece !== undefined) patch.splittable = !p.one_piece
  if (p.off_calendar !== undefined) patch.offCalendar = p.off_calendar
  if (p.tags || p.add_tags || p.remove_tags) {
    const off = new Set(cleanTags(p.remove_tags ?? []))
    patch.tags = cleanTags([...(p.tags ?? cur.tags ?? []), ...(p.add_tags ?? [])]).filter((t) => !off.has(t))
  }
  if (p.waiting_for !== undefined) {
    if (cur.doneAt !== null) throw new ToolError('A cleared entry waits for nothing. Restore it first.')
    patch.wait = typedWait(d.s, cur.id, p.waiting_for ?? '', d.ctx.now)
  }
  // The reducer reads 0 as no length of its own.
  if (p.session_min !== undefined) patch.minChunkMin = p.session_min ?? 0
  if (p.session_max !== undefined) patch.maxChunkMin = p.session_max ?? 0
  if (Object.keys(patch).length) d.do({ type: 'entry/update', id: cur.id, patch })
  if (p.skip) {
    if (!openOr(d.s, cur.id).repeat) throw new ToolError(`"${cur.title}" comes once, so there is no next time to skip to. Give it another day, or delete it.`)
    d.do({ type: 'entry/skip', id: cur.id })
  }
  editDrawer(d, cur.id, p)
  if (p.position !== undefined) {
    if (cur.doneAt !== null) throw new ToolError('A cleared entry has no place in the flow. Restore it first.')
    const open = openFlow(d.s).length
    d.do({ type: 'entry/move', id: cur.id, toIndex: p.position === 'first' ? 0 : p.position === 'last' ? open : p.position - 1 })
  }
}

const noSection = (l: Pick<Ledger, 'name' | 'sections'>, name: string) => `${l.name} has no section called "${name}". ${l.sections?.length ? `It has: ${l.sections.map((x) => x.name).join(', ')}. ` : ''}mayorly_update_ledger with add_sections makes one.`

const NOTHING = 'Nothing to change was given. Name at least one field.'
const given = (p: object) => Object.values(p).some((v) => v !== undefined)
/** Notes that were written over, said back once, so a mistake can be undone. */
const overwritten = (before: string | undefined, p: DrawerEdit) => (p.notes !== undefined && before && before !== p.notes.trim() ? { previous_notes: before } : {})

export function updateEntry(d: Draft, id: string, p: EntryEdit) {
  if (!given(p)) throw new ToolError(NOTHING)
  const was = openOr(d.s, id)
  editEntry(d, id, p)
  const e = openOr(d.s, id)
  const moved = was.ledgerId !== e.ledgerId ? ` It is now in ${placeInShelf(d.s, e, 'the tray')}.` : ''
  return { summary: `Updated "${e.title}".${moved}`, entry: entryFull(d.s, e, d.ctx.now), ...overwritten(was.notes, p) }
}

/** `start`: and it goes on the desk, where its session of its own, if it had one, goes on. */
export function createEntry(d: Draft, p: EntryEdit & { title: string }, start = false) {
  const { title, ledger, ...rest } = p
  const had = new Set(d.s.entries.map((e) => e.id))
  d.do({ type: 'entry/add', title, ledgerId: ledger ? ledgerIdOr(d.s, ledger) : null, estimateMin: rest.estimate_min ?? null })
  const id = d.s.entries.find((e) => !had.has(e.id))?.id
  if (!id) throw new ToolError('The title is empty.')
  editEntry(d, id, rest)
  if (start) {
    if (!d.s.desk.device) throw new ToolError(noDesk)
    const go = switchToAction(d.s, { kind: 'entry', entry: openOr(d.s, id) })
    if (go) d.do(go)
  }
  const e = openOr(d.s, id)
  return { summary: `Filed "${e.title}" to ${placeInShelf(d.s, e, 'the tray')}.`, entry: entryFull(d.s, e, d.ctx.now) }
}

export function deleteEntry(d: Draft, id: string) {
  const e = openOr(d.s, id)
  d.do({ type: 'entry/delete', id: e.id })
  return { summary: `Moved "${e.title}" to the trash, where it stays for thirty days. mayorly_restore_entry brings it back.`, id: e.id }
}

/** Back from the trash, or open again after it was cleared. */
export function restoreEntry(d: Draft, idIn: string) {
  const id = idIn.replace(/^entry:/, '')
  const live = d.s.entries.find((e) => e.id === id)
  if (live && live.doneAt === null) return { summary: `"${live.title}" is already open.`, entry: entryFull(d.s, live, d.ctx.now) }
  if (!live && !d.s.trash.some((e) => e.id === id)) throw new ToolError(`No cleared or deleted entry has the id ${idIn}. mayorly_list_history gives ids.`)
  d.do(live ? { type: 'entry/reopen', id } : { type: 'entry/restore', id })
  const e = openOr(d.s, id)
  return { summary: `"${e.title}" is ${live ? 'open again' : 'back from the trash'}, where it stood in the flow.`, entry: entryFull(d.s, e, d.ctx.now) }
}

export function emptyTrash(d: Draft, id: string | undefined) {
  if (id) {
    const t = d.s.trash.find((e) => e.id === id.replace(/^entry:/, ''))
    if (!t) throw new ToolError('Nothing in the trash has that id. mayorly_list_history with show="trash" gives ids.')
    d.do({ type: 'trash/drop', id: t.id })
    return { summary: `"${t.title}" is gone for good.`, removed: 1 }
  }
  const n = d.s.trash.length
  if (n) d.do({ type: 'trash/empty' })
  return { summary: n ? `Emptied the trash: ${n} ${n === 1 ? 'entry is' : 'entries are'} gone for good.` : 'The trash was already empty.', removed: n }
}

export function moveToCouch(d: Draft, id: string) {
  const e = openOr(d.s, id)
  if (e.doneAt !== null) throw new ToolError(`"${e.title}" is cleared. Restore it first.`)
  d.do({ type: 'entry/toLeisure', id: e.id })
  const x = d.s.leisure.find((i) => i.archivedAt === null && same(i.title, e.title))!
  return { summary: `"${e.title}" is now on the couch list and out of the flow.`, item: couchFull(d.s, x, d.ctx.now) }
}

export function historyView(s: MayorlyState, show: 'cleared' | 'trash', limit: number, offset: number) {
  const tz = zoneOf(s)
  const all = show === 'trash'
    ? [...s.trash].sort((a, b) => b.deletedAt - a.deletedAt).map((e) => ({ e, at: e.deletedAt }))
    : s.entries.filter((e) => e.doneAt !== null).sort((a, b) => b.doneAt! - a.doneAt!).map((e) => ({ e, at: e.doneAt! }))
  const page = all.slice(offset, offset + limit)
  return {
    summary: `${all.length} ${show === 'trash' ? 'in the trash' : 'cleared'}; showing ${page.length}.`,
    total: all.length,
    has_more: offset + page.length < all.length,
    ...(offset + page.length < all.length ? { next_offset: offset + page.length } : {}),
    entries: page.map(({ e, at }) => ({ id: e.id, title: e.title, ledger: ledgerOf(s, e.ledgerId)?.code ?? null, [show === 'trash' ? 'deleted' : 'cleared']: local(at, tz) })),
  }
}

/** Focus time per day and per ledger, from the desk's own log of intervals, as the Record tab counts it. */
export function recordView(s: MayorlyState, days: number, now: number) {
  const tz = zoneOf(s)
  // Each day's first moment, oldest first, worked out once: the zone lookups are the slow part.
  const starts = [startOfDayIn(now, tz)]
  for (let i = 1; i < days; i++) starts.unshift(startOfDayIn(starts[0] - 12 * 3_600_000, tz))
  const keys = starts.map((t) => dayKey(t, tz))
  const from = starts[0]
  const byDay = new Map<string, { focus: number; couch: number }>()
  const byLedger = new Map<string, number>()
  for (const x of s.segments) {
    if (x.kind === 'rest') continue
    const end = Math.min(x.end ?? now, now)
    if (end <= from) continue
    for (let i = 0; i < starts.length; i++) {
      const ms = Math.min(end, starts[i + 1] ?? Infinity) - Math.max(x.start, starts[i])
      if (ms <= 0) continue
      const day = byDay.get(keys[i]) ?? byDay.set(keys[i], { focus: 0, couch: 0 }).get(keys[i])!
      if (x.kind === 'focus') {
        day.focus += ms
        const l = ledgerOf(s, x.ledgerId)?.name ?? 'No ledger'
        byLedger.set(l, (byLedger.get(l) ?? 0) + ms)
      } else day.couch += ms
    }
  }
  const focus = [...byDay.values()].reduce((n, d) => n + d.focus, 0)
  return {
    summary: `${minutes(focus)} minutes of focus in the last ${days} ${days === 1 ? 'day' : 'days'} (${tz}); ${s.entries.filter((e) => (e.doneAt ?? 0) >= from).length} entries cleared.`,
    by_day: [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, d]) => ({ day, focus_min: minutes(d.focus), couch_min: minutes(d.couch) })),
    by_ledger: [...byLedger].sort((a, b) => b[1] - a[1]).map(([ledger, ms]) => ({ ledger, focus_min: minutes(ms) })),
  }
}

// ---- The couch ----

export function updateCouchItem(d: Draft, id: string, p: DrawerEdit & { title?: string; put_back?: boolean }) {
  if (!given(p)) throw new ToolError(NOTHING)
  const was = couchOr(d.s, id)
  if (p.put_back && was.archivedAt !== null) d.do({ type: 'leisure/restore', id: was.id })
  if (p.title !== undefined) d.do({ type: 'leisure/update', id: was.id, patch: { title: p.title } })
  editDrawer(d, was.id, p)
  const x = couchOr(d.s, id)
  return { summary: p.put_back && was.archivedAt !== null ? `"${x.title}" is back on the couch list.` : `Updated "${x.title}" on the couch list.`, item: couchFull(d.s, x, d.ctx.now), ...overwritten(was.notes, p) }
}

export function removeCouchItem(d: Draft, id: string, finished: boolean) {
  const x = couchOr(d.s, id)
  if (x.archivedAt !== null) return { summary: `"${x.title}" was already off the couch list.` }
  d.do({ type: finished ? 'leisure/clear' : 'leisure/delete', id: x.id })
  return { summary: `"${x.title}" is ${finished ? 'done and ' : ''}off the couch list. The time and coins it took are kept.` }
}

// ---- Ledgers ----

/** The headings inside a ledger, by name. */
export interface SectionsEdit {
  /** All of them, in this order: one that is left out goes, one that is not there is made, and `from` and `to` is one that is called otherwise. */
  sections?: (string | { from: string; to: string })[]
  add_sections?: string[]
  remove_sections?: string[]
}
export interface LedgerEdit extends SectionsEdit { name?: string; code?: string; criterion?: string; icon?: string; color?: string; pays_coins?: boolean; work?: boolean; /** Hours of focus a week they would like it to have; null for none. */ weekly_hours?: number | null }

export const iconNamed = (icon: string): string | undefined => ((name) => (GLYPH_NAMES.includes(name) ? name : undefined))(icon.trim().toLowerCase().replace(/[\s_]+/g, '-'))
const iconOr = (icon: string) => {
  const name = iconNamed(icon)
  if (!name) throw new ToolError(`Mayorly has no icon called "${icon}". It has: ${GLYPH_NAMES.join(', ')}.`)
  return name
}
const codeFree = (s: MayorlyState, code: string, self?: string) => {
  const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
  if (c.length < 2) throw new ToolError('A ledger code is 2 to 4 letters or digits, such as WRK.')
  const taken = s.ledgers.find((l) => l.code === c && l.id !== self)
  if (taken) throw new ToolError(`The code ${c} is ${taken.name}'s. Pick another.`)
  return c
}
/** Whether a ledger is work: what becomes of its entries on the plan is the calendar's `work_tasks`. */
function setWork(d: Draft, id: string, work: boolean | undefined) {
  if (work === undefined) return
  const cal = d.s.settings.calendar
  const ids = cal.work.ledgerIds.filter((x) => x !== id)
  d.do({ type: 'settings/update', patch: { calendar: { ...cal, work: { ...cal.work, ledgerIds: work ? [...ids, id] : ids } } } })
}
/** A ledger's sections as they are to be. Those that stay keep their ids, and so the tasks that stand in them. */
function sectionsGiven(l: Ledger, p: SectionsEdit): Section[] | undefined {
  if (!p.sections && !p.add_sections && !p.remove_sections) return undefined
  const was = l.sections ?? []
  const known = (name: string) => {
    const is = sectionNamed(was, name)
    if (!is) throw new ToolError(`${l.name} has no section called "${name}". ${was.length ? `It has: ${was.map((x) => x.name).join(', ')}.` : 'It has none.'}`)
    return is
  }
  let list: Section[] = p.sections ? [] : [...was]
  const put = (name: string, id?: string) => {
    const is = sectionName(name)
    if (!is) throw new ToolError('A section needs a name.')
    if (sectionNamed(list, is)) throw new ToolError(`${l.name} would have two sections called "${is}". Each name is there once.`)
    list.push({ id: id ?? newSectionId([...was, ...list], l.id, is), name: is })
  }
  for (const x of p.sections ?? []) {
    if (typeof x !== 'string') put(x.to, known(x.from).id)
    else ((is) => put(is?.name ?? x, is?.id))(sectionNamed(was, x))
  }
  for (const name of p.add_sections ?? []) if (!sectionNamed(list, name)) put(name)
  const off = new Set((p.remove_sections ?? []).map((name) => known(name).id))
  list = list.filter((x) => !off.has(x.id))
  if (list.length > Math.max(SECTIONS_MAX, was.length)) throw new ToolError(`A ledger holds ${SECTIONS_MAX} sections at most; that would be ${list.length}.`)
  return list
}
const ledgerOut = (s: MayorlyState, id: string) => {
  const l = ledgerOf(s, id)!
  return { id: l.id, code: l.code, name: l.name, criterion: l.criterion, icon: l.glyph, color: l.theme ?? 'amber', pays_coins: l.pays !== false, work: s.settings.calendar.work.ledgerIds.includes(l.id), weekly_hours: l.aimMin ? l.aimMin / 60 : null, sections: (l.sections ?? []).map((x) => x.name) }
}

export function createLedger(d: Draft, p: LedgerEdit & { name: string; criterion: string }) {
  if (d.s.ledgers.length >= LEDGER_CAP) throw new ToolError(`The shelf is full: ${LEDGER_CAP} ledgers. Delete or merge one first.`)
  const used = new Set(d.s.ledgers.map((l) => l.theme ?? 'amber'))
  const theme = (p.color ?? LEDGER_THEMES.find((t) => !used.has(t)) ?? 'amber') as LedgerTheme
  d.do({ type: 'ledger/create', name: p.name, code: p.code ? codeFree(d.s, p.code) : undefined, criterion: p.criterion, glyph: p.icon ? iconOr(p.icon) : 'crosshair', pays: p.pays_coins, theme })
  const l = d.s.ledgers.at(-1)
  if (!l || !same(l.name, p.name)) throw new ToolError('Mayorly did not make that ledger. The name may be empty.')
  if (p.weekly_hours) d.do({ type: 'ledger/update', id: l.id, patch: { aimMin: p.weekly_hours * 60 } })
  const sections = sectionsGiven(l, p)
  if (sections?.length) d.do({ type: 'ledger/update', id: l.id, patch: { sections } })
  setWork(d, l.id, p.work)
  return { summary: `Made the ledger ${l.name} (${l.code}).`, ledger: ledgerOut(d.s, l.id) }
}

export function updateLedger(d: Draft, name: string, p: LedgerEdit) {
  if (!given(p)) throw new ToolError(NOTHING)
  const l = realLedger(d.s, name)
  const patch = { name: p.name, code: p.code === undefined ? undefined : codeFree(d.s, p.code, l.id), criterion: p.criterion, glyph: p.icon === undefined ? undefined : iconOr(p.icon), theme: p.color as LedgerTheme | undefined, pays: p.pays_coins, aimMin: p.weekly_hours === undefined ? undefined : (p.weekly_hours ?? 0) * 60, sections: sectionsGiven(l, p) }
  const gone = new Set((l.sections ?? []).filter((x) => patch.sections && !patch.sections.some((y) => y.id === x.id)).map((x) => x.id))
  const left = d.s.entries.filter((e) => e.doneAt === null && e.sectionId && gone.has(e.sectionId)).length
  if (given(patch)) d.do({ type: 'ledger/update', id: l.id, patch })
  setWork(d, l.id, p.work)
  const out = ledgerOut(d.s, l.id)
  return { summary: `Updated ${out.name} (${out.code}).${left ? ` ${left} open ${left === 1 ? 'entry that stood in a section it no longer has stays' : 'entries that stood in a section it no longer has stay'} in it, without one.` : ''}`, ledger: out }
}

export function deleteLedger(d: Draft, name: string, into: string | undefined) {
  const l = realLedger(d.s, name)
  const n = d.s.entries.filter((e) => e.ledgerId === l.id).length
  if (into === undefined) {
    d.do({ type: 'ledger/delete', id: l.id })
    setWork(d, l.id, d.s.settings.calendar.work.ledgerIds.includes(l.id) ? false : undefined)
    return { summary: `Deleted the ledger ${l.name}. Its ${n} ${n === 1 ? 'entry' : 'entries'} went to the tray; nothing in it was deleted.` }
  }
  const to = realLedger(d.s, into)
  if (to.id === l.id) throw new ToolError('A ledger cannot be merged into itself.')
  d.do({ type: 'ledger/merge', from: l.id, into: to.id, asked: true, log: `${l.name} merged into ${to.name}` })
  setWork(d, l.id, d.s.settings.calendar.work.ledgerIds.includes(l.id) ? false : undefined)
  return { summary: `Merged ${l.name} into ${to.name}: ${n} ${n === 1 ? 'entry' : 'entries'} moved.`, ledger: ledgerOut(d.s, to.id) }
}

// ---- The desk ----

/** What a word on the desk is, as an action. */
export function deskAction(s: MayorlyState, what: 'skip' | 'skip_rest' | 'switch_back' | 'stand_down'): Action {
  if (s.desk.status === 'idle') throw new ToolError('The desk is idle: nothing is being timed.')
  if (what === 'skip') return { type: 'desk/skip' }
  if (what === 'stand_down') return { type: 'desk/standDown' }
  if (what === 'skip_rest') {
    if (s.desk.block?.kind !== 'rest') throw new ToolError('The desk is not on a rest.')
    return { type: 'desk/skipRest' }
  }
  const back = switchBack(s) ?? switchSession(s)?.block
  if (!back && !restSession(s)) throw new ToolError('There is nothing to switch back to.')
  if (back?.leisureId && balance(s) < 1) throw new ToolError(`Switching back would be to "${taskTitle(s, back.leisureId)}" on the couch, and there are no coins to spend. Clear entries or focus to earn some.`)
  return { type: 'desk/switch' }
}

/** Working through a ledger, the whole flow, or a superset. */
export function modeAction(s: MayorlyState, mode: 'ledger' | 'blitz' | 'today' | 'superset', p: { ledger?: string; superset?: string }): Action {
  if (mode === 'ledger') {
    if (!p.ledger) throw new ToolError('Name the ledger to work in.')
    return { type: 'desk/select', ledgerId: realLedger(s, p.ledger).id }
  }
  if (mode === 'blitz') {
    if (!openFlow(s).length) throw new ToolError('The flow is empty: there is nothing to start.')
    return { type: 'desk/deploy', mode: 'blitz' as Mode }
  }
  if (mode === 'today') return { type: 'desk/deploy', mode: 'blitz' as Mode, today: true }
  if (!p.superset) throw new ToolError('Name the superset to run. mayorly_list_supersets lists them.')
  const ss = supersetOr(s, p.superset)
  if (!ss.slots.length) throw new ToolError(`"${ss.name}" has no slots. Add some with mayorly_save_superset.`)
  return { type: 'desk/deploy', mode: 'superset' as Mode, supersetId: ss.id }
}

// ---- Supersets ----

const supersetOr = (s: MayorlyState, ref: string): Superset => {
  const ss = s.supersets.find((x) => x.id === ref) ?? s.supersets.find((x) => same(x.name, ref))
  if (!ss) throw new ToolError(`No superset is called "${ref}". mayorly_list_supersets lists them.`)
  return ss
}
const supersetOut = (s: MayorlyState, x: Superset) => ({
  id: x.id,
  name: x.name,
  slots: x.slots.map((sl) => {
    const t = sl.target
    return { minutes: sl.minutes, ...(t.kind === 'ledger' ? { ledger: ledgerOf(s, t.ledgerId)?.code ?? null } : { entry_id: t.entryId, title: s.entries.find((e) => e.id === t.entryId)?.title ?? null }) }
  }),
  rounds: x.rounds,
  rest_min: x.restMin,
  round_rest_min: x.roundRestMin,
  order: x.order,
  when_cleared: x.onClear === 'next-slot' ? 'next_slot' : 'next_in_ledger',
})
export const supersetsView = (s: MayorlyState) => ({ summary: `${s.supersets.length} ${s.supersets.length === 1 ? 'superset' : 'supersets'}.`, supersets: s.supersets.map((x) => supersetOut(s, x)) })

export interface SupersetEdit { name?: string; slots?: { ledger?: string; entry_id?: string; minutes: number }[]; rounds?: number; rest_min?: number; round_rest_min?: number; order?: 'fixed' | 'shuffle'; when_cleared?: 'next_in_ledger' | 'next_slot' }

export function saveSuperset(d: Draft, ref: string | undefined, p: SupersetEdit) {
  const old = ref === undefined ? null : supersetOr(d.s, ref)
  if (!old && (!p.name?.trim() || !p.slots?.length)) throw new ToolError('A new superset needs a name and at least one slot.')
  const slots = p.slots?.map((x) => {
    if ((x.ledger === undefined) === (x.entry_id === undefined)) throw new ToolError('Each slot is either a ledger or an entry_id, with minutes.')
    const target = x.ledger !== undefined ? { kind: 'ledger' as const, ledgerId: realLedger(d.s, x.ledger).id } : { kind: 'entry' as const, entryId: openOr(d.s, x.entry_id!).id }
    return { id: d.ctx.newId(), target, minutes: x.minutes }
  })
  const superset: Superset = {
    id: old?.id ?? d.ctx.newId(),
    name: p.name ?? old?.name ?? '',
    slots: slots ?? old?.slots ?? [],
    rounds: p.rounds ?? old?.rounds ?? 3,
    restMin: p.rest_min ?? old?.restMin ?? d.s.settings.shortRestMin,
    roundRestMin: p.round_rest_min ?? old?.roundRestMin ?? d.s.settings.longRestMin,
    order: p.order ?? old?.order ?? 'fixed',
    onClear: p.when_cleared ? (p.when_cleared === 'next_slot' ? 'next-slot' : 'next-in-ledger') : old?.onClear ?? 'next-in-ledger',
  }
  d.do({ type: 'superset/save', superset })
  return { summary: `${old ? 'Updated' : 'Made'} the superset "${superset.name}".`, superset: supersetOut(d.s, supersetOr(d.s, superset.id)) }
}

export function deleteSuperset(d: Draft, ref: string) {
  const ss = supersetOr(d.s, ref)
  const was = supersetOut(d.s, ss)
  d.do({ type: 'superset/delete', id: ss.id })
  // It has no trash, so it is said back whole.
  return { summary: `Deleted the superset "${ss.name}".`, deleted: was }
}

// ---- The market ----

export function marketView(s: MayorlyState, now: number) {
  const tz = zoneOf(s)
  const on = s.market.filter((m) => m.archivedAt === null)
  return {
    summary: `${on.length} on sale; ${balance(s)} coins to spend.`,
    coins: balance(s),
    items: on.map((m) => ({ id: m.id, title: m.title, price: m.price, note: m.note ?? null, bought: marketBought(s, m.id).count })),
    purchases: purchases(s).slice(0, 15).map((p) => ({ purchase_id: p.id, title: p.title, price: p.price, at: when(p.at, tz), refunded: p.refunded, can_undo: !p.refunded && now - p.at <= MARKET_UNDO_MS })),
    removed: s.market.filter((m) => m.archivedAt !== null).slice(-10).map((m) => ({ id: m.id, title: m.title, price: m.price })),
  }
}

export interface MarketEdit { action: 'add' | 'update' | 'remove' | 'restore' | 'buy' | 'undo_purchase'; item_id?: string; purchase_id?: string; title?: string; price?: number; note?: string }

export function market(d: Draft, p: MarketEdit) {
  const coins = () => ({ coins: balance(d.s) })
  const itemOr = () => {
    const m = d.s.market.find((x) => x.id === p.item_id)
    if (!m) throw new ToolError(p.item_id ? `Nothing in the market has the id ${p.item_id}.` : `${p.action} needs item_id. mayorly_list_market gives ids.`)
    return m
  }
  if (p.action === 'add') {
    if (!p.title?.trim() || p.price === undefined) throw new ToolError('A new item needs a title and a price in coins.')
    d.do({ type: 'market/add', title: p.title, price: p.price, note: p.note })
    const m = d.s.market.at(-1)!
    return { summary: `"${m.title}" is on sale for ${m.price} ${m.price === 1 ? 'coin' : 'coins'}.`, item: m.id, ...coins() }
  }
  if (p.action === 'undo_purchase') {
    const list = purchases(d.s).filter((x) => !x.refunded)
    const buy = p.purchase_id ? list.find((x) => x.id === p.purchase_id) : list[0]
    if (!buy) throw new ToolError('There is no such purchase to undo.')
    if (d.ctx.now - buy.at > MARKET_UNDO_MS) throw new ToolError(`"${buy.title}" was bought more than ${MARKET_UNDO_MS / 60_000} minutes ago, which is too late to undo.`)
    d.do({ type: 'market/undo', txId: buy.id })
    return { summary: `Undid "${buy.title}": ${buy.price} coins back.`, ...coins() }
  }
  const m = itemOr()
  if (p.action === 'restore') {
    d.do({ type: 'market/restore', id: m.id })
    return { summary: `"${m.title}" is back on sale.`, ...coins() }
  }
  if (m.archivedAt !== null) throw new ToolError(`"${m.title}" is not on sale. Use restore first.`)
  if (p.action === 'remove') {
    d.do({ type: 'market/delete', id: m.id })
    return { summary: `"${m.title}" is off the market. restore brings it back.`, ...coins() }
  }
  if (p.action === 'update') {
    d.do({ type: 'market/update', id: m.id, patch: { title: p.title, price: p.price, note: p.note } })
    const x = itemOr()
    return { summary: `"${x.title}" costs ${x.price} coins.`, ...coins() }
  }
  if (balance(d.s) < m.price) throw new ToolError(`"${m.title}" costs ${m.price} coins and there are ${balance(d.s)}.`)
  d.do({ type: 'market/buy', id: m.id })
  const tx = purchases(d.s)[0]
  return { summary: `Bought "${m.title}" for ${m.price} coins. It can be undone for ${MARKET_UNDO_MS / 60_000} minutes.`, purchase_id: tx?.id ?? null, ...coins() }
}

// ---- The calendar ----

export interface EventEdit {
  title?: string; start?: string; end?: string; minutes?: number; entry_id?: string | null; note?: string; /** Rings so many minutes ahead; null never. */ remind_min?: number | null
  /** How often it comes back, in words, "once" or null for no more; the last day it may, or so many times. */
  repeat?: string | null; until?: string | null; times?: number
  /** Of one that comes back: this one alone, it and the later ones, or all of them. */
  which?: Reach
}

/** One made in Mayorly by its id, or one day of one that comes back by the id that says both. */
const eventOr = (s: MayorlyState, id: string): EventOn => {
  const e = eventAt(s, id)
  if (!e) throw new ToolError(`No event made in Mayorly has the id ${id}. mayorly_get_plan gives event ids. Busy time from an outside calendar can only be changed in that calendar.`)
  return e
}
const eventOut = (s: MayorlyState, e: EventOn, now: number) => {
  const tz = zoneOf(s)
  const repeats = comesText(e, dayAt(now, tz))
  return { event_id: e.id, title: e.title, start: local(e.start, tz), end: local(e.end, tz), entry_id: e.entryId, note: e.note ?? null, ...(e.remindMin === undefined ? {} : { remind_min: e.remindMin }), ...(repeats ? { repeats } : {}), time_zone: tz }
}
function span(s: MayorlyState, p: EventEdit, was?: { start: number; end: number }) {
  const tz = zoneOf(s)
  if (p.end !== undefined && p.minutes !== undefined) throw new ToolError('Give end or minutes, not both.')
  const start = p.start !== undefined ? parseTime(p.start, tz) : was?.start
  if (start === undefined) throw new ToolError('An event needs a start.')
  const end = p.end !== undefined ? parseTime(p.end, tz) : p.minutes !== undefined ? start + p.minutes * 60_000 : was ? start + was.end - was.start : undefined
  if (end === undefined) throw new ToolError('An event needs an end, or minutes.')
  if (end <= start) throw new ToolError('The event ends before it starts.')
  if (end - start > 86_400_000) throw new ToolError('An event lasts a day at most. Make one for each day.')
  return { start, end }
}
/** How often it comes, and until when, as it was said. A time said along is the start's to say. */
function often(s: MayorlyState, p: EventEdit, start: number): Pick<EventPatch, 'repeat' | 'until' | 'times'> {
  const out: ReturnType<typeof often> = {}
  if (p.repeat !== undefined) {
    const x = eventOften(p.repeat ?? 'once', start, zoneOf(s))
    if (!x) throw new ToolError(`"${p.repeat}" is not a repeat Mayorly can read. Say it as ${OFTEN_HOW}.`)
    Object.assign(out, { repeat: x.repeat, ...(x.until ? { until: x.until } : {}), ...(x.times ? { times: x.times } : {}) })
  }
  if (p.until != null && p.times !== undefined) throw new ToolError('Give until or times, not both.')
  if (p.until !== undefined) {
    out.until = p.until === null ? null : cleanDay(p.until.trim())
    if (p.until !== null && !out.until) throw new ToolError(`"${p.until}" is not a day. until is YYYY-MM-DD, the last day it may come.`)
  }
  if (p.times !== undefined) out.times = p.times
  return out
}

export function addEvent(d: Draft, p: EventEdit) {
  const { start, end } = span(d.s, p)
  const e = p.entry_id ? openOr(d.s, p.entry_id) : null
  if (e && e.doneAt !== null) throw new ToolError(`"${e.title}" is cleared.`)
  if (e && end <= d.ctx.now) throw new ToolError('That time has passed, so no work can be planned there.')
  if (!e && !p.title?.trim()) throw new ToolError('An event needs a title, or an entry_id to plan work on.')
  const { repeat, ...ends } = often(d.s, p, start)
  if (e && repeat) throw new ToolError('Time for an entry is planned once. An entry that comes back has a repeat of its own (mayorly_update_entry); an event that comes back is not for an entry.')
  if (!repeat && (ends.until || ends.times)) throw new ToolError('until and times are for an event with a repeat.')
  d.do({ type: 'calendar/event-add', title: p.title ?? '', start, end, entryId: e?.id ?? null, note: p.note, ...(p.remind_min === undefined ? {} : { remindMin: p.remind_min }), ...(repeat ? { repeat, ...ends } : {}) })
  const ev = eventOut(d.s, d.s.calendar.events.at(-1)!, d.ctx.now)
  // The first of its days may be a later one than the day that was said.
  const made = d.s.calendar.events.at(-1)!
  return { summary: `${e ? 'Pinned' : 'Added'} "${ev.title}", ${ev.repeats ? `${ev.repeats}, first ` : ''}${when(made.start, ev.time_zone)} to ${when(made.end, ev.time_zone)}. The planner works around it.`, event: ev }
}

export function updateEvent(d: Draft, id: string, { which, ...p }: EventEdit) {
  if (!given(p)) throw new ToolError(NOTHING)
  const e = eventOr(d.s, id)
  const moved = p.start !== undefined || p.end !== undefined || p.minutes !== undefined
  const entryId = p.entry_id === undefined ? undefined : p.entry_id === null ? null : openOr(d.s, p.entry_id).id
  const to = moved ? span(d.s, p, e) : undefined
  const comes = often(d.s, p, to?.start ?? e.start)
  const again = Object.keys(comes).length > 0
  if (which && !seriesOf(d.s, id)) throw new ToolError(`"${e.title}" comes once, so which is not for it.`)
  if (which === 'one' && again) throw new ToolError('One of them alone cannot come more often, or longer. Give which: "later" or "all".')
  if (entryId && (comes.repeat || (seriesOf(d.s, id) && which && which !== 'one'))) throw new ToolError('Time for an entry is planned once, so an event that comes back is not for an entry.')
  if (e.entryId && comes.repeat && entryId !== null) throw new ToolError('Time for an entry is planned once. An entry that comes back has a repeat of its own (mayorly_update_entry).')
  // What was before is as it was, unless all of them were meant.
  const scope = which ?? (again && e.series ? 'later' : undefined)
  d.do({ type: 'calendar/event-update', id, ...(scope ? { scope } : {}), patch: { title: p.title, note: p.note, ...(entryId === undefined ? {} : { entryId }), ...(to ?? {}), ...comes, ...(p.remind_min === undefined ? {} : { remindMin: p.remind_min }) } })
  const is = scope === 'later' || scope === 'all' ? afterChange(d.s, id, to?.start ?? e.start) : eventAt(d.s, id)
  if (!is) throw new ToolError(`Mayorly did not change "${e.title}" that way.`)
  const ev = eventOut(d.s, is, d.ctx.now)
  const said = !e.series || !scope ? (e.series ? ', this one alone' : '') : scope === 'one' ? ', this one alone' : scope === 'later' ? ', it and the later ones' : ', all of them'
  return { summary: `Updated "${ev.title}": ${ev.start} to ${ev.end}${ev.repeats && scope !== 'one' ? `, ${ev.repeats}` : ''}${said}.`, event: ev }
}

export function deleteEvent(d: Draft, id: string, which?: Reach) {
  // Events have no trash, so the whole event is said back.
  const e = eventOr(d.s, id)
  const ev = eventOut(d.s, e, d.ctx.now)
  const series = seriesOf(d.s, id)
  if (which && !series) throw new ToolError(`"${e.title}" comes once, so which is not for it.`)
  const scope = which ?? (series ? (e.series ? 'one' : 'all') : undefined)
  d.do({ type: 'calendar/event-delete', id, ...(scope ? { scope } : {}) })
  const what = scope === 'one' ? `, this one alone; it still comes ${ev.repeats}` : scope === 'later' ? ', it and the later ones' : scope === 'all' ? ', all of them' : ''
  return { summary: `Deleted "${ev.title}" (${ev.start} to ${ev.end}) from the calendar${what}.`, deleted: ev }
}

export function setWorkDay(d: Draft, day: string, off: boolean) {
  parseTime(day, zoneOf(d.s))
  d.do({ type: 'calendar/work-day', day, off })
  const has = d.s.settings.calendar.work.hours.some((x) => x.length)
  return { summary: `${day} is ${off ? 'a day off work' : 'a work day again'}.${has ? '' : ' No hours are blocked yet, so it changes nothing until they are (mayorly_update_settings).'}`, day, off }
}

export function outsideCalendar(d: Draft, id: string, p: { label?: string; keep_titles?: boolean; remove?: boolean }) {
  const f = d.s.calendar.feeds.find((x) => x.id === id)
  if (!f) throw new ToolError('No outside calendar has that id. mayorly_get_settings lists them.')
  if (p.remove) {
    d.do({ type: 'calendar/feed-remove', id })
    return { summary: `Mayorly no longer reads "${f.label}". The calendar itself is untouched; adding it again needs its secret address, in the app.` }
  }
  if (p.label === undefined && p.keep_titles === undefined) throw new ToolError(NOTHING)
  d.do({ type: 'calendar/feed-update', id, patch: { label: p.label, titles: p.keep_titles } })
  const x = d.s.calendar.feeds.find((y) => y.id === id)!
  return { summary: `"${x.label}" ${x.titles ? 'keeps its event titles' : 'shows only Busy'}.` }
}

// ---- House rules and recipes ----

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const recipeOut = (r: Recipe) => ({
  id: r.id, name: r.name, line: r.line, estimate_min: r.estimateMin, start: r.start, enabled: r.enabled,
  ...(r.when.kind === 'daily' ? { daily: { days: r.when.days, at: clock(r.when.at), on_holidays: r.when.holidays } } : r.when.kind === 'repeat' ? { repeat: recipeTyped(r.when), at: clock(r.when.at) } : { key: r.when.key }),
  ...(r.notes ? { notes: r.notes } : {}), ...(r.steps ? { steps: r.steps } : {}),
})
export const rulesView = (s: MayorlyState) => ({
  summary: `${s.houseRules.length} house rules and ${s.recipes.length} recipes.`,
  house_rules: s.houseRules.map((r) => ({ id: r.id, text: r.text, learned: !!r.learnedFrom })),
  recipes: s.recipes.map(recipeOut),
})

export function houseRule(d: Draft, p: { action: 'add' | 'update' | 'delete'; id?: string; text?: string }) {
  if (p.action !== 'delete' && !p.text?.trim()) throw new ToolError('Say the rule in text.')
  if (p.action === 'add') {
    d.do({ type: 'rule/add', text: p.text! })
    return { summary: 'Added the house rule. The clerk reads it before every filing.', rule: d.s.houseRules.at(-1)! }
  }
  const r = d.s.houseRules.find((x) => x.id === p.id)
  if (!r) throw new ToolError('No house rule has that id. mayorly_list_rules gives ids.')
  d.do(p.action === 'delete' ? { type: 'rule/delete', id: r.id } : { type: 'rule/update', id: r.id, text: p.text! })
  return { summary: p.action === 'delete' ? `Deleted the house rule: ${r.text}` : 'Updated the house rule.' }
}

// ---- Chores ----

/** `on_the_list`: to do now, and what a rest may ask for; else the day it comes up. */
const choreOut = (s: MayorlyState, c: Chore, now: number) => ((today) => ({
  id: c.id, title: c.title, repeat: repeatText(c.repeat).toLowerCase(), ...(c.repeat ? { missed_ones_add_up: !!c.adds } : {}), on_the_list: choreDue(c, today), ...(choreDue(c, today) ? {} : { comes_up: choreComes(c) }),
  ...(choreLate(c, today) ? { overdue_since: choreLate(c, today), times_to_do: choreOwed(c, today) } : {}), last_done: when(c.doneAt, zoneOf(s)), last_asked: when(c.askedAt, zoneOf(s)),
}))(choreToday(s, now))

/** What a rest asks for, in words. */
const chorePick = { order: 'in turn', random: 'at random', choose: 'by letting the person choose' } as const

export function choresView(s: MayorlyState, now: number) {
  const list = choresOf(s)
  const due = choresNow(s, now).length
  const asked = askedChore(s)
  const late = choresNow(s, now).filter((c) => choreLate(c, choreToday(s, now))).length
  // What the rests do is as the device that runs them has it.
  const rests = timersOf(s).chores
  const own = s.desk.device?.own?.chores ? ` ${s.desk.device.name}, which runs the desk, has that for itself.` : ''
  return {
    summary: `${list.length === 1 ? '1 chore' : `${list.length} chores`}${due < list.length ? `, ${due} on the list now` : ''}${late ? `, ${late} overdue` : ''}. ${!rests.on ? 'Rests do not ask for one: chores are turned off in settings.' : list.length ? `Each rest asks for one, ${chorePick[rests.pick]}${rests.keep ? ', and once it is done for the next' : ''}.` : 'With chores on the list, each rest asks for one.'}${own}`,
    asked_now: asked ? { title: asked.chore?.title ?? null, done: asked.done } : null,
    settings: choresOut(s.settings.chores),
    chores: list.map((c) => choreOut(s, c, now)),
  }
}

/** `repeat`: how often it comes up, in words; `day`: the day it comes onto the list, 2026-12-27; `adds_up`: whether missed ones do; `entry_id`: of from_task, the task that is a chore; `ledger`: of to_task, where it goes. */
export interface ChoreEdit { action: 'add' | 'update' | 'delete' | 'done' | 'not_done' | 'from_task' | 'to_task'; id?: string; title?: string; titles?: string[]; repeat?: string; day?: string; adds_up?: boolean; entry_id?: string; ledger?: string | null }

/** The words and the day as the list keeps them. A day in the words ("tomorrow") is one too. */
function choreWhen(d: Draft, p: Pick<ChoreEdit, 'repeat' | 'day'>): Partial<When> {
  const today = choreToday(d.s, d.ctx.now)
  const said = p.repeat === undefined ? undefined : whenOf(p.repeat, today)
  if (said === null) throw new ToolError(`"${p.repeat}" is not a repeat Mayorly can read. Say it as "every day", "every 3 days", "every sunday", "every mon, wed and fri", "every other saturday", "every month on the 1st" or "every 3 months", or "once".`)
  const day = p.day === undefined ? undefined : cleanDay(p.day) ?? whenOf(p.day, today)?.due
  if (p.day !== undefined && day === undefined) throw new ToolError(`"${p.day}" is not a day Mayorly can read. Use YYYY-MM-DD.`)
  const due = day === undefined ? said?.due : day
  return { ...(said && (said.repeat || said.due === undefined) ? { repeat: said.repeat } : {}), ...(due === undefined ? {} : { due }) }
}
/** "on Sunday", "tomorrow": the day it comes up next; nothing for one that is on the list now. */
export function choreNextText(s: MayorlyState, id: string, now: number): string {
  const c = choresOf(s).find((x) => x.id === id)
  return c ? nextText(c, choreToday(s, now)) : ''
}
/** ", every Sunday, next on Sunday"; nothing for one to do once, now. */
export function choreWhenText(s: MayorlyState, id: string, now: number): string {
  const [c, at] = [choresOf(s).find((x) => x.id === id), choreNextText(s, id, now)]
  if (!c) return ''
  return c.repeat ? `, ${oftenText(c)}${at ? `, next ${at}` : ''}` : at ? `, ${at}` : ''
}
/** ", 2 more to do" of one just done that is owed more often; else when it is next. */
export function choreLeftText(s: MayorlyState, id: string, now: number): string {
  const [c, at] = [choresOf(s).find((x) => x.id === id), choreNextText(s, id, now)]
  return !c?.repeat ? '' : at ? `, next ${at}` : `, ${choreOwed(c, choreToday(s, now))} more to do`
}

/** A task that is a chore: off the flow and onto the chore list, with how often where that is said. */
function fromTask(d: Draft, p: ChoreEdit) {
  const now = d.ctx.now
  const e = openOr(d.s, p.entry_id ?? '')
  if (e.doneAt !== null) throw new ToolError(`"${e.title}" is cleared. Restore it first.`)
  if (choreNamed(choresOf(d.s), choreTitle(e.title))) throw new ToolError(`"${e.title}" is a chore already. Delete the task instead.`)
  if (choresOf(d.s).length >= CHORES_CAP) throw new ToolError(`The list is full at ${CHORES_CAP} chores. Delete some first.`)
  const had = new Set(choresOf(d.s).map((c) => c.id))
  d.do({ type: 'entry/toChore', id: e.id, ...choreWhen(d, p), adds: p.adds_up })
  const is = choresOf(d.s).find((c) => !had.has(c.id))
  if (!is) throw new ToolError(`"${e.title}" has been worked on or is on the desk, so it stays a task: its time belongs to it.`)
  return { summary: `"${is.title}" is a chore now${choreWhenText(d.s, is.id, now)}, and no longer a task.`, chore: choreOut(d.s, is, now) }
}

export function chore(d: Draft, p: ChoreEdit) {
  const now = d.ctx.now
  if (p.action === 'from_task') return fromTask(d, p)
  if (p.action === 'add') {
    // "Clean the bathroom every Sunday" as a title says both.
    const asked = [...(p.title ? [p.title] : []), ...(p.titles ?? [])].map((t) => choreLine(t, choreToday(d.s, now))).filter((x) => x.title)
    if (!asked.length) throw new ToolError('Say the chore in title, or several in titles.')
    const at = choreWhen(d, p)
    const had = new Set(choresOf(d.s).map((c) => c.id))
    if (had.size >= CHORES_CAP) throw new ToolError(`The list is full at ${CHORES_CAP} chores. Delete some first.`)
    const has = (t: string) => !!choreNamed(choresOf(d.s), t)
    const already: string[] = []
    const full: string[] = []
    for (const { title, when: said } of asked) {
      if (has(title)) already.push(title)
      else {
        d.do({ type: 'chore/add', title, ...said, ...at, adds: p.adds_up })
        if (!has(title)) full.push(title)
      }
    }
    const added = choresOf(d.s).filter((c) => !had.has(c.id))
    return {
      summary: [added.length ? `Added ${added.map((c) => `"${c.title}"${choreWhenText(d.s, c.id, now)}`).join('; ')} to the chores.` : 'Added nothing.', already.length ? `Already there: ${already.map((t) => `"${t}"`).join(', ')}.` : '', full.length ? `No room for ${full.length} more: the list holds ${CHORES_CAP}.` : ''].filter(Boolean).join(' '),
      added: added.map((c) => choreOut(d.s, c, now)),
    }
  }
  // What was done for good is off the list, and only comes back as not done.
  const c = (p.action === 'not_done' ? d.s.chores.filter((x) => x.removedAt === null) : choresOf(d.s)).find((x) => x.id === p.id)
  if (!c) throw new ToolError(p.id ? 'No chore has that id. mayorly_list_chores gives ids.' : 'Say which chore in chore_id. mayorly_list_chores gives ids.')
  if (p.action === 'to_task') {
    const to = p.ledger ? ledgerIdOr(d.s, p.ledger) : null
    d.do({ type: 'chore/toEntry', id: c.id, ledgerId: to })
    return { summary: `"${c.title}" is no chore any more: it is a task in ${ledgerOf(d.s, to)?.name ?? 'the tray'}.`, entry: entryFull(d.s, d.s.entries.at(-1)!, now) }
  }
  const when_ = p.action === 'update' ? choreWhen(d, p) : {}
  if (p.action === 'update' && (p.title === undefined ? !Object.keys(when_).length && p.adds_up === undefined : !choreTitle(p.title))) throw new ToolError('Say what changes: the chore\'s new words in title, how often in repeat, its day in day, or whether missed ones add up in adds_up.')
  if (p.adds_up !== undefined && p.action === 'update' && !(when_.repeat === undefined ? c.repeat : when_.repeat)) throw new ToolError(`"${c.title}" is done once, so there is nothing to add up. Say how often in repeat as well.`)
  // A day alone is another day for it this time: what it was for stays owed. With a repeat it is that one's first.
  const at = when_.due !== undefined && when_.repeat === undefined ? dayFor(c, when_.due, choreToday(d.s, now)) : when_
  const twin = p.action === 'update' && p.title !== undefined && choreNamed(choresOf(d.s), choreTitle(p.title), c.id)
  if (twin) throw new ToolError(`"${twin.title}" is on the list already, so "${c.title}" keeps its name. Delete one of them instead.`)
  d.do(p.action === 'delete' ? { type: 'chore/remove', id: c.id } : p.action === 'update' ? { type: 'chore/update', id: c.id, title: p.title, ...at, adds: p.adds_up } : { type: 'chore/done', id: c.id, done: p.action === 'done' })
  const is = d.s.chores.find((x) => x.id === c.id && x.removedAt === null)
  return {
    summary: p.action === 'delete' ? `Took "${c.title}" off the chores.` : p.action === 'update' ? `The chore is now "${is!.title}"${choreWhenText(d.s, c.id, now)}.` : p.action === 'done' ? `"${c.title}" is done${is?.repeat ? choreLeftText(d.s, c.id, now) : ' and off the list'}.` : `"${c.title}" is not done.`,
    ...(is ? { chore: choreOut(d.s, is, now) } : {}),
  }
}

export interface RecipeEdit { action: 'add' | 'update' | 'delete' | 'run'; id?: string; name?: string; line?: string; estimate_min?: number | null; start?: boolean; enabled?: boolean; daily?: { days: 'workdays' | 'weekdays' | 'everyday'; at: string; on_holidays?: boolean }; /** On other days, in words, at a time of the day. */ repeat?: string; at?: string; key?: string; notes?: string; steps?: string[] }

export function recipe(d: Draft, p: RecipeEdit) {
  const old = p.action === 'add' ? null : d.s.recipes.find((r) => r.id === p.id)
  if (old === undefined) throw new ToolError('No recipe has that id. mayorly_list_rules gives ids.')
  if (p.action === 'delete') {
    d.do({ type: 'recipe/remove', id: old!.id })
    return { summary: `Deleted the recipe "${old!.name}".`, deleted: recipeOut(old!) }
  }
  if (p.action === 'run') {
    const day = dayKey(d.ctx.now, zoneOf(d.s))
    if (p.start && !d.s.desk.device) throw new ToolError(noDesk)
    d.do({ type: 'recipe/run', id: old!.id, day, start: p.start ?? false })
    const e = d.s.entries.find((x) => x.id === `recipe:${old!.id}:${day}`)
    if (!e) throw new ToolError(`"${old!.name}" made nothing: today's entry was deleted, or its line has no title.`)
    return { summary: `Today's "${e.title}" is ${e.doneAt === null ? 'in the flow' : 'already cleared'}.`, entry: entryFull(d.s, e, d.ctx.now) }
  }
  if ([p.daily, p.repeat, p.key].filter((x) => x !== undefined).length > 1) throw new ToolError('A recipe runs daily, on a repeat or on a key: one of them.')
  const minute = (text: string) => {
    const at = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text)
    if (!at) throw new ToolError('at is a time of day, such as 09:00.')
    return Number(at[1]) * 60 + Number(at[2])
  }
  const had = old?.when.kind === 'key' ? undefined : old?.when
  const at = p.at !== undefined ? minute(p.at) : undefined
  let made: Recipe['when'] | undefined = p.daily ? { kind: 'daily', days: p.daily.days, at: minute(p.daily.at), holidays: p.daily.on_holidays ?? false } : p.key ? { kind: 'key', key: p.key.trim() } : undefined
  if (p.repeat !== undefined) {
    const w = recipeWhen(p.repeat, d.ctx.now, zoneOf(d.s), at ?? had?.at ?? 9 * 60)
    if (!w) throw new ToolError(`"${p.repeat}" is not a repeat a recipe can have. Say it as every friday, weekdays, every 3 days, every 2 weeks on mon, or monthly on the 1st.`)
    // The time by itself, where both were said.
    made = recipeAgain(had, at === undefined ? w : { ...w, at })
  } else if (at !== undefined && !made) {
    if (!had) throw new ToolError('at goes with a repeat.')
    made = { ...had, at }
  }
  const when = made ?? old?.when
  if (!when || !(p.line ?? old?.line)?.trim()) throw new ToolError('A new recipe needs a line, and when it runs: daily, a repeat or a key.')
  const id = old?.id ?? d.ctx.newId()
  const r: Recipe = {
    id, name: p.name ?? old?.name ?? '', line: p.line ?? old!.line, when, estimateMin: p.estimate_min !== undefined ? p.estimate_min : old?.estimateMin ?? null, start: p.start ?? old?.start ?? false, enabled: p.enabled ?? old?.enabled ?? true, createdAt: old?.createdAt ?? d.ctx.now,
    notes: p.notes ?? old?.notes, steps: p.steps ?? old?.steps,
  }
  const { id: _id, createdAt: _at, ...patch } = r
  d.do(old ? { type: 'recipe/update', id, patch } : { type: 'recipe/add', recipe: r })
  const out = d.s.recipes.find((x) => x.id === id)
  if (!out || out.when.kind !== when.kind || (out.when.kind === 'key' && out.when.key !== (when as { key: string }).key)) throw new ToolError('Mayorly did not take that recipe. A key needs a modifier and one letter or digit, such as Alt+Shift+W, and there is room for 40 recipes.')
  return { summary: `${old ? 'Updated' : 'Added'} the recipe "${out.name}".`, recipe: recipeOut(out) }
}
