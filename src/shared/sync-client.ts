import { migrate, planContent, syncContent, type Action, type MayorlyState } from '@core/index'
import type { SyncStatus } from './bridge'

// Keeps the account's document on mayorly-api and this device's state equal without losing
// work on either side. The server holds the latest copy and a revision; a push carries the
// revision it was based on, and a 409 means another device wrote first. What happens then
// depends on whether this device changed anything since it last matched the server, which a
// hash of the state as last pushed or taken says (kept in a small mark beside the save): nothing
// changed, the server's copy is taken; something changed, the reducer merges the two and the
// merge is pushed. A document this build cannot read blocks syncing until the app is updated,
// instead of being overwritten. A failed push is retried with a growing wait, and the session
// is renewed before it runs out. A push only goes when this device has something the server
// does not (syncContent): a replan, or a desk another device owns, is no reason to write.
//
// One loop for every platform: the desktop's main process and the phone each give it their
// engine and the few things that differ (a hash, where the mark lives, a name for the device).

/** Wait this long after a change before pushing, so a burst of edits is one push. */
const PUSH_DEBOUNCE_MS = 2_500
/** Never push more often than this; the heartbeat changes state while a block runs. */
const PUSH_MIN_MS = 20_000
const POLL_MS = 60_000
/** The plan moves as the clock does. It has to reach the calendar feed, which is read this often anyway. */
const PLAN_PUSH_MS = 15 * 60_000
const RETRY_MS = [30_000, 60_000, 120_000, 300_000]
/** The server issues 30-day sessions; renew when less than this is left. */
const REFRESH_WITHIN_MS = 10 * 24 * 3_600_000

type Timer = ReturnType<typeof setTimeout>

export interface SyncMark {
  revision: number
  /** When this device last matched the server. */
  syncedAt: number | null
  /** What the state had to say then (syncContent), hashed. */
  hash: string | null
  /** A name for this device on the server: platform and a random tag, never the hostname. */
  device: string
}

/** What the loop needs from the engine that owns the state. */
export interface SyncEngine {
  readonly state: MayorlyState
  readonly deviceId: string
  dispatch(action: Action): void
  /** A backup of the state as it is, before a sync replaces it. */
  snapshot(reason: string): void
  on(fn: (state: MayorlyState) => void): () => void
}

/** What differs by platform. */
export interface SyncPlatform {
  /** Any stable hash of a string; only ever compared on this device. */
  hash(text: string): string
  /** The saved mark, as it was written, or null. */
  loadMark(): unknown
  saveMark(mark: SyncMark): void
  /** A fresh server-side name for this device, such as `ios-1a2b3c4d`. */
  newDevice(): string
}

/** The seconds-since-epoch expiry inside a JWT, or null. */
export function expiryOf(token: string): number | null {
  try {
    const part = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4))) as { exp?: number }
    return typeof payload.exp === 'number' ? payload.exp : null
  } catch {
    return null
  }
}

export class SyncClient {
  private token: string | null = null
  private mark: SyncMark
  private syncedState: MayorlyState | null = null
  private pushTimer: Timer | null = null
  private pollTimer: Timer | null = null
  private retryTimer: Timer | null = null
  private planTimer: Timer | null = null
  private planSent: string | null = null
  private planPushedAt = 0
  private retries = 0
  private busy = false
  private pushAgain = false
  private blocked = false
  private status: SyncStatus = { phase: 'off', at: null, revision: 0 }
  /** Set by the shell: the saved session is no longer valid. */
  onExpired: (() => void) | null = null
  /** Set by the shell: the session was renewed; save this token. */
  onRefreshed: ((token: string) => void) | null = null

  constructor(
    private readonly engine: SyncEngine,
    private readonly apiUrl: string,
    private readonly platform: SyncPlatform,
    private readonly onStatus: (s: SyncStatus) => void,
  ) {
    this.mark = this.loadMark()
    engine.on((state) => this.changed(state))
  }

  current(): SyncStatus {
    return this.status
  }

  /** A sign-in or sign-out. */
  setSession(token: string | null) {
    this.token = token
    this.syncedState = null
    this.blocked = false
    this.clearTimers()
    if (!token) {
      // The next sign-in may be another account: nothing of this one's mark carries over.
      this.mark = { ...this.mark, revision: 0, syncedAt: null, hash: null }
      this.saveMark()
      this.set({ phase: 'off', at: null, revision: 0 })
      return
    }
    this.set({ phase: 'syncing', at: null, revision: this.mark.revision })
    void this.refreshIfNeeded().then(() => this.pull())
    this.pollTimer = setInterval(() => {
      void this.refreshIfNeeded()
      void this.pull()
    }, POLL_MS)
  }

