import {
  againId, cut, MARKET_UNDO_MS, mergeSettings, openFlow, purchases, reduce, TRASH_KEEP_MS,
  type Action, type CalEvent, type Ctx, type DeepPartial, type Entry, type Id, type LeisureItem, type MayorlyState, type Section, type Settings,
} from '../core/index'
import { comesBack, linkOf } from '../core/calevents'
import { sameValue } from '../core/same'
import { epochOf } from '../core/when'
import { ledgerOf, zoneOf } from './views'
import { workOn } from './windows'

// What was done between two states, and what takes it back: undo by hand (undo.ts, and the phone's own), and a longer
// request's (more.ts, voice.ts). Pure, and apart from the layer that understands sentences, which is far heavier than this
// and which a phone's page loads only as somebody says one (src/phone/told.ts).

/** Words on one line, and no more than so many. */
export const line = (text: string, most: number): string => cut(text.replace(/[\s\p{Cc}]+/gu, ' ').trim(), most)

/** The same value, in whatever order its keys come: a save read again, or the server's own copy, has them in another. */
const alike = (a: unknown, b: unknown) => sameValue(a ?? null, b ?? null)
const isGroup = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** The settings that changed, each with what it was. Lists, a week of hours and the keys inside the app go back whole. */
export function settingsBefore(was: unknown, is: unknown): DeepPartial<Settings> | null {
  const out: Record<string, unknown> = {}
  if (!isGroup(was) || !isGroup(is)) return null
  for (const [k, v] of Object.entries(was)) {
    if (k === 'setOn' || alike(v, is[k])) continue
    out[k] = k !== 'keymap' && isGroup(v) && isGroup(is[k]) ? settingsBefore(v, is[k]) : v
  }
  return Object.keys(out).length ? (out as DeepPartial<Settings>) : null
}
/** Settings that were changed, as they were and as they were left. */
export interface SettingsChanged { was: DeepPartial<Settings>; is: DeepPartial<Settings> }
/** What puts back those of them that are still as they were left, in whole groups; `kept`, whether one was set otherwise since. */
export function settingsBack({ was, is }: SettingsChanged, now: Settings): { patch: Partial<Settings> | null; kept: boolean } {
  let kept = false
  const still = (a: Record<string, unknown>, b: Record<string, unknown>, c: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.keys(a).flatMap((k): [string, unknown][] => {
    if (k !== 'keymap' && isGroup(a[k]) && isGroup(b[k]) && isGroup(c[k])) return ((x) => (Object.keys(x).length ? [[k, x]] : []))(still(a[k], b[k], c[k]))
    if (alike(c[k], b[k])) return [[k, a[k]]]
    kept ||= !alike(c[k], a[k])
    return []
  }))
  const back = still(was as Record<string, unknown>, is as Record<string, unknown>, now as unknown as Record<string, unknown>) as DeepPartial<Settings>
  const next = mergeSettings(now, back)
  return { patch: Object.keys(back).length ? Object.fromEntries(Object.keys(back).map((k) => [k, next[k as keyof Settings]])) : null, kept }
}

/** When an event is, with how it comes back: changed and taken back as one. */
const WHEN = ['start', 'end', 'repeat', 'tz', 'until'] as const
const PLAN = ['title', 'ledgerId', 'sectionId', 'estimateMin', 'due', 'notBefore', 'rush', 'level', 'splittable', 'minChunkMin', 'maxChunkMin', 'offCalendar', 'remindAt', 'alarm', 'place', 'repeat', 'tags', 'wait'] as const
/** What a field that was not there is when it is set back. */
const UNSET: Record<string, unknown> = { title: '', ledgerId: null, sectionId: null, estimateMin: null, due: null, notBefore: null, rush: false, level: null, splittable: true, minChunkMin: 0, maxChunkMin: 0, offCalendar: false, remindAt: null, alarm: false, place: null, repeat: null, tags: [], wait: null, next: '', aimMin: null, sections: [] }

