import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import {
  afterRest, balance, blockView, couchTomatoes, emptyState, entryTomatoes, findTasks, foldSearch, inPerson, isPhone, leave, leftAt, leisureList, leisureSpentMs, migrate, onDeskId, openFlow, reduce,
  SLEEP_GAP_MS, startAction, switchBack, switchSession, unheld, wordsOf,
  type Action, type Ctx, type Entry, type FoundTask, type Ledger, type LeisureItem, type MayorlyState,
} from './core.js'
import { alsoPrompted, beforePrompt } from '../../../src/shared/aiswitch'
import { offered, taskAsked, titled, MAX_CHOICES, type Choice } from '../../../src/shared/voice'
import { replanAction } from '../../../src/shared/windows'
import { lastHeard } from '../live.js'
import type { Written } from '../write.js'

// One account's Mayorly as the connector sees it: the rules are src/core's, untouched. Reads are
// views of the document; every write is reduce() on it, with the time and ids passed in, and goes
// back to the server as a new revision that each device's sync loop merges like any other.
//
// Two kinds of write. Filing and clearing an entry off the desk are a device's own edits: they claim
// nothing, so the computer running the desk keeps its desk when it merges them. A desk action
// (start, switch, pause, resume) is done as that computer, the active device: its claim is taken
// again under its own id, the desk brought up to now (`desk/tick`), then the action. The newer claim wins
// on every device, and on the active one it is its own desk, so it runs on from there; the others hold it
// as they would any desk run elsewhere. A second claim under a new device id would leave every computer
// holding a desk nobody runs.
//
// The document is a little behind that computer, or a lot. One that quit or fell asleep with the clock on
// did no work since (`leftAt`), and an AI prompt typed there has itself just switched the desk, so an act is
// on the task it was typed on (`beforePrompt`).

/** The device id of the connector's own edits. Never the desk's owner. */
export const CONNECTOR_DEVICE = 'mayorly-connector'

/** A refusal the agent reads: what went wrong and what to do instead. */
export class ToolError extends Error {}

type Raw = Record<string, unknown>

export function ctxAt(now: number, device = CONNECTOR_DEVICE): Ctx {
  return { now, newId: randomUUID, random: Math.random, device }
}

/** The account's document in the reducer's shape; an account that never synced starts empty. */
export function load(raw: unknown): MayorlyState {
  if (raw === null || raw === undefined) return emptyState()
  const s = migrate(raw)
  if (!s) throw new ToolError('This account was saved by a newer Mayorly than the connector knows. Update the connector before changing anything.')
  return s
}

/**
 * Whose account it is and which agent asks, by the name it signed in with, for as long as its call runs: only that
 * account's computers are there (lastHeard), and only a prompt typed to that agent says where the desk was (beforePrompt).
 */
export const asking = new AsyncLocalStorage<{ user?: string; agent?: string }>()

/** The desk as an act for the computer running it finds it. */
export interface Owner {
  s: MayorlyState
  ctx: Ctx
  /** It is not where the document left it: its computer went away with the clock on, or a prompt had moved it. */
  moved: boolean
  /** The task sending this prompt put on the desk, when it did: the one it is on until an act of the agent's. */
  meanwhile: string | null
  /** The other tasks prompts to this agent were typed on just before: nothing says for sure which of them it answers. */
  others: string[]
  /** Its computer is not connected: it takes up what is done here when Mayorly is next open on it. */
  away: boolean
}

