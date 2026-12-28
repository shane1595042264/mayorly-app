import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { local } from '../../src/shared/views'
import type { Db } from './document.js'

// What a write did to the tasks of an account, for the addresses that hear of it (hooks.ts): added, cleared, changed or
// deleted, told by comparing the document with the one before it. Noted in the very transaction that writes it, so what
// is written is told and what is not is not, whoever wrote it: a device, an assistant, a script or a guest of a list.
//
// No more is said of a task than its id, its title, its ledger and its days. Whoever wants the rest asks the API with the
// token the address belongs to.

export type EventType = 'task.added' | 'task.cleared' | 'task.changed' | 'task.deleted'
export interface TaskSaid { id: string; title: string; ledger: { code: string; name: string } | null; due: string | null; not_before: string | null }
export interface TaskEvent { type: EventType; task: TaskSaid }

/** In one message; more go into the next. */
export const EVENTS_MOST = 100
/** Messages that wait for one address: past it the oldest go. */
const WAITING_MOST = 1000

type Doc = { entries?: unknown; ledgers?: unknown; settings?: { calendar?: { tz?: unknown } } } | null
interface Seen { id: string; title: string; ledgerId: string | null; due: number | null; notBefore: number | null; doneAt: number | null }
const list = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : [])

/** Which zone the days are told in: the account's own, as everywhere. */
function zone(doc: Doc): string {
  const tz = doc?.settings?.calendar?.tz
  try {
    if (typeof tz === 'string' && tz) return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone
  } catch {
    // Not one this server knows.
  }
  return 'UTC'
}

/** What became of the tasks between two documents of one account. */
export function eventsBetween(from: Doc, to: Doc, now: number): TaskEvent[] {
  const was = new Map(list<Seen>(from?.entries).map((e) => [e.id, e]))
  const ledgers = new Map(list<{ id: string; code: string; name: string }>(to?.ledgers).map((l) => [l.id, { code: l.code, name: l.name }]))
  const tz = zone(to)
  const said = (e: Seen): TaskSaid => ({ id: e.id, title: e.title, ledger: (e.ledgerId && ledgers.get(e.ledgerId)) || null, due: local(e.due, tz), not_before: local(e.notBefore, tz) })
  const out: TaskEvent[] = []
  const say = (type: EventType, e: Seen) => void out.push({ type, task: said(e) })
  for (const e of list<Seen>(to?.entries)) {
    const old = was.get(e.id)
    was.delete(e.id)
    const [open, wasOpen] = [(e.doneAt ?? null) === null, !!old && (old.doneAt ?? null) === null]
    if (open && !wasOpen) say('task.added', e)
    // One nobody had seen here and that was done long ago came with an import.
    else if (!open && (wasOpen || (!old && now - e.doneAt! < 86_400_000))) say('task.cleared', e)
    else if (old && (old.title !== e.title || (old.ledgerId ?? null) !== (e.ledgerId ?? null) || (old.due ?? null) !== (e.due ?? null) || (old.notBefore ?? null) !== (e.notBefore ?? null))) say('task.changed', e)
  }
  for (const e of was.values()) say('task.deleted', e)
  return out
}

/** Which token a write is made with, so that its own address is not told of what its own script did, and the two do not go round. */
export const madeWith = new AsyncLocalStorage<string>()

/** Accounts with something noted and not yet sent on, until the write they were noted in is through (hooks.ts). */
export const noted = new Set<string>()

/** Called by whoever writes a document, before it does, inside its transaction. Whatever goes wrong here, the write goes on. */
export async function noteEvents(db: Db, userId: string, json: string): Promise<void> {
  const { rows: hooks } = await db.query<{ id: string }>('SELECT id FROM api_tokens WHERE user_id = $1 AND hook_url IS NOT NULL AND hook_ended_at IS NULL', [userId])
  const to = hooks.filter((h) => h.id !== madeWith.getStore())
  if (!to.length) return
  await db.query('SAVEPOINT events')
  try {
    const { rows } = await db.query<{ entries: unknown }>(`SELECT state->'entries' AS entries FROM states WHERE user_id = $1`, [userId])
    // The first document of an account is nothing that happened to its tasks.
    const events = rows[0] ? eventsBetween(rows[0], JSON.parse(json) as Doc, Date.now()) : []
    const at = new Date().toISOString()
    for (let i = 0; i < events.length; i += EVENTS_MOST) {
      for (const h of to) {
        const id = randomUUID()
        await db.query('INSERT INTO hook_events (id, token_id, body) VALUES ($1, $2, $3)', [id, h.id, JSON.stringify({ id, at, events: events.slice(i, i + EVENTS_MOST) })])
      }
    }
    if (events.length) {
      for (const h of to) await db.query('DELETE FROM hook_events WHERE token_id = $1 AND n <= (SELECT n FROM hook_events WHERE token_id = $1 ORDER BY n DESC OFFSET $2 LIMIT 1)', [h.id, WAITING_MOST])
      noted.add(userId)
    }
    await db.query('RELEASE SAVEPOINT events')
  } catch (err) {
    await db.query('ROLLBACK TO SAVEPOINT events')
    // Which kind of failure and nothing more: what it says may have a title in it.
    console.error('[hooks] could not note what changed:', (err as Error)?.name ?? 'unknown')
  }
}
