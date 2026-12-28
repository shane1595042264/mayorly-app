import { accountCopy, baseOf, heldRun, migrate, onDeskId, planContent, syncContent, unheld, type Action, type MayorlyState, type SyncBase } from '../core/index'
import { agentWriter } from './sync-writer'

// Keeps the account's document on mayorly-api and this device's state equal without losing
// work on either side. The server holds the latest copy and a revision; a push carries the
// revision it was based on, and a 409 means another device wrote first. What happens then
// depends on whether this device changed anything since it last matched the server, which a
// hash of the state as last pushed or taken says (kept in a small mark beside the save): nothing
// changed, the server's copy is taken; something changed, the reducer merges the two, against what
// they last had in common (`base`, kept in the mark), and the merge is pushed.
// A document this build cannot read blocks syncing until the app is updated,
// instead of being overwritten. A failed push is retried with a growing wait, and the session
// is renewed before it runs out. A push only goes when this device has something the server
// does not (syncContent): a replan, or a desk another device owns, is no reason to write.
//
// Each push signs the document with an id of its own (`pushes`, by device), which every later writer
// carries along. So a push whose answer was lost, a network gone at the wrong moment or a lid closed, is
// known for what it is whenever the document is next seen: this device's own work, to merge against, and
// not another's, newer than what was typed here since.
//
// A computer also keeps one request open at the server (`live`, GET /sync/wait), answered the moment
// another device or an AI agent writes, so "switch to X" said to Claude is on the desk in about a second.
// The poll goes on beside it and finds whatever that missed.
//
// The server says in its answers what it takes (`takes`): how large a document may be, and whether it may come
// packed. A long one goes packed to a server that said so, and as it is to any other. One past the limit is not sent
// at all: this device says how large the account is and what to do, and measures it again every few minutes.
//
// One loop for every platform: the desktop's main process and the phone each give it their
// engine and the few things that differ (a hash, where the mark lives, a name for the device).

/** Wait this long after a change before pushing, so a burst of edits is one push. */
const PUSH_DEBOUNCE_MS = 2_500
/** Never push more often than this; the heartbeat changes state while a block runs. */
const PUSH_MIN_MS = 20_000
/** But a desk moved here (a switch, a pause) goes almost at once: an agent asked something next acts on what the server has. */
const DESK_PUSH_MS = 1_000
const POLL_MS = 60_000
/** The plan moves as the clock does. It has to reach the calendar feed, which is read this often anyway. */
const PLAN_PUSH_MS = 15 * 60_000
const RETRY_MS = [30_000, 60_000, 120_000, 300_000]
/** A push the server would not take (it can read but not write, or the document is past its limit) sends it all again: further apart each time, whatever the pulls between them say. */
const REFUSED_MS = [30_000, 120_000, 600_000]
const TOO_BIG_MS = 3_600_000
/** Told to wait (429 with Retry-After), it waits as long as that, within these. */
const ASKED_MS = [1_000, 15 * 60_000] as const
/** One this device can measure itself, the server having said its limit, costs nobody anything: the trash may be empty by now. */
const MEASURE_MS = 5 * 60_000
/** A push longer than this goes packed. */
const PACK_OVER = 64 * 1024
/** A desk of this device's that the server has otherwise is sent back this often for one claim. Past it somebody else is just as sure (two computers with one id), and it would never end. */
const SEND_BACK = 3
/** A pull or a push with no answer by now has lost it. The document is about a megabyte, and a slow line sends more slowly than it reads. */
const PULL_MS = 60_000
const PUT_MS = 180_000
/** One already on the wire this long when the app comes back was there when the computer went to sleep. */
const STALE_MS = 10_000
/** A copy of what was here goes to backups before a document is taken whole, this far apart at least: an agent filing ten things leaves one from before them, not ten. */
const SNAPSHOT_MS = 5 * 60_000
/** The server answers a held request within 45 seconds; past this its connection died (a sleep, another network). */
const LIVE_GIVE_UP_MS = 60_000
/** A server without the route is an older one, and gets it with its next deploy. */
const LIVE_MISSING_MS = 10 * 60_000
/** After a held request that failed, or news that could not be pulled: ask again this much later. */
const LIVE_RETRY_MS = [2_000, 10_000, 30_000, 60_000]
/** An answer that brings nothing past what was asked, sooner than this, is no wait: ask again only after it. */
const LIVE_LEAST_MS = 1_000
/** News this many times within a minute is pulled as it comes, then every LIVE_SLOW_MS: two devices that kept answering each other would never rest. */
const LIVE_BURST = 10
const LIVE_SLOW_MS = 15_000
/** The server issues 30-day sessions; renew when less than this is left. */
const REFRESH_WITHIN_MS = 10 * 24 * 3_600_000
/** Nothing got through for so long of trying: from then on it is said (SyncStatus.failingSince). */
export const FAILING_MS = 3_600_000
/** Between two tries that failed so much counts at most: a night with the lid closed is one failure and no nine hours of them. */
const FAILING_GAP_MS = 10 * 60_000