/** `toPrompt`: back on the task the agent's prompt was typed on, for an act on the desk. */
export function asOwner(doc: MayorlyState, now: number, toPrompt = true): Owner | null {
  const dev = doc.desk.device
  if (!dev) return null
  let s = unheld(doc)
  // A phone is locked through most of a block and the person means it to run; a computer says so itself.
  const phone = isPhone(dev.id)
  const who = asking.getStore()
  const said = lastHeard(who?.user ?? '', dev.id, now)
  // Somebody used it long after it last asked for news: it has not gone. An older app runs there again, which never
  // asks, or it was cut off and is only just back. A word stamped ahead of its clock says nothing of when.
  const since = said && wordsOf(doc).some((w) => inPerson(w, dev.id) && w.at - said.ahead - said.at > SLEEP_GAP_MS && w.at - said.ahead <= now)
  const heard = since ? null : said
  // By the clock the desk runs on, which may be off, and never earlier than the run it goes on with. Not by when it was
  // last claimed: that is stamped after the claim before it, by another computer's clock when that was ahead.
  const there = now + (heard?.ahead ?? 0)
  const ctx = ctxAt(Math.max(there, s.desk.runStartedAt ?? 0), dev.id)
  // One not heard from since this server started may run an app that never says, nor how far off its clock is.
  const left = phone ? null : heard ? leftAt(s, there, heard.at + heard.ahead) : leftAt(s, now, null, 5 * SLEEP_GAP_MS)
  if (left !== null) s = leave(s, left, ctx)
  s = reduce(s, { type: 'desk/claim', name: dev.name, asked: true }, ctx).state
  s = reduce(s, { type: 'desk/tick' }, ctx).state
  const back = toPrompt ? beforePrompt(s, ctx, who?.agent) : null
  return {
    s: back ?? s,
    ctx,
    moved: left !== null || back !== null,
    meanwhile: back ? taskTitle(s, onDeskId(s)) ?? ledgerOf(s, s.desk.block?.ledgerId ?? null)?.name ?? null : null,
    others: toPrompt ? alsoPrompted(s, ctx, who?.agent).map((x) => taskTitle(s, x.leisureId ?? x.entryId) ?? ledgerOf(s, x.ledgerId)?.name ?? 'no ledger') : [],
    away: heard !== null && now - heard.at > SLEEP_GAP_MS,
  }
}

/**
 * The account as an edit finds it that leaves the desk alone. A phone's blocks up to now are run first, on the lists as
 * they were: each turns to what is next there, and whoever replays them once the lists have changed would put on the
 * desk at one in the morning what was left at four.
 */
export function asRun(doc: MayorlyState, now: number): MayorlyState {
  const dev = doc.desk.device
  return dev && isPhone(dev.id) ? reduce(unheld(doc), { type: 'desk/tick' }, ctxAt(Math.max(now, doc.desk.runStartedAt ?? 0), dev.id)).state : doc
}

/** The account as a tool that only reads shows it: the desk as it is now, not as it was last sent. */
export const asNow = (doc: MayorlyState, now: number): MayorlyState => asOwner(doc, now)?.s ?? doc

/** The document with only what the steps changed: everything else stays exactly as the devices wrote it. */
export function writeBack(raw: unknown, before: MayorlyState, after: MayorlyState): Raw {
  const out: Raw = { ...((raw && typeof raw === 'object' ? raw : before) as Raw) }
  const b = before as unknown as Raw
  const a = after as unknown as Raw
  for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = a[k]
  return out
}

// ---- Views ----

export function zoneOf(s: MayorlyState): string {
  const tz = s.settings.calendar?.tz
  try {
    if (tz) new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function parts(t: number, tz: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t))
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0)
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour'), min: g('minute'), s: g('second') }
}

/** Midnight of a calendar day in a zone, as an instant. */
export function midnightIn(y: number, m: number, d: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d)
  const offset = (t: number) => {
    const p = parts(t, tz)
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(t / 1000) * 1000
  }
  const first = guess - offset(guess)
  return guess - offset(first)
}

/** A time as a person in that zone reads it: "Sat, Dec 12, 14:05". */
export function when(t: number | null | undefined, tz: string): string | null {
  if (t === null || t === undefined || !Number.isFinite(t)) return null
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t))
}

export const minutes = (ms: number | null) => (ms === null ? null : Math.round(ms / 60_000))
export const ledgerOf = (s: MayorlyState, id: string | null) => (id ? s.ledgers.find((l) => l.id === id) ?? null : null)
export const ledgerRef = (l: Ledger | null) => (l ? { id: l.id, code: l.code, name: l.name } : null)

/** The entries and couch items the desk holds: on it, parked, or behind a rest. */
export function deskIds(s: MayorlyState): Set<string> {
  const d = s.desk
  return new Set([d.block?.entryId, d.block?.leisureId, d.holster?.block.entryId, d.holster?.block.leisureId, d.restTask?.block.entryId, d.restTask?.block.leisureId].filter((x): x is string => !!x))
}

export function taskTitle(s: MayorlyState, id: string | null | undefined): string | null {
  if (!id) return null
  return s.entries.find((e) => e.id === id)?.title ?? s.leisure.find((x) => x.id === id)?.title ?? null
}

