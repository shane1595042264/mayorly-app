import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { awaySince, blockEndsAt, couchTomatoes, emptyState, entryTomatoes, onDeskId, reduce, restSession, SLEEP_GAP_MS, timersOf, toldOf, unheld, type Action, type HudEvent, type MayorlyState, type ScopedKey, type Settings } from './core.js'
import { controlDesk, createEntry, deleteEntry, moveToCouch, removeCouchItem, restoreEntry, startMode, updateCouchItem, updateEntry, updateLedger } from './edit.js'
import { asking, capture, clearEntry, pauseDesk, resumeDesk, startNamed, startTask, ToolError, type Written } from './account.js'
import { hold, tell } from '../live.js'
import { ledgerTomatoes, settleCouch, withoutTwins } from '../../../src/core/accounting'
import { Engine } from '../../../src/main/engine'
import type { Store } from '../../../src/main/store'
import { promptStep } from '../../../src/shared/aiswitch'
import { actOnPhone } from '../../../src/shared/away'
import { siriFile, siriTasks, type SiriCommand } from '../../../src/shared/siri'
import { SyncClient } from '../../../src/shared/sync-client'
import { writtenBy } from '../../../src/shared/sync-writer'
import { siri } from '../siri.js'

// Random stories of one account: a Mac and a PC, a phone, and an AI agent asked to work the desk, over the
// real reducer, sync loop, held requests and connector, and the computers' own engine, with a server of a few
// lines and a made-up clock. Computers are closed, locked, start again behind the locked screen, crash, are cut off
// from the network and come back, some with their timer left going; the phone is locked most of the time; answers get lost; some have timer settings of their own. People use whichever device is at hand, whether it has heard of the rest or not, and
// type prompts to the agent, and on some days talk to Siri with the phone in a pocket, for which the server does it as that phone. Whatever happened, once all have heard, the copies agree, and every minute and coin is there once.
// STORIES=400 runs more of them (FROM=401 the next ones), SEED=17 the one that failed, PEEK=1 with all it saw, OWN=1 all with timers of their own, TIDY=1 all with headings and priorities, SIRI=1 all with Siri, LONGER=1 all with longer requests to her.

const T0 = Date.parse('2026-12-22T15:00:00Z')
const SEC = 1000
const MIN = 60 * SEC
const { SEED, FROM, STORIES } = process.env
const [FIRST, COUNT] = SEED ? [Number(SEED), 1] : [Number(FROM ?? 1), Number(STORIES ?? 12)]
/** Days that once went wrong, one for each rule they led to: always played, unless others are asked for. */
const HARD = SEED || FROM || STORIES ? [] : [19, 123, 141, 225, 369, 964, 969, 3507, 3664, 3929, 3992, 4295, 4751, 4790, 5674, 5917, 6219, 6360, 6835, 8592, 20398, 20572, 21100, 80157, 230565, 240532, 260719]
/** And days that went wrong with Siri once: a pause of hers left the run it stopped counting on. */
const HARD_TALK = SEED || FROM || STORIES ? [] : [257, 571, 877]
/** And one that went wrong as its lists were tidied: a phone caught up in the morning put tomorrow's task into the evening before. */
const HARD_TIDY = SEED || FROM || STORIES ? [] : [160036]

/** One of a list, off dice of its own. */
const roll_ = <T,>(next: () => number, list: readonly T[]) => list[Math.floor(next() * list.length)]

function dice(seed: number) {
  let a = seed * 0x9e3779b1
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, of: <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)] }
}

/**
 * Something the desk was told, and what it did from then until the next: the truth the copies are held to. On
 * the device `on`. `bare`: somebody used a device and left the desk as it was, which only gave it that device.
 * `not`: or it stayed where it ran, that device having gone again or taken the computer it ran on for gone.
 */
interface Told {
  at: number; state: MayorlyState; by: string; on: string; bare: boolean; away: boolean; stop: number | null; woke: number | null; knew: Set<Edit>; not?: Device
  /** When nobody was at that computer any more with its timer left going, and when somebody was again. */
  gone: { at: number; a: Action }[]
  /** A computer that ran it at that moment and had not heard: it goes on by its own timers, and no minute of that is taken back. */
  beside?: MayorlyState
  /** Which one that is, and when it was left with its timer going since, and somebody was at it again. */
  with?: Device; left?: { at: number; a: Action }[]
  /** Of a computer that was there all along, but another one was used in the moment before that was known: it may have taken it for gone. */
  unsure?: boolean
}

/** Something done to the lists, not to the desk. What a run turns to next depends on it, and on when whoever ran it heard. */
interface Edit { at: number; to: (s: MayorlyState, at: number) => MayorlyState }

/** What has reached a copy of the account, its own included. Kept here by the messages themselves, not read from the copies. */
interface Knower { heard: Set<Told>; edits: Set<Edit> }

/** The document and its revision, and the routes a device uses. */
class Server implements Knower {
  constructor(readonly user: string) {}
  revision = 0
  doc: unknown = null
  writer: string | null = null
  heard = new Set<Told>()
  edits = new Set<Edit>()
  private json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  write(doc: unknown, by: string) {
    this.doc = JSON.parse(JSON.stringify(doc))
    this.writer = by
    this.revision++
    tell(this.user, this.revision, by)
  }
  async route(url: URL, init: { method?: string; body?: string; signal?: AbortSignal } | undefined, brings: Knower): Promise<{ res: Response; says?: Knower }> {
    const have = Number(url.searchParams.get('have'))
    if (url.pathname === '/sync/wait') {
      const held = hold(this.user, url.searchParams.get('device'), { computer: url.searchParams.get('desk') })!
      if (this.revision > have) held.end()
      init?.signal?.addEventListener('abort', () => held.end())
      return { res: this.json({ revision: (await held.news) ?? this.revision }) }
    }
    const doc = { revision: this.revision, state: this.doc, device: this.writer }
    if (init?.method === 'PUT') {
      const body = JSON.parse(init.body!) as { baseRevision: number; state: unknown; device: string }
      if (body.baseRevision !== this.revision) return { res: this.json(doc, 409), says: known(this) }
      this.write(body.state, body.device)
      Object.assign(this, brings)
      return { res: this.json({ revision: this.revision }) }
    }
    if (have === this.revision && have > 0) return { res: this.json({ revision: this.revision, unchanged: true }) }
    return { res: this.json(doc), says: known(this) }
  }
}

const known = (k: Knower): Knower => ({ heard: new Set(k.heard), edits: new Set(k.edits) })

let ids = 0
let asked = 0
const newId = () => `i${++ids}`
// The computers' engine and the connector name things by it too: a story told again is the same one.
vi.mock('../db.js', () => ({ pool: {} }))
vi.mock('node:crypto', async (crypto) => ({ ...(await crypto<typeof import('node:crypto')>()), randomUUID: () => newId() }))

/** The phone's engine: a tick when it is looked at, and never a pause of its own. */
class PhoneEngine {
  state: MayorlyState = emptyState()
  private subs = new Set<(s: MayorlyState, events: HudEvent[]) => void>()
  constructor(readonly deviceId: string, private readonly name: string) {}
  private ctx = () => ({ now: Date.now(), newId, random: () => 0.5, device: this.deviceId })
  private take({ state, events }: { state: MayorlyState; events: HudEvent[] }) {
    this.state = state
    for (const fn of this.subs) fn(this.state, events)
  }
  dispatch(a: Action) { this.take(reduce(this.state, a, this.ctx())) }
  act(a: Action) { this.take(actOnPhone(this.state, a, this.name, this.ctx())) }
  snapshot() {}
  on(fn: (s: MayorlyState, events: HudEvent[]) => void) { this.subs.add(fn); return () => void this.subs.delete(fn) }
  heartbeat() { this.dispatch({ type: 'desk/tick' }) }
}

/** A computer's: the app's own, its save in memory and its heartbeat the story's. */
class ComputerEngine extends Engine {
  constructor(id: string, name: string, disk: { state: MayorlyState; lastBeat: number | null }) {
    super({ load: () => disk, save: () => {}, flush: () => true, backup: () => {} } as unknown as Store, { id, name })
  }
}

