import { randomUUID } from 'node:crypto'
import { awaySince, ownSettings, reduce, SLEEP_GAP_MS, type Action, type HudEvent, type MayorlyState } from '../core/index'
import { endedIn, endedSince, LATE_MS, type Missed } from '../shared/away'
import { lately } from '../shared/lately'
import { switchRecord, type SwitchRecord, type SwitchWhy } from '../shared/switchlog'
import type { Store } from './store'

// The main process owns the one true state. Windows (and, later, the local sync
// API for mods) send actions in and receive snapshots out, so no client is special.

/** `late`: the step only caught up with what ended a while ago, which is told in a line and rings and hits nothing now. */
type Listener = (state: MayorlyState, events: HudEvent[], late: boolean) => void
type ActionListener = (action: Action, changed: boolean) => void
/** Whether what there is to save is on the disk, and why not. */
type SavedListener = (saved: boolean, why: string | null) => void

/** A step that takes longer is felt: a key that answers late, a clock that skips. */
const SLOW_MS = 50

/** This computer as the desk knows it: an id kept beside the save, and its host name. */
export interface Device {
  id: string
  name: string
}

/** What keeps a person from this computer: it sleeps, as with its lid closed, or its screen is locked. */
export type Gone = 'asleep' | 'locked'

export class Engine {
  state: MayorlyState
  /** The first launch on this machine: nothing saved yet. */
  readonly fresh: boolean
  /** The save could not be read and this backup stood in. */
  readonly restoredFrom: string | null
  /** When this computer's Mayorly was last seen running before this start; null on a first run. */
  readonly before: number | null
  private lastBeat: number | null
  private listeners = new Set<Listener>()
  private actionListeners = new Set<ActionListener>()
  private actListeners = new Set<(action: Action, before: MayorlyState) => void>()
  private switchListeners = new Set<(r: SwitchRecord) => void>()
  private savedListeners = new Set<SavedListener>()
  private beat: NodeJS.Timeout | null = null
  private lastPersistedBeat = 0
  private gone = new Set<Gone>()
  private missed: Missed[] = []
  private slowAt = -Infinity
  /** Why nothing has reached the disk for a while; null while all is well. */
  unsaved: string | null = null
  /** A setting changed here and then kept to this computer goes back to what it was on the others. */
  private meant = lately()

  constructor(private store: Store, private device: Device) {
    store.onSaved = (saved, why) => {
      this.unsaved = why
      for (const fn of this.savedListeners) fn(saved, why)
    }
    const saved = store.load(randomUUID)
    this.state = ownSettings(saved.state, device.id)
    this.fresh = !!saved.fresh
    this.restoredFrom = saved.restoredFrom ?? null
    this.before = saved.lastBeat ?? null
    this.lastBeat = Date.now()
    if (awaySince(this.state.desk) !== null && this.mine) {
      // Left going with nobody there, and it died or was started again. A launch is nobody coming back: it may be an
      // update behind a locked screen. The shell says when somebody is here (locked.ts, and the keys).
      this.gone.add('locked')
      this.missed = endedSince(this.state)
      this.dispatch({ type: 'desk/tick' })
    } else if (this.state.desk.status === 'running') {
      // The app was closed or crashed mid-block. Pause where the last heartbeat
      // landed: time the app could not see is not desk time.
      this.dispatch({ type: 'desk/pause', at: saved.lastBeat ?? Date.now() })
    }
  }

  /** The desk is this computer's, by the last claim on it. */
  private get mine(): boolean {
    const by = this.state.desk.device
    return !by || by.id === this.device.id
  }

  /** This computer's id, the one desk.device names. */
  get deviceId(): string {
    return this.device.id
  }

  /** Nobody is at this computer: it sleeps, or its screen is locked. */
  get away(): boolean {
    return this.gone.size > 0
  }

  start() {
    this.beat = setInterval(() => this.heartbeat(), 1000)
  }

  stop() {
    if (this.beat) clearInterval(this.beat)
    this.save()
  }

  /** The state as it is, on disk now; false when it could not be written. */
  save(): boolean {
    this.store.save(this.state, this.lastBeat)
    return this.store.flush()
  }

  /** What the sync last matched the server on, as the save had it (Store.mark). */
  get mark(): unknown {
    return this.store.mark
  }

  /** The save this run started from, once: before the pause below, or anything else, changed it. */
  takeSave() {
    const save = this.store.opened
    this.store.opened = null
    return save
  }

  /** The sync's mark and the state it speaks of, in one write. */
  keep(mark: unknown) {
    this.store.mark = mark
    if (!this.save()) throw new Error('the save could not be written')
  }

