import { App as CapApp } from '@capacitor/app'
import { deskEntry, firstRunState, ownSettings, PHONE_ID, reduce, type Action, type HudEvent, type MayorlyState } from '@core/index'
import { actOnPhone } from '../shared/away'
import { lately } from '../shared/lately'
import { regionOf, usHolidaysHere } from '../shared/region'
import { machineZone, replanAction } from '../shared/windows'
import type { SyncEngine } from '../shared/sync-client'
import { demoState } from '../renderer/src/bridge/demo'
import { deviceName, readText, writeJson } from './platform'
import { copyBefore, copyDay, dailyCopy, MARK, openSave, STATE, type Save } from './savefile'

// The phone's engine: the same reducer as the desktop, the state in a file, a heartbeat while
// the app is on screen. One rule differs on purpose. The desktop pauses a block it could not
// watch (the machine slept, the app was closed), because time it could not see is not desk
// time. A phone is locked in a pocket for most of every block, and the person still means the
// timer to run; so the phone never pauses on its own, and when it comes back the tick replays
// every block end at the moment it fell (the reducer chains them), and the local notifications
// in notify.ts have rung each one meanwhile.

type Listener = (state: MayorlyState) => void
type EventListener = (events: HudEvent[]) => void

const DEVICE = 'device.json'
const SAVE_DEBOUNCE_MS = 400
/** How soon a write that failed is tried again, for as long as it does: as on a computer (src/main/store.ts). */
const RETRY_MS = 10_000
/** Actions after which the plan is worth working out again, as the desktop's replanner does. */
const REPLANS = /^(entry\/|calendar\/|settings\/update|ledger\/delete|sync\/|recipe\/run|desk\/(?!tick))/

/** `full`: there is no room left for it. */
export type Unsaved = 'full' | 'refused'
const whyNot = (err: unknown): Unsaved => (/space|full|quota|ENOSPC/i.test(err instanceof Error ? `${err.name} ${err.message}` : String(err)) ? 'full' : 'refused')

/** An account as it begins here: US holidays are days off by themselves only where they are holidays, as on a computer. */
function begun(newId: () => string): MayorlyState {
  const s = firstRunState(Date.now(), newId)
  s.settings.calendar.work.usHolidays = usHolidaysHere(regionOf(navigator.language))
  return s
}

export class PhoneEngine implements SyncEngine {
  private listeners = new Set<Listener>()
  private eventListeners = new Set<EventListener>()
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private writing: Promise<void> = Promise.resolve()
  private replanTimer: ReturnType<typeof setTimeout> | null = null
  /** A setting changed here and then kept to this phone goes back to what it was on the others. */
  private meant = lately()
  /** Called when the app goes to the background or comes back. */
  onForeground: ((front: boolean) => void) | null = null
  private opened: { raw: unknown; state: MayorlyState } | null = null
  /** What the sync last matched the server on, as it is on the disk beside the save: null when there is none, or it was another save's. */
  mark: unknown = null
  /** The save could not be read, or was gone, and this run started from a copy of it (ui/SaveNote.tsx says so). */
  restored: Save['copy'] | null = null
  /** The day of the last copy this run made or found. */
  private copied = ''
  /** Why the save does not reach the disk, once it failed twice running, for as long as it does (ui/Unsaved.tsx). One miss that the next try makes good is nobody's business. */
  unsaved: Unsaved | null = null
  private failed = { times: 0, said: '' }
  private retry: ReturnType<typeof setTimeout> | null = null
  private savedListeners = new Set<(unsaved: Unsaved | null) => void>()

  private constructor(
    public state: MayorlyState,
    readonly deviceId: string,
    /** ?demo and ?fresh in a browser: nothing is written. */
    readonly scratch: boolean,
    readonly fresh: boolean,
  ) {}

  /** Throws a SaveTrouble, with nothing written, when there is a save that does not open; `goOn` once the person knows. */
  static async boot(goOn = false): Promise<PhoneEngine> {
    const params = new URLSearchParams(location.search)
    const demo = params.has('demo')
    const scratch = demo || params.has('fresh')
    const newId = () => crypto.randomUUID()
    if (scratch) return new PhoneEngine(demo ? demoState(Date.now(), newId) : firstRunState(Date.now(), newId), 'phone-demo', true, !demo)
    // The save first: while iOS holds the files back, no new id for this phone is written over its own.
    const save = await openSave(goOn)
    let device: string | undefined
    try {
      device = (JSON.parse((await readText(DEVICE)) ?? '{}') as { id?: string }).id
    } catch {
      // A name for this phone that cannot be read: another one does.
    }
    if (typeof device !== 'string' || !device) {
      device = PHONE_ID + newId()
      await writeJson(DEVICE, { id: device })
    }
    const engine = new PhoneEngine(save ? ownSettings(save.state, device) : begun(newId), device, false, !save)
    if (save) {
      engine.opened = { raw: save.raw, state: save.state }
      engine.mark = save.mark ?? null
      engine.restored = save.copy ?? null
      // As it was before anything is done to it here; the first write waits behind it.
      engine.writing = engine.daily(save.raw)
    }
    return engine
  }

  /** The first save of a day is copied, at the launch or as the app runs on into it. One that cannot be made keeps nothing from being saved. */
  private async daily(state: unknown) {
    const day = copyDay(Date.now())
    if (this.copied === day) return
    this.copied = day
    await dailyCopy(state, this.mark).catch((err) => console.error('[engine] could not make the copy of the day:', err))
  }