const LEFT = (): Action => ({ type: 'desk/leave', at: Date.now(), on: true })

class Device implements Knower {
  engine: PhoneEngine | ComputerEngine
  up = true
  online = true
  /** Its screen is locked: nobody is at it, though it runs. */
  locked = false
  heard = new Set<Told>()
  edits = new Set<Edit>()
  /** When it heard of each. */
  when = new Map<Edit, number>()
  /** What it got up from on the couch for want of a coin, as it knew its coins. */
  dry = new Set<string>()
  /** A rule here put something else on the desk, which was elsewhere by then. */
  astray = false
  readonly computer: boolean
  sync: SyncClient
  private mark: unknown = null
  private beat = Date.now()
  readonly fetch: (url: string, init?: { method?: string; body?: string; signal?: AbortSignal }) => Promise<Response>
  constructor(readonly deviceId: string, readonly name: string, server: Server, net: () => number) {
    this.computer = !deviceId.startsWith('phone-')
    this.engine = this.computer ? new ComputerEngine(deviceId, name, { state: emptyState(), lastBeat: null }) : new PhoneEngine(deviceId, name)
    this.fetch = async (url, init) => {
      const brings = known(this)
      await Promise.resolve()
      if (!this.up || !this.online) throw new Error('no network')
      const { res, says } = await server.route(new URL(url), init, brings)
      // The network may go as the answer is on its way: what was sent has arrived, and nobody here knows.
      if (!this.up || !this.online || (init?.method === 'PUT' && net() < 0.05)) throw new Error('no network')
      // A desk it hears is its own goes by whether anybody is there from then on.
      says?.heard.forEach((t) => {
        if (!this.heard.has(t) && this.computer && t.on === deviceId) t.gone.push({ at: Date.now(), a: this.locked ? LEFT() : { type: 'desk/back' } })
        this.heard.add(t)
      })
      says?.edits.forEach((e) => this.hear(e))
      return res
    }
    this.sync = this.connect()
  }
  hear(e: Edit) {
    if (!this.when.has(e)) this.when.set(e, Date.now())
    this.edits.add(e)
  }
  private connect() {
    // The save this launch reads, as it was written: what came up on the couch for want of coins is told by the engine.
    const read = this.state
    let was = read
    this.engine.on((s: MayorlyState, events: HudEvent[]) => {
      if (events.some((e) => e.type === 'notice' && e.text.startsWith('Out of coins'))) for (const id of [was.desk.block?.leisureId, was.desk.plan?.leisureId]) if (id) this.dry.add(id)
      was = s
    })
    const mark = { loadMark: () => this.mark as never, loadSave: () => ({ raw: JSON.parse(JSON.stringify(read)), state: read }), saveMark: (m: unknown) => void (this.mark = JSON.parse(JSON.stringify(m))) }
    return new SyncClient(this.engine, `http://${this.deviceId}`, { hash: (t) => t, ...mark, newDevice: () => `${this.name}-1`, live: this.computer }, () => {})
  }
  get state() { return this.engine.state }
  set state(s: MayorlyState) { this.engine.state = s }
  dispatch(a: Action) { this.engine.dispatch(a) }
  act(a: Action) { this.engine.act(a) }
  heartbeat() {
    if (!this.up) return
    this.beat = Date.now()
    ;(this.engine as unknown as { heartbeat: () => void }).heartbeat()
  }
  get lastBeat() { return this.beat }
  /** Its lid closes, or its screen locks: what runs pauses, or goes on to its end with the setting on. */
  leave(how: 'asleep' | 'locked') { (this.engine as ComputerEngine).leave(how) }
  back(how: 'asleep' | 'locked') { (this.engine as ComputerEngine).back(how) }
  get goes() { return this.state.settings.runWhenClosed }
  /** Opened again after a crash, or started again, from what it had saved; sync goes on from its mark alone. The shell says whether anybody is there. */
  launch() {
    const mark = this.mark
    // Only to stop the client that was: signing out is no part of a crash.
    this.sync.setSession(null)
    this.mark = mark
    this.engine = new ComputerEngine(this.deviceId, this.name, { state: this.state, lastBeat: this.beat })
    this.sync = this.connect()
    this.sync.setSession(this.deviceId)
    if (this.locked) (this.engine as ComputerEngine).leave('locked')
    else (this.engine as ComputerEngine).back()
  }
}

const playing: Device[] = []

