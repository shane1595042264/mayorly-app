import { filesNamed, type FileRef, type MayorlyState } from '../core/index'
import { ACCOUNT_MAX, FILE_MAX, tidied, toSend, type FilesHere, type FileStands } from './files'

// The bytes of the pictures and files on tasks, on every platform: kept in a store of the device's own under their
// sha256, sent to the account by themselves, and fetched when a task that has one is looked at. The document knows
// nothing of any of it but the ids (core/files.ts). Nothing here says a name of a file, not even in the log.

/** The device's own store: a folder beside the save, the app's folder on the iPhone, the browser's database. */
export interface FileStore {
  list(): Promise<string[]>
  /** Null where there is none. */
  read(id: string): Promise<Uint8Array | null>
  /** Whole or not at all. */
  write(id: string, bytes: Uint8Array): Promise<void>
  remove(id: string): Promise<void>
  /** Since when which of them has been without a task. */
  loadSince(): Promise<Record<string, number>>
  saveSince(since: Record<string, number>): Promise<void>
}

export interface FileShell {
  store: FileStore
  /** '' where there is no server. */
  api: string
  token(): string | null
  state(): MayorlyState
  sha(bytes: Uint8Array): Promise<string>
  /** The server has ended this session. */
  expired?(): void
  /** One of them went somewhere. */
  changed(): void
  now?(): number
}

/** A change settles first, and what is typed or put on right after goes along. */
const REST_MS = 1_500
/** After one that did not go: this long, then longer. */
const RETRY_MS = [30_000, 2 * 60_000, 10 * 60_000]
/** A server from before files is asked again so much later. */
const NO_ROUTE_MS = 60 * 60_000
/** What the account has is asked for again so much later: another device may have made room. */
const LIST_MS = 6 * 60 * 60_000
const WITHIN_MS = 3 * 60_000

/** Said where there are none to be had, in the line under the name. */
export const NOT_HERE = 'Not here yet: it comes once the device it was added on has sent it.'
const OFFLINE = 'The account could not be reached. Try again when you are online.'

export class FileSync {
  private here = new Set<string>()
  /** What the account has; null while it was not asked. */
  private there: Set<string> | null = null
  private bytesThere = 0
  private listedAt = 0
  private stays = new Map<string, 'big' | 'full'>()
  private moving = new Set<string>()
  /** Kept in this run: not in the account yet, as long as nobody has said otherwise. */
  private added = new Set<string>()
  private coming = new Map<string, Promise<Uint8Array>>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy = false
  private again = false
  private tries = 0
  /** Which sign-in this is: an answer to one before counts for nothing. A token that was only renewed is the same one. */
  private turn = 0
  private named: { of: unknown[]; all: Map<string, FileRef> } = { of: [], all: new Map() }
  /** What is in the store is known. */
  readonly ready: Promise<void>

  constructor(private readonly shell: FileShell) {
    this.ready = shell.store.list().then((ids) => { for (const id of ids) this.here.add(id) }, (err) => console.error('[files] could not look at what is here:', words(err)))
  }

  private now = () => this.shell.now?.() ?? Date.now()

  private names(): Map<string, FileRef> {
    const s = this.shell.state()
    const of = [s.entries, s.leisure, s.trash]
    if (of.some((x, i) => x !== this.named.of[i])) this.named = { of, all: filesNamed(s) }
    return this.named.all
  }

  /** Somebody signed in or out: what is known of the account is of another one. */
  session() {
    this.turn++
    this.there = null
    this.stays.clear()
    this.tries = 0
    this.look()
    this.shell.changed()
  }