  /** Ask the server now, as when the app comes back to the front. */
  poke() {
    if (!this.token) return
    void this.pull().then(() => this.push(false))
  }

  /** Push whatever is pending now, within a bound; for quitting or going to the background. */
  async flush(timeoutMs = 3_000) {
    if (!this.token || this.blocked) return
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushTimer = null
    const until = Date.now() + timeoutMs
    while (this.busy && Date.now() < until) await new Promise((r) => setTimeout(r, 50))
    await Promise.race([this.push(false), new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())))])
  }

  private set(s: SyncStatus) {
    this.status = s
    this.onStatus(s)
  }

  private changed(state: MayorlyState) {
    if (!this.token || this.blocked || state === this.syncedState || this.pushTimer) return
    const wait = Math.max(PUSH_DEBOUNCE_MS, this.status.at ? this.status.at + PUSH_MIN_MS - Date.now() : 0)
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      void this.push(false)
    }, wait)
  }

  private hashOf(state: MayorlyState) {
    return this.platform.hash(syncContent(state, this.engine.deviceId))
  }

  /** Nothing the server lacks. The plan alone goes from the active device, and not often. */
  private nothingToSend(state: MayorlyState): boolean {
    if (this.hashOf(state) !== this.mark.hash) return false
    if (planContent(state) === this.planSent) return true
    if (state.desk.device && state.desk.device.id !== this.engine.deviceId) return true
    const wait = this.planPushedAt + PLAN_PUSH_MS - Date.now()
    if (wait <= 0) return false
    if (!this.planTimer) {
      this.planTimer = setTimeout(() => {
        this.planTimer = null
        void this.push(false)
      }, wait)
    }
    return true
  }

  private headers() {
    return { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }
  }

  private async pull() {
    if (!this.token || this.busy || this.blocked) return
    this.busy = true
    try {
      const res = await fetch(`${this.apiUrl}/sync/state?have=${this.mark.revision}`, { headers: this.headers() })
      if (res.status === 401) return this.signedOut()
      if (!res.ok) throw new Error(`pull ${res.status}`)
      const data = (await res.json()) as { revision: number; state: unknown; unchanged?: boolean }
      if (data.unchanged) return this.ok()
      if (data.state === null) {
        // A fresh account: this device's copy becomes the document.
        this.mark.revision = 0
        this.pushAgain = true
        return this.ok()
      }
      if (data.revision > this.mark.revision && this.adopt(data.revision, data.state) === 'merged') this.pushAgain = true
      if (!this.blocked) this.ok()
    } catch (err) {
      this.fail(err)
    } finally {
      this.busy = false
      this.after()
    }
  }

  private async push(force: boolean) {
    if (!this.token || this.blocked) return
    if (this.busy) {
      this.pushAgain = this.pushAgain || force
      if (!force) this.changed(this.engine.state)
      return
    }
    const state = this.engine.state
    if (!force && (state === this.syncedState || this.nothingToSend(state))) return
    this.busy = true
    this.set({ ...this.status, phase: 'syncing' })
    try {
      const res = await fetch(`${this.apiUrl}/sync/state`, {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify({ baseRevision: this.mark.revision, state, device: this.mark.device, schema: state.schema }),
      })
      if (res.status === 401) return this.signedOut()
      if (res.status === 409) {
        // Another device wrote first. Its document and this one's work become one, and that is pushed.
        const data = (await res.json()) as { revision: number; state: unknown }
        if (data.state) {
          if (this.adopt(data.revision, data.state) === 'merged') this.pushAgain = true
        } else this.mark.revision = data.revision
        if (!this.blocked) this.ok()
        return
      }
      if (!res.ok) throw new Error(`push ${res.status}`)
      const data = (await res.json()) as { revision: number }
      this.mark.revision = data.revision
      this.remember(state)
      this.planPushedAt = Date.now()
      this.ok()
    } catch (err) {
      this.fail(err)
    } finally {
      this.busy = false
      this.after()
    }
  }

  /** Once a pull or push is done: the push it asked for. */
  private after() {
    if (!this.pushAgain || this.busy || this.blocked) return
    this.pushAgain = false
    setTimeout(() => void this.push(true), 0)
  }

  /**
   * The server's document arrives. Taken whole when this device changed nothing since it last
   * matched the server; merged with this device's work otherwise. Either way a copy of what
   * was here goes to backups first. A merge is only pushed back if it says more than the server did.
   */
  private adopt(revision: number, doc: unknown): 'taken' | 'merged' | 'blocked' {
    const local = this.engine.state
    // Never synced: work of its own, or birthdays it read from Contacts (a first reading made before sign-in), is merged, not overwritten.
    const changedHere = this.mark.hash !== null
      ? this.hashOf(local) !== this.mark.hash
      : local.entries.length > 0 || local.sittings.length > 0 || local.ledgers.length > 0 || (local.birthdays?.[this.engine.deviceId]?.people.length ?? 0) > 0
    this.engine.snapshot('before-sync')
    this.engine.dispatch(changedHere ? { type: 'sync/merge', state: doc, syncedAt: this.mark.syncedAt } : { type: 'sync/replace', state: doc })
    if (this.engine.state === local) {
      // The reducer refused it: a document from a newer Mayorly. Nothing here may overwrite it.
      this.blocked = true
      this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message: "This account's data comes from a newer Mayorly. Update to keep syncing." })
      return 'blocked'
    }
    this.mark.revision = revision
    const theirs = migrate(doc)
    if (changedHere && (!theirs || this.hashOf(this.engine.state) !== this.hashOf(theirs))) {
      this.saveMark()
      return 'merged'
    }
    this.remember(this.engine.state)
    return 'taken'
  }

  /** This device matches the server as of now. */
  private remember(state: MayorlyState) {
    this.syncedState = state
    this.planSent = planContent(state)
    this.mark.hash = this.hashOf(state)
    this.mark.syncedAt = Date.now()
    this.saveMark()
  }

  /** Renew the session before it runs out, so a month of use never ends in a silent sign-out. */
  private async refreshIfNeeded() {
    if (!this.token) return
    const exp = expiryOf(this.token)
    if (exp === null || exp * 1000 - Date.now() > REFRESH_WITHIN_MS) return
    try {
      const res = await fetch(`${this.apiUrl}/auth/refresh`, { method: 'POST', headers: this.headers() })
      if (res.status === 401) return this.signedOut()
      if (!res.ok) return
      const data = (await res.json()) as { token?: string }
      if (typeof data.token === 'string') {
        this.token = data.token
        this.onRefreshed?.(data.token)
      }
    } catch (err) {
      console.warn('[sync] could not renew the session:', err instanceof Error ? err.message : String(err))
    }
  }

  private ok() {
    this.retries = 0
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.set({ phase: 'idle', at: Date.now(), revision: this.mark.revision })
  }

  private fail(err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[sync]', message)
    this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message })
    if (this.retryTimer) return
    const wait = RETRY_MS[Math.min(this.retries++, RETRY_MS.length - 1)]
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.pull().then(() => this.push(false))
    }, wait)
  }

  private signedOut() {
    this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message: 'Signed out by the server. Sign in again.' })
    this.onExpired?.()
  }

  private clearTimers() {
    for (const t of [this.pushTimer, this.pollTimer, this.retryTimer, this.planTimer]) if (t) clearTimeout(t)
    this.pushTimer = this.pollTimer = this.retryTimer = this.planTimer = null
    this.retries = 0
    this.pushAgain = false
  }

  private loadMark(): SyncMark {
    const fresh: SyncMark = { revision: 0, syncedAt: null, hash: null, device: this.platform.newDevice() }
    try {
      const raw = this.platform.loadMark() as Partial<SyncMark> | null
      if (!raw || typeof raw !== 'object') return fresh
      return {
        revision: typeof raw.revision === 'number' ? raw.revision : 0,
        syncedAt: typeof raw.syncedAt === 'number' ? raw.syncedAt : null,
        hash: typeof raw.hash === 'string' ? raw.hash : null,
        device: typeof raw.device === 'string' ? raw.device : fresh.device,
      }
    } catch {
      return fresh
    }
  }

  private saveMark() {
    try {
      this.platform.saveMark(this.mark)
    } catch (err) {
      console.error('[sync] could not save the sync mark:', err)
    }
  }
}