async function story(seed: number) {
  const roll = dice(seed)
  const log: string[] = []
  const clock = (t: number) => new Date(t).toISOString().slice(11, 19)
  const say = (text: string) => log.push(`${clock(Date.now())} ${text}`)
  const server = new Server(`story-${seed}`)
  const net = dice(seed + 1e6).next
  // Added later, so on dice of its own: the days that once went wrong stay as they were.
  const again = dice(seed + 2e6).next
  const hey = dice(seed + 3e6).next
  const long = dice(seed + 4e6).next
  const longer = !!process.env.LONGER || (!process.env.SIRI && seed % 10 === 9 && !HARD.includes(seed) && !HARD_TALK.includes(seed))
  const talks = !!process.env.SIRI || longer || HARD_TALK.includes(seed) || (seed % 5 === 4 && !HARD.includes(seed))
  const mac = new Device(`mac-${seed}`, 'MacBook', server, net)
  const pc = new Device(`pc-${seed}`, 'Desktop', server, net)
  const phone = new Device(`phone-${seed}`, 'iPhone', server, net)
  const all = [mac, pc, phone]
  playing.push(...all)
  vi.stubGlobal('fetch', (url: string, init?: { method?: string; body?: string; signal?: AbortSignal }) => all.find((d) => new URL(url).hostname === d.deviceId)!.fetch(url, init))

  /** Time passes: each device that is up beats, and its sync loop's timers run. */
  const pass = async (ms: number) => {
    const until = Date.now() + ms
    while (Date.now() < until) {
      await vi.advanceTimersByTimeAsync(Math.min(ms > 10 * MIN ? MIN : 10 * SEC, until - Date.now()))
      for (const d of all) d.heartbeat()
      joined()
    }
    await vi.advanceTimersByTimeAsync(0)
  }

  // Three things to do, two on the couch, coins, and a ledger with nothing in it whose time pays as it goes.
  const setup: Action[] = [
    { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, autoStartFocus: true, autoStartRest: true } },
    { type: 'ledger/create', name: 'Work', criterion: 'The job' } as Action,
    { type: 'ledger/create', name: 'Garden', criterion: 'Plants' } as Action,
    ...['Report', 'Dishes', 'Letter', 'Stretch every day'].map((text): Action => ({ type: 'entry/capture', text })),
    { type: 'leisure/add', title: 'Hades' },
    { type: 'leisure/add', title: 'Stream watch' },
  ]
  for (const a of setup) mac.dispatch(a)
  const garden = mac.state.ledgers.find((l) => l.name === 'Garden')!.id
  // Some keep their timer going when they are closed or locked.
  for (const [d, n] of [[mac, 2], [pc, 3]] as const) if (seed % n) d.dispatch({ type: 'settings/update', patch: { runWhenClosed: true } })
  mac.state = { ...mac.state, tokens: [{ id: 'gift', at: T0 - MIN, amount: 6, reason: 'harvest', tomatoes: 6, sittingId: 'old' }] }
  mac.dispatch({ type: 'superset/save', superset: { id: 'mix', name: 'Mix', slots: [{ id: 'a', target: { kind: 'ledger', ledgerId: garden }, minutes: 15 }, { id: 'b', target: { kind: 'entry', entryId: mac.state.entries[0].id }, minutes: 20 }], rounds: 0, restMin: 5, roundRestMin: 10, order: 'fixed' } } as Action)
  mac.act({ type: 'desk/select', entryId: mac.state.entries[0].id })

  const told: Told[] = []
  const edits: Edit[] = []
  const lines = new Set<string>()
  /** Told since the last thing this copy heard of, and not heard of here: all of it, or only what put something else on the desk. */
  const unheard = (k: Knower, bare: boolean) => {
    const last = Math.max(0, ...[...k.heard].map((t) => t.at))
    return told.some((t) => !k.heard.has(t) && t.at > last && (bare || !t.bare || t.not === k))
  }
  const tell_ = (k: Knower, by: string, state: MayorlyState, { bare = false, away = false, at = state.desk.device!.at, not = undefined as Device | undefined } = {}) => {
    // A line typed on a phone that has not heard that the desk was switched does not take it back.
    if (bare && unheard(k, false)) return false
    const other = bare ? all.find((x) => x !== k && runs(x)) : undefined
    const t: Told = { at, state, by, on: state.desk.device!.id, bare, away, stop: null, woke: null, knew: new Set(k.edits), not, gone: [], beside: other?.state, with: other }
    told.push(t)
    k.heard.add(t)
    if (k instanceof Device) k.astray = false
    return true
  }
  /** Closed with its timer left going, and not at the end of that yet. */
  const going = (o: Device) => awaySince(o.state.desk) !== null && reduce(o.state, { type: 'desk/tick' }, { now: Date.now(), newId: () => 'x', random: () => 0.5, device: o.deviceId }).state.desk.status === 'running'
  /** A computer that runs the desk itself, closed or not, and has not heard that another device was used since, only that. */
  const runs = (o: Device) => o.computer && (o.up || going(o)) && !o.astray && o.state.desk.status === 'running' && o.state.desk.heldAt === null && o.state.desk.device!.id === o.deviceId && !unheard(o, false)
  const latest = () => told.reduce((a, b) => (b.at >= a.at ? b : a))
  /** Or one that was closed as that device was used, and has the desk go on once somebody opens it, still without a word of it. */
  const joined = () => {
    if (!told.length) return
    const t = latest()
    if (!t.bare || t.beside) return
    t.with = all.find((x) => x.deviceId !== t.on && !x.heard.has(t) && runs(x))
    t.beside = t.with?.state
  }
  tell_(mac, mac.deviceId, mac.state)
  for (const d of all) {
    d.sync.setSession(d.deviceId)
    await pass(3 * SEC)
  }
  // Some keep timer settings to one device: rests wait on the phone, and the PC has short blocks that wait too.
  const keep = (d: Device, patch: Partial<Settings>) => {
    for (const key of Object.keys(patch) as ScopedKey[]) d.dispatch({ type: 'settings/scope', key, scope: 'device' })
    d.dispatch({ type: 'settings/update', patch })
  }
  if (process.env.OWN || seed % 7 === 6) {
    keep(phone, { autoStartRest: false })
    keep(pc, { focusMin: 15, autoStartFocus: false })
  }

  const id = (x: { entryId: string | null; leisureId?: string | null; ledgerId: string | null }) => x.leisureId ?? x.entryId ?? x.ledgerId ?? 'none'
  const nameOf = (s: MayorlyState, id: string | null | undefined) => [...s.entries, ...s.leisure].find((x) => x.id === id)?.title ?? s.ledgers.find((l) => l.id === id)?.name ?? '-'
  const titleOf = (s: MayorlyState) => nameOf(s, onDeskId(s) ?? (restSession(s)?.block ?? s.desk.block)?.ledgerId)
  const stands = (s: MayorlyState) => `${s.desk.status}${s.desk.block?.kind === 'rest' ? ' (rest)' : ''} ${titleOf(s)}`
  /** The desk stopped on a computer that went, had it heard where the desk was: its clock is over. */
  const stopped = (d: Device, at: number) => {
    const t = latest()
    if (t.on !== d.deviceId || unheard(d, true) || t.stop !== null || (t.away && t.woke === null)) return
    t.stop = at
    // Unless another computer has been running it as well: there it goes on.
    const o = all.find((x) => x !== d && runs(x))
    if (o) tell_(o, 'nobody', o.state, { bare: true, at, not: d })
  }
  /** Nobody is at the computer that has the desk any more, its timer left going, or somebody is again. */
  const mark = (d: Device, a: Action) => {
    const t = latest()
    if (t.with === d) (t.left ??= []).push({ at: Date.now(), a })
    if (t.on !== d.deviceId || unheard(d, true)) return
    t.gone.push({ at: Date.now(), a })
    // Another computer that has been running it as well has somebody at it, and goes on past the end of that block.
    const o = a.type === 'desk/leave' && all.find((x) => x !== d && runs(x))
    if (o) tell_(o, 'nobody', o.state, { bare: true, at: Date.now(), not: d })
  }
  const woke = (d: Device) => {
    const t = latest()
    if (t.on === d.deviceId && t.away && t.woke === null) t.woke = Date.now()
  }
  const open = (s: MayorlyState) => s.entries.filter((e) => e.doneAt === null)
  const list = (s: MayorlyState) => s.leisure.filter((x) => x.archivedAt === null)
  const flushed = async (d: Device) => {
    const sent = d.sync.flush()
    await vi.advanceTimersByTimeAsync(200)
    await sent
  }

  /** Clearing or deleting one: whoever has it on the desk goes on to what is next as they hear, as when it is done there. */
  type Away = Extract<Action, { type: 'entry/complete' | 'entry/delete' | 'leisure/clear' }>
  const away = (type: Away['type'], id: string): Edit['to'] => (c, at) => reduce(c, { type, id }, { now: at, newId, random: () => 0.5, device: c.desk.device!.id }).state
  /** A line written: what is next for whoever clears the last thing after it. */
  const written = (s: MayorlyState, line: string): Edit['to'] | null => {
    const made = s.entries.find((e) => e.title === line)
    return made ? (c) => (c.entries.some((e) => e.id === made.id) ? c : { ...c, entries: [...c.entries, structuredClone(made)] }) : null
  }

  /** Somebody uses a device: mostly one that has heard everything by then, else as it stands. */
  const person = async (d: Device) => {
    if (!d.up) return
    await unlock(d)
    if (d.online && roll.next() < 0.6) {
      for (const x of all) if (x !== d) await flushed(x)
      for (let i = 0; i < 30 && d.sync.current().revision !== server.revision; i++) await pass(5 * SEC)
    }
    d.heartbeat()
    const s = d.state
    const on = onDeskId(s)
    const line = `Task ${ids}`
    const acts: Action[] = [
      ...open(s).map((e): Action => ({ type: 'desk/select', entryId: e.id, ledgerId: e.ledgerId })),
      ...list(s).map((x): Action => ({ type: 'desk/select', leisureId: x.id })),
      { type: 'desk/select', ledgerId: garden },
      { type: 'desk/switch' }, { type: 'desk/switch' },
      s.desk.status === 'running' ? { type: 'desk/pause' } : { type: 'desk/resume' },
      { type: 'desk/skip' }, { type: 'desk/skipRest' }, { type: 'desk/standDown' },
      { type: 'desk/deploy', mode: 'blitz' }, { type: 'desk/deploy', mode: 'superset', supersetId: 'mix' } as Action,
      { type: 'entry/capture', text: line }, { type: 'entry/capture', text: line }, { type: 'entry/capture', text: line },
      ...(on && s.entries.some((e) => e.id === on) ? [{ type: 'entry/complete', id: on } as Action, { type: 'entry/delete', id: on } as Action] : []),
      ...(on && s.leisure.some((x) => x.id === on) ? [{ type: 'leisure/clear', id: on } as Action] : []),
    ]
    // Half the time on a computer, what they do is type an AI a prompt, or a rule there switches by itself.
    const typed = d.computer && roll.next() < 0.3 ? promptStep(s, { at: Date.now(), app: 'claude-app', manual: true }).act : null
    const a = typed ?? roll.of(acts)
    // What it tells the desk, or only which device it is on. Pressed on the desk itself, it says as much even when nothing moves.
    const claimed = reduce(d.state, { type: 'desk/claim', name: d.name }, { now: Date.now(), newId: () => 'x', random: () => 0.5, device: d.deviceId }).state
    d.act(a)
    if (a.type === 'entry/capture') lines.add(line)
    const to = a.type === 'entry/capture' ? written(d.state, line) : a.type === 'entry/complete' || a.type === 'entry/delete' || a.type === 'leisure/clear' ? away(a.type, a.id) : null
    if (to) {
      const e: Edit = { at: Date.now(), to }
      edits.push(e)
      d.hear(e)
    }
    // By what it is on and not by its name alone: the next one of a daily task is called the same.
    const bare = !a.type.startsWith('desk/') && stands(claimed) === stands(d.state) && onDeskId(claimed) === onDeskId(d.state)
    // Nothing having been heard of the computer it runs on, that was taken to be gone, and it is not.
    const there = all.find((x) => x.deviceId === s.desk.device!.id)!
    const mistaken = bare && s.desk.heldAt !== null && claimed.desk.status !== 'running' && runs(there)
    const stood = mistaken ? tell_(there, 'nobody', there.state, { bare, at: d.state.desk.device!.at, not: d }) && false : tell_(d, d.deviceId, d.state, { bare })
    say(`${d.name}${d.online ? '' : ' (cut off)'}: ${typed ? 'types a prompt' : a.type} -> ${stands(d.state)}${mistaken ? `, while ${there.name} runs it` : stood ? '' : ', which it had not heard was over'}`)
    if (!typed || roll.next() < 0.2) return
    // The agent it was typed to acts, a moment or a while later, before or after that desk was sent.
    await pass(roll.of([200, 700, 1500, 4000, 9000, 40_000, 110_000, 140_000]))
    agent()
  }

  /** A stream's death, an ad: the rule switches the desk by itself, on the computer that runs it. */
  const rule = (d: Device) => {
    if (!d.up || d.locked || d.state.desk.status !== 'running' || d.state.desk.device!.id !== d.deviceId || d.state.desk.block!.kind === 'rest') return
    d.heartbeat()
    const before = stands(d.state)
    d.dispatch({ type: 'desk/switch' })
    if (stands(d.state) === before) return
    const stood = !unheard(d, true)
    if (stood) tell_(d, d.deviceId, d.state, { at: Date.now() })
    else d.astray = true
    say(`${d.name}: a rule switches -> ${stands(d.state)}${stood ? '' : ', which it had not heard was over'}`)
  }

  /** An agent is asked, on what the server has: to work the desk, or to change what is in the account. */
  const agent = () => {
    const now = Date.now()
    const doc = server.doc
    const s = JSON.parse(JSON.stringify(doc)) as MayorlyState
    const on = onDeskId(s)
    const line = `Asked ${++asked}`
    type Ask = [string, () => Written<unknown>]
    /** What an edit does to the lists of whoever hears of it. */
    let edited: Edit['to'] | null = null
    let after = s
    /** One put back or filed elsewhere is what it is there now, its place in the flow included. */
    const asThere = (id: string) => (c: MayorlyState): MayorlyState => {
      const [there, here] = [after, c].map((x) => x.entries.find((e) => e.id === id))
      if (!there) return c
      // Its slots come back with it: a superset that runs has it again on its turn.
      const supersets = c.supersets.map((ss) => {
        const slots = [...ss.slots]
        after.supersets.find((x) => x.id === ss.id)?.slots.forEach((slot, i) => { if (slot.target.kind === 'entry' && slot.target.entryId === id && !slots.some((x) => x.id === slot.id)) slots.splice(i, 0, slot) })
        return { ...ss, slots }
      })
      return { ...c, supersets, entries: here ? c.entries.map((e) => (e === here ? { ...e, doneAt: there.doneAt, ledgerId: there.ledgerId, order: there.order } : e)) : [...c.entries, structuredClone(there)] }
    }
    const asks: Ask[] = [
      ...[...open(s), ...list(s)].map((x): Ask => [`start ${x.title}`, () => startTask(doc, x.id, now)]),
      ...[...open(s), ...list(s)].slice(0, 1).map((x): Ask => [`start by name ${x.title}`, () => startNamed(doc, x.title, now)]),
      ['pause', () => pauseDesk(doc, now)],
      ['resume', () => resumeDesk(doc, now)],
      ...(['skip', 'skip_rest', 'switch_back', 'stand_down'] as const).map((w): Ask => [w, () => controlDesk(doc, w, now)]),
      ...(on && s.entries.some((e) => e.id === on) ? [['clear', () => { edited = away('entry/complete', on); return clearEntry(doc, on, now) }] as Ask] : []),
      ['blitz', () => startMode(doc, 'blitz', {}, now)],
      ['time for the garden', () => startMode(doc, 'ledger', { ledger: 'Garden' }, now)],
    ]
    const e = open(s).length > 2 ? roll.of(open(s)) : null
    const x = list(s).length > 1 ? list(s)[0] : null
    const done = s.entries.findLast((e) => e.doneAt !== null)
    const changes: Ask[] = [
      ['add a line', () => capture(doc, line, false, now)],
      ['add a line and start it', () => capture(doc, line, true, now)],
      ['make an entry and start it', () => createEntry(doc, { title: line, ledger: 'Work' }, true, now)],
      ['rename Work', () => updateLedger(doc, 'WRK', { name: `Work ${ids}` }, now)],
      ...(e ? ([
        [`clear ${e.title}`, () => { edited = away('entry/complete', e.id); return clearEntry(doc, e.id, now) }],
        [`delete ${e.title}`, () => { edited = away('entry/delete', e.id); return deleteEntry(doc, e.id, now) }],
        [`move ${e.title} to the couch`, () => { edited = away('entry/delete', e.id); return moveToCouch(doc, e.id, now) }],
        [`file ${e.title} under Garden`, () => { edited = asThere(e.id); return updateEntry(doc, e.id, { ledger: 'Garden' }, now) }],
      ] as Ask[]) : []),
      ...(s.trash.length ? [[`restore ${s.trash[0].title}`, () => {
        edited = asThere(s.trash[0].id)
        return restoreEntry(doc, s.trash[0].id, now)
      }] as Ask] : []),
      ...(done ? [[`reopen ${done.title}`, () => { edited = asThere(done.id); return restoreEntry(doc, done.id, now) }] as Ask] : []),
      ...(x ? ([[`finish ${x.title}`, () => { edited = away('leisure/clear', x.id); return removeCouchItem(doc, x.id, true, now) }], [`rename ${x.title}`, () => updateCouchItem(doc, x.id, { title: `${x.title}'` }, now)]] as Ask[]) : []),
    ]
    const [what, ask] = roll.next() < 0.35 ? roll.of(changes) : roll.of(asks)
    try {
      const { doc: wrote } = asking.run({ user: server.user }, ask)
      if (!wrote) return say(`Claude: ${what} -> nothing to do`)
      server.write(wrote, writtenBy('Claude'))
      after = JSON.parse(JSON.stringify(server.doc)) as MayorlyState
      edited ??= written(after, line)
      if (edited) {
        const e: Edit = { at: now, to: edited }
        edits.push(e)
        server.edits.add(e)
      }
      if ([...after.entries, ...after.leisure].some((e) => e.title === line)) lines.add(line)
      if (after.desk.device!.at === s.desk.device!.at) return say(`Claude: ${what} -> the desk as it was`)
      const owner = all.find((d) => d.deviceId === after.desk.device!.id)!
      const there = owner.up && owner.online
      say(`Claude: ${what} -> ${stands(after)} for ${owner.name}${there ? '' : ', away'}`)
      tell_(server, 'Claude', after, { away: owner.computer && !there })
    } catch (err) {
      if (!(err instanceof ToolError)) throw err
      say(`Claude: ${what} -> ${err.message.slice(0, 60)}`)
    }
  }

  /** "Hey Siri" with the phone in a pocket: no page runs there, so the server does it as that phone, and the page hears of it when it is next looked at. */
  let talk: unknown = null
  const heySiri = async () => {
    if (phone.up || !phone.online) return
    // Never in the very moment something else was done: no two people are that quick.
    await pass(2 * SEC)
    const now = Date.now()
    const doc = server.doc
    const s = JSON.parse(JSON.stringify(doc)) as MayorlyState
    // What the page wrote down as it was last closed: the names she knows may be cleared by now.
    const file = siriFile(phone.state, phone.deviceId, phone.name, '')
    const line = `Said ${++asked}`
    const words = (text: string): Omit<SiriCommand, 'id'> => ({ kind: 'say', text })
    const command: SiriCommand = { id: `said-${asked}`, ...roll_(hey, [
      ...siriTasks(phone.state).map((x) => ({ kind: 'switch' as const, taskId: x.id, text: x.title })),
      words('switch'), words('switch'), words('pause'), words('resume'), words('skip the rest'), words('done'), words('undo'), words('undo'), words("what's on"),
      { kind: 'add', text: line }, { kind: 'add', text: line },
    ]) }
    // On some days it is a longer request: an AI reads the words, and then all there is in the account, and says what to change.
    let then: object | null = null
    if (longer && long() < 0.6) {
      Object.assign(command, words(`Longer ${asked}`))
      const [e, x] = [roll_(long, [...open(s), null]), roll_(long, [...list(s), null])]
      const last = open(s).length < 3 || list(s).length < 2
      then = roll_(long, [
        { do: [{ op: 'add', title: line, due: '2026-12-24' }] }, { do: [{ op: 'add', title: line, start: true }] }, { do: [{ op: 'pause' }] }, { do: [{ op: 'resume' }] },
        ...['skip', 'skip_rest', 'switch_back', 'stand_down'].map((op) => ({ do: [{ op }] })),
        { do: [{ op: 'add_chores', titles: ['Dust'] }, { op: 'add_event', title: 'Dentist', start: '2026-12-24T14:00' }] }, { do: [{ op: 'pause' }, { op: 'add', title: line }] }, { ask: 'Which one?' }, { say: 'Two coins.' },
        ...(e ? [
          { do: [{ op: 'start', id: `{${e.title}}` }] }, { do: [{ op: 'edit', id: `{${e.title}}`, append_notes: line }] }, { do: [{ op: 'edit', id: `{${e.title}}`, position: 'first' }] }, { do: [{ op: 'edit', id: `{${e.title}}`, ledger: 'Garden' }] },
          ...(last ? [] : [{ do: [{ op: 'done', id: `{${e.title}}` }] }, { do: [{ op: 'delete', id: `{${e.title}}` }] }, { do: [{ op: 'to_couch', id: `{${e.title}}` }] }, { do: [{ op: 'done', id: `{${e.title}}` }, { op: 'add', title: line, start: true }] }]),
        ] : []),
        ...(x ? [{ do: [{ op: 'start', id: `{${x.title}}` }] }, ...(last ? [] : [{ do: [{ op: 'done', id: `{${x.title}}` }] }])] : []),
      ])
      command.text = `${command.text} ${JSON.stringify(then)}`
    }
    const { doc: wrote, result } = await siri(doc, { command, phone: JSON.parse(file.phone), talk }, now, {
      read: async () => (then ? [{ do: 'more', text: '' }] : null),
      more: async (q, read) => read(JSON.stringify(then).replace(/"\{([^{}"]+)\}"/g, (_, t) => JSON.stringify(q.prompt.match(new RegExp(`^([ecd]\\d+) "${t}"`, 'm'))?.[1] ?? 'none'))),
    })
    // Something done on the phone never got here: Mayorly would open and do it, which is a tap like any other.
    if (!result) return say(`Siri: ${command.text} -> Mayorly has to open`)
    talk = JSON.parse(result.talk)
    if (!wrote) return say(`Siri: ${command.text} -> ${result.says}`)
    server.write(wrote, 'ios-siri')
    const after = JSON.parse(JSON.stringify(server.doc)) as MayorlyState
    const changed = (to: Edit['to']) => {
      const e: Edit = { at: now, to }
      edits.push(e)
      server.edits.add(e)
    }
    const [was, is] = [s, after].map((x) => new Map(x.entries.map((e) => [e.id, e])))
    for (const [id, e] of is) {
      const b = was.get(id)
      if (!b) changed((c) => (c.entries.some((x) => x.id === id) ? c : { ...c, entries: [...c.entries, structuredClone(e)] }))
      else if (b.doneAt === null && e.doneAt !== null) changed(away('entry/complete', id))
      else if (b.doneAt !== null && e.doneAt === null) changed((c) => ({ ...c, entries: c.entries.map((x) => (x.id === id ? { ...x, doneAt: null, order: e.order } : x)) }))
      else if (b.order !== e.order || b.ledgerId !== e.ledgerId) changed((c) => ({ ...c, entries: c.entries.map((x) => (x.id === id ? { ...x, order: e.order, ledgerId: e.ledgerId } : x)) }))
    }
    for (const id of was.keys()) if (!is.has(id)) changed(away('entry/delete', id))
    for (const x of after.leisure) {
      const b = s.leisure.find((y) => y.id === x.id)
      if (!b) continue
      if (b.archivedAt === null && x.archivedAt !== null) changed(away('leisure/clear', x.id))
      else if (b.archivedAt !== null && x.archivedAt === null) changed((c) => ({ ...c, leisure: c.leisure.map((y) => (y.id === x.id ? { ...y, archivedAt: null } : y)) }))
    }
    if (after.entries.some((e) => e.title === line)) lines.add(line)
    const same = after.desk.device!.at === s.desk.device!.at
    say(`Siri: ${command.text} -> ${result.says}; ${same ? 'the desk as it was' : stands(after)}`)
    if (!same) tell_(server, 'Siri', after)
  }

  const sleep = async (d: Device, crash: boolean) => {
    if (!d.up) return
    await pass(25 * SEC)
    d.heartbeat()
    // Left going as it is closed, or before, when it was locked: it runs its block out whatever becomes of it.
    const going = d.locked ? awaySince(d.state.desk) !== null : !crash && d.goes
    if (!going) stopped(d, crash ? d.lastBeat : Date.now())
    else if (!d.locked) mark(d, LEFT())
    // Told that it is about to sleep, it pauses, or leaves it going, and sends that; a crash or a pulled plug does neither.
    if (!crash) {
      d.leave('asleep')
      await flushed(d)
    }
    d.up = false
    if (crash) crashed.add(d)
    // Most ask for a password as they wake.
    else if (roll.next() < 0.5) {
      d.locked = true
      d.leave('locked')
    }
    say(`${d.name} ${crash ? 'crashes' : 'sleeps'}${going ? ', its timer left going' : ''}`)
  }
  const crashed = new Set<Device>()
  const wake = async (d: Device) => {
    if (d.up) return
    d.up = true
    if (d.online) woke(d)
    if (crashed.delete(d)) {
      d.locked = false
      d.launch()
    }
    // It may beat before the system says that it woke.
    if (roll.next() < 0.5) d.heartbeat()
    // A phone that is looked at is nobody sitting down: only something done there is.
    if (d.computer) {
      d.back('asleep')
      if (!d.locked) mark(d, { type: 'desk/back' })
    }
    d.heartbeat()
    d.sync.poke()
    if (roll.next() < 0.7) await unlock(d)
    await pass(2 * SEC)
    say(`${d.name} wakes${d.locked ? ', locked' : ''}: ${stands(d.state)}`)
  }
  /** Its screen locks and it goes on running, until somebody is back at it. */
  const lock = async (d: Device) => {
    if (!d.up || d.locked) return
    await pass(25 * SEC)
    d.heartbeat()
    if (d.goes) mark(d, LEFT())
    else stopped(d, Date.now())
    d.locked = true
    d.leave('locked')
    await flushed(d)
    say(`${d.name} is locked: ${stands(d.state)}`)
    // An agent ships a build, or an update installs itself.
    if (again() < 0.4) {
      await pass(roll_(again, [2 * SEC, 5 * MIN, 27 * MIN]))
      d.launch()
      say(`${d.name} starts again behind the locked screen: ${stands(d.state)}`)
    }
  }
  const unlock = async (d: Device) => {
    if (!d.locked || !d.up) return
    d.locked = false
    d.back('locked')
    mark(d, { type: 'desk/back' })
    await pass(2 * SEC)
    say(`${d.name} is unlocked: ${stands(d.state)}`)
  }
  const cut = async (d: Device) => {
    if (!d.up || !d.online) return
    await pass(25 * SEC)
    d.online = false
    say(`${d.name} is cut off`)
  }
  const back = async (d: Device) => {
    if (d.online) return
    d.online = true
    // Up all the while, and on the very block an agent put there, or on that very thing as it did: it never went away.
    // By the last word it finds there: one a phone with no signal keeps to itself comes later.
    const t = [...server.heard].reduce((a, b) => (b.at >= a.at ? b : a))
    const [was, block] = [d.state.segments.find((x) => x.start <= t.at && (x.end ?? Infinity) > t.at), t.state.desk.block]
    const onIt = !!was && was.kind !== 'rest' && was.kind === block?.kind && id(was) === id(block)
    const ran = toldOf(d.state) === toldOf(t.state) && Date.now() - (blockEndsAt(t.state) ?? Infinity) <= SLEEP_GAP_MS
    // Stopped there since, by somebody or by itself: its own log says until when it ran.
    if (d.up && t.on === d.deviceId && (onIt || (ran && d.state.desk.status === 'running' && d.state.desk.heldAt === null))) {
      t.unsure = t.away && told.some((x) => x.at > t.at && x.on !== d.deviceId && !server.heard.has(x))
      t.away = false
      // Paused by itself meanwhile, by a lock or a sleep, it had gone no further than that.
      let end = onIt ? was!.end : null
      for (const x of d.state.segments) if (end !== null && x.start >= end && x.start - end <= 2 * SEC) end = x.end
      if (end !== null && t.stop === null) {
        t.stop = end
        t.unsure = true
      }
    }
    if (d.up) woke(d)
    d.sync.poke()
    await pass(2 * SEC)
    say(`${d.name} is back: ${stands(d.state)}`)
  }
  /** The phone comes out of the pocket, with a signal or without, is used, at once or a moment later, and goes back. */
  const pocket = async () => {
    if (roll.next() < 0.3) phone.online = !phone.online
    phone.up = true
    phone.heartbeat()
    phone.sync.poke()
    if (roll.next() < 0.7) await pass(3 * SEC)
    say(`iPhone${phone.online ? '' : ' (no signal)'} is looked at: ${stands(phone.state)}`)
    if (roll.next() < 0.7) await person(phone)
    await pass(8 * SEC)
    await flushed(phone)
    phone.up = false
  }

  /** PEEK=1: every copy's last three hours in the story, before each step and as each device comes back, for the one that failed. */
  const peek = (label: string) => {
    if (!process.env.PEEK) return
    const from = Date.now() - 3 * 60 * MIN
    const runs = (s: MayorlyState) => s.segments.filter((x) => (x.end ?? Infinity) > from).map((x) => `${x.id.slice(0, 6)} ${x.kind} ${nameOf(s, id(x))} ${clock(x.start)}-${x.end === null ? '' : clock(x.end)}`).join('; ')
    const doc = server.doc as MayorlyState
    log.push(`   [${label}] server r${server.revision} by ${server.writer}: ${runs(doc)}`)
    const words = (s: MayorlyState) => (s.words ?? []).map((w) => `${clock(w.at)} ${w.by.split('-')[0]}${w.kind ? ` ${w.kind}` : ''}${w.asked ? ' asked' : ''}`).join(', ')
    log.push(`   (words) server: ${words(doc)}`, ...all.map((d) => `   (words) ${d.name}: ${words(d.state)}`))
    const coins = (s: MayorlyState) => s.sittings.map((x) => `${x.id.slice(0, 6)} ${JSON.stringify(x.ledgerTomatoes)} ${s.tokens.filter((t) => t.reason === 'tomato' && t.sittingId === x.id).map((t) => t.id.split(':').slice(2).join(' ')).join(', ')}`).join('; ')
    log.push(`   (coins) server: ${coins(doc)}`, ...all.map((d) => `   (coins) ${d.name}: ${coins(d.state)}`))
    const lists = (s: MayorlyState) => `${s.entries.filter((e) => e.doneAt === null).map((e) => `${e.title} (${e.id.slice(0, 6)})`).join(', ')} | couch ${list(s).map((x) => `${x.title} (${x.id.slice(0, 6)})`).join(', ')} | trash ${s.trash.map((x) => x.title).join(', ')}`
    log.push(`   (lists) server: ${lists(doc)}`, ...all.map((d) => `   (lists) ${d.name}: ${lists(d.state)}`))
    for (const d of all) log.push(`   [${label}] ${d.name}${d.up ? '' : ' (away)'} r${d.sync.current().revision} ${stands(d.state)} claim ${clock(d.state.desk.device?.at ?? 0)}: ${runs(d.state)}`)
  }
  /**
   * On some days the lists are tidied beside all that, on whichever device, cut off or not: headings made, renamed, moved
   * and taken off, tasks put under them and given a priority. Off dice of its own. The desk knows nothing of any of it, but for a task that goes to another ledger.
   */
  const tidies = !!process.env.TIDY || (seed % 3 === 1 && !SEED && !HARD.includes(seed) && !HARD_TALK.includes(seed))
  const hand = dice(seed * 131 + 9)
  const headings = { made: new Set<string>(), off: new Set<string>(), across: new Set<string>() }
  const tidy = (d: Device) => {
    const s = d.state
    const l = hand.of(s.ledgers)
    const under = l.sections ?? []
    const e = open(s).length ? hand.of(open(s)) : null
    const at = under.length ? hand.of(under) : null
    const acts: Action[] = [
      { type: 'section/add', ledgerId: l.id, name: hand.of(['Soon', 'Garden', 'Calls', 'Kitchen', 'Trip']) },
      { type: 'section/add', ledgerId: l.id, name: hand.of(['Soon', 'Garden', 'Calls', 'Kitchen', 'Trip']) },
      ...(at ? [{ type: 'section/rename', ledgerId: l.id, id: at.id, name: `${at.name.split(' ')[0]} ${Math.floor(hand.next() * 90)}` }, { type: 'section/move', ledgerId: l.id, id: at.id, to: Math.floor(hand.next() * under.length) }, { type: 'section/remove', ledgerId: l.id, id: at.id }] as Action[] : []),
      ...(e ? [{ type: 'entry/update', id: e.id, patch: { level: hand.of([1, 2, 3, null] as const) } }, { type: 'entry/update', id: e.id, patch: { ledgerId: l.id, sectionId: at?.id ?? null } }, { type: 'entry/update', id: e.id, patch: { ledgerId: l.id, sectionId: at?.id ?? null } }] as Action[] : []),
    ]
    const a = hand.of(acts)
    d.dispatch(a)
    if (a.type === 'section/add') for (const x of d.state.ledgers.find((x) => x.id === l.id)!.sections ?? []) if (!under.some((y) => y.id === x.id)) headings.made.add(x.id)
    if (a.type === 'section/remove') headings.off.add(a.id)
    // Into another ledger it is what comes next there, for whoever runs a superset.
    if (a.type === 'entry/update' && a.patch.ledgerId !== undefined && a.patch.ledgerId !== e!.ledgerId) {
      headings.across.add(e!.id)
      const moved: Edit = { at: Date.now(), to: (c, at) => reduce(c, a, { now: at, newId, random: () => 0.5, device: c.desk.device!.id }).state }
      edits.push(moved)
      d.hear(moved)
    }
    say(`${d.name}${d.online ? '' : ' (cut off)'}: tidies, ${a.type} ${JSON.stringify(a)}`)
  }
  for (let step = 0; step < 14; step++) {
    if (tidies) for (const d of all) if (d.up && hand.next() < 0.5) tidy(d)
    if (talks && hey() < 0.35) {
      peek('before Siri')
      await heySiri()
      // Sometimes the next thing is said at once: undo, or another try.
      if (hey() < 0.3) {
        await pass(roll_(hey, [4 * SEC, 20 * SEC]))
        await heySiri()
      }
    }
    peek('before')
    await pass(roll.of([2 * SEC, 9 * SEC, 40 * SEC, 4 * MIN, 11 * MIN, 27 * MIN, 45 * MIN, 45 * MIN, 5 * 60 * MIN]))
    const x = roll.next()
    const computer = roll.of([mac, mac, pc])
    if (x < 0.3) agent()
    else if (x < 0.5) await person(computer)
    else if (x < 0.54) rule(computer)
    else if (x < 0.66) await pocket()
    else if (x < 0.73) await sleep(computer, false)
    else if (x < 0.77) await sleep(computer, true)
    else if (x < 0.81) await lock(computer)
    else if (x < 0.86) await cut(computer)
    else for (const d of [mac, pc]) { await wake(d); await unlock(d); await back(d) }
  }
  peek('last')
  for (const d of all) {
    await wake(d)
    await unlock(d)
    await back(d)
    peek(`${d.name} up`)
  }
  await pass(4 * MIN)
  // What is left to say is said, and a phone, which only polls, asks once more.
  await pass(2 * MIN)
  const same = (x: MayorlyState) => ({ entries: x.entries.map((e) => [e.id, e.doneAt, e.level ?? 0, e.ledgerId, e.sectionId ?? '']).sort(), headings: x.ledgers.map((l) => [l.id, (l.sections ?? []).map((y) => [y.id, y.name])]).sort(), tokens: x.tokens.map((t) => [t.id, t.amount]).sort(), on: titleOf(x), device: x.desk.device, runs: withoutTwins(unheld(x).segments).filter((g) => g.end !== null).map((g) => [g.id, g.start, g.end]).sort() })
  const owner = () => all.find((d) => d.deviceId === mac.state.desk.device!.id)!.state
  // A block that turned over a second ago is told in the next one.
  const agreed = () => all.every((d) => d.sync.current().revision === server.revision && JSON.stringify(same(d.state)) === JSON.stringify(same(owner())))
  for (let i = 0; i < 6 && !(i && agreed()); i++) {
    for (const d of all) d.sync.poke()
    await pass(3 * SEC)
  }
  const now = Date.now()

  // ---- What must be so ----

  const why = () => `story ${seed}\n${log.join('\n')}`
  for (const d of all) {
    const s = d.state
    const running = s.desk.status === 'running'
    expect(s.segments.filter((x) => x.end === null).length, `${d.name}: open intervals, ${why()}`).toBe(running ? 1 : 0)
    const spans = s.segments.map((x) => ({ from: x.start, to: x.end ?? now, id: id(x) })).sort((a, b) => a.from - b.from || a.to - b.to)
    spans.forEach((x, i) => { if (i) expect(spans[i - 1].to, `${d.name}: ${x.id} over ${spans[i - 1].id} at ${new Date(x.from).toISOString()}, ${why()}`).toBeLessThanOrEqual(x.from) })
  }
  const s = owner()
  // The desk is on something that is there to do.
  const { entryId, leisureId } = s.desk.block ?? {}
  expect(!entryId || s.entries.some((e) => e.id === entryId && e.doneAt === null), `${titleOf(s)} is cleared or gone, ${why()}`).toBe(true)
  expect(!leisureId || s.leisure.some((x) => x.id === leisureId && x.archivedAt === null), `${titleOf(s)} is off the list, ${why()}`).toBe(true)
  for (const d of all) expect(same(d.state), `${d.name} has it as ${s.desk.device!.name} does, ${why()}`).toEqual(same(s))
  if (process.env.PEEK) log.push(...s.segments.map((x) => `   run ${x.sittingId} ${x.id} ${x.kind} ${nameOf(s, id(x))} (${id(x)}) ${clock(x.start)}-${x.end === null ? '' : clock(x.end)}`), ...s.tokens.filter((t) => t.reason === 'tomato').map((t) => `   coin ${t.id} ${clock(t.at)}`))
  // Nothing anybody wrote is lost, and nothing is filed under a ledger that is not there.
  const titles = new Set([...s.entries, ...s.trash, ...s.leisure].map((x) => x.title.replace(/'+$/, '')))
  expect([...lines].filter((x) => !titles.has(x)), `lines written, ${why()}`).toEqual([])
  expect(s.entries.filter((e) => e.ledgerId !== null && !s.ledgers.some((l) => l.id === e.ledgerId)).map((e) => e.title), `ledgers there, ${why()}`).toEqual([])
  // Every heading that was made and taken off nowhere is there, no ledger has two of one name, and each task stands under one of its own ledger's.
  const there = s.ledgers.flatMap((l) => l.sections ?? [])
  expect([...headings.made].filter((x) => !headings.off.has(x) && !there.some((y) => y.id === x)), `headings, ${why()}`).toEqual([])
  for (const l of s.ledgers) expect(new Set((l.sections ?? []).map((x) => x.name.toLowerCase())).size, `names of headings in ${l.name}, ${why()}`).toBe((l.sections ?? []).length)
  for (const e of s.entries) if (e.sectionId) expect(s.ledgers.find((l) => l.id === e.ledgerId)?.sections?.some((x) => x.id === e.sectionId), `the heading of ${e.title}, ${why()}`).toBe(true)
  // Each coin once, and none for time that is not there.
  for (const x of s.leisure) expect(s.tokens.filter((t) => t.reason === 'leisure' && t.leisureId === x.id).length, `coins for ${x.title}, ${why()}`).toBe(Math.floor(couchTomatoes(s, x.id, now) + 1e-9))
  // A desk whose computer was gone, which nobody knew, may have been cleared as if it ran on, to the end of its block at most. What was paid stays paid.
  const guessed = (id: string) => told.filter((t) => t.stop !== null && onDeskId(t.state) === id).length * (1 + SLEEP_GAP_MS / (timersOf(s).focusMin * MIN))
  for (const e of s.entries) {
    const paid = s.tokens.filter((t) => t.reason === 'harvest' && t.entryId === e.id).reduce((n, t) => n + (t.tomatoes ?? 0), 0)
    expect(paid, `harvests of ${e.title}, ${why()}`).toBeLessThanOrEqual(Math.floor(entryTomatoes(s, e.id, now) + guessed(e.id) + 1e-9))
    // Cleared, it has been paid for all of its time.
    if (e.doneAt !== null) expect(paid, `${e.title} paid, ${why()}`).toBeGreaterThanOrEqual(Math.floor(entryTomatoes(s, e.id, now) + 1e-9))
  }
  for (const x of s.sittings) {
    const paid = s.tokens.filter((t) => t.reason === 'tomato' && t.sittingId === x.id).length
    const due = [null, ...s.ledgers.map((l) => l.id)].reduce((n, l) => n + Math.floor(ledgerTomatoes(s, x.id, l, now) + 1e-9), 0)
    expect(paid, `coins of ledger time, ${why()}`).toBe(due)
  }

  // The time on each task: what the desk was told, each time until it was told something else.
  const truth = new Map<string, number>()
  // Tasks whose share of a run depends on when whoever ran it heard of an edit: which came next is as good either way.
  const either = new Set<string>()
  // A task that went to another ledger and was gone by the time its desk heard: that ledger's next one, or its own time. And
  // that one is what came next itself in the ledger it left, for a desk that had not heard that it went.
  if (headings.across.size) for (const k of [...s.ledgers.map((l) => l.id), 'none', ...headings.across]) either.add(k)
  // And those nobody can tell to the minute, with how far off they may be.
  const guess = new Map<string, number>()
  const loose = (k: string, ms: number) => void guess.set(k, (guess.get(k) ?? 0) + Math.abs(ms))
  let spread = 0
  const before: MayorlyState['segments'] = []
  told.sort((a, b) => a.at - b.at)
  told.forEach((t, i) => {
    const still = t.state.desk.status !== 'running'
    if (still && !t.beside) return
    const until = told[i + 1]?.at ?? now
    let stop = Math.min(until, t.stop ?? until)
    let unsure = !!t.unsure
    // Its block's end, for a computer that was not there. One of an older app may have no end.
    const endOf = () => {
      const { runStartedAt, block, bankMs } = t.state.desk
      const left = (block!.durationMs ?? 0) - bankMs - (t.at - runStartedAt!)
      return t.at + (left > 0 ? left : t.state.desk.plan!.mode === 'blitz' ? timersOf(t.state).focusMin * MIN : 0)
    }
    if (t.away && !still && awaySince(t.state.desk) === null) {
      // Asked for a computer that was not there and had not said so: its block runs out, and what comes after waits for it.
      const end = endOf()
      const over = Math.min(until, t.woke ?? until) - end
      if (over > SLEEP_GAP_MS) stop = Math.min(stop, end)
      // Not that long, by what was told next: but whoever settled it may have heard of that only later.
      else if (over > 0) unsure = true
      // To the second of that long: whether it had gone is anybody's guess.
      if (Math.abs(over - SLEEP_GAP_MS) < 2 * SEC) loose(onDeskId(t.state) ?? '', SLEEP_GAP_MS)
    }
    /** What it was on, with each edit it had not heard of taken in when `heard` says. On the time as it was, and the coins that leaves, or `known`: those its device thought there were. */
    const run = (heard: (e: Edit) => number, known = false, listed = false, from = t.state) => {
      const going = from.segments.filter((x) => x.end === null).map((x) => ({ ...x, start: t.at }))
      let c = known ? from : settleCouch({ ...from, segments: [...before, ...going], tokens: s.tokens.filter((x) => x.reason !== 'leisure' && x.at <= t.at) })
      const news = edits.filter((e) => e.at < until && !t.knew.has(e)).map((e) => ({ at: Math.max(t.at, heard(e)), to: e.to })).filter((e) => e.at < stop)
      const gone = [...(from === t.beside ? t.left ?? [] : t.gone)]
      for (let at = t.at; at < stop;) {
        while (gone.length && gone[0].at <= at) c = reduce(c, gone.shift()!.a, { now: at, newId, random: () => 0.5, device: c.desk.device!.id }).state
        // What arrives at once is known at once: it goes on to what is next with all of it on the lists. `listed`: off
        // the lists alone, the block it is on runs out, and what follows it is of what is left.
        const batch = news.filter((e) => e.at <= at && e.at > at - MIN)
        const moves = listed ? [] : batch.filter((e) => onDeskId(e.to(c, at)) !== onDeskId(c))
        for (const e of batch) if (!moves.includes(e)) c = { ...e.to(c, at), desk: c.desk, segments: c.segments, sittings: c.sittings }
        for (const e of moves) c = e.to(c, at)
        const next = Math.min(stop, at + MIN, gone[0]?.at ?? Infinity, ...news.map((e) => e.at).filter((x) => x > at))
        c = reduce(c, { type: 'desk/tick' }, { now: next, newId, random: () => 0.5, device: c.desk.device!.id }).state
        news.splice(0, news.length, ...news.filter((e) => e.at > at))
        at = next
      }
      const on = new Map<string, number>()
      for (const x of c.segments) {
        const ms = Math.min(x.end ?? stop, stop) - Math.max(x.start, t.at)
        if (x.kind !== 'rest' && ms > 0) on.set(id(x), (on.get(id(x)) ?? 0) + ms)
      }
      if (process.env.PEEK) log.push(`   told ${clock(t.at)} by ${t.by}${t.bare ? ', bare' : ''}${t.away ? ', away' : ''}${t.gone.map((g) => ` ${clock(g.at)} ${g.a.type.slice(5)}`).join('')}, until ${clock(until)}, stop ${clock(stop)}: ${c.segments.filter((x) => x.kind !== 'rest' && (x.end ?? stop) > t.at).map((x) => `${nameOf(c, id(x))} (${id(x)}) ${clock(Math.max(x.start, t.at))}-${clock(x.end ?? stop)}`).join('; ')}`)
      return { on, runs: c.segments.filter((x) => x.start >= t.at && x.start < stop).map((x) => ({ ...x, end: Math.min(x.end ?? stop, stop) })) }
    }
    // It stands on the device that was used, and goes on where another had it running and heard nothing of that.
    if (still) {
      for (const [k, ms] of run(() => Infinity, false, false, t.beside).on) loose(k, ms)
      return
    }
    const { on: ran, runs } = run(() => Infinity)
    const { on: thought } = run(() => Infinity, true)
    // Whoever settled it may have had its block run out instead, sooner than this or later.
    if (unsure) {
      const here = stop
      stop = Math.min(until, endOf())
      const { on: other } = run(() => Infinity)
      stop = here
      for (const k of new Set([...ran.keys(), ...other.keys()])) loose(k, (ran.get(k) ?? 0) - (other.get(k) ?? 0))
    }
    before.push(...runs)
    for (const [k, ms] of ran) truth.set(k, (truth.get(k) ?? 0) + ms)
    // Out of coins as it knew them, it got up, and what a superset would have gone on to never ran.
    for (const k of new Set([...ran.keys(), ...thought.keys()])) loose(k, (ran.get(k) ?? 0) - (thought.get(k) ?? 0))
    if (t.beside) for (const [k, ms] of run(() => Infinity, false, false, t.beside).on) loose(k, Math.max(0, ms - (ran.get(k) ?? 0)))
    if (!edits.some((e) => e.at < until && !t.knew.has(e))) return
    before.splice(before.length - runs.length)
    // As its device really heard of each, whenever that was; and as soon as it was done, before this began, and off the lists alone.
    const by = all.find((d) => d.deviceId === t.on)!
    const others = [run((e) => by.when.get(e) ?? Infinity).on, run((e) => e.at).on, run(() => 0).on, run((e) => e.at, false, true).on]
    before.push(...runs)
    const total = (on: Map<string, number>) => [...on.values()].reduce((n, ms) => n + ms, 0)
    // Picked when it was gone already, the desk goes to what came before it, or stands.
    const was = edits.filter((e) => e.at <= t.at && !t.knew.has(e)).reduce((c, e) => e.to(c, t.at), t.state)
    spread += Math.max(...others.map((other) => Math.abs(total(other) - total(ran))), onDeskId(was) === onDeskId(t.state) ? 0 : total(ran))
    for (const other of others) for (const k of new Set([...ran.keys(), ...other.keys()])) if (Math.abs((ran.get(k) ?? 0) - (other.get(k) ?? 0)) > SEC) either.add(k)
  })
  // One picked that was gone already, and nothing else in the tray it was picked out of: time on nothing.
  if (either.size) either.add('none')
  const counted = new Map<string, number>()
  for (const x of s.segments) if (x.kind !== 'rest') counted.set(id(x), (counted.get(id(x)) ?? 0) + (x.end ?? now) - x.start)
  const names = new Map([...s.entries, ...s.trash, ...s.leisure].map((x) => [x.id, x.title]))
  const table = (m: Map<string, number>) => [...m].filter(([, ms]) => ms > MIN).map(([k, ms]) => [names.get(k) ?? 'Garden', Math.round(ms / MIN)] as const).sort()
  // Coins a computer that was cut off had spent meanwhile are gone from under a couch started with them.
  const broke = s.tokens.reduce((n, t) => n + t.amount, 0) < 1
  const more = (k: string) => (counted.get(k) ?? 0) - (truth.get(k) ?? 0)
  // And those another had earned meanwhile were not known where the couch ran out of them.
  const dry = (k: string) => more(k) < 0 && all.some((d) => d.dry.has(k))
  const off = [...new Set([...truth.keys(), ...counted.keys()])].filter((k) => !either.has(k) && !dry(k) && !(broke && s.leisure.some((x) => x.id === k)) && Math.abs(more(k)) > MIN + (guess.get(k) ?? 0))
  if (Math.abs([...either].reduce((n, k) => n + more(k), 0)) > MIN + spread + [...either].reduce((n, k) => n + (guess.get(k) ?? 0), 0)) off.push(...either)
  expect(off.map((k) => names.get(k) ?? 'Garden'), `minutes: told ${JSON.stringify(table(truth))}, counted ${JSON.stringify(table(counted))}, ${why()}`).toEqual([])
}

describe('stories of one desk, several devices and an agent', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(async () => {
    for (const d of playing.splice(0)) d.sync.setSession(null)
    await vi.advanceTimersByTimeAsync(MIN)
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  for (const seed of [...Array.from({ length: COUNT }, (_, i) => FIRST + i), ...HARD, ...HARD_TALK, ...HARD_TIDY]) it(`story ${seed}`, () => story(seed), 30_000)
})