  /** A backup of the save as it is, named for why: before a sync or an import replaces the state. */
  snapshot(reason: string): string | null {
    this.store.save(this.state, this.lastBeat)
    return this.store.backup(reason)
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Every action that ran, with whether it changed the state. The replanner listens here. */
  onAction(fn: ActionListener): () => void {
    this.actionListeners.add(fn)
    return () => this.actionListeners.delete(fn)
  }

  /** Every act of a person here, with the state it was done to: what undo goes by. */
  onAct(fn: (action: Action, before: MayorlyState) => void): () => void {
    this.actListeners.add(fn)
    return () => this.actListeners.delete(fn)
  }

  /** Every time the task on the desk changes, with what moved it (the switch log). */
  onSwitch(fn: (r: SwitchRecord) => void): () => void {
    this.switchListeners.add(fn)
    return () => this.switchListeners.delete(fn)
  }

  /** When the save stops reaching the disk, and why, and when it does again. It is tried every ten seconds meanwhile. */
  onSaved(fn: SavedListener): () => void {
    this.savedListeners.add(fn)
    return () => this.savedListeners.delete(fn)
  }

  /**
   * The computer is going to sleep, or its screen locks. A running desk pauses, or with settings.runWhenClosed
   * goes on to the end of its block. Written at once: it may be gone in a moment, and its battery with it.
   */
  leave(how: Gone) {
    this.gone.add(how)
    this.dispatch({ type: 'desk/leave', at: Date.now() })
    this.save()
  }

  /** It woke, or was unlocked; without `how`, somebody is known to be here. Awake and still locked is not here yet. */
  back(how?: Gone) {
    if (how) this.gone.delete(how)
    else this.gone.clear()
    // What another device says of its own desk stands.
    if (!this.gone.size) this.dispatch({ type: this.mine ? 'desk/back' : 'desk/tick' })
  }

  /** What ended while nobody was here, handed over once (shared/away.ts has the words). */
  takeMissed(): Missed[] {
    // A sync since may have brought that the desk was paused or switched elsewhere before that: then nothing ended there.
    return this.missed.splice(0).filter((m) => this.state.segments.some((x) => x.end === m.at))
  }

  /**
   * Something the app does on its own: a tick, a replan, a sync, the clerk's filing, a pause for
   * sleep. `why`: what moved the desk, when this may move it and the step alone cannot tell.
   */
  dispatch(action: Action, why?: SwitchWhy) {
    this.run([action], action, why)
  }

  /**
   * Something a person did on this computer. It becomes the active device first, in the same
   * step, so the desk runs here and the other computers hold it when they hear.
   */
  act(action: Action, why?: SwitchWhy) {
    // A desk left going is brought up to now first, apart from what the person does with it.
    if (awaySince(this.state.desk) !== null && this.state.desk.heldAt === null) this.dispatch({ type: 'desk/back' })
    const before = this.state
    this.run([{ type: 'desk/claim', name: this.device.name }, action], action, why)
    for (const fn of this.actListeners) fn(action, before)
  }

  private run(actions: Action[], action: Action, why?: SwitchWhy) {
    this.caughtUp()
    const ctx = { now: Date.now(), newId: randomUUID, random: Math.random, device: this.device.id }
    const began = performance.now()
    const before = this.state
    const events: HudEvent[] = []
    const said = this.meant(before, action, ctx.now)
    for (const a of actions) {
      const r = reduce(this.state, a === action ? said : a, ctx)
      this.state = r.state
      events.push(...r.events)
    }
    const reduced = performance.now()
    const changed = this.state !== before
    if (changed) this.store.save(this.state, this.lastBeat)
    const ended = changed && (action.type === 'desk/tick' || action.type === 'desk/back') ? endedIn(before, events, this.state) : []
    const late = ended.filter((m) => ctx.now - m.at > LATE_MS)
    this.missed.push(...(this.away ? ended : late))
    if (changed && this.switchListeners.size) {
      const r = switchRecord(before, this.state, action, events, why, ctx.now, ctx.newId())
      if (r) for (const fn of this.switchListeners) fn(r)
    }
    if (changed || events.length) for (const fn of this.listeners) fn(this.state, events, late.length > 0)
    for (const fn of this.actionListeners) fn(action, changed)
    this.timed(action.type, reduced - began, performance.now() - began)
    this.agree()
  }

  /** A slow step goes into the log, once a minute at most: what it was and how much there is, never a word of it. */
  private timed(type: Action['type'], rules: number, all: number) {
    const now = performance.now()
    if (all <= SLOW_MS || now - this.slowAt < 60_000) return
    this.slowAt = now
    const { entries, segments } = this.state
    const size = this.store.size ? `, ${(this.store.size / 1e6).toFixed(1)} MB` : ''
    console.warn(`[slow] ${type} took ${Math.round(all)} ms, ${Math.round(rules)} of them the rules: ${entries.length} entries, ${segments.length} intervals${size}`)
  }

  /**
   * A gap in the heartbeats nobody told of: the machine slept. Settled before anything else that happens, or a key
   * pressed first would count the sleep as work, and what an AI agent started for this computer meanwhile, heard of
   * first, would be stopped in its place. The desk stops at the last beat, or ran on from it.
   */
  private caughtUp() {
    const now = Date.now()
    const last = this.lastBeat
    if (last === null || now - last <= SLEEP_GAP_MS) return
    this.lastBeat = now
    if (this.state.desk.status === 'running') this.dispatch({ type: 'desk/leave', at: last })
  }

  /**
   * The desk says what this computer knows: whether anybody is here. An AI agent may start it while the screen is
   * locked, which must not run block after block with nobody there; and what was left going is over once somebody is back.
   */
  private agree() {
    if (!this.mine) return
    const d = this.state.desk
    const left = awaySince(d) !== null
    if (this.away && !left && d.status === 'running') this.dispatch({ type: 'desk/leave', at: Date.now(), on: true })
    else if (!this.away && left) this.dispatch({ type: 'desk/back' })
  }

  private heartbeat() {
    this.caughtUp()
    const now = Date.now()
    this.lastBeat = now
    this.dispatch({ type: 'desk/tick' })
    // Either way: a clock set back would have no beat written until it caught up.
    if (Math.abs(now - this.lastPersistedBeat) > 15_000 && this.state.desk.status === 'running') {
      this.lastPersistedBeat = now
      this.store.save(this.state, now)
    }
  }
}