type Fields = Record<string, unknown>
/** The lists of an account, each with what somebody can change of what is in it. */
const LISTS = {
  entries: { of: (s: MayorlyState) => s.entries as unknown[], by: [...PLAN, 'notes', 'next', 'watch', 'cues', 'subtasks', 'doneAt'] },
  leisure: { of: (s: MayorlyState) => s.leisure as unknown[], by: ['title', 'notes', 'next', 'watch', 'cues', 'subtasks', 'archivedAt', 'doneAt'] },
  houseRules: { of: (s: MayorlyState) => s.houseRules as unknown[], by: ['text'] },
  ledgers: { of: (s: MayorlyState) => s.ledgers as unknown[], by: ['name', 'code', 'criterion', 'glyph', 'pays', 'theme', 'aimMin', 'sections'] },
  chores: { of: (s: MayorlyState) => s.chores as unknown[], by: ['title', 'doneAt', 'removedAt', 'repeat', 'due', 'off', 'adds'] },
  market: { of: (s: MayorlyState) => s.market as unknown[], by: ['title', 'price', 'note', 'archivedAt'] },
  supersets: { of: (s: MayorlyState) => s.supersets as unknown[], by: ['name', 'slots', 'rounds', 'restMin', 'roundRestMin', 'order', 'onClear'] },
  recipes: { of: (s: MayorlyState) => s.recipes as unknown[], by: ['name', 'when', 'line', 'estimateMin', 'start', 'enabled', 'createdAt', 'notes', 'steps'] },
  events: { of: (s: MayorlyState) => s.calendar.events as unknown[], by: ['title', ...WHEN, 'skip', 'entryId', 'note', 'remindMin'] },
  feeds: { of: (s: MayorlyState) => s.calendar.feeds as unknown[], by: ['label', 'titles'] },
}
type ListName = keyof typeof LISTS
type Thing = Fields & { id: Id }
const listed = (s: MayorlyState, list: ListName) => LISTS[list].of(s) as Thing[]
const valueOf = (x: Fields, k: string) => x[k] ?? UNSET[k] ?? null
const days = (v: unknown): string[] => (Array.isArray(v) ? v : [])
const nameOf = (x: Fields): string => line(String(x.title ?? x.name ?? x.label ?? x.text ?? ''), 60)

/**
 * What a request did, as undo needs it: of each thing only what was changed, as it was and as it was left. So what is
 * changed by hand after it stays, and it is small enough to go to a phone and back (siri.ts).
 */
export interface Changed {
  /** What is new has no `was`, and what was taken away no `is`. */
  things: { list: ListName; id: Id; title: string; was: Fields | null; is: Fields | null }[]
  /** The open tasks in their order, where that is another one. */
  order?: { was: Id[]; is: Id[] }
  /** Days that were marked as work, or as none. */
  marks?: { day: string; was: boolean | null; is: boolean }[]
  bought?: Id[]
  settings?: SettingsChanged
  /** What nothing brings back, a sentence for each. */
  lost?: string[]
}
/** So many open tasks are kept in their order; of more, they stay where they come to lie. */
const IN_ORDER = 400

