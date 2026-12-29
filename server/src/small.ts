import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { doneOf, shownOf } from '../../src/phone/course'
import { taskColor } from '../../src/shared/pulse'
import { ledgerOf, zoneOf } from '../../src/shared/views'
import { asking, asOwner, capture, clearEntry, load, pauseDesk, resumeDesk, startTask, ToolError } from './connector/account.js'
import { askedChore, balance, clearing, openFlow, todayOf } from './connector/core.js'
import { chore, controlDesk, removeCouchItem, startMode } from './connector/edit.js'
import { requireAuth, type AuthVars } from './auth.js'
import { pool } from './db.js'
import { stored } from './stored.js'
import { addressOf, limited, type Counts } from './limits.js'
import { writeNext, type Written } from './write.js'

/** A view only: both small devices press the desk's owner's buttons. */
export function smallView(raw: unknown, now: number) {
  const before = load(raw)
  const owner = asOwner(before, now, false)
  const s = owner?.s ?? before
  const at = owner?.ctx.now ?? now
  const zone = zoneOf(s)
  const shown = shownOf(s, at, s.desk.device?.id ?? '')?.show
  const ledger = (id: string | null) => {
    const l = ledgerOf(s, id)
    return l ? { code: l.code, name: l.name, color: taskColor(s, null, l.id) } : null
  }
  const today = todayOf(s, at)
  const ids = new Set([...today.late, ...today.today, ...today.planned.map((x) => x.e)].map((e) => e.id))
  const chore = askedChore(s)
  return {
    made: now, zone,
    desk: {
      state: s.desk.status === 'ready' ? 'waiting' : s.desk.status,
      kind: s.desk.block?.kind === 'leisure' ? 'couch' : s.desk.block?.kind ?? 'focus',
      title: shown?.title ?? 'The desk is clear',
      ledger: ledger(s.desk.block?.ledgerId ?? null), color: shown?.color ?? '#ffbb55',
      start: shown?.start ?? now, end: shown?.end ?? null, left: shown?.left ?? 0,
      next: shown?.next ?? '', of: doneOf(s, at), device: s.desk.device?.name ?? null,
    },
    blocks: shown?.blocks ?? [],
    tasks: openFlow(s).slice(0, 30).map((e) => ({
      id: e.id, title: e.title, ledger: ledgerOf(s, e.ledgerId)?.code ?? null, color: taskColor(s, e.id),
      due: e.due == null ? null : new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric' }).format(e.due),
      priority: e.level ?? null, today: ids.has(e.id),
    })),
    chore: chore?.chore && !chore.done ? { id: chore.chore.id, title: chore.chore.title } : null,
    coins: balance(s), ledgers: s.ledgers.map((l) => ledger(l.id)!),
  }
}

export interface SmallPress { id: string; do: 'start' | 'pause' | 'resume' | 'skip' | 'done' | 'add' | 'undo'; task?: string; line?: string; of?: string }
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export function smallPress(x: unknown): SmallPress | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const b = x as Record<string, unknown>
  if (typeof b.id !== 'string' || !UUID.test(b.id) || typeof b.do !== 'string' || !['start', 'pause', 'resume', 'skip', 'done', 'add', 'undo'].includes(String(b.do))) return null
  for (const k of ['task', 'of', 'line']) if (b[k] !== undefined && (typeof b[k] !== 'string' || !(b[k] as string).trim() || (b[k] as string).length > (k === 'line' ? 2000 : 80))) return null
  if (b.do === 'add' && !b.line) return null
  return b as unknown as SmallPress
}

/** Refusals have no titles: a short sentence and the current view suffice. */
export function pressSmall(raw: unknown, p: SmallPress, now: number) {
  let changed: Written<unknown> = { doc: null, result: null }
  let said = 'Done.'
  try {
    switch (p.do) {
      case 'start': changed = p.task ? startTask(raw, p.task, now) : startMode(raw, 'blitz', {}, now); said = 'Started.'; break
      case 'pause': changed = pauseDesk(raw, now); said = 'Paused.'; break
      case 'resume': changed = resumeDesk(raw, now); said = 'Resumed.'; break
      case 'skip': changed = controlDesk(raw, 'skip_rest', now); said = 'Rest skipped.'; break
      case 'add': changed = capture(raw, p.line!, false, now); said = 'Added.'; break
      case 'done':
        if (p.task) changed = clearEntry(raw, p.task, now)
        else {
          const owner = asOwner(load(raw), now, false)
          const s = owner?.s ?? load(raw)
          const at = owner?.ctx.now ?? now
          if (!p.of || doneOf(s, at) !== p.of) { said = 'The desk has changed.'; break }
          const what = clearing(s, at)?.what
          changed = what === 'chore' ? chore(raw, { action: 'done', id: p.of }, now)
            : what === 'couch' ? removeCouchItem(raw, p.of, true, now) : clearEntry(raw, p.of, now)
        }
        break
      case 'undo': said = 'Undo is available in the main app.'; break
    }
  } catch (err) {
    if (!(err instanceof ToolError)) throw err
    said = 'Open Mayorly on the device running the desk.'
  }
  return { doc: changed.doc, result: { ...smallView(changed.doc ?? raw, now), said } }
}

const addresses: Counts = new Map()
const accounts: Counts = new Map()
export function mountSmall(app: Hono<{ Variables: AuthVars }>) {
  app.use('/small', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), addresses, 240, 60_000)) return c.json({ error: 'Try again shortly.' }, 429)
    await next()
  }, requireAuth, async (c, next) => {
    if (limited(c.get('userId'), accounts, 120, 60_000)) return c.json({ error: 'Try again shortly.' }, 429)
    await next()
  })
  app.get('/small', async (c) => {
    const user = c.get('userId')
    const { rows } = await pool.query<{ state: unknown }>('SELECT state FROM states WHERE user_id = $1', [user])
    return c.json(asking.run({ user, script: true }, () => smallView(rows[0]?.state, Date.now())))
  })
  app.post('/small', bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: 'One small press at a time.' }, 413) }), async (c) => {
    const press = smallPress(await c.req.json().catch(() => null))
    if (!press) return c.json({ error: 'Send one press with its id.' }, 400)
    const user = c.get('userId')
    try {
      const result = await asking.run({ user, script: true }, () => writeNext(user, 'small', async (raw, now, db) => {
        // The receipt and the change commit together under the account lock, including across server restarts.
        const { rows } = await db.query<{ answer: ReturnType<typeof pressSmall>['result'] }>('SELECT answer FROM small_presses WHERE user_id = $1 AND id = $2', [user, press.id])
        if (rows[0]) return { doc: null, result: rows[0].answer }
        const out = pressSmall(raw, press, now)
        const answer = stored(out.result)
        // A press is sent again within minutes or never, and an answer has titles in it: a day, and it is gone.
        await db.query("DELETE FROM small_presses WHERE user_id = $1 AND at < now() - interval '1 day'", [user])
        await db.query('INSERT INTO small_presses (user_id, id, answer) VALUES ($1, $2, $3)', [user, press.id, answer])
        return { ...out, result: JSON.parse(answer) as typeof out.result }
      }))
      return c.json(result)
    } catch {
      // Titles and captured lines never belong in server logs.
      return c.json({ error: 'Could not finish the press.' }, 503)
    }
  })
}