type Timer = ReturnType<typeof setTimeout>

export interface SyncStatus {
  /** off: not signed in. idle: in step as of `at`. */
  phase: 'off' | 'idle' | 'syncing' | 'error'
  at: number | null
  revision: number
  message?: string
  /** How large the account's document is as it is sent, and the most the server takes, in bytes. Neither is there until it is known; an older server says no limit. */
  bytes?: number
  limit?: number
  /** Since when the server has not taken what is here (`message` says why), across restarts. There only while it does not: what changes here meanwhile reaches no other device. */
  refusedSince?: number
  /** Since when nothing has got through, either way. There once that has been an hour with this device online and trying, across restarts. */
  failingSince?: number
  /** What the account has comes from a newer Mayorly than this one: nothing more is taken or sent until this is updated. */
  newer?: true
  /** When the server ended this device's session. There, with `message`, from then until somebody signs in again; never after a sign-out of one's own. */
  endedAt?: number
}

/** What a server says it understands, in every answer about the document. */
export interface Takes { gzip?: boolean; bytes?: number }

export interface SyncMark {
  revision: number
  /** When this device last matched the server. */
  syncedAt: number | null
  /** What the state had to say then (syncContent), hashed. */
  hash: string | null
  /** A name for this device on the server: platform and a random tag, never the hostname. */
  device: string
  /** What of the last document that is all in here can be edited and deleted: what is different here was done here. Null when there is none to go by. */
  base: SyncBase | null
  /** SyncStatus.refusedSince, failingSince and endedAt, kept for the next launch. */
  refusedSince?: number | null
  failingSince?: number | null
  endedAt?: number | null
}

/** Said until somebody signs in again. */
export const SIGNED_OUT = 'Signed out. Sign in again to keep your devices in step.'

/** How long a server that has too much to do asks for, in seconds or as the time it means. Null when it does not say. */
function askedFor(res: Response): number | null {
  const said = res.status === 429 ? res.headers.get('Retry-After') : null
  if (!said) return null
  const ms = /^\d+$/.test(said) ? Number(said) * 1000 : Date.parse(said) - Date.now()
  return Number.isFinite(ms) ? Math.min(Math.max(ms, ASKED_MS[0]), ASKED_MS[1]) : null
}

const MB = 1024 * 1024
/** 33.1 for a size, 32 for a limit: a whole number needs no point. */
const megabytes = (bytes: number) => `${Number((bytes / MB).toFixed(1))} MB`

/**
 * Text as a gzip file, or null where this device cannot make one (an iPhone before iOS 16.4). A File and not its
 * bytes: on the iPhone a request goes by way of iOS (CapacitorHttp), which takes a File's bytes as they are, and reads
 * any other kind of bytes as text, which they are not.
 */