/** What was done between these two states, whatever that was; null for nothing. The desk is not in it (voice.ts). `sent`: words that went to people. */
export function changedIn(was: MayorlyState, is: MayorlyState, now: number, sent = false): Changed | null {
  const things: Changed['things'] = []
  const lost: string[] = []
  const only = (x: Thing, keys: readonly string[]): Fields => Object.fromEntries(keys.map((k) => [k, valueOf(x, k)]))
  for (const list of Object.keys(LISTS) as ListName[]) {
    const [a, b] = [listed(was, list), listed(is, list)]
    if (a === b) continue
    const [A, B] = [a, b].map((l) => new Map(l.map((x) => [x.id, x])))
    const { by } = LISTS[list]
    for (const y of b) {
      const x = A.get(y.id)
      const keys = x === y ? [] : by.filter((k) => !x || !alike(valueOf(x, k), valueOf(y, k)))
      // An event is moved as a whole.
      if (x && list === 'events' && WHEN.some((k) => keys.includes(k))) keys.push(...(x.repeat || y.repeat ? WHEN : WHEN.slice(0, 2)).filter((k) => !keys.includes(k)))
      if (keys.length) things.push({ list, id: y.id, title: nameOf(x ?? y), was: x ? only(x, keys) : null, is: only(y, keys) })
    }
    for (const x of a) {
      if (B.has(x.id)) continue
      // A task in the trash is kept whole there, as it was when it went.
      const kept = list === 'entries' ? (is.trash.find((t) => t.id === x.id) as unknown as Thing | undefined) : undefined
      // What the clerk placed stays the clerk's to move.
      things.push({ list, id: x.id, title: nameOf(x), was: only(x, kept ? by.filter((k) => !alike(valueOf(x, k), valueOf(kept, k))) : list === 'entries' ? [] : list === 'events' ? [...by, 'origin'] : by), is: null })
      if (list === 'events' && x.entryId && (x.end as number) <= now) lost.push(`The session ${nameOf(x)} is over, and does not come back`)
      if (list === 'feeds') lost.push(`The calendar ${nameOf(x)} has to be added again in Settings`)
      if (list === 'ledgers') {
        const went = was.entries.filter((e) => e.ledgerId === x.id && e.doneAt === null).map((e) => is.entries.find((y) => y.id === e.id)).filter((e): e is Entry => !!e)
        lost.push(`The ledger ${nameOf(x)} does not come back${went.length ? `, its ${went.length === 1 ? 'task stays' : 'tasks stay'} in ${ledgerOf(is, went[0].ledgerId)?.name ?? 'the tray'}` : ''}`)
      }
    }
  }
  // One that comes back leaves the next as it is cleared, and takes it back as it is opened again: that is no change of its own.
  const turned = new Set(is.entries.filter((e) => e.repeat && things.some((x) => x.id === e.id && x.was && 'doneAt' in x.was)).map((e) => againId(e.id, '')))
  for (let i = things.length - 1; i >= 0; i--) if ((!things[i].was || !things[i].is) && things[i].list === 'entries' && turned.has(things[i].id.replace(/\d{4}-\d\d-\d\d$/, ''))) things.splice(i, 1)
  const there = new Set([...is.trash, ...is.entries].map((x) => x.id))
  // What had lain there for thirty days goes by itself as something is deleted or brought back.
  const swept = things.some((x) => x.list === 'entries' && (!x.was || !x.is))
  const dropped = was.trash.filter((x) => !there.has(x.id) && !(swept && now - x.deletedAt >= TRASH_KEEP_MS))
  const had = new Set(was.tokens.map((t) => t.id))
  const coins = is.tokens === was.tokens ? [] : is.tokens.filter((t) => !had.has(t.id))
  if (coins.some((t) => t.reason === 'refund')) lost.push('What was given back has to be bought again')
  if (dropped.length) lost.push(dropped.length === 1 ? `${nameOf(dropped[0] as unknown as Fields)} is gone for good` : 'What was in the trash is gone for good')
  const orders = new Set((was.deviceOrders ?? []).map((o) => o.id))
  if ((is.deviceOrders ?? []).some((o) => !orders.has(o.id))) lost.push('What was set on your computer stays: how it was is not known here')
  if (sent) lost.push('The message is sent')
  const [before, after] = [openFlow(was), openFlow(is)].map((l) => l.map((e) => e.id))
  const common = (list: Id[], other: Id[]) => ((o) => list.filter((id) => o.has(id)))(new Set(other))
  const order = before.length <= IN_ORDER && (before.some((id) => !after.includes(id)) || !alike(common(before, after), common(after, before))) ? { was: before, is: after } : null
  const marks = (is.calendar.workMarks ?? []).flatMap((m) => ((old) => (old?.off === m.off ? [] : [{ day: m.day, was: old ? old.off : null, is: m.off }]))((was.calendar.workMarks ?? []).find((x) => x.day === m.day)))
  const bought = coins.filter((t) => t.reason === 'purchase').map((t) => t.id)
  const [old, set] = [settingsBefore(was.settings, is.settings), settingsBefore(is.settings, was.settings)]
  if (!things.length && !order && !marks.length && !bought.length && !old && !lost.length) return null
  return { things, ...(order ? { order } : {}), ...(marks.length ? { marks } : {}), ...(bought.length ? { bought } : {}), ...(old && set ? { settings: { was: old, is: set } } : {}), ...(lost.length ? { lost } : {}) }
}

