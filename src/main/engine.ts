import { randomUUID } from 'node:crypto'
import { ownSettings, reduce, SLEEP_GAP_MS, type Action, type HudEvent, type MayorlyState } from '@core/index'
import { switchRecord, type SwitchRecord, type SwitchWhy } from '../shared/switchlog'
import type { Store } from './store'

// The main process owns the one true state. Windows (and, later, the local sync
// API for mods) send actions in and receive snapshots out, so no client is special.

type Listener = (state: MayorlyState, events: HudEvent[]) => void
type ActionListener = (action: Action, changed: boolean) => void

/** This computer as the desk knows it: an id kept beside the save, and its host name. */
export interface Device {
  id: string
  name: string
}

export class Engine {
  state: MayorlyState
  /** The first launch on this machine: nothing saved yet. */
  readonly fresh: boolean
  /** The save could not be read and this backup stood in. */
  readonly restoredFrom: string | null
  private lastBeat: number | null
  private listeners = new Set<Listener>()
  private actionListeners = new Set<ActionListener>()
  private switchListeners = new Set<(r: SwitchRecord) => void>()
  private beat: NodeJS.Timeout | null = null
  private lastPersistedBeat = 0

  constructor(private store: Store, private device: Device) {
    const saved = store.load(randomUUID)
    this.state = ownSettings(saved.state, device.id)
    this.fresh = !!saved.fresh
    this.restoredFrom = saved.restoredFrom ?? null
    this.lastBeat = Date.now()
    // The app was closed or crashed mid-block. Pause where the last heartbeat
    // landed: time the app could not see is not desk time.
    if (this.state.desk.status === 'running') this.dispatch({ type: 'desk/pause', at: saved.lastBeat ?? Date.now() })
  }

  /** This computer's id, the one desk.device names. */
  get deviceId(): string {
    return this.device.id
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
  snapshot(reason: string) {
    this.store.save(this.state, this.lastBeat)
    this.store.backup(reason)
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

  /** Every time the task on the desk changes, with what moved it (the switch log). */
  onSwitch(fn: (r: SwitchRecord) => void): () => void {
    this.switchListeners.add(fn)
    return () => this.switchListeners.delete(fn)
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
    this.run([{ type: 'desk/claim', name: this.device.name }, action], action, why)
  }

  private run(actions: Action[], action: Action, why?: SwitchWhy) {
    this.caughtUp()
    const ctx = { now: Date.now(), newId: randomUUID, random: Math.random, device: this.device.id }
    const before = this.state
    const events: HudEvent[] = []
    for (const a of actions) {
      const r = reduce(this.state, a, ctx)
      this.state = r.state
      events.push(...r.events)
    }
    const changed = this.state !== before
    if (changed) this.store.save(this.state, this.lastBeat)
    if (changed && this.switchListeners.size) {
      const r = switchRecord(before, this.state, action, events, why, ctx.now, ctx.newId())
      if (r) for (const fn of this.switchListeners) fn(r)
    }
    if (changed || events.length) for (const fn of this.listeners) fn(this.state, events)
    for (const fn of this.actionListeners) fn(action, changed)
  }

  /**
   * A gap in the heartbeats: the machine slept, and the desk stops at the last one, so sleep never mints tomatoes.
   * Settled before anything else that happens, or a key pressed first would count the sleep as work, and what an AI
   * agent started for this computer meanwhile, heard of first, would be stopped in its place.
   */
  private caughtUp() {
    const now = Date.now()
    const last = this.lastBeat
    if (last === null || now - last <= SLEEP_GAP_MS) return
    this.lastBeat = now
    if (this.state.desk.status === 'running') this.dispatch({ type: 'desk/pause', at: last })
  }

  private heartbeat() {
    this.caughtUp()
    const now = Date.now()
    this.lastBeat = now
    this.dispatch({ type: 'desk/tick' })
    if (now - this.lastPersistedBeat > 15_000 && this.state.desk.status === 'running') {
      this.lastPersistedBeat = now
      this.store.save(this.state, now)
    }
  }
}