/** `owner`: the desk as it is now, when that is worked out already. */
export function deskView(doc: MayorlyState, now: number, owner = asOwner(doc, now)) {
  const s = owner?.s ?? doc
  const at = owner?.ctx.now ?? now
  const tz = zoneOf(s)
  const d = s.desk
  const v = blockView(s, at)
  const next = afterRest(s, at)
  const on = onDeskId(s)
  const couch = on ? s.leisure.find((x) => x.id === on) ?? null : null
  const entry = on && !couch ? s.entries.find((e) => e.id === on) ?? null : null
  const ledger = ledgerOf(s, entry?.ledgerId ?? (couch ? null : d.block?.ledgerId ?? null))
  const back = switchBack(s)
  const parked = back ? null : switchSession(s)
  const task = couch ? { id: couch.id, kind: 'couch' as const, title: couch.title } : entry ? { id: entry.id, kind: 'entry' as const, title: entry.title } : null
  const what = task ? `"${task.title}"` : ledger ? `ledger time in ${ledger.name}` : 'nothing'
  const kind = d.block?.kind ?? null
  const state = d.status === 'ready' ? 'waiting to start' : d.status
  const length = v?.block.durationMs ?? null
  const summary = d.status === 'idle' || !v
    ? 'The desk is idle: nothing is being timed.'
    : `${state[0].toUpperCase()}${state.slice(1)}: ${kind === 'rest' ? `a rest (then ${next ? `"${next.title}"` : couch ? 'the desk stands down: no coin for the couch' : 'the sitting ends'})` : kind === 'leisure' ? `the couch, on ${what}` : `focus on ${what}`}` +
      `, ${minutes(v.elapsedMs)}${length === null ? '' : ` of ${minutes(length)}`} minutes${d.device ? `, on ${d.device.name}` : ''}.` +
      (owner?.away ? ` ${d.device?.name} is not connected: it takes this up when Mayorly is next open on it.` : '') +
      (owner?.meanwhile ? ` That is where it was when this prompt was sent: sending it switched the desk to "${owner.meanwhile}" (the AI prompt rule), and an act on the desk starts from here.` : '') +
      (owner?.others.length ? ` Prompts were sent to you from different tasks in the last two minutes, and this goes by the latest. If yours is an earlier one, "this" may mean ${owner.others.map((x) => `"${x}"`).join(' or ')}: ask when it is not plain.` : '')
  return {
    summary,
    status: d.status,
    block: kind,
    mode: d.plan?.mode ?? null,
    task,
    ledger: ledgerRef(ledger),
    elapsed_min: v ? minutes(v.elapsedMs) : null,
    remaining_min: v ? minutes(v.remainingMs) : null,
    block_min: minutes(length),
    // By the document as it was sent: an act of the agent's own is not somebody at the computer.
    running_on: d.device ? { name: d.device.name, last_used: when(wordsOf(doc).findLast((w) => inPerson(w, d.device!.id))?.at, tz) } : null,
    switch_back_to: back ? taskTitle(s, back.leisureId ?? back.entryId) ?? ledgerOf(s, back.ledgerId)?.name ?? null : null,
    parked: parked ? taskTitle(s, parked.block.leisureId ?? parked.block.entryId) : null,
    coins: balance(s),
    time_zone: tz,
  }
}

export function entryOut(s: MayorlyState, e: Entry, now: number, onDesk: Set<string>) {
  const tz = zoneOf(s)
  return {
    id: e.id,
    title: e.title,
    ledger: ledgerOf(s, e.ledgerId)?.code ?? null,
    estimate_min: e.estimateMin,
    due: when(e.due ?? null, tz),
    tomatoes: Math.floor(entryTomatoes(s, e.id, now) * 10) / 10,
    on_desk: onDesk.has(e.id),
    ...(e.notes ? { notes: e.notes.length > 300 ? `${e.notes.slice(0, 299)}…` : e.notes } : {}),
    ...(e.subtasks?.length ? { checklist: `${e.subtasks.filter((x) => x.done).length} of ${e.subtasks.length} done` } : {}),
  }
}