/** What each is called where it stays as somebody changed it since. */
const FIELD: Record<string, string> = {
  title: 'name', name: 'name', label: 'name', ledgerId: 'ledger', sectionId: 'section', sections: 'sections', level: 'priority', estimateMin: 'estimate', due: 'due day', notBefore: 'first day', rush: 'place in line', splittable: 'sessions', minChunkMin: 'sessions', maxChunkMin: 'sessions', offCalendar: 'place on the calendar',
  notes: 'notes', next: 'next step', tags: 'tags', wait: 'wait', aimMin: 'weekly hours', note: 'note', watch: 'stream', cues: 'switch rules', subtasks: 'checklist', price: 'price', text: 'words', code: 'code', criterion: 'purpose', glyph: 'icon', pays: 'coins', theme: 'color', start: 'time', end: 'time', slots: 'slots', when: 'time', line: 'line', titles: 'titles',
  repeat: 'time', tz: 'time', until: 'time', steps: 'checklist', remindMin: 'reminder', remindAt: 'reminder', alarm: 'alarm', place: 'place',
}
const CHANGED = 'changed since'
/** Lines of a checklist, or rules, as they were before a request, but for what was done to them since; `kept`: one that it wrote stays as somebody changed it. */
function linesBack<T>(was: T[], is: T[], now: T[], key: (x: T) => unknown, same: (a: T, b: T) => boolean): { lines: T[]; kept: boolean } {
  if (alike(is, now)) return { lines: was, kept: false }
  const by = (list: T[]) => new Map(list.map((x) => [key(x), x]))
  const [A, B, C] = [by(was), by(is), by(now)]
  let kept = false
  // What it added goes, unless that was changed; what it changed goes back, on the same condition.
  const out = now.flatMap((x) => {
    const [a, b] = [A.get(key(x)), B.get(key(x))]
    if (b !== undefined && same(b, x)) return a === undefined ? [] : [a]
    kept ||= b !== undefined && (a === undefined || !same(a, b))
    return [x]
  })
  // A rule has nothing but its words: another one, where one that it wrote is gone, is that one.
  kept ||= typeof is[0] === 'string' && is.some((x) => !A.has(key(x)) && !C.has(key(x))) && now.some((x) => !A.has(key(x)) && !B.has(key(x)))
  // And what it took away stands behind the line it stood behind.
  was.forEach((x, i) => {
    if (B.has(key(x)) || out.some((y) => key(y) === key(x))) return
    const at = out.findIndex((y) => i > 0 && key(y) === key(was[i - 1]))
    out.splice(at < 0 ? (i ? out.length : 0) : at + 1, 0, x)
  })
  return { lines: out, kept }
}
type Line = { id: Id; text: string; done: boolean }

/**
 * What takes a request back as things are by now: whatever is still as it left it goes back to what it was, and what
 * somebody changed since, or has worked on, stays; `kept` says what. `own`: what it added was put on the desk by it, and
 * so is worked on from the start. `missing`: how much of it is not here.
 */