  /** Something may have to go up: the state is another, or the app is in front again. */
  look(soon = REST_MS) {
    if (this.timer || !this.shell.api || !this.shell.token()) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.send()
    }, soon)
  }

  /** At once, for a retry somebody asked for. */
  hurry() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.tries = 0
    this.look(0)
  }

  stop() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** Kept here, and sent as soon as a task names it. */
  async keep(bytes: Uint8Array): Promise<string> {
    await this.ready
    const id = await this.shell.sha(bytes)
    if (!this.here.has(id)) {
      await this.shell.store.write(id, bytes)
      this.added.add(id)
    }
    this.here.add(id)
    this.shell.changed()
    this.look()
    return id
  }

  /** From here, else from the account, which is then kept. Rejects with why there are none. */
  async read(id: string): Promise<Uint8Array> {
    await this.ready
    if (this.here.has(id)) {
      const bytes = await this.shell.store.read(id)
      if (bytes) return bytes
      // Somebody emptied the folder.
      this.here.delete(id)
    }
    const on = this.coming.get(id)
    if (on) return on
    const down = this.fetch(id).finally(() => {
      this.coming.delete(id)
      this.moving.delete(id)
      this.shell.changed()
    })
    this.coming.set(id, down)
    this.moving.add(id)
    this.shell.changed()
    return down
  }

  stands(ids: string[]): Record<string, FileStands> {
    const named = this.names()
    return Object.fromEntries(ids.map((id) => {
      const [here, there] = [this.here.has(id), this.there ? this.there.has(id) : this.added.has(id) ? false : null]
      const stays = there ? undefined : (named.get(id)?.size ?? 0) > FILE_MAX ? 'big' as const : this.stays.get(id)
      return [id, { here, there, ...(stays ? { stays } : {}), ...(this.moving.has(id) ? { moving: true } : {}) }]
    }))
  }

  /** What no task has named for a month goes. Once a day is enough. */
  async tidy(): Promise<number> {
    await this.ready
    const { store } = this.shell
    const was = await store.loadSince().catch(() => ({}))
    const { drop, since } = tidied(this.here, this.names(), was, this.now())
    for (const id of drop) {
      await store.remove(id)
      this.here.delete(id)
    }
    if (drop.length || JSON.stringify(since) !== JSON.stringify(was)) await store.saveSince(since)
    return drop.length
  }

  private async ask(path: string, init: RequestInit = {}): Promise<Response> {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), WITHIN_MS)
    // iOS is handed the request without the signal, and waits ten minutes: given up on here all the same.
    const gaveUp = new Promise<never>((_, no) => stop.signal.addEventListener('abort', () => no(new Error('no answer'))))
    gaveUp.catch(() => {})
    const turn = this.turn
    try {
      const res = await Promise.race([fetch(`${this.shell.api}${path}`, { ...init, headers: { Authorization: `Bearer ${this.shell.token()}`, ...init.headers }, signal: stop.signal }), gaveUp])
      if (res.status === 401 && turn === this.turn) this.shell.expired?.()
      return res
    } finally {
      clearTimeout(timer)
    }
  }

  private async fetch(id: string): Promise<Uint8Array> {
    if (!this.shell.api || !this.shell.token()) throw new Error('It is on another device. Sign in to have it here.')
    let res: Response
    try {
      res = await this.ask(`/files/${id}`)
    } catch {
      throw new Error(OFFLINE)
    }
    if (res.status === 404) {
      this.there?.delete(id)
      throw new Error(NOT_HERE)
    }
    if (!res.ok) throw new Error(res.status === 401 ? 'The session has ended. Sign in again.' : `The server answered ${res.status}. Try again in a while.`)
    const bytes = new Uint8Array(await res.arrayBuffer().catch(() => { throw new Error(OFFLINE) }))
    if ((await this.shell.sha(bytes)) !== id) throw new Error('What came is not the file it should be. Try again.')
    // There to be looked at though the disk is full.
    await this.shell.store.write(id, bytes).then(() => this.here.add(id), (err) => console.error('[files] could not keep one that came:', words(err)))
    this.there?.add(id)
    return bytes
  }

  private fresh = () => !!this.there && this.now() - this.listedAt < LIST_MS

  /** What the account has already, asked once for a sign-in and every few hours. False when it could not be told. */
  private async list(): Promise<boolean> {
    if (this.fresh()) return true
    const turn = this.turn
    const res = await this.ask('/files')
    if (res.status === 404) return this.later(NO_ROUTE_MS)
    if (!res.ok) throw new Error(`the server answered ${res.status}`)
    const all = (await res.json()) as { files?: { id: string }[]; bytes?: number }
    if (turn !== this.turn) return false
    this.there = new Set((all.files ?? []).map((f) => f.id))
    this.bytesThere = all.bytes ?? 0
    this.listedAt = this.now()
    this.stays.clear()
    return true
  }

  private later(ms: number): false {
    if (!this.timer) this.timer = setTimeout(() => {
      this.timer = null
      void this.send()
    }, ms)
    return false
  }

  private async send(): Promise<void> {
    if (this.busy) return void (this.again = true)
    this.busy = true
    try {
      await this.ready
      const turn = this.turn
      const waits = () => toSend(this.names(), this.here, this.there ?? new Set())
      const left = () => waits().filter((f) => !this.stays.has(f.id))
      // Of what the account had no room for it is asked again only once that may be otherwise.
      if (!this.shell.token() || !(this.fresh() ? left() : waits()).length || !(await this.list())) return
      for (let f = left()[0]; f && turn === this.turn; f = left()[0]) {
        // The server makes what room it can, so it has the word; refused once, no other goes there for nothing.
        if (this.stays.size && this.bytesThere + f.size > ACCOUNT_MAX) { this.stays.set(f.id, 'full'); continue }
        if (!(await this.put(f.id, turn))) return
      }
      this.tries = 0
    } catch (err) {
      console.warn('[files] could not send one:', words(err))
      this.later(RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)])
    } finally {
      this.busy = false
      this.shell.changed()
      if (this.again) {
        this.again = false
        this.look()
      }
    }
  }

  /** False when nothing more is to be sent now. */
  private async put(id: string, turn: number): Promise<boolean> {
    const bytes = await this.shell.store.read(id)
    // Gone from the folder, or not what it was: the account may have the good one, and what is broken goes nowhere.
    if (!bytes || (await this.shell.sha(bytes)) !== id) {
      this.here.delete(id)
      if (bytes) await this.shell.store.remove(id)
      return true
    }
    this.moving.add(id)
    this.shell.changed()
    try {
      // As a File and nothing else: on the iPhone a request goes by way of iOS, which reads any other bytes as text (sync-client.ts, packed).
      const res = await this.ask(`/files/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: new File([bytes as Uint8Array<ArrayBuffer>], 'file', { type: 'application/octet-stream' }) })
      if (res.status === 401 || turn !== this.turn) return false
      if (res.status === 404) return this.later(NO_ROUTE_MS)
      if (res.status === 413) {
        this.stays.set(id, ((await res.json().catch(() => ({}))) as { full?: boolean }).full ? 'full' : 'big')
        return true
      }
      if (!res.ok) throw new Error(`the server answered ${res.status}`)
      this.there?.add(id)
      this.bytesThere += bytes.length
      return true
    } finally {
      this.moving.delete(id)
      this.shell.changed()
    }
  }
}

/** The same for a page that has the store itself, as the phone's and the browser's have: what the shell of a computer does over the wire. */
export function filesHere(shell: Omit<FileShell, 'changed'>, more: Pick<FilesHere, 'most' | 'pick' | 'save' | 'share' | 'folder'>): { sync: FileSync; here: FilesHere } {
  const heard = new Set<() => void>()
  const sync = new FileSync({ ...shell, changed: () => heard.forEach((f) => f()) })
  return {
    sync,
    here: {
      ...more,
      keep: (bytes) => sync.keep(bytes),
      read: (id) => sync.read(id),
      stands: async (ids) => (await sync.ready, { signedIn: !!shell.api && !!shell.token(), of: sync.stands(ids) }),
      onStands: (fn) => (heard.add(fn), () => void heard.delete(fn)),
      retry: () => sync.hurry(),
    },
  }
}

const words = (err: unknown): string => (err instanceof Error ? err.message : String(err))