/** A time the tools take back: "2026-12-14T17:00", in the account's zone. */
export function local(t: number | null | undefined, tz: string): string | null {
  if (t === null || t === undefined || !Number.isFinite(t)) return null
  const p = parts(t, tz)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${p.y}-${two(p.m)}-${two(p.d)}T${two(p.h)}:${two(p.min)}`
}

const drawerOut = (x: Entry | LeisureItem) => ({
  notes: x.notes ?? '',
  checklist: (x.subtasks ?? []).map((t) => ({ id: t.id, text: t.text, done: t.done })),
  switch_rules: x.cues ?? [],
  watch_stream: x.watch ?? 'by the rules',
})

/** Everything mayorly_update_entry can change, as it is now. */
export function entryFull(s: MayorlyState, e: Entry, now: number) {
  const tz = zoneOf(s)
  const at = openFlow(s).findIndex((x) => x.id === e.id)
  return {
    id: e.id,
    title: e.title,
    ledger: ledgerRef(ledgerOf(s, e.ledgerId)) ?? 'tray',
    state: e.doneAt === null ? 'open' : 'cleared',
    ...(e.doneAt === null ? { position: at + 1 } : { cleared: local(e.doneAt, tz) }),
    estimate_min: e.estimateMin,
    due: local(e.due, tz),
    not_before: local(e.notBefore, tz),
    up_next: !!e.rush,
    one_piece: e.splittable === false,
    session_min: e.minChunkMin ?? null,
    session_max: e.maxChunkMin ?? null,
    off_calendar: !!e.offCalendar,
    ...drawerOut(e),
    tomatoes: Math.floor(entryTomatoes(s, e.id, now) * 10) / 10,
    on_desk: deskIds(s).has(e.id),
  }
}

/** Everything mayorly_update_couch_item can change, as it is now. */
export function couchFull(s: MayorlyState, x: LeisureItem, now: number) {
  return { id: x.id, title: x.title, state: x.archivedAt === null ? 'on the list' : 'removed', ...drawerOut(x), minutes: minutes(leisureSpentMs(s, x.id, now)), on_desk: deskIds(s).has(x.id) }
}

/** A ledger named by the agent: its code, its name, or its id; "tray" is the entries filed nowhere. */
export function findLedger(s: MayorlyState, name: string): Ledger | 'tray' | null {
  const q = foldSearch(name)
  if (!q) return null
  if (q === 'tray' || q === 'inbox') return 'tray'
  return s.ledgers.find((l) => l.id === name || foldSearch(l.code) === q) ?? s.ledgers.find((l) => foldSearch(l.name) === q) ?? s.ledgers.find((l) => foldSearch(l.name).includes(q)) ?? null
}

export function entriesView(s: MayorlyState, now: number, opts: { ledger?: string; limit: number; offset: number }) {
  let open = openFlow(s)
  if (opts.ledger) {
    const l = findLedger(s, opts.ledger)
    if (!l) throw new ToolError(`No ledger is called "${opts.ledger}". mayorly_list_ledgers lists them.`)
    open = open.filter((e) => (l === 'tray' ? e.ledgerId === null : e.ledgerId === l.id))
  }
  const onDesk = deskIds(s)
  const page = open.slice(opts.offset, opts.offset + opts.limit)
  const groups = new Map<string, { ledger: ReturnType<typeof ledgerRef> | { code: null; name: 'Tray' }; entries: ReturnType<typeof entryOut>[] }>()
  for (const e of page) {
    const key = e.ledgerId ?? 'tray'
    const g = groups.get(key) ?? groups.set(key, { ledger: ledgerRef(ledgerOf(s, e.ledgerId)) ?? { code: null, name: 'Tray' }, entries: [] }).get(key)!
    g.entries.push(entryOut(s, e, now, onDesk))
  }
  const next = opts.offset + page.length
  return {
    summary: `${open.length} open ${open.length === 1 ? 'entry' : 'entries'}${opts.ledger ? ` in ${opts.ledger}` : ''}; showing ${page.length}.`,
    total: open.length,
    count: page.length,
    offset: opts.offset,
    has_more: next < open.length,
    ...(next < open.length ? { next_offset: next } : {}),
    by_ledger: [...groups.values()],
  }
}

export function ledgersView(s: MayorlyState) {
  const open = openFlow(s)
  return {
    summary: `${s.ledgers.length} ledgers. A captured line that starts with a ledger's code and a colon (for example "${s.ledgers[0]?.code ?? 'WRK'}: call the bank") is filed there.`,
    ledgers: s.ledgers.map((l) => ({
      id: l.id,
      code: l.code,
      name: l.name,
      criterion: l.criterion,
      icon: l.glyph,
      color: l.theme ?? 'amber',
      open_entries: open.filter((e) => e.ledgerId === l.id).length,
      pays_coins: l.pays !== false,
    })),
    tray: open.filter((e) => e.ledgerId === null).length,
  }
}

export function couchView(s: MayorlyState, now: number) {
  const onDesk = deskIds(s)
  const coinsOf = (x: LeisureItem) => -s.tokens.filter((t) => t.leisureId === x.id && t.reason === 'leisure').reduce((n, t) => n + t.amount, 0)
  const items = leisureList(s).map((x) => ({
    id: x.id,
    title: x.title,
    minutes: minutes(leisureSpentMs(s, x.id, now)),
    tomatoes: Math.floor(couchTomatoes(s, x.id, now) * 10) / 10,
    coins_spent: coinsOf(x),
    on_desk: onDesk.has(x.id),
  }))
  return {
    summary: `${items.length} on the couch list; ${balance(s)} coins to spend. Each whole tomato of couch time costs one coin.`,
    coins: balance(s),
    items,
  }
}