export function backFrom(c: Changed, s: MayorlyState, ctx: Ctx, own = false): { actions: Action[]; kept: string[]; lost: string[]; missing: number } {
  const [kept, lost]: [string[], string[]] = [[], [...(c.lost ?? [])]]
  let missing = 0
  const lists = Object.fromEntries((Object.keys(LISTS) as ListName[]).map((list) => [list, [...listed(s, list)]])) as Record<ListName, Thing[]>
  const worked = (id: Id) => !own && [s.desk.block?.entryId, s.desk.block?.leisureId, s.desk.restTask?.block.entryId, s.desk.restTask?.block.leisureId].includes(id) || (!own && s.segments.some((x) => x.entryId === id || x.leisureId === id))
  const made = new Set(c.things.map((x) => x.id))
  for (const x of c.things) {
    const all = lists[x.list]
    const i = all.findIndex((y) => y.id === x.id)
    const y = all[i]
    if (!x.was) {
      const { is } = x
      // Off the list since, by hand.
      if (!y || y.archivedAt || y.removedAt) {
        if (!y && !s.trash.some((t) => t.id === x.id)) missing++
      } else if (LISTS[x.list].by.some((k) => is && k in is && !alike(valueOf(y, k), is[k]))) kept.push(`${x.title} (${CHANGED})`)
      else if ((x.list === 'entries' || x.list === 'leisure') && worked(x.id)) kept.push(`${x.title} (worked on since)`)
      else if (x.list === 'ledgers' && s.entries.some((e) => e.ledgerId === x.id && !made.has(e.id))) kept.push(`${x.title} (it has tasks by now)`)
      else all.splice(i, 1)
      continue
    }
    if (!x.is) {
      if (y || x.list === 'ledgers' || x.list === 'feeds') continue
      const from = x.list === 'entries' ? s.trash.find((t) => t.id === x.id) : { id: x.id }
      if (from) all.push({ ...(from as unknown as Thing), ...x.was })
      else lost.push(`${x.title} is gone for good`)
      continue
    }
    if (!y) {
      if (!s.trash.some((t) => t.id === x.id)) missing++
      continue
    }
    const next: Thing = { ...y }
    const { was, is } = x
    const when = (k: string) => x.list === 'events' && (WHEN as readonly string[]).includes(k)
    const moved = x.list === 'events' && 'start' in was && WHEN.some((k) => k in was && !alike(valueOf(y, k), is[k]))
    const lines = <T>(k: string, key: (x: T) => unknown, same: (a: T, b: T) => boolean) => {
      const back = linesBack((was[k] ?? []) as T[], (is[k] ?? []) as T[], (y[k] ?? []) as T[], key, same)
      next[k] = back.lines
      if (back.kept) kept.push(`the ${FIELD[k]} of ${x.title} (${CHANGED})`)
    }
    for (const k of Object.keys(was)) {
      if (k === 'subtasks') lines<Line>(k, (t) => t.id, (a, b) => a.text === b.text && a.done === b.done)
      else if (k === 'cues') lines<string>(k, (t) => t, () => true)
      else if (k === 'sections') {
        lines<Section>(k, (t) => t.id, (a, b) => a.name === b.name)
        // One that it made stays where a task was put into it since.
        const back = next[k] as Section[]
        const stay = ((y[k] ?? []) as Section[]).filter((q) => !back.some((o) => o.id === q.id) && s.entries.some((e) => e.sectionId === q.id && !c.things.some((t) => t.list === 'entries' && t.id === e.id && t.is?.sectionId === q.id)))
        if (stay.length) next[k] = [...back, ...stay]
        kept.push(...stay.map((q) => `the section ${q.name} (it has tasks by now)`))
      }
      // The days it does not come on: those that were taken off by this come back, and any taken off since stay off.
      else if (k === 'skip' && x.list === 'events') next[k] = ((a, b, c) => [...new Set([...c.filter((q) => a.includes(q) || !b.includes(q)), ...a.filter((q) => !b.includes(q))])].sort())(days(was[k]), days(is[k]), days(y[k]))
      // Its list is gone, so it stays where it went.
      else if (k === 'ledgerId' && was[k] && !s.ledgers.some((l) => l.id === was[k])) continue
      // Nor does a superset go round what is gone.
      else if (k === 'slots' && (was[k] as { target: { kind: string; ledgerId?: Id } }[]).some(({ target: t }) => t.kind === 'ledger' && !s.ledgers.some((l) => l.id === t.ledgerId))) continue
      else if (alike(valueOf(y, k), is[k]) && !(moved && when(k))) next[k] = was[k]
      else if (!alike(valueOf(y, k), was[k])) kept.push(FIELD[k] ? `the ${FIELD[k]} of ${x.title} (${CHANGED})` : `${x.title} (${CHANGED})`)
    }
    all[i] = next
  }
  const to = { ...s, ...lists, calendar: { ...s.calendar, events: lists.events, feeds: lists.feeds } } as unknown as MayorlyState
  const actions = takenBack(to, s)
  // The order somebody made since is theirs.
  const flow = openFlow(s).map((e) => e.id)
  const both = c.order ? c.order.is.filter((id) => flow.includes(id)) : []
  actions.push(...orderBack(to, s, ctx, actions, c.order && alike(flow.filter((id) => both.includes(id)), both) ? c.order.was : []))
  for (const id of c.bought ?? []) {
    const p = purchases(s).find((y) => y.id === id)
    if (p && !p.refunded && ctx.now - p.at <= MARKET_UNDO_MS) actions.push({ type: 'market/undo', txId: id })
    else if (p && !p.refunded) lost.push(`${p.title} was bought too long ago to give back`)
  }
  const set = c.settings ? settingsBack(c.settings, s.settings) : null
  if (set?.kept) kept.push(`the settings that were ${CHANGED}`)
  const cal = set?.patch?.calendar ?? s.settings.calendar
  for (const m of c.marks ?? []) {
    if ((s.calendar.workMarks ?? []).find((x) => x.day === m.day)?.off !== m.is) continue
    // A day nobody had marked is again what it is by itself: a holiday stays one.
    actions.push({ type: 'calendar/work-day', day: m.day, off: m.was ?? workOn({ ...cal, tz: zoneOf(s) }, undefined, epochOf({ day: m.day, min: 0 }, zoneOf(s))).off })
  }
  if (set?.patch) actions.push({ type: 'settings/update', patch: set.patch })
  return { actions, kept: [...new Set(kept)], lost, missing }
}

