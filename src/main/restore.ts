import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { accountCopy, migrate, type MayorlyState } from '../core/index'
import { asBack, countOf, lookAt, whyOf, type Copy, type CopyList, type CopyLook, type CopyWhy } from '../shared/copies'
import { log } from './log'

// The copies in backups/, and the account's of the last thirty days, by hand (Settings, Your data): the list, what is
// in one beside what is here now, and one put back. It goes in as a file from Export does, in the place of what is
// here (sync/replace), so the account and the other devices take it as they take anything done here; what somebody
// did on another device and it has not sent yet is merged in there. A copy of what is here is made first, always.

const ACCOUNT = /^account:(\d{1,15})$/

export interface CopyShell {
  /** Where the copies are and what they are called, the newest first (Store). */
  backups: string
  names(): string[]
  state(): MayorlyState
  /** Whether somebody is signed in. */
  account(): boolean
  /** One GET to the server as that person. */
  ask(path: string): Promise<unknown>
  /** Keeps what is here now, and says what that copy is called. */
  keep(): string | null
  take(state: MayorlyState): void
}

export function copyKeeper(sh: CopyShell) {
  /** What a file was found to have, by its name and when it was written: they are read once. */
  const counted = new Map<string, { at: number; tasks: number | null; open: number | null }>()
  /** The one last looked into: putting it back asks for it again a moment later. */
  let last: { id: string; state: MayorlyState } | null = null

  const here = async (): Promise<Copy[]> => {
    const out: Copy[] = []
    for (const name of sh.names()) {
      const path = join(sh.backups, name)
      try {
        const { mtimeMs: at, size: bytes } = await stat(path)
        let n = counted.get(name)
        if (!n || n.at !== at) {
          // One after the other, with room between them: some are megabytes, and the pet is drawn meanwhile.
          const text = await readFile(path, 'utf8')
          let is: ReturnType<typeof countOf> = null
          try {
            is = countOf((JSON.parse(text) as { state?: unknown } | null)?.state)
          } catch {
            // Half a file, or none of ours: it stands in the list and says so.
          }
          counted.set(name, (n = { at, tasks: is?.tasks ?? null, open: is?.open ?? null }))
        }
        out.push({ id: name, from: 'here', at, why: whyOf(name), bytes, tasks: n.tasks, open: n.open })
      } catch {
        // It went while we looked: the oldest does as another is made.
      }
    }
    return out
  }

  const account = async (): Promise<Copy[]> => {
    const { copies } = (await sh.ask('/sync/history')) as { copies: { revision: number; writtenAt: string; bytes: number; why: string }[] }
    return copies.map((c) => ({ id: `account:${c.revision}`, from: 'account', at: Date.parse(c.writtenAt), why: c.why as CopyWhy, bytes: c.bytes, tasks: null, open: null }))
  }

  const open = async (id: string): Promise<MayorlyState> => {
    if (last?.id === id) return last.state
    const revision = ACCOUNT.exec(id)?.[1]
    // A name comes from a page: only one that is in the list is a file of ours.
    if (!revision && !sh.names().includes(id)) throw new Error('That copy is no longer there.')
    const raw = revision ? ((await sh.ask(`/sync/history/${revision}`)) as { state?: unknown }).state : (JSON.parse(await readFile(join(sh.backups, id), 'utf8')) as { state?: unknown }).state
    const state = migrate(raw)
    if (!state) throw new Error('This copy cannot be read: it is damaged, or from a newer Mayorly.')
    last = { id, state }
    return state
  }

  return {
    async list(): Promise<CopyList> {
      const mine = await here()
      if (!sh.account()) return { here: mine, account: null }
      try {
        return { here: mine, account: await account() }
      } catch (e) {
        log.warn('[copies]', 'the account\'s could not be had:', e instanceof Error ? e.message : String(e))
        return { here: mine, account: [], error: e instanceof Error ? e.message : String(e) }
      }
    },
    look: async (id: string): Promise<CopyLook> => lookAt(await open(id), sh.state()),
    /** `was`: the copy of what was here until now, for whoever wants that back again. */
    async putBack(id: string): Promise<{ tasks: number; was: string | null }> {
      const state = await open(id)
      const was = sh.keep()
      if (!was) throw new Error('Nothing was changed: no copy of what is here now could be written first.')
      last = null
      // What this computer keeps to itself stays as it is now, and is no part of what the account gets.
      sh.take(accountCopy(asBack(state, sh.state(), Date.now())))
      log.info('[copies]', `put back ${id}: ${state.entries.length} tasks. What was here is ${was}`)
      return { tasks: state.entries.length, was }
    },
  }
}