export function coinsView(s: MayorlyState) {
  const tz = zoneOf(s)
  const recent = [...s.tokens].sort((a, b) => b.at - a.at).slice(0, 15).map((t) => ({
    at: when(t.at, tz),
    amount: t.amount,
    reason: t.reason,
    for: taskTitle(s, t.leisureId ?? t.entryId ?? null),
  }))
  return { summary: `${balance(s)} coins.`, coins: balance(s), recent }
}

/** A day's plan in the account's zone: the planner's blocks, the events made in Mayorly, and outside busy time. */
export function planView(s: MayorlyState, now: number, date?: string, days = 1) {
  const tz = zoneOf(s)
  let y: number, m: number, d: number
  if (date) {
    const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
    if (!hit) throw new ToolError('date is YYYY-MM-DD, for example 2026-12-14.')
    ;[y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])]
  } else ({ y, m, d } = parts(now, tz))
  const from = midnightIn(y, m, d, tz)
  const to = midnightIn(y, m, d + days, tz)
  const inDay = (x: { start: number; end: number }) => x.end > from && x.start < to
  const items = [
    ...s.calendar.blocks.filter(inDay).map((b) => {
      const e = s.entries.find((x) => x.id === b.entryId)
      return { kind: 'planned work', start: b.start, end: b.end, title: e?.title ?? 'An entry', entry_id: b.entryId, ledger: ledgerOf(s, e?.ledgerId ?? null)?.code ?? null, ...(b.late ? { late: true } : {}), ...(b.of > 1 ? { part: `${b.chunk + 1} of ${b.of}` } : {}) }
    }),
    ...s.calendar.events.filter(inDay).map((ev) => ({ kind: ev.entryId ? 'pinned work' : 'event', start: ev.start, end: ev.end, title: ev.title, event_id: ev.id, entry_id: ev.entryId, ...(ev.note ? { note: ev.note } : {}) })),
    ...(s.calendar.external ?? []).filter((ev) => inDay(ev) && !ev.free).map((ev) => ({ kind: 'busy elsewhere', start: ev.start, end: ev.end, title: ev.title || 'Busy' })),
  ].sort((a, b) => a.start - b.start)
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(from + 12 * 3_600_000))
  return {
    summary: `${items.length ? `${items.length} ${items.length === 1 ? 'item' : 'items'}` : 'Nothing planned'} ${days > 1 ? `in the ${days} days from` : 'on'} ${day} (${tz}).`,
    ...(days > 1 ? { days } : {}),
    date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    time_zone: tz,
    planned_at: when(s.calendar.plannedAt, tz),
    items: items.map((x) => ({ ...x, start: when(x.start, tz), end: when(x.end, tz) })),
  }
}

// ---- Search and fetch (ChatGPT's deep research and company knowledge) ----

export function search(s: MayorlyState, query: string, url: (id: string) => string) {
  const q = foldSearch(query)
  const results: { id: string; title: string; url: string }[] = []
  for (const f of findTasks(s, query, 15)) {
    const id = f.kind === 'entry' ? `entry:${f.entry.id}` : `couch:${f.item.id}`
    results.push({ id, title: f.kind === 'entry' ? f.entry.title : `Couch: ${f.item.title}`, url: url(id) })
  }
  if (q) {
    for (const l of s.ledgers) if (foldSearch(`${l.name} ${l.code}`).includes(q)) results.push({ id: `ledger:${l.id}`, title: `Ledger: ${l.name} (${l.code})`, url: url(`ledger:${l.id}`) })
    const cleared = s.entries.filter((e) => e.doneAt !== null && foldSearch(e.title).includes(q)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 10)
    for (const e of cleared) results.push({ id: `entry:${e.id}`, title: `${e.title} (cleared)`, url: url(`entry:${e.id}`) })
  }
  return { results: results.slice(0, 25) }
}