/** Notes, the checklist, the switch rules and the watch, as they were. A checklist is written again from the first line that differs. */
function drawerBack(id: Id, was: Entry | LeisureItem, is: Entry | LeisureItem): Action[] {
  const out: Action[] = []
  if (!alike(was.notes, is.notes)) out.push({ type: 'entry/note', id, text: was.notes ?? '' })
  if (!alike(was.next, is.next)) out.push({ type: 'entry/next', id, text: was.next ?? '' })
  if (!alike(was.watch, is.watch)) out.push({ type: 'entry/watch', id, watch: was.watch ?? null })
  const [said, says] = [(was as Entry).talk ?? [], (is as Entry).talk ?? []]
  if (!alike(said, says)) {
    out.push(...says.filter((x) => !said.some((y) => y.id === x.id)).map((x): Action => ({ type: 'entry/unsay', id, sayId: x.id })))
    out.push(...said.filter((x) => !says.some((y) => y.id === x.id)).map((x): Action => ({ type: 'entry/say', id, sayId: x.id, text: x.text, at: x.at, list: x.list, ...(x.by ? { by: x.by } : {}) })))
  }
  const [a, b] = [was.cues ?? [], is.cues ?? []]
  if (!alike(a, b)) out.push(...b.map((): Action => ({ type: 'entry/cue-delete', id, index: 0 })), ...a.map((text): Action => ({ type: 'entry/cue-add', id, text })))
  return out
}

