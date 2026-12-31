import {
  VIEW_NAME_MAX, addDays, agendaOf, comingDays, cut, dayAt, dayEdges, dayPlace, daysBetween, entrySpentMs, foldSearch, levelRank, levelText, levelWord, normalize, openFlow, sectionOf, subtract, todayOf, clip, waitingOf, waitSaid,
  type Entry, type Epoch, type FlowOrder, type FlowView, type KeptView, type MayorlyState,
} from '../core/index'
import { eventsIn } from '../core/calevents'
import { windowsFor, workWindowsFor } from './windows'

// The flow, looked at in the ways one looks at a to-do list: all of it, today, what comes up day by day, and what has no
// day; in your own order or another, and only what holds the words typed. The desk goes by the flow's own order whatever
// is on the screen. Pure: the deck and the phone draw it.

export const FLOW_VIEWS: { id: FlowView; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'today', label: 'Today' }, { id: 'coming', label: 'Coming up' }, { id: 'none', label: 'No day' }, { id: 'waiting', label: 'Waiting' },
]
/** The views there is something to turn to in: what waits has one once something does. */
export const viewsOf = (counts: Record<FlowView, number>, view: FlowView) => FLOW_VIEWS.filter((v) => v.id !== 'waiting' || counts.waiting > 0 || view === 'waiting')
export const FLOW_ORDERS: { id: FlowOrder; label: string }[] = [
  { id: 'yours', label: 'My order' }, { id: 'level', label: 'By priority' }, { id: 'due', label: 'By day' }, { id: 'ledger', label: 'By ledger' }, { id: 'new', label: 'Newest first' }, { id: 'short', label: 'Shortest first' },
]

export interface FlowGroup {
  key: 'list' | 'waiting' | 'someday' | 'late' | 'today' | 'planned' | `day:${string}` | `ledger:${string}`
  /** Null: the list is one and needs no name. */
  title: string | null
  tasks: Entry[]
  /** Planned: when the calendar has each on. */
  at?: Map<string, Epoch>
}

/** How many stand in each view: late ones and today's count for today, what the calendar only planned there does not. */
export function flowCounts(s: MayorlyState, now: Epoch): Record<FlowView, number> {
  const edges = dayEdges(now, s.settings.calendar.tz)
  const n = { all: 0, today: 0, coming: 0, none: 0, waiting: waitingOf(s).length }
  for (const e of openFlow(s)) {
    n.all++
    const at = dayPlace(e, now, edges)
    n[at === 'coming' || at === 'none' ? at : 'today']++
  }
  return n
}

/** Everything written on a task, for the words somebody looks for; "@home" in a title is found as it is written. */
function written(s: MayorlyState, e: Entry): string {
  const l = s.ledgers.find((x) => x.id === e.ledgerId)
  return foldSearch([e.title, e.notes ?? '', ...(e.subtasks ?? []).map((t) => t.text), ...(e.cues ?? []), e.next ?? '', ...(e.tags ?? []).map((t) => `#${t}`), e.wait ? waitSaid(s, e.wait) : '', l ? `#${l.code} ${l.name}` : '#tray tray', sectionOf(s, e)?.name ?? ''].join('\n'))
}
/**
 * Those that hold all the words. One with a minus before it must not be there ("-#phone"), ~15 is what takes a quarter of
 * an hour at the most, by its estimate, and p1 is what stands at that priority, or has the word in it; of p1 and p2 either
 * will do, since no task is both.
 */
export function holding(s: MayorlyState, tasks: Entry[], words: string, now?: Epoch): Entry[] {
  const typed = words.trim().split(/\s+/)
  const levels = typed.filter((w) => levelWord(w.replace(/^-/, '')))
  const all = typed.filter((w) => !levels.includes(w))
  const [no, yes] = [levels.filter((w) => w[0] === '-').map((w) => w.slice(1).toLowerCase()), levels.filter((w) => w[0] !== '-').map((w) => w.toLowerCase())]
  const most = all.flatMap((w) => { const m = /^~(\d{1,3})(m|h)?$/i.exec(w); return m ? [Number(m[1]) * (/h/i.test(m[2] ?? '') ? 60 : 1)] : [] })
  const said = all.filter((w) => !/^(?:-|~|~\d{1,3}[mh]?)$/i.test(w))
  const of = (xs: string[]) => xs.flatMap((w) => foldSearch(w).split(/\s+/)).filter(Boolean)
  const [without, has] = [of(said.filter((w) => /^-./.test(w)).map((w) => w.slice(1))), of(said.filter((w) => !/^-./.test(w)))]
  if (!most.length && !without.length && !has.length && !levels.length) return tasks
  return tasks.filter((e) => {
    if (levels.length) {
      const at = [levelText(e.level), ...written(s, e).split(' ')]
      if ((yes.length && !yes.some((w) => at.includes(w))) || no.some((w) => at.includes(w))) return false
    }
    if (most.length && !(e.estimateMin && (now === undefined ? e.estimateMin : leftMin(s, e, now)!) <= Math.min(...most))) return false
    const text = without.length || has.length ? written(s, e) : ''
    return has.every((w) => text.includes(w)) && !without.some((w) => text.includes(w))
  })
}
/** What the box can be told, in a line. */
export const FIND_HOW = 'Words, a #tag, a ledger or a section. -word is without it, ~15 is fifteen minutes or less, p1 is priority 1.'