export function fetchItem(s: MayorlyState, id: string, now: number, url: (id: string) => string) {
  const tz = zoneOf(s)
  const [kind, key] = id.includes(':') ? [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)] : ['entry', id]
  if (kind === 'entry') {
    const e = s.entries.find((x) => x.id === key)
    if (!e) throw new ToolError(`No entry has the id ${key}. Use search to find one.`)
    const l = ledgerOf(s, e.ledgerId)
    const lines = [
      e.title,
      `Ledger: ${l ? `${l.name} (${l.code})` : 'Tray'}`,
      e.doneAt === null ? 'Open' : `Cleared ${when(e.doneAt, tz)}`,
      `Filed ${when(e.createdAt, tz)}`,
      ...(e.estimateMin ? [`Estimate: ${e.estimateMin} minutes`] : []),
      ...(e.due ? [`Due ${when(e.due, tz)}`] : []),
      `Tomatoes of focus: ${Math.floor(entryTomatoes(s, e.id, now) * 10) / 10}`,
      ...(e.notes ? ['', 'Notes:', e.notes] : []),
      ...(e.subtasks?.length ? ['', 'Checklist:', ...e.subtasks.map((x) => `[${x.done ? 'x' : ' '}] ${x.text}`)] : []),
    ]
    return { id: `entry:${e.id}`, title: e.title, text: lines.join('\n'), url: url(`entry:${e.id}`), metadata: { kind: 'entry', ledger: l?.code ?? null, open: e.doneAt === null, details: entryFull(s, e, now) } }
  }
  if (kind === 'couch') {
    const x = s.leisure.find((i) => i.id === key)
    if (!x) throw new ToolError(`No couch item has the id ${key}. Use search to find one.`)
    const text = [`${x.title} (couch list)`, x.archivedAt ? `Removed ${when(x.archivedAt, tz)}` : 'On the couch list', `Time on it: ${minutes(leisureSpentMs(s, x.id, now))} minutes`, ...(x.notes ? ['', 'Notes:', x.notes] : [])]
    return { id: `couch:${x.id}`, title: x.title, text: text.join('\n'), url: url(`couch:${x.id}`), metadata: { kind: 'couch', details: couchFull(s, x, now) } }
  }
  if (kind === 'ledger') {
    const l = s.ledgers.find((x) => x.id === key)
    if (!l) throw new ToolError(`No ledger has the id ${key}. Use search to find one.`)
    const open = openFlow(s).filter((e) => e.ledgerId === l.id)
    const text = [`${l.name} (${l.code})`, `What goes here: ${l.criterion || 'not written'}`, '', `${open.length} open:`, ...open.slice(0, 100).map((e) => `- ${e.title}`)]
    return { id: `ledger:${l.id}`, title: `Ledger: ${l.name}`, text: text.join('\n'), url: url(`ledger:${l.id}`), metadata: { kind: 'ledger', code: l.code, icon: l.glyph, color: l.theme ?? 'amber', pays_coins: l.pays !== false } }
  }
  throw new ToolError('An id looks like entry:..., couch:... or ledger:..., as search returns them.')
}

// ---- Writes ----

export type { Written }

export const noDesk = 'No computer has run the desk on this account yet. Start something once in the Mayorly app, then the connector can work the desk.'

export function done<T>(raw: unknown, before: MayorlyState, after: MayorlyState, now: number, result: T): Written<T> {
  // The plan follows the change at once, as it does in the app; the computers make it again anyway.
  const planned = after.settings.calendar.tz && JSON.stringify(after) !== JSON.stringify(before) ? reduce(after, replanAction(after, now), ctxAt(now)).state : after
  const doc = writeBack(raw, before, planned)
  return { doc: JSON.stringify(doc) === JSON.stringify(raw) ? null : doc, result }
}

/** A line filed as the capture box files it: by its ledger prefix, a couch line to the couch list. */
export function capture(raw: unknown, text: string, start: boolean, now: number) {
  const before = load(raw)
  const line = text.trim()
  if (!line) throw new ToolError('The line is empty.')
  const owner = start ? asOwner(before, now) : null
  if (start && !owner) throw new ToolError(noDesk)
  const base = owner?.s ?? asRun(before, now)
  const after = reduce(base, { type: 'entry/capture', text: line, start }, owner?.ctx ?? ctxAt(now)).state
  const entry = after.entries.find((e) => !base.entries.some((b) => b.id === e.id))
  const item = after.leisure.find((x) => !base.leisure.some((b) => b.id === x.id))
  if (!entry && !item && !start) throw new ToolError('Mayorly filed nothing for that line.')
  const filed = entry
    ? { kind: 'entry' as const, id: entry.id, title: entry.title, ledger: ledgerRef(ledgerOf(after, entry.ledgerId)), estimate_min: entry.estimateMin }
    : item
      ? { kind: 'couch' as const, id: item.id, title: item.title }
      : null
  const where = filed?.kind === 'couch' ? 'the couch list' : filed?.ledger ? `${filed.ledger.name} (${filed.ledger.code})` : 'the tray'
  const desk = start ? deskView(after, now) : null
  return done(raw, before, after, now, {
    summary: filed ? `Filed "${filed.title}" to ${where}.${desk ? ` ${desk.summary}` : ''}` : `Nothing new was filed.${desk ? ` ${desk.summary}` : ''}`,
    filed,
    ...(desk ? { desk } : {}),
  })
}