/** What makes the lists of one state those of another: found by looking at both. */
function takenBack(was: MayorlyState, is: MayorlyState): Action[] {
  const out: Action[] = []
  const by = <T extends { id: Id }>(list: T[]) => new Map(list.map((x) => [x.id, x]))
  const both = <T extends { id: Id }>(a: T[], b: T[], added: (x: T) => Action[], taken: (x: T) => Action[], changed: (x: T, y: T) => Action[]) => {
    const [A, B] = [by(a), by(b)]
    for (const x of b) if (!A.has(x.id)) out.push(...added(x))
    for (const x of a) {
      const y = B.get(x.id)
      if (!y) out.push(...taken(x))
      else if (!alike(x, y)) out.push(...changed(x, y))
    }
  }
  both(was.leisure, is.leisure, (x) => [{ type: 'leisure/delete', id: x.id }], () => [], (x, y) => [
    ...(!x.archivedAt && y.archivedAt ? [{ type: 'leisure/restore', id: x.id } as Action] : x.archivedAt && !y.archivedAt ? [{ type: x.doneAt ? 'leisure/clear' : 'leisure/delete', id: x.id } as Action] : []),
    ...(x.title !== y.title ? [{ type: 'leisure/update', id: x.id, patch: { title: x.title } } as Action] : []),
    ...drawerBack(x.id, x, y),
  ])
  const trash = by(is.trash)
  const fieldsBack = (x: Entry, y: Entry): Action[] => {
    const patch = Object.fromEntries(PLAN.filter((k) => !alike(x[k] ?? UNSET[k], y[k] ?? UNSET[k])).map((k) => [k, x[k] ?? UNSET[k]]))
    return [
      ...(x.doneAt === null && y.doneAt !== null ? [{ type: 'entry/reopen', id: x.id } as Action] : x.doneAt !== null && y.doneAt === null ? [{ type: 'entry/complete', id: x.id } as Action] : []),
      ...(Object.keys(patch).length ? [{ type: 'entry/update', id: x.id, patch } as Action] : []),
      ...drawerBack(x.id, x, y),
    ]
  }
  // The ledgers before the tasks, which go back into sections that have to be there; one that was made goes after them.
  both(was.ledgers, is.ledgers, () => [], () => [], (x) => [{ type: 'ledger/update', id: x.id, patch: { name: x.name, code: x.code, criterion: x.criterion, glyph: x.glyph, pays: x.pays !== false, theme: x.theme, aimMin: x.aimMin ?? null, ...(x.sections ? { sections: x.sections } : {}) } }])
  // What a daily task made is not kept in the trash, or it would make nothing more that day.
  both(was.entries, is.entries, (x) => [{ type: 'entry/delete', id: x.id }, ...(x.id.startsWith('recipe:') ? [{ type: 'trash/drop', id: x.id } as Action] : [])], (x) => ((y) => (y ? [{ type: 'entry/restore', id: x.id } as Action, ...fieldsBack(x, y)] : []))(trash.get(x.id)), fieldsBack)
  both(was.ledgers, is.ledgers, (x) => [{ type: 'ledger/delete', id: x.id }], () => [], () => [])
  both(was.chores, is.chores, (x) => [{ type: 'chore/remove', id: x.id }], () => [], (x, y) => [
    ...(!x.removedAt && y.removedAt ? [{ type: 'chore/restore', id: x.id } as Action] : []),
    // One that is off the list, done, is put back on it before anything of it is changed, and one that was done is done again last.
    ...(x.doneAt === null && y.doneAt !== null ? [{ type: 'chore/done', id: x.id, done: false } as Action] : []),
    ...(x.title !== y.title || !alike(x.repeat ?? null, y.repeat ?? null) || (x.due ?? null) !== (y.due ?? null) || (x.off ?? null) !== (y.off ?? null) || !!x.adds !== !!y.adds ? [{ type: 'chore/update', id: x.id, title: x.title, repeat: x.repeat ?? null, due: x.due ?? null, off: x.off ?? null, adds: !!x.adds } as Action] : []),
    ...(x.doneAt !== null && x.doneAt !== y.doneAt ? [{ type: 'chore/done', id: x.id, at: x.doneAt } as Action] : []),
    ...(x.removedAt && !y.removedAt ? [{ type: 'chore/remove', id: x.id } as Action] : []),
  ])
  // After the chores: one put back as it was may teach the clerk something, which is taken back with it.
  both(was.houseRules, is.houseRules, (x) => [{ type: 'rule/delete', id: x.id }], (x) => [{ type: 'rule/add', text: x.text }], (x) => [{ type: 'rule/update', id: x.id, text: x.text }])
  both(was.market, is.market, (x) => [{ type: 'market/delete', id: x.id }], () => [], (x, y) => [
    ...(!x.archivedAt && y.archivedAt ? [{ type: 'market/restore', id: x.id } as Action] : x.archivedAt && !y.archivedAt ? [{ type: 'market/delete', id: x.id } as Action] : []),
    ...(x.title !== y.title || x.price !== y.price || !alike(x.note, y.note) ? [{ type: 'market/update', id: x.id, patch: { title: x.title, price: x.price, note: x.note ?? '' } } as Action] : []),
  ])
  both(was.supersets, is.supersets, (x) => [{ type: 'superset/delete', id: x.id }], (x) => [{ type: 'superset/save', superset: x }], (x) => [{ type: 'superset/save', superset: x }])
  both(was.recipes, is.recipes, (x) => [{ type: 'recipe/remove', id: x.id }], (x) => [{ type: 'recipe/add', recipe: x }], (x) => [{ type: 'recipe/add', recipe: x }])
  const own = (s: MayorlyState) => s.calendar.events.map(({ seq: _seq, origin: _origin, ...e }) => e as CalEvent)
  const origin = by(was.calendar.events)
  // What comes back, and one of it that was changed by itself, is put back whole under its own id, by which they find each other.
  const series = new Set([...was.calendar.events, ...is.calendar.events].filter(comesBack).map((e) => e.id))
  const linked = (x: CalEvent) => series.has(x.id) || series.has(linkOf(x.id)?.series ?? '')
  const put = (x: CalEvent): Action[] => [{ type: 'calendar/event-put', event: { ...x, origin: origin.get(x.id)?.origin } }]
  both(own(was), own(is), (x) => [{ type: 'calendar/event-delete', id: x.id, ...(linked(x) ? { bare: true } : {}) }], (x) => linked(x) ? put(x) : [{ type: 'calendar/event-add', title: x.title, start: x.start, end: x.end, entryId: x.entryId, note: x.note ?? undefined, origin: origin.get(x.id)?.origin, ...(x.remindMin === undefined ? {} : { remindMin: x.remindMin }) }], (x) => linked(x) ? put(x) : [{ type: 'calendar/event-update', id: x.id, patch: { title: x.title, start: x.start, end: x.end, note: x.note ?? '', entryId: x.entryId, remindMin: x.remindMin === undefined ? 'default' : x.remindMin } }])
  both(was.calendar.feeds, is.calendar.feeds, () => [], () => [], (x, y) => (x.label !== y.label || x.titles !== y.titles ? [{ type: 'calendar/feed-update', id: x.id, patch: { label: x.label, titles: x.titles } }] : []))
  return out
}

