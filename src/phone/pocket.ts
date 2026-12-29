import { android } from './android'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { PhoneEngine } from './engine'
import { foundOf, type FoundTask } from './outside'
import { native } from './platform'

// While Mayorly is closed, its native part asks the server for what has changed and sets what rings, the lock screen and
// the widgets by it (Refresh.swift, server/src/pocket.ts). This is the page's side of that: it says when somebody signs in
// or out, so that the server knows where to say that there is something new, and once it is looked at again it sets all of
// that anew itself, from the account as it has it then. And it tells the phone's own search which tasks are open.

export interface PocketPlugin {
  /** Somebody signed in or out; and the name this page writes the account under, whose writes are no news to this phone. */
  account(o: { writer?: string }): Promise<void>
  /** The revision of the account by which something was set here since this was asked last; none where nothing was. */
  since(): Promise<{ revision?: number }>
  found(o: { tasks: FoundTask[] }): Promise<void>
  /** Whether the open tasks are in the phone's search. */
  search(): Promise<{ on: boolean }>
  setSearch(o: { on: boolean }): Promise<{ on: boolean }>
}

/** Tasks come and go in runs: the search hears of them once they rest. */
const REST_MS = 3_000
/** How long the account is waited for as Mayorly is looked at again. */
const FRESH_MS = 5_000

export interface PocketDeps {
  plugin: PocketPlugin
  tasks(): FoundTask[]
  /** The account's revision that is in here, and the name this page writes it under; null while there is none. */
  mark(): { revision?: number; device?: string } | null
  /** The account as it is by now, waited for this long at most. */
  fresh(ms: number): Promise<unknown>
  /** All that rings and shows is set anew. */
  again(): void
}

/** What there is to do as things happen. Nothing that fails here is anybody's trouble: the next time does it. */
export function pocketOf({ plugin, tasks, mark, fresh, again }: PocketDeps) {
  /** What was set here speaks of this revision, which has not come to the page yet. */
  let behind: number | null = null
  let writer: string | undefined
  let told = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  const quiet = (err: unknown) => console.warn('[pocket]', err instanceof Error ? err.message : String(err))

  /** Not before the page has the account as it was then: with no network, what was set is newer than what the page knows. */
  const settle = () => {
    if (behind === null || (mark()?.revision ?? 0) < behind) return
    behind = null
    again()
  }
  const name = async () => {
    const is = mark()?.device
    if (is === writer) return
    writer = is
    await plugin.account({ writer: is }).catch(quiet)
  }
  const found = async () => {
    if (timer) clearTimeout(timer)
    timer = null
    const all = tasks()
    const is = JSON.stringify(all)
    if (is === told) return
    told = is
    await plugin.found({ tasks: all }).catch((err) => {
      told = ''
      quiet(err)
    })
  }
  return {
    /** Mayorly is looked at again. */
    async seen() {
      const { revision } = await plugin.since().catch(() => ({ revision: undefined }))
      if (revision === undefined) return
      behind = Math.max(behind ?? 0, revision)
      await fresh(FRESH_MS)
      settle()
    },
    changed() {
      settle()
      void name()
      timer ??= setTimeout(() => void found(), REST_MS)
    },
    /** Mayorly leaves the front, where a timer may never come. */
    left: found,
    /** Somebody signed in or out. */
    async account() {
      writer = mark()?.device
      await plugin.account({ writer }).catch(quiet)
    },
    async setSearch(on: boolean): Promise<boolean> {
      const is = (await plugin.setSearch({ on })).on
      // The native part has taken them all out, or has none yet.
      told = ''
      if (is) await found()
      return is
    },
  }
}

const Pocket = registerPlugin<PocketPlugin>('Pocket')

/** This build has it: the iPhone app from the version that brought it, on iOS 17 and later. */
export const pocketAvailable = (): boolean => native && Capacitor.isPluginAvailable('Pocket')

const anew = new Set<() => void>()
/** Whoever sets what rings or shows for the page sets it once more: it was changed behind its back. */
export const onAgain = (fn: () => void): (() => void) => {
  anew.add(fn)
  return () => void anew.delete(fn)
}

let running: ReturnType<typeof pocketOf> | null = null
/** Whether the open tasks are in the phone's own search. */
export const searchable = async (): Promise<boolean> => (await Pocket.search()).on
export const setSearchable = async (on: boolean): Promise<boolean> => (running ? running.setSearch(on) : (await Pocket.setSearch({ on })).on)

/** `account`: what account.ts has, given here so that neither of the two needs the other. */
export function startPocket(engine: PhoneEngine, account: { fresh: (ms: number) => Promise<unknown>; onToken: (fn: (token: string | null) => void) => void }): void {
  if (android) {
    // A first grant or a change in Settings can make a previously silent desk visible.
    let allowed = false
    const look = async () => {
      const next = (await LocalNotifications.checkPermissions()).display === 'granted'
      if (next !== allowed) anew.forEach((fn) => fn())
      allowed = next
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void look() })
    void look()
    return
  }
  if (!pocketAvailable() || engine.scratch) return
  const p = (running = pocketOf({ plugin: Pocket, tasks: () => foundOf(engine.state), mark: () => engine.mark as ReturnType<PocketDeps['mark']>, fresh: account.fresh, again: () => anew.forEach((fn) => fn()) }))
  account.onToken(() => void p.account())
  engine.on(() => p.changed())
  document.addEventListener('visibilitychange', () => void (document.visibilityState === 'visible' ? p.seen() : p.left()))
  p.changed()
  // One that was started anew sets all of it by itself, as far as it knows; the account may be further.
  void p.seen()
}