/** An id as search gives it (entry:..., couch:...) or as a list does. */
const bare = (id: string) => id.trim().replace(/^(?:entry|couch):/, '')

export function clearEntry(raw: unknown, ref: string, now: number) {
  const before = load(raw)
  const id = bare(ref)
  const e = before.entries.find((x) => x.id === id)
  if (!e) throw new ToolError(`No entry has the id ${ref}. mayorly_list_entries or search gives ids.`)
  if (e.doneAt !== null) return { doc: null, result: { summary: `"${e.title}" was already cleared.`, coins_earned: 0, coins: balance(before) } }
  // On the desk, or on it until this prompt was sent, clearing moves the desk on, so it is done as the desk's computer
  // would. One that is only parked stays off it: whoever is at work there has not been told anything.
  const there = asOwner(before, now)
  const on = (s: MayorlyState) => s.desk.block?.entryId === id || s.desk.restTask?.block.entryId === id
  const owner = there && (on(before) || on(there.s)) ? there : null
  const base = owner?.s ?? asRun(before, now)
  const after = reduce(base, { type: 'entry/complete', id }, owner?.ctx ?? ctxAt(now)).state
  const earned = balance(after) - balance(base)
  const desk = owner ? deskView(after, now) : null
  return done(raw, before, after, now, {
    summary: `Cleared "${e.title}"${earned > 0 ? `, ${earned} ${earned === 1 ? 'coin' : 'coins'} harvested` : ''}.${desk ? ` ${desk.summary}` : ''}`,
    coins_earned: earned,
    coins: balance(after),
    ...(desk ? { desk } : {}),
  })
}

export function deskStep(raw: unknown, now: number, act: (s: MayorlyState) => Action | null, check: (before: MayorlyState, after: MayorlyState) => void) {
  const before = load(raw)
  const owner = asOwner(before, now)
  if (!owner) throw new ToolError(noDesk)
  const action = act(owner.s)
  const after = action ? reduce(owner.s, action, owner.ctx).state : owner.s
  check(owner.s, after)
  const desk = deskView(after, now)
  // Only what changed the desk is written: a look at it claims nothing. A desk already as asked, though
  // the document had it elsewhere, is a change to it.
  if (!owner.moved && JSON.stringify(after.desk) === JSON.stringify(owner.s.desk)) return { doc: null, result: { summary: desk.summary, changed: false, desk } }
  return done(raw, before, after, now, { summary: desk.summary, changed: true, desk })
}

/** Starts the desk on a task, or switches it there, as picking it in the app does. */
export function startTask(raw: unknown, ref: string, now: number) {
  const id = bare(ref)
  return deskStep(raw, now, (s) => {
    const entry = s.entries.find((e) => e.id === id)
    const item = s.leisure.find((x) => x.id === id)
    if (entry && entry.doneAt !== null) throw new ToolError(`"${entry.title}" is cleared. Put it back with mayorly_restore_entry to work on it.`)
    if (item && item.archivedAt !== null) throw new ToolError(`"${item.title}" was taken off the couch list.`)
    const f: FoundTask | null = entry ? { kind: 'entry', entry } : item ? { kind: 'leisure', item } : null
    if (!f) throw new ToolError(`No open entry or couch item has the id ${ref}. mayorly_list_entries, mayorly_list_couch or search gives ids.`)
    if (f.kind === 'leisure' && balance(s) < 1) throw new ToolError('No coins to spend on the couch. Clear entries or focus to earn some.')
    return startAction(s, f)
  }, (_b, after) => {
    if (onDeskId(after) !== id) throw new ToolError('Mayorly would not start that task. Try it in the app.')
  })
}

/** What became of a task nothing open has the name of: cleared, in the trash, or off the couch list. Null when there was none. */
function gone(s: MayorlyState, name: string): string | null {
  const tz = zoneOf(s)
  const was = [
    ...s.entries.flatMap((e) => (e.doneAt === null ? [] : [{ title: e.title, at: e.doneAt, how: `was cleared ${when(e.doneAt, tz)}: mayorly_restore_entry with entry_id ${e.id} opens it again, with its notes and time` }])),
    ...s.trash.map((e) => ({ title: e.title, at: e.deletedAt, how: `was deleted ${when(e.deletedAt, tz)}: mayorly_restore_entry with entry_id ${e.id} brings it back` })),
    ...s.leisure.flatMap((x) => (x.archivedAt === null ? [] : [{ title: x.title, at: x.archivedAt, how: `was taken off the couch list ${when(x.archivedAt, tz)}: mayorly_capture with "couch: ${x.title}" puts it on again` }])),
  ].filter((x) => titled(x.title, name)).sort((a, b) => b.at - a.at)[0]
  return was ? `"${was.title}" ${was.how}` : null
}