/** The checklists as they were, and the open tasks in this order: what can only be put back once the rest is. */
function orderBack(was: MayorlyState, is: MayorlyState, ctx: Ctx, before: Action[], order: Id[]): Action[] {
  const d = { s: is, do(a: Action) { this.s = reduce(this.s, a, ctx).state } }
  for (const a of before) d.do(a)
  const out: Action[] = []
  const go = (a: Action) => {
    out.push(a)
    d.do(a)
  }
  const lists = (s: MayorlyState) => [...s.entries, ...s.leisure]
  for (const x of lists(was)) {
    const now = () => lists(d.s).find((y) => y.id === x.id)?.subtasks ?? []
    const want = x.subtasks ?? []
    if (!lists(d.s).some((y) => y.id === x.id) || alike(want.map((t) => [t.text, t.done]), now().map((t) => [t.text, t.done]))) continue
    // What is still there keeps its id: a line's own tick, made on a computer meanwhile, lands on it. From the first that is gone on they are made again.
    const stay = now().filter((t) => want.some((q) => q.id === t.id))
    let i = 0
    while (i < want.length && stay[i]?.id === want[i].id) i++
    for (const t of now()) if (!stay.slice(0, i).includes(t)) go({ type: 'entry/subtask-delete', id: x.id, subId: t.id })
    want.forEach((t, k) => {
      if (k >= i) return go({ type: 'entry/subtask-add', id: x.id, subId: t.id, text: t.text, ...(t.done ? { done: true } : {}) })
      const at = now()[k]
      if (at.text !== t.text) go({ type: 'entry/subtask-edit', id: x.id, subId: at.id, text: t.text })
      if (at.done !== t.done) go({ type: 'entry/subtask-toggle', id: x.id, subId: at.id })
    })
  }
  for (let n = 0; order.length && n < 60; n++) {
    const flow = openFlow(d.s).map((e) => e.id)
    const want = order.filter((id) => flow.includes(id))
    const known = flow.filter((id) => want.includes(id))
    const i = want.findIndex((id, k) => known[k] !== id)
    if (i < 0) break
    go({ type: 'entry/move', id: want[i], toIndex: flow.indexOf(known[i]) })
  }
  return out
}