  /** Told once the save stopped reaching the disk, and why, and with null once it does again. */
  onSaved(fn: (unsaved: Unsaved | null) => void): () => void {
    this.savedListeners.add(fn)
    return () => this.savedListeners.delete(fn)
  }

  private missed(err: unknown) {
    const f = this.failed
    const why = whyNot(err)
    const said = err instanceof Error ? err.message : String(err)
    // Once for each reason: every ten seconds would fill the log.
    if (!f.times || said !== f.said) console.error('[engine] could not save:', err)
    f.times++
    f.said = said
    if (!this.stopped) this.retry ??= setTimeout(() => this.saveNow(), RETRY_MS)
    if (f.times < 2 || this.unsaved === why) return
    this.unsaved = why
    for (const fn of this.savedListeners) fn(why)
  }

  private made() {
    if (!this.failed.times) return
    console.warn(`[engine] saved again, after ${this.failed.times} tries that failed`)
    this.failed = { times: 0, said: '' }
    if (!this.unsaved) return
    this.unsaved = null
    for (const fn of this.savedListeners) fn(null)
  }

  /** The save this run started from, once: as it was before the first tick or anything else here. */
  takeSave() {
    const save = this.opened
    this.opened = null
    return save
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  onEvents(fn: EventListener): () => void {
    this.eventListeners.add(fn)
    return () => this.eventListeners.delete(fn)
  }

  /** Something the app does on its own: a tick, a replan, a sync. */
  dispatch(action: Action) {
    this.run(action)
  }

  /**
   * Something the person did here: the phone becomes the device that runs the desk, in the same step. `more`: another
   * act of the same tap follows, so the plan is made once, after the last (a pasted list of a hundred lines).
   */
  act(action: Action, more = false) {
    this.run(action, true, more)
  }

  snapshot(reason: string) {
    if (!this.scratch) void copyBefore(reason, this.state, this.mark).catch(() => {})
  }

  start() {
    this.tick()
    setInterval(() => {
      if (document.visibilityState === 'visible') this.tick()
    }, 1000)
    setInterval(() => this.replan(), 60_000)
    this.replan()
    const front = (on: boolean) => {
      if (on) this.tick()
      else this.saveNow()
      this.onForeground?.(on)
    }
    void CapApp.addListener('appStateChange', ({ isActive }) => front(isActive)).catch(() => {})
    document.addEventListener('visibilitychange', () => front(document.visibilityState === 'visible'))
  }

  /** Write the state now: going to the background, where the app may be ended without notice. */
  saveNow() {
    // What went wrong is written down and tried again (`missed`).
    void this.keep().catch(() => {})
  }

  /** The last write of this run: another tab goes on with the save (web.ts). */
  async stop(): Promise<void> {
    await this.keep().catch(() => {})
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
  }
  private stopped = false

  /** The state on the phone's disk, and after it the sync's mark, which may not get ahead of the save it speaks of. */
  keep(mark?: unknown): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    if (this.scratch || this.stopped) return Promise.resolve()
    // One after another: each goes by way of the same temporary file.
    return (this.writing = this.writing.catch(() => {}).then(async () => {
      try {
        await writeJson(STATE, this.state)
      } catch (err) {
        this.missed(err)
        throw err
      }
      this.made()
      if (mark !== undefined) {
        await writeJson(MARK, mark)
        this.mark = mark
      }
      await this.daily(this.state)
    }))
  }

  private tick() {
    this.dispatch({ type: 'desk/tick' })
  }

  private run(asked: Action, person = false, more = false) {
    const ctx = { now: Date.now(), newId: () => crypto.randomUUID(), random: Math.random, device: this.deviceId }
    const before = this.state
    const action = this.meant(before, asked, ctx.now)
    const events: HudEvent[] = []
    const take = (r: { state: MayorlyState; events: HudEvent[] }) => {
      this.state = r.state
      events.push(...r.events)
    }
    take(person ? actOnPhone(this.state, action, deviceName, ctx) : reduce(this.state, action, ctx))
    // A tick that moves the desk onto another entry (a superset's next slot, a rest's end) plans
    // again too, so the calendar shows the entry the desk went on to from that moment.
    const moves = action.type !== 'schedule/replan' && (REPLANS.test(action.type) || (action.type === 'desk/tick' && deskEntry(this.state) !== deskEntry(before)))
    // What the person changed is planned in the same step, so the calendar never draws the old plan
    // beside the new one (a pin beside the session it takes the place of) while a replan waits. A
    // sync or the clerk can bring many changes at once, so theirs still wait a moment.
    const now = moves && person && !more && !!this.state.settings.calendar.tz
    if (now) take(reduce(this.state, replanAction(this.state, ctx.now), ctx))
    if (this.state !== before) {
      this.saveSoon()
      for (const fn of this.listeners) fn(this.state)
    }
    if (events.length) for (const fn of this.eventListeners) fn(events)
    if (moves && !now) this.replanSoon()
  }

  private saveSoon() {
    if (this.scratch || this.saveTimer) return
    this.saveTimer = setTimeout(() => this.saveNow(), SAVE_DEBOUNCE_MS)
  }

  private replanSoon() {
    if (this.replanTimer) clearTimeout(this.replanTimer)
    this.replanTimer = setTimeout(() => this.replan(), 250)
  }

  /** The planner, as the desktop's replanner runs it: once a minute and after anything that moves it. */
  private replan() {
    this.replanTimer = null
    const cal = this.state.settings.calendar
    if (!cal.tz) {
      this.dispatch({ type: 'settings/update', patch: { calendar: { ...cal, tz: machineZone() } } })
      return
    }
    const now = Date.now()
    this.dispatch(replanAction(this.state, now))
  }
}