/** Tasks somewhat like a name, at most this many: an agent picks from them, or asks. */
const NEAR_MOST = 8
const numbered = (choices: Choice[]) => choices.map((c, i) => `${i + 1}. ${c.title} (${c.where})`).join(', ')
const asChoice = (c: Choice) => ({ task_id: c.id, title: c.title, where: c.where })

/**
 * Starts the task a person named, in their words ("Baldur's Gate three"): in one step when a title holds
 * the whole name, else with nothing changed and the tasks it could be.
 */
export function startNamed(raw: unknown, name: string, now: number) {
  const s = load(raw)
  const id = bare(name)
  if (s.entries.some((e) => e.id === id) || s.leisure.some((x) => x.id === id)) return startTask(raw, id, now)
  // By the desk as it is now: sending the prompt may have just moved it.
  const named = taskAsked(asNow(s, now), name)
  if (named.kind === 'ledger') {
    const choices = named.tasks.slice(0, NEAR_MOST).map((f) => offered(s, f))
    const more = named.tasks.length - choices.length
    return {
      doc: null,
      result: {
        summary: `"${named.ledger.name}" is a ledger, not a task, and nothing was changed. ${choices.length ? `Open in it: ${numbered(choices)}${more > 0 ? `, and ${more} more` : ''}. Ask which one, then call mayorly_start with its task_id; for` : 'Nothing is open in it. For'} time in the ledger itself, call mayorly_start_mode with mode "ledger" and ledger "${named.ledger.code}".`,
        changed: false,
        choices: choices.map(asChoice),
      },
    }
  }
  if (named.kind === 'none') {
    const was = gone(s, name)
    throw new ToolError(`No open entry or couch item is called "${name}". ${was ? `${was}. For a new one, ` : 'mayorly_list_entries and mayorly_list_couch list what there is; '}mayorly_capture with start true files a new entry and starts it.`)
  }
  if (named.kind === 'one' || named.kind === 'already') {
    const { doc, result } = startTask(raw, named.task.kind === 'entry' ? named.task.entry.id : named.task.item.id, now)
    const also = (named.also ?? []).slice(0, MAX_CHOICES).map((f) => offered(s, f))
    if (!also.length) return { doc, result }
    return { doc, result: { ...result, summary: `${result.summary} It is the one that begins with "${name}"; also open: ${numbered(also)}. If they meant one of those, call mayorly_start with its task_id.`, choices: also.map(asChoice) } }
  }
  const choices = named.tasks.slice(0, named.kind === 'near' ? NEAR_MOST : MAX_CHOICES).map((f) => offered(s, f))
  const more = named.tasks.length - choices.length
  const list = `${numbered(choices)}${more > 0 ? `, or ${more} more` : ''}`
  const was = named.kind === 'near' ? gone(s, name) : null
  return {
    doc: null,
    result: {
      summary: named.kind === 'near'
        ? `Nothing open is called "${name}", and nothing was changed.${was ? ` ${was}.` : ''} The nearest: ${list}. If one is plainly what they meant, call mayorly_start with its task_id; if not, ask, or for a new task call mayorly_capture with start true.`
        : `"${name}" could be ${list}. Nothing was changed: ask which one, then call mayorly_start with its task_id.`,
      changed: false,
      choices: choices.map(asChoice),
    },
  }
}

export function pauseDesk(raw: unknown, now: number) {
  return deskStep(raw, now, (s) => {
    if (s.desk.status === 'idle') throw new ToolError('The desk is idle: there is nothing to pause.')
    return s.desk.status === 'running' ? { type: 'desk/pause' } : null
  }, () => {})
}

export function resumeDesk(raw: unknown, now: number) {
  return deskStep(raw, now, (s) => {
    if (s.desk.status === 'idle') throw new ToolError('Nothing is on the desk. Use mayorly_start with an entry or couch item.')
    const couch = s.desk.block?.kind === 'leisure'
    if (couch && s.desk.status !== 'running' && balance(s) < 1) throw new ToolError('No coins to spend on the couch. Clear entries or focus to earn some.')
    return s.desk.status === 'running' ? null : { type: 'desk/resume' }
  }, () => {})
}