// ---- Kept views ----

/** Another one is more than anybody turns to. */
export const VIEWS_MOST = 20
const plain = (x: Omit<KeptView, 'name'>) => `${x.view} ${x.order} ${foldSearch(x.words).split(/\s+/).filter(Boolean).join(' ')}`
/** The kept one that is on the screen, if any. */
export const keptAs = (s: Pick<MayorlyState, 'settings'>, now: Omit<KeptView, 'name'>): KeptView | undefined => s.settings.views.find((v) => plain(v) === plain(now))
/** Whether there is anything about it to keep: words, or another order than your own of a view. */
export const worthKeeping = (x: Omit<KeptView, 'name'>): boolean => !!x.words.trim() || x.order !== 'yours'
/** A name to begin with: its words, else what it shows. */
export const nameFor = (x: Omit<KeptView, 'name'>): string =>
  cut(x.words.trim().replace(/\s+/g, ' ') || `${FLOW_VIEWS.find((v) => v.id === x.view)!.label}, ${FLOW_ORDERS.find((o) => o.id === x.order)!.label.toLowerCase()}`, VIEW_NAME_MAX)
/** The views with this one kept: in the place of one by the same name, else last. */
export const withView = (s: Pick<MayorlyState, 'settings'>, v: KeptView): KeptView[] => {
  const [name, was] = [v.name.replace(/\s+/g, ' ').trim(), s.settings.views]
  if (!name) return was
  const at = was.findIndex((x) => x.name.toLowerCase() === name.toLowerCase())
  return at < 0 ? [...was, { ...v, name }].slice(-VIEWS_MOST) : was.map((x, i) => (i === at ? { ...v, name } : x))
}
export const withoutView = (s: Pick<MayorlyState, 'settings'>, name: string): KeptView[] => s.settings.views.filter((x) => x.name !== name)

/** "Tomorrow, Dec 29", "Friday, Jan 2", "Mon, Jan 12". */
export function dayName(day: string, today: string): string {
  const n = daysBetween(today, day)
  const say = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }).format(Date.parse(day))
  const date = say({ month: 'short', day: 'numeric', ...(day.slice(0, 4) !== today.slice(0, 4) && n > 180 ? { year: 'numeric' } : {}) })
  return `${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : say({ weekday: n > 0 && n < 7 ? 'long' : 'short' })}, ${date}`
}

const spentMin = (s: MayorlyState, e: Entry, now: Epoch) => entrySpentMs(s, e.id, now) / 60_000
const leftMin = (s: MayorlyState, e: Entry, now: Epoch) => (e.estimateMin ? Math.max(5, e.estimateMin - spentMin(s, e, now)) : null)

function sorted(s: MayorlyState, tasks: Entry[], order: FlowOrder, now: Epoch): Entry[] {
  if (order === 'yours') return tasks
  const day = (e: Entry) => (e.notBefore && e.notBefore > now ? e.notBefore : e.due ?? Infinity)
  const ledger = new Map(s.ledgers.map((l, i) => [l.id, i]))
  const by: Record<Exclude<FlowOrder, 'yours'>, (e: Entry) => number> = {
    due: day, level: levelRank, ledger: (e) => (e.ledgerId === null ? -1 : ledger.get(e.ledgerId) ?? -1), new: (e) => -e.createdAt, short: (e) => leftMin(s, e, now) ?? Infinity,
  }
  const of = new Map(tasks.map((e) => [e.id, by[order](e)]))
  return [...tasks].sort((a, b) => { const [x, y] = [of.get(a.id)!, of.get(b.id)!]; return x === y ? a.order - b.order : x < y ? -1 : 1 })
}

