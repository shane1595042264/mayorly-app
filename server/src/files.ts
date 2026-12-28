import { createHash } from 'node:crypto'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { isFileId } from '../../src/core/files'
import { ACCOUNT_MAX, FILE_KEEP_MS, FILE_MAX, leftOverSaid, sizeSaid } from '../../src/shared/files'
import { pool } from './db.js'
import { requireAuth, type AuthVars } from './auth.js'
import type { Db } from './document.js'

// The bytes of the pictures and files people put on their tasks (src/shared/filesync.ts). The account's document only
// names them, by the sha256 of what is in them, so one is never changed, only there or not, and the same picture on two
// tasks is here once. They come and go as they are, never as JSON, and are never looked into: what one is called and what
// kind it is stands in the document alone. Whoever asks for one gets it as something to save, never as a page to show.
//
// A file no task names any more goes after thirty days, which is as long as the trash keeps a task and longer than any
// copy of the document (history.ts) a person would put back; and with the account all of them at once.

/** More than this in all of them together is a line in the log every day (docs/operations.md, Pictures and files). */
const ALARM = 2 * 1024 * 1024 * 1024
/** So many of one account at a time: each is in memory whole. A device sends one after the other. */
const AT_ONCE = 4
/** So new, it may only be ahead of the document that names it. */
const YOUNG = "interval '1 day'"

/** Which of an account's files something in its document names, written down with since when one is not. The document holds nothing else as long as an id, so it is looked for as it stands, whatever is around it. */
async function mark(db: Db, userId: string): Promise<void> {
  await db.query(
    `WITH d AS MATERIALIZED (SELECT coalesce((SELECT state::text FROM states WHERE user_id = $1), '') AS doc)
     UPDATE files f SET unnamed_since = CASE WHEN position(f.id in d.doc) > 0 THEN NULL ELSE now() END FROM d
     WHERE f.user_id = $1 AND (position(f.id in d.doc) > 0) = (f.unnamed_since IS NOT NULL)`, [userId])
}

export async function filesTaken(): Promise<{ files: number; bytes: number; accounts: number }> {
  const { rows } = await pool.query<{ n: string; bytes: string | null; accounts: string }>('SELECT count(*) AS n, sum(bytes) AS bytes, count(DISTINCT user_id) AS accounts FROM files')
  return { files: Number(rows[0]?.n ?? 0), bytes: Number(rows[0]?.bytes ?? 0), accounts: Number(rows[0]?.accounts ?? 0) }
}

/** Once a day (index.ts): what no task has named for thirty days goes, and how much there is is said. */
export async function dropUnnamedFiles(): Promise<void> {
  const { rows } = await pool.query<{ user_id: string }>('SELECT DISTINCT user_id FROM files')
  // One account after the other: each document is put in front of its own files once.
  for (const { user_id } of rows) await mark(pool as unknown as Db, user_id)
  await pool.query('DELETE FROM files WHERE unnamed_since < now() - $1::double precision * interval \'1 millisecond\'', [FILE_KEEP_MS])
  const { files, bytes, accounts } = await filesTaken()
  if (files) (bytes > ALARM ? console.warn : console.log)(`[files] ${files} files, ${sizeSaid(bytes)}, of ${accounts} accounts${bytes > ALARM ? `: more than the ${sizeSaid(ALARM)} to look at the disk from` : ''}`)
}

export function mountFiles(app: Hono<{ Variables: AuthVars }>) {
  const reading = new Map<string, number>()

  app.get('/files', requireAuth, async (c) => {
    const { rows } = await pool.query<{ id: string; bytes: number }>('SELECT id, bytes FROM files WHERE user_id = $1 ORDER BY created_at', [c.get('userId')])
    return c.json({ files: rows.map(({ id, bytes }) => ({ id, bytes })), bytes: rows.reduce((n, r) => n + r.bytes, 0), most: ACCOUNT_MAX, mostOne: FILE_MAX })
  })

  app.get('/files/:id', requireAuth, async (c) => {
    const id = c.req.param('id')
    const { rows } = isFileId(id) ? await pool.query<{ data: Uint8Array }>('SELECT data FROM files WHERE user_id = $1 AND id = $2', [c.get('userId'), id]) : { rows: [] }
    if (!rows[0]) return c.json({ error: 'It is not in this account.' }, 404)
    return c.body(new Uint8Array(rows[0].data), 200, {
      'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store',
    })
  })

  app.put('/files/:id', requireAuth, async (c, next) => {
    const userId = c.get('userId')
    const n = reading.get(userId) ?? 0
    if (n >= AT_ONCE) return c.json({ error: 'One after the other, please.' }, 429)
    reading.set(userId, n + 1)
    try {
      await next()
    } finally {
      const left = (reading.get(userId) ?? 1) - 1
      if (left > 0) reading.set(userId, left)
      else reading.delete(userId)
    }
  }, bodyLimit({ maxSize: FILE_MAX, onError: (c) => c.json({ error: `A file may have up to ${sizeSaid(FILE_MAX)}.` }, 413) }), async (c) => {
    const id = c.req.param('id')
    if (!isFileId(id)) return c.json({ error: 'A file goes by the sha256 of its bytes.' }, 400)
    const data = Buffer.from(await c.req.arrayBuffer())
    if (!data.length) return c.json({ error: 'There is nothing in it.' }, 400)
    if (createHash('sha256').update(data).digest('hex') !== id) return c.json({ error: 'That is not the file it says it is.' }, 400)
    const userId = c.get('userId')
    const db = await pool.connect()
    try {
      await db.query('BEGIN')
      // One at a time, or two would each fit alone and not together; and nothing goes in for an account that is just being deleted.
      const { rows: mine } = await db.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId])
      const { rows: had } = await db.query('UPDATE files SET unnamed_since = NULL WHERE user_id = $1 AND id = $2 RETURNING id', [userId, id])
      if (!mine.length || had.length) {
        await db.query('COMMIT')
        return c.json({ ok: true }, mine.length ? 200 : 401)
      }
      const taken = async () => Number((await db.query<{ n: string | null }>('SELECT sum(bytes) AS n FROM files WHERE user_id = $1', [userId])).rows[0]?.n ?? 0)
      let bytes = await taken()
      if (bytes + data.length > ACCOUNT_MAX) {
        // What was taken off its task gives way first, though its thirty days are not over: the device it was taken off on has it still.
        await mark(db as unknown as Db, userId)
        await db.query(`DELETE FROM files WHERE user_id = $1 AND unnamed_since IS NOT NULL AND created_at < now() - ${YOUNG}`, [userId])
        bytes = await taken()
      }
      if (bytes + data.length > ACCOUNT_MAX) {
        await db.query('COMMIT')
        return c.json({ error: leftOverSaid(bytes), full: true, bytes, most: ACCOUNT_MAX }, 413)
      }
      await db.query('INSERT INTO files (user_id, id, bytes, data) VALUES ($1, $2, $3, $4)', [userId, id, data.length, data])
      await db.query('COMMIT')
      return c.json({ ok: true })
    } catch (err) {
      await db.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      db.release()
    }
  })
}