async function packed(text: string): Promise<File | null> {
  if (typeof CompressionStream === 'undefined' || typeof File === 'undefined') return null
  try {
    const bytes = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
    return new File([new Uint8Array(bytes)], 'state.json.gz', { type: 'application/gzip' })
  } catch {
    return null
  }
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
  /** The mark of the save this run started from, or null. A save that could not be read, or a backup in its place, does not have the last one's. */
  loadMark(): unknown
  /** The save this run started from, as it was written and as it was read, before anything here was done to it. */
  loadSave?(): { raw: unknown; state: MayorlyState } | null
  /**
   * Writes the mark down with the state, or after it, and throws or rejects when it could not. A mark ahead of its
   * save would have the next launch take whatever that older copy lacks for deleted here, and take it off every device.
   */
  saveMark(mark: SyncMark): void | Promise<void>
  /** A fresh server-side name for this device, such as `ios-1a2b3c4d`. */
  newDevice(): string
  /** What the person calls this device, for the list of who is signed in. Without it the list has only its system. */
  name?: string
  /** What else a push is signed with, beside its own id: a command of Siri's done on this phone (src/phone/siri.ts). */
  signs?(): Record<string, string>
  /**
   * Hear of other devices' writes as they happen, over a request held open. For a computer: a phone is put to sleep with
   * its connections. `page`: a browser's, which hears them too and is otherwise a phone, whose blocks run on without it.
   */
  live?: boolean | 'page'
  /** Whether this device has a network at all, where it can tell: without one nobody needs to be told that nothing gets through. */
  online?(): boolean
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
  /** This device's state as it last matched the server. */
  private syncedState: MayorlyState | null = null
  /** The mark on disk is an older app's, or was made out again as the save was read: what it says now is still to be written down. */
  private markMade = false
  /** Counts sign-ins and sign-outs: an answer to a request of the last one is nothing to this one. */
  private session = 0
  /** The pull or push on the wire. */
  private request: { stop: AbortController; at: number } | null = null
  /** The pushes sent since the last match, by the id each signed the document with: the server may have taken one whose answer never came. */
  private sent: { id: string; state: MayorlyState; at: number }[] = []
  /** The last push has no answer: what became of it is asked before anything more is sent. `force`: it had to go. */
  private lost: { force: boolean } | null = null
  /** Pushes the server refused in a row, what it said, and when the next may go. */
  private refused = { times: 0, status: 0, until: 0 }
  /** Tries that came to nothing since the last answer: when the first was, how long of it was tried online, and when the last was. */
  private failing: { since: number; tried: number; last: number } | null = null
  /** What the server said it takes, in its last answer: null of an older one, or before any. */
  private takes: Takes | null = null
  /** The document's size as last pushed from here, or as the server has it. */
  private bytes: number | undefined
  /** The server has ended the session that is still set. */
  private over = false
  /** A packed push did not arrive as it was sent: this session goes on without. */
  private plain = false
  /** What this device says it is, with each request. */
  private readonly called: string
  /** How often this claim's desk was sent back. */
  private sentBack = { claim: '', times: 0 }
  private snapshotAt = 0
  private pushTimer: Timer | null = null
  /** When that push goes, and whether it goes with nothing new to say. */
  private pushAt = 0
  private pushForced = false
  private pollTimer: Timer | null = null
  private retryTimer: Timer | null = null
  private planTimer: Timer | null = null
  private planSent: string | null = null
  private planPushedAt = 0
  private retries = 0
  private busy = false
  private pushAgain = false
  /** Look whether there is something to push once the pull is done. */
  private look = false
  private blocked = false
  /** The held request's loop; aborted by the next one, or by signing out. */
  private listening: AbortController | null = null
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
    this.status = this.whole(this.status)
    // `darwin;Kitchen%20Mac`: a header holds no other letters. Half an emoji cannot be written so.
    const name = [...(platform.name ?? '')].slice(0, 80).filter((x) => !/^[\ud800-\udfff]$/.test(x)).join('')
    this.called = `${this.mark.device.split('-')[0].replace(/\W/g, '')}${name ? `;${encodeURIComponent(name)}` : ''}`
    engine.on((state) => this.changed(state))
  }

  current(): SyncStatus {
    return this.status
  }

  /** A sign-in or sign-out. Why a session ended is still said after the shell has let go of it (`expired`). */
  setSession(token: string | null) {
    // Somebody signed out here: the session ends on the server too, so a copy of its token is worth nothing. Nobody
    // waits for it, and with no network it runs out by itself.
    if (!token && this.token && !this.over) void fetch(`${this.apiUrl}/auth/signout`, { method: 'POST', headers: this.headers() }).catch(() => {})
    this.over = false
    this.token = token
    this.takes = null
    this.bytes = undefined
    this.plain = false
    this.session++
    this.request?.stop.abort()
    // The mark tells what the two had in common; that this run's state is the server's, only an answer does.
    this.syncedState = null
    this.sent = []
    this.lost = null
    this.refused = { times: 0, status: 0, until: 0 }
    this.failing = null
    this.blocked = false
    this.clearTimers()
    if (!token) {
      // The next sign-in may be another account: nothing of this one's mark carries over.
      this.mark = { ...this.mark, revision: 0, syncedAt: null, hash: null, base: null, refusedSince: null, failingSince: null }
      this.saveMark()
      this.set({ phase: 'off', at: null, revision: 0 })
      return
    }
    if (this.mark.endedAt) {
      this.mark = { ...this.mark, endedAt: null }
      this.saveMark()
    }
    this.set({ phase: 'syncing', at: null, revision: this.mark.revision })
    void this.refreshIfNeeded().then(() => this.settled()).then(() => this.pull())
    this.pollTimer = setInterval(() => {
      void this.refreshIfNeeded()
      void this.pull()
    }, POLL_MS)
    void this.listen()
  }

  /** Ask the server now, as when the app comes back to the front or the computer wakes: the request held open may have died meanwhile. */
  poke() {
    if (!this.token) return
    if (this.request && Date.now() - this.request.at > STALE_MS) this.request.stop.abort()
    void this.settled().then(() => this.pull()).then(() => this.push(false))
    void this.listen()
  }

  /** What the server has by now, waited for this long at most: before an act asked from outside, about a desk that may have moved since the last poll. */
  async fresh(ms: number): Promise<void> {
    if (!this.token) return
    await Promise.race([this.settled().then(() => this.pull()), new Promise<void>((r) => setTimeout(r, ms))])
  }

  /** Once nothing is on the wire. */
  private async settled() {
    while (this.busy) await new Promise((r) => setTimeout(r, 50))
  }

  /**
   * One request held open at the server at a time, answered when another device writes; then a pull. It
   * never holds up a pull or a push of its own, and gives way to the poll while the server has no such
   * route, or once it no longer takes the session (the poll says so) or holds a document this build cannot read.
   */
  private async listen() {
    this.listening?.abort()
    if (!this.platform.live || !this.token) return
    const mine = (this.listening = new AbortController())
    const over = () => mine.signal.aborted || !this.token || this.blocked
    const pause = (ms: number) => new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer)
        mine.signal.removeEventListener('abort', end)
        done()
      }
      const timer = setTimeout(end, ms)
      mine.signal.addEventListener('abort', end)
    })
    let failed = 0
    const again = () => pause(LIVE_RETRY_MS[Math.min(failed++, LIVE_RETRY_MS.length - 1)])
    let news: number[] = []
    while (!over()) {
      const asked = Date.now()
      const have = this.mark.revision
      let revision: number
      try {
        const answer = await this.wait(have, mine.signal)
        if (answer === 'signed-out') return
        if (answer === 'missing') {
          await pause(LIVE_MISSING_MS)
          continue
        }
        revision = answer
      } catch {
        // No network, a server going down for a deploy, or a connection that died: the poll goes on.
        await again()
        continue
      }
      // A pull or a push under way may bring this very revision, or carry this device's own.
      while (this.busy && !over()) await pause(50)
      if (over()) return
      if (!(revision > this.mark.revision)) {
        failed = 0
        if (revision <= have && Date.now() - asked < LIVE_LEAST_MS) await pause(LIVE_LEAST_MS)
        continue
      }
      await this.pull()
      if (revision > this.mark.revision) {
        await again()
        continue
      }
      failed = 0
      news = [...news.filter((t) => asked - t < 60_000), Date.now()]
      if (news.length > LIVE_BURST) await pause(LIVE_SLOW_MS)
    }
  }

  /** One held request: the revision it is answered with, or that the server has no such route or takes the session no longer. */
  private async wait(have: number, stop: AbortSignal): Promise<number | 'missing' | 'signed-out'> {
    const request = new AbortController()
    const end = () => request.abort()
    const timer = setTimeout(end, LIVE_GIVE_UP_MS)
    stop.addEventListener('abort', end)
    try {
      // `desk`: the id this computer's desk is claimed with. The server knows it is up while it asks, and a
      // desk an agent finds running on a computer that is not has stopped (leftAt). `now`: the clock that desk runs by.
      const query = `have=${have}&device=${encodeURIComponent(this.mark.device)}&desk=${encodeURIComponent(this.engine.deviceId)}&now=${Date.now()}`
      const res = await fetch(`${this.apiUrl}/sync/wait?${query}`, { headers: this.headers(), signal: request.signal })
      if (res.status === 404) return 'missing'
      if (res.status === 401) return 'signed-out'
      if (!res.ok) throw new Error(`wait ${res.status}`)
      return ((await res.json()) as { revision: number }).revision
    } finally {
      clearTimeout(timer)
      stop.removeEventListener('abort', end)
    }
  }

  /** Push whatever is pending now, within a bound; for quitting or going to the background. */
  async flush(timeoutMs = 3_000) {
    if (!this.token || this.blocked) return
    this.unwait()
    const until = Date.now() + timeoutMs
    while (this.busy && Date.now() < until) await new Promise((r) => setTimeout(r, 50))
    await Promise.race([this.push(false), new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())))])
  }

  private set(s: SyncStatus) {
    this.status = this.whole(s)
    this.onStatus(this.status)
  }

  /** A status with what stands whatever the loop is at: how large the account is, and what somebody has to do something about. */
  private whole({ phase, at, revision, message }: SyncStatus): SyncStatus {
    const { refusedSince, failingSince, endedAt } = this.mark
    const ended = !this.token && endedAt ? { message: SIGNED_OUT, endedAt } : null
    return {
      phase, at, revision,
      ...(message !== undefined ? { message } : {}),
      ...(this.token && this.bytes !== undefined ? { bytes: this.bytes } : {}),
      ...(this.token && this.takes?.bytes ? { limit: this.takes.bytes } : {}),
      ...(this.token && refusedSince ? { refusedSince } : {}),
      // One kept from before this start counts from the first try that fails again.
      ...(this.token && failingSince && this.failing && this.failing.tried >= FAILING_MS ? { failingSince } : {}),
      ...(this.token && this.blocked ? { newer: true as const } : {}),
      ...ended,
    }
  }

  /** What an answer says of the server and of the document it has. */
  private heard(data: { takes?: Takes | null; bytes?: number } | undefined) {
    if (!data) return
    const room = this.takes?.bytes
    this.takes = data.takes ?? null
    // While it will not take what is here, what is here is the size that matters.
    if (typeof data.bytes === 'number' && this.refused.status !== 413) this.bytes = data.bytes
    // It takes more than it did, or says for the first time how much: what was too large may not be any more.
    if (this.refused.status === 413 && this.takes?.bytes !== room) {
      this.refused = { ...this.refused, until: 0 }
      this.look = true
    }
  }

  /** The server has what is here: whatever it would not take once is over. */
  private inStep() {
    this.refused = { times: 0, status: 0, until: 0 }
    this.mark.refusedSince = null
  }

  private changed(state: MayorlyState) {
    if (!this.token || this.blocked || state === this.syncedState) return
    const now = Date.now()
    const soon = this.deskMoved(state)
    if (this.pushTimer && !(soon && this.pushAt > now + DESK_PUSH_MS)) return
    this.pushIn(soon ? DESK_PUSH_MS : Math.max(PUSH_DEBOUNCE_MS, this.status.at ? this.status.at + PUSH_MIN_MS - now : 0))
  }

  /** One push waits at a time. */
  private pushIn(wait: number, force = false) {
    const ms = Math.max(wait, this.refused.until - Date.now())
    this.pushForced = this.pushForced || force
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushAt = Date.now() + ms
    this.pushTimer = setTimeout(() => void this.push(this.unwait()), ms)
  }

  /** The waiting push goes now, or never: whether it was one that had to. */
  private unwait(): boolean {
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushTimer = null
    const force = this.pushForced
    this.pushForced = false
    return force
  }

  /** This device's own desk is on something else than in that copy (the task a rest leads back to counts), or stopped or started, or was another's there. */
  private deskMoved(state: MayorlyState, since: MayorlyState | null = this.syncedState): boolean {
    const was = since?.desk
    const is = state.desk
    if (!since || !was || is.device?.id !== this.engine.deviceId) return false
    return was.device?.id !== is.device?.id || was.status !== is.status || was.away !== is.away || was.block?.kind !== is.block?.kind || was.block?.ledgerId !== is.block?.ledgerId || onDeskId(since) !== onDeskId(state)
  }

  /**
   * Time on the desk here that copy lacks: a run it ended sooner, for want of word from this computer, or one it never
   * heard of. By when it began and not by its id: a copy from before ids went by the block may have it under another.
   */
  private moreTime(state: MayorlyState, there: MayorlyState): boolean {
    const until = new Map<number, number>()
    for (const x of there.segments) until.set(x.start, Math.max(until.get(x.start) ?? 0, x.end ?? Infinity))
    const held = heldRun(state)
    return state.segments.some((x) => x !== held && x.end !== null && x.end > x.start && (until.get(x.start) ?? 0) < x.end)
  }

  /** Coins here that copy lacks, or has for fewer tomatoes. */
  private moreCoins(state: MayorlyState, there: MayorlyState): boolean {
    const have = new Map(there.tokens.map((t) => [t.id, Math.abs(t.amount)]))
    return state.tokens.some((t) => t.amount !== 0 && (have.get(t.id) ?? 0) < Math.abs(t.amount))
  }

  private hashOf(state: MayorlyState, before = false) {
    return this.platform.hash(syncContent(state, this.engine.deviceId, before))
  }

  /** Nothing the server lacks. The plan alone goes from the active device, and not often. */
  private nothingToSend(state: MayorlyState): boolean {
    if (this.hashOf(state) !== this.mark.hash) return false
    // What it would not take is gone again from here as well.
    if (this.mark.refusedSince) {
      this.inStep()
      this.saveMark()
    }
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
    return { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json', 'X-Mayorly-Device': this.called }
  }

  /** A pull or a push: its status and answer, or null when the session it was for has ended. */
  private async ask<T extends { takes?: Takes | null; bytes?: number }>(url: string, init: RequestInit, within: number): Promise<{ status: number; data: T; wait: number | null } | null> {
    const session = this.session
    const request = (this.request = { stop: new AbortController(), at: Date.now() })
    const timer = setTimeout(() => request.stop.abort(), within)
    // On the iPhone a push is handed to iOS without the signal, and iOS waits ten minutes: given up on here all the same.
    const gaveUp = new Promise<never>((_, no) => request.stop.signal.addEventListener('abort', () => no(new Error('no answer'))))
    gaveUp.catch(() => {})
    try {
      const res = await Promise.race([fetch(url, { ...init, headers: { ...this.headers(), ...init.headers }, signal: request.stop.signal }), gaveUp])
      const data = res.ok || res.status === 409 ? ((await Promise.race([res.json(), gaveUp])) as T) : (undefined as unknown as T)
      if (session !== this.session) return null
      this.heard(data)
      return { status: res.status, data, wait: askedFor(res) }
    } catch (err) {
      if (session !== this.session) return null
      throw request.stop.signal.aborted ? new Error('no answer') : err
    } finally {
      clearTimeout(timer)
      if (this.request === request) this.request = null
    }
  }

  /** `ahead`: a push asked what became of the one before it, and goes on by itself. */
  private async pull(ahead = false) {
    if (!this.token || this.busy || this.blocked) return
    this.busy = true
    try {
      const res = await this.ask<{ revision: number; state: unknown; unchanged?: boolean; device?: string | null; takes?: Takes; bytes?: number }>(`${this.apiUrl}/sync/state?have=${this.mark.revision}`, {}, PULL_MS)
      if (!res) return
      if (res.status === 401) return this.expired()
      if (res.status !== 200) throw new Error(`pull ${res.status}`)
      const data = res.data
      // Whatever became of the push with no answer, this says: it is in the document, or it is still to send.
      if (this.lost) {
        this.look = true
        this.pushAgain = this.pushAgain || (this.lost.force && !this.landed(data.state))
        this.lost = null
      }
      if (data.unchanged) {
        // The first answer since the launch: either this is what the server has, or work here never reached it.
        // And a push that failed has its retry called off by this success (ok), so it goes now.
        if (!this.syncedState && this.hashOf(this.engine.state) === this.mark.hash) this.syncedState = this.mark.base = this.engine.state
        if (this.markMade) this.saveMark()
        this.look = this.look || !this.syncedState || !!this.retryTimer
        return this.ok()
      }
      if (data.state === null) {
        // A fresh account: this device's copy becomes the document.
        this.mark.revision = 0
        this.pushAgain = true
        return this.ok()
      }
      if (data.revision !== this.mark.revision && this.adopt(data.revision, data.state, data.device) === 'merged') this.pushAgain = true
      if (!this.blocked) this.ok()
    } catch (err) {
      this.fail(err)
    } finally {
      this.busy = false
      if (!ahead) this.after()
    }
  }

  private async push(force: boolean) {
    if (!this.token || this.blocked) return
    if (this.busy) {
      this.pushAgain = this.pushAgain || force
      if (!force) this.changed(this.engine.state)
      return
    }
    if (Date.now() < this.refused.until) return this.pushIn(0, force)
    if (this.lost) {
      await this.pull(true)
      if (this.lost || this.busy || this.blocked || !this.token) return
      force = force || this.pushAgain
      this.pushAgain = this.look = false
    }
    const state = this.engine.state
    const taken = Date.now()
    if (!force && (state === this.syncedState || this.nothingToSend(state))) return
    this.busy = true
    const id = `${taken}-${Math.floor(Math.random() * 1e9).toString(36)}`
    this.sent = [...this.sent.slice(-4), { id, state, at: taken }]
    this.set({ ...this.status, phase: 'syncing' })
    try {
      // A desk held here is running somewhere else, and goes out as it runs there.
      const res = await this.put(JSON.stringify({ baseRevision: this.mark.revision, state: { ...accountCopy(unheld(state)), pushes: { ...state.pushes, ...this.platform.signs?.(), [this.mark.device]: id } }, device: this.mark.device, schema: state.schema }))
      if (!res) return
      if (res.status === 401) return this.expired()
      if (res.status === 409) {
        // Another device wrote first. Its document and this one's work become one, and that is pushed.
        const data = res.data
        if (data.state) {
          if (this.adopt(data.revision, data.state, data.device) === 'merged') this.pushAgain = true
        } else this.mark.revision = data.revision
        if (!this.blocked) this.ok()
        return
      }
      if (res.status === 429 && res.wait !== null) {
        // More at once than the server takes of one account. Nothing is wrong with what is here: it goes when it said.
        this.refused = { ...this.refused, until: Date.now() + res.wait }
        return this.pushIn(0, force)
      }
      if (res.status !== 200) {
        const { times } = this.refused
        const wait = res.status !== 413 ? REFUSED_MS[Math.min(times, REFUSED_MS.length - 1)] : this.takes?.bytes ? MEASURE_MS : TOO_BIG_MS
        this.refused = { times: times + 1, status: res.status, until: Date.now() + wait }
        if (!this.mark.refusedSince) {
          this.mark.refusedSince = taken
          this.saveMark()
        }
        this.pushIn(0, force)
        throw new Error(this.refusal())
      }
      this.mark.revision = res.data.revision
      // As it was when it left: what was done here while it was on the wire is newer, and still to send.
      this.remember(state, taken)
      this.planPushedAt = Date.now()
      this.ok()
      this.changed(this.engine.state)
    } catch (err) {
      this.lost = { force }
      this.fail(err)
    } finally {
      this.busy = false
      this.after()
    }
  }

  /**
   * One push: packed when it is long and the server reads that, and not sent when it is longer than the server takes,
   * which is answered here as the server would.
   */
  private async put(body: string) {
    this.bytes = new Blob([body]).size
    if (this.takes?.bytes && this.bytes > this.takes.bytes) return { status: 413, data: undefined as never, wait: null }
    const send = (how: RequestInit) => this.ask<{ revision: number; state?: unknown; device?: string | null; takes?: Takes; bytes?: number }>(`${this.apiUrl}/sync/state`, { method: 'PUT', ...how }, PUT_MS)
    if (this.bytes <= PACK_OVER || !this.takes?.gzip || this.plain) return send({ body })
    const session = this.session
    const file = await packed(body)
    if (session !== this.session) return null
    if (!file) return send({ body })
    const res = await send({ body: file, headers: { 'Content-Encoding': 'gzip' } })
    // An older server is back since it said so, or something on the way did not leave the packing alone.
    if (res?.status !== 400 && res?.status !== 415) return res
    this.plain = true
    return send({ body })
  }

  /** The push of this device's that a document holds, of those with no answer: the server took it after all. */
  private landed(doc: unknown) {
    const id = (doc as { pushes?: Record<string, unknown> } | null | undefined)?.pushes?.[this.mark.device]
    return typeof id === 'string' ? this.sent.find((x) => x.id === id) : undefined
  }

  /** Once a pull or push is done: the push it asked for. */
  private after() {
    const [push, look] = [this.pushAgain, this.look]
    if (this.busy || this.blocked || !(push || look)) return
    this.pushAgain = this.look = false
    setTimeout(() => void this.push(push), 0)
  }

  /**
   * The server's document arrives. Taken whole when this device changed nothing since it last
   * matched the server; merged with this device's work otherwise. A copy of what was here goes to
   * backups first. A merge is only pushed back if it says more than the server did.
   * `writer`: who wrote it last, an AI agent by its name (sync-writer.ts), for the switch log.
   */
  private adopt(revision: number, doc: unknown, writer?: string | null): 'taken' | 'merged' | 'blocked' {
    const local = this.engine.state
    const landed = this.landed(doc)
    if (landed) {
      // Matched with that push after all. Merged as another's, it would win over what was done here after it.
      this.mark.revision = revision
      this.remember(landed.state, landed.at)
      if (writer === this.mark.device) {
        this.look = true
        return 'taken'
      }
    }
    // Older than what this device last had: the server was put back from a backup. What is missing there was
    // not deleted by anybody, so the two are merged as if they had never met.
    const wentBack = revision < this.mark.revision
    // Never synced: anything written here, or birthdays or calendars it read by itself (a first reading made before sign-in), is merged, not overwritten.
    const written = [local.entries, local.sittings, local.ledgers, local.leisure, local.market, local.chores, local.houseRules, local.recipes, local.supersets, local.calendar.events]
    const changedHere = wentBack || (this.mark.hash !== null
      ? this.hashOf(local) !== this.mark.hash
      : written.some((list) => list.length > 0) || (local.birthdays?.[this.engine.deviceId]?.people.length ?? 0) > 0 || local.calendar.feeds.some((f) => (f.by?.[this.engine.deviceId]?.cals.length ?? 0) > 0))
    if (changedHere || Math.abs(Date.now() - this.snapshotAt) > SNAPSHOT_MS) {
      this.snapshotAt = Date.now()
      this.engine.snapshot('before-sync')
    }
    const agent = agentWriter(writer) ?? undefined
    const computer = this.platform.live === true
    this.engine.dispatch(changedHere ? { type: 'sync/merge', state: doc, syncedAt: wentBack ? null : this.mark.syncedAt, base: wentBack ? null : this.mark.base, agent, computer } : { type: 'sync/replace', state: doc, agent, computer })
    if (this.engine.state === local) {
      // The reducer refused it: a document from a newer Mayorly. Nothing here may overwrite it.
      this.blocked = true
      this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message: "This account's data comes from a newer Mayorly. Update to keep syncing." })
      return 'blocked'
    }
    this.mark.revision = revision
    const theirs = migrate(doc)
    // This device runs the desk, and the server has it otherwise: an agent's act that came too late to count,
    // or another computer's view of it. What runs here goes back, or everyone else would go on being told that.
    // And so do coins that the time in it came to only here.
    const mine = !!theirs && (this.deskMoved(this.engine.state, theirs) || this.moreTime(this.engine.state, theirs) || this.moreCoins(this.engine.state, theirs)) && this.maySendBack()
    if (mine || (changedHere && (!theirs || this.hashOf(this.engine.state) !== this.hashOf(theirs)))) {
      this.mark.base = theirs
      this.sent = []
      this.saveMark()
      return 'merged'
    }
    this.remember(this.engine.state)
    return 'taken'
  }

  private maySendBack(): boolean {
    const d = this.engine.state.desk.device
    const claim = `${d?.id}:${d?.at}`
    this.sentBack = { claim, times: this.sentBack.claim === claim ? this.sentBack.times + 1 : 1 }
    return this.sentBack.times <= SEND_BACK
  }

  /** This device matched the server with this state, as it was at `at`. */
  private remember(state: MayorlyState, at = Date.now()) {
    this.inStep()
    this.syncedState = this.mark.base = state
    this.sent = []
    this.planSent = planContent(state)
    this.mark.hash = this.hashOf(state)
    this.mark.syncedAt = at
    this.saveMark()
  }

  /** Renew the session before it runs out, so a month of use never ends in a silent sign-out. */
  private async refreshIfNeeded() {
    if (!this.token) return
    const exp = expiryOf(this.token)
    if (exp === null || exp * 1000 - Date.now() > REFRESH_WITHIN_MS) return
    const session = this.session
    try {
      const res = await fetch(`${this.apiUrl}/auth/refresh`, { method: 'POST', headers: this.headers() })
      if (session !== this.session) return
      if (res.status === 401) return this.expired()
      if (!res.ok) return
      const data = (await res.json()) as { token?: string }
      if (typeof data.token === 'string' && session === this.session) {
        this.token = data.token
        this.onRefreshed?.(data.token)
      }
    } catch (err) {
      console.warn('[sync] could not renew the session:', err instanceof Error ? err.message : String(err))
    }
  }

  /** One more try that came to nothing. */
  private missed() {
    const now = Date.now()
    // Known from before this start: a few more minutes of it, and it stands as it did.
    this.failing ??= { since: this.mark.failingSince ?? now, tried: this.mark.failingSince ? FAILING_MS - FAILING_GAP_MS : 0, last: now }
    const f = this.failing
    if (this.platform.online?.() !== false) f.tried += Math.min(now - f.last, FAILING_GAP_MS)
    f.last = now
    if (f.tried < FAILING_MS || this.mark.failingSince) return
    this.mark.failingSince = f.since
    this.saveMark()
  }

  private ok() {
    this.retries = 0
    this.failing = null
    if (this.mark.failingSince) {
      this.mark.failingSince = null
      this.saveMark()
    }
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    // In step with what the server has, though it will not take what is here.
    if (this.refused.times) this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message: this.refusal() })
    else this.set({ phase: 'idle', at: Date.now(), revision: this.mark.revision })
  }

  private refusal(): string {
    const { status } = this.refused
    if (status !== 413) return `The server could not save the last changes (${status}). Trying again.`
    const most = this.takes?.bytes
    const size = most && this.bytes && this.bytes > most ? `This account is ${megabytes(this.bytes)} and the server takes ${megabytes(most)}` : 'This account has grown past what the server takes'
    return `${size}, so what changes here stays on this device. On a computer, empty the trash and take off outside calendars you do not need, or tell us with Feedback.`
  }

  private fail(err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[sync]', message)
    this.missed()
    this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message })
    if (this.retryTimer) return
    const wait = RETRY_MS[Math.min(this.retries++, RETRY_MS.length - 1)]
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.pull().then(() => this.push(false))
    }, wait)
  }

  /**
   * The server has ended this session: a sign out everywhere, a month without a word, or the account is gone. It is said
   * until somebody signs in again, after a restart as well. For the shell too, when another request finds it out.
   */
  expired() {
    if (!this.token) return
    this.over = true
    this.mark.endedAt = Date.now()
    this.saveMark()
    this.set({ phase: 'error', at: this.status.at, revision: this.mark.revision, message: SIGNED_OUT })
    this.onExpired?.()
  }

  private clearTimers() {
    for (const t of [this.pushTimer, this.pollTimer, this.retryTimer, this.planTimer]) if (t) clearTimeout(t)
    this.pushTimer = this.pollTimer = this.retryTimer = this.planTimer = null
    this.pushForced = false
    this.retries = 0
    this.pushAgain = this.look = false
    this.listening?.abort()
    this.listening = null
  }

  private loadMark(): SyncMark {
    const fresh: SyncMark = { revision: 0, syncedAt: null, hash: null, device: this.platform.newDevice(), base: null }
    try {
      const raw = this.platform.loadMark() as Partial<SyncMark> | null
      if (!raw || typeof raw !== 'object') return fresh
      return this.opened({
        revision: typeof raw.revision === 'number' ? raw.revision : 0,
        syncedAt: typeof raw.syncedAt === 'number' ? raw.syncedAt : null,
        hash: typeof raw.hash === 'string' ? raw.hash : null,
        device: typeof raw.device === 'string' ? raw.device : fresh.device,
        base: raw.base ?? null,
        refusedSince: typeof raw.refusedSince === 'number' ? raw.refusedSince : null,
        failingSince: typeof raw.failingSince === 'number' ? raw.failingSince : null,
        endedAt: typeof raw.endedAt === 'number' ? raw.endedAt : null,
      }, raw.base === undefined)
    } catch {
      return fresh
    }
  }

  /**
   * The mark for the save as this run read it. What this app reads out of a save can say the same in other words
   * (migrate), and an app from before there was a base told it by another rule (`before`): so whether the save was in
   * step is asked of it as it was written, and then it is the base itself. A base another version wrote is read as its save is.
   */
  private opened(mark: SyncMark, before: boolean): SyncMark {
    const save = this.platform.loadSave?.()
    if (!save || mark.hash === null) return mark
    const { raw, state } = save
    try {
      if (this.hashOf(raw as MayorlyState, before) === mark.hash) {
        const now = { ...mark, hash: this.hashOf(state), base: baseOf(state) }
        this.markMade = before || now.hash !== mark.hash
        return now
      }
      const { base } = mark
      // Its settings are the account's already: what this device keeps to itself is no part of it.
      const read = base && migrate({ ...(raw as MayorlyState), here: undefined, common: undefined, ...base, calendar: { ...(raw as MayorlyState).calendar, ...base.calendar } })
      return { ...mark, base: read ? baseOf(read) : null }
    } catch {
      // Nothing to go by: what is here is merged as work of its own.
      return { ...mark, base: null }
    }
  }

  private saveMark() {
    const failed = (err: unknown) => console.error('[sync] could not save the sync mark:', err)
    this.markMade = false
    try {
      void Promise.resolve(this.platform.saveMark({ ...this.mark, base: this.mark.base && baseOf(this.mark.base) })).catch(failed)
    } catch (err) {
      failed(err)
    }
  }
}