export function flowGroups(s: MayorlyState, view: FlowView, order: FlowOrder, words: string, now: Epoch): FlowGroup[] {
  const show = (tasks: Entry[]) => sorted(s, holding(s, tasks, words, now), order, now)
  const some = (gs: FlowGroup[]) => gs.filter((g) => g.tasks.length > 0)
  if (view === 'today') {
    const t = todayOf(s, now)
    const planned = holding(s, t.planned.map((x) => x.e), words, now)
    return some([
      { key: 'late', title: 'Late', tasks: order === 'yours' ? holding(s, t.late, words, now) : show(t.late) },
      { key: 'today', title: 'Today', tasks: show(t.today) },
      // By when the calendar has them on, in whatever order the rest is.
      { key: 'planned', title: 'Also planned for today', tasks: planned, at: new Map(t.planned.map((x) => [x.e.id, x.start])) },
    ])
  }
  if (view === 'waiting') {
    const all = waitingOf(s)
    const of = (kind: 'waiting' | 'someday') => all.filter((e) => e.wait!.kind === kind)
    // The longest there first, in your own order: that is who to ask again.
    const put = (tasks: Entry[]) => (order === 'yours' ? holding(s, tasks, words, now) : show(tasks))
    return some([{ key: 'waiting', title: 'Waiting', tasks: put(of('waiting')) }, { key: 'someday', title: 'Someday', tasks: put(of('someday')) }])
  }
  if (view === 'coming') {
    const today = dayAt(now, s.settings.calendar.tz)
    return some(comingDays(s, now).map((d) => ({ key: `day:${d.day}` as const, title: dayName(d.day, today), tasks: show(d.tasks) })))
  }
  const edges = dayEdges(now, s.settings.calendar.tz)
  const all = show(openFlow(s).filter((e) => view === 'all' || dayPlace(e, now, edges) === 'none'))
  if (order !== 'ledger') return some([{ key: 'list', title: null, tasks: all }])
  const names = new Map(s.ledgers.map((l) => [l.id, l.name]))
  const groups = new Map<string | null, Entry[]>()
  for (const e of all) groups.set(e.ledgerId, [...(groups.get(e.ledgerId) ?? []), e])
  return [...groups].map(([id, tasks]) => ({ key: `ledger:${id ?? 'tray'}` as const, title: (id && names.get(id)) || 'The tray', tasks }))
}

/** Where in the flow a task goes to stand before (-1) or after (1) the next one the eye sees there: in its own group, and only in your own order. Null at the edge. */
export function movedBy(s: MayorlyState, groups: FlowGroup[], order: FlowOrder, id: string, by: 1 | -1): number | null {
  if (order !== 'yours') return null
  const g = groups.find((x) => !['planned', 'late', 'waiting', 'someday'].includes(x.key) && x.tasks.some((e) => e.id === id))
  const to = g?.tasks[g.tasks.findIndex((e) => e.id === id) + by]
  return to ? openFlow(s).findIndex((e) => e.id === to.id) : null
}

/** Minutes the tasks still take, a shortest session for each that says no time, and how many say none. */
export function loadOf(s: MayorlyState, tasks: Entry[], now: Epoch): { min: number; guessed: number } {
  let [min, guessed] = [0, 0]
  for (const e of tasks) {
    const left = leftMin(s, e, now)
    if (left === null) guessed++
    min += left ?? s.settings.calendar.sessionMin
  }
  return { min: Math.round(min), guessed }
}

/** Minutes left today in your hours, around the blocked ones and what is on the calendar already; null where nobody has set any hours for today. */
export function roomToday(s: MayorlyState, now: Epoch): number | null {
  const cal = s.settings.calendar
  const { start, end } = dayEdges(now, cal.tz)
  const [yours, blocked] = [windowsFor(cal, now, 0), workWindowsFor(cal, s.calendar.workMarks, now, 0)]
  // Where work is planned in the blocked hours they are room for that.
  const hours = clip(cal.work.tasks === 'inside' ? normalize([...yours, ...blocked]) : subtract(normalize(yours), normalize(blocked)), start, end)
  if (!hours.length) return null
  const busy = normalize([
    ...eventsIn(s, now, end).filter((x) => x.entryId === null),
    ...s.calendar.external.filter((x) => !x.allDay && !x.free),
  ].map((x) => ({ start: x.start, end: x.end })))
  return Math.round(subtract(clip(hours, now, end), busy).reduce((n, x) => n + (x.end - x.start), 0) / 60_000)
}

const some = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
/** 200 -> "3h 20m". */
export const lengthSaid = (min: number): string => (min < 60 ? `${min}m` : `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}`)

/** What today comes to, in a line: how many, how long, and the room there is. It says when it is more than fits, and leaves it there. */
export function todaySaid(s: MayorlyState, now: Epoch): string {
  const t = todayOf(s, now)
  const tasks = [...t.late, ...t.today]
  const room = roomToday(s, now)
  const left = room === null ? '' : room <= 0 ? 'Your hours are over for today.' : `${lengthSaid(room)} left in your hours today.`
  if (!tasks.length) return left ? `Nothing is set for today. ${left}` : 'Nothing is set for today.'
  const { min } = loadOf(s, tasks, now)
  const over = room !== null && room > 0 && min > room ? ` That is ${lengthSaid(min - room)} more than fits.` : ''
  return `${some(tasks.length, 'task')}, about ${lengthSaid(min)}. ${left}${over}`.trim()
}

/** Next Monday, or in a week on a Monday: where "next week" puts a task off to. */
export function nextWeek(now: Epoch, tz: string): string {
  const today = dayAt(now, tz)
  const wd = new Date(Date.parse(today)).getUTCDay()
  return addDays(today, ((8 - wd) % 7) || 7)
}
export { agendaOf }
