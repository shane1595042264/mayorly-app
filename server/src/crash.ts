import { createHash } from 'node:crypto'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { readFrame, readReport } from '../../src/shared/crash'
import { requireAdmin } from './admin.js'
import { requireAuth, type AuthVars } from './auth.js'
import { pool } from './db.js'
import { jsonOf } from './document.js'
import { addressOf, limited, type Counts } from './limits.js'

// Crash reports: POST /crash, from an app whose person said yes to sending one, and GET /crash for the makers.
//
// What a crash says of itself can hold anything: an error's message quotes what it choked on, which may be a task's
// name, and a path has the person's name in it. So nothing is kept as it was sent. The kind of error, the version, the
// commit and the system are kept where they look like one, and of the stack only the frames: the function, the file
// by its last name, the line. Neither who sent it nor from where is written down. The apps make their reports that
// way before one leaves the device (shared/crash.ts); what comes in is read by the same rules all the same.
//
// The same crash in the same version is one row with a count, told by the first frames of its stack.

/** Kept this long after it was last seen. */
const KEPT_DAYS = 90
const BODY_MOST = 16 * 1024
/** Of one address, in an hour. An app that falls over each time it opens says so a few times, and that is enough. */
const PER_ADDRESS = 20
/** Of everybody together, in an hour: many addresses fill no disk. */
const IN_ALL = 2_000
const HOUR_MS = 3_600_000
/** Different crashes at a time; past it the ones not seen for longest go. */
const ROWS_MOST = 2_000
/** So many frames tell one crash from another. Further down it is how the app came there, which differs each time. */
const FRAMES_TOLD_BY = 5

/** One line of a stack as it is kept, `Engine.run index.js:12:34`, or null when it is no frame (shared/crash.ts reads them for the apps and for here). */
export function frameOf(line: string): string | null {
  const f = readFrame(line)
  return f && `${f.fn ?? '?'} ${f.place}`
}

export interface Crash { version: string; commit: string | null; platform: string; name: string; stack: string[] }

/** What was sent, down to what may be kept; null when it is no crash report. */
export function crashOf(body: unknown): Crash | null {
  const r = readReport(body)
  return r && { version: r.version, commit: r.commit || null, platform: r.platform, name: r.name, stack: r.stack ? r.stack.split('\n').map((l) => frameOf(l)!) : [] }
}

const idOf = (c: Crash) => createHash('sha256').update([c.version, c.name, ...c.stack.slice(0, FRAMES_TOLD_BY)].join('\n')).digest('hex').slice(0, 32)

/** Those nobody has seen again go. Asked daily (index.ts). */
export async function dropOldCrashes(): Promise<void> {
  await pool.query(`DELETE FROM crashes WHERE last_seen < now() - interval '${KEPT_DAYS} days'`)
}

const senders: Counts = new Map()
const everybody: Counts = new Map()

export function mountCrash(app: Hono<{ Variables: AuthVars }>) {
  app.post('/crash', bodyLimit({ maxSize: BODY_MOST, onError: (c) => c.json({ error: 'Too long' }, 413) }), async (c) => {
    if (limited(addressOf(c), senders, PER_ADDRESS, HOUR_MS) || limited('all', everybody, IN_ALL, HOUR_MS)) return c.json({ error: 'That is enough for now' }, 429)
    const crash = crashOf(jsonOf(await c.req.text()))
    if (!crash) return c.json({ error: 'version and platform required' }, 400)
    const { rows } = await pool.query<{ count: number }>(
      `INSERT INTO crashes (id, version, commit_id, platforms, name, stack) VALUES ($1, $2, $3, ARRAY[$4::text], $5, $6)
       ON CONFLICT (id) DO UPDATE SET count = crashes.count + 1, last_seen = now(), commit_id = COALESCE(EXCLUDED.commit_id, crashes.commit_id),
         platforms = CASE WHEN $4::text = ANY (crashes.platforms) THEN crashes.platforms ELSE crashes.platforms || $4::text END
       RETURNING count`,
      [idOf(crash), crash.version, crash.commit, crash.platform, crash.name, crash.stack.join('\n')],
    )
    // Said once: the log is where a new one is noticed.
    if (rows[0]?.count === 1) {
      console.error(`[crash] new in ${crash.version} on ${crash.platform}: ${crash.name} at ${crash.stack[0] ?? 'no place it could name'}`)
      await pool.query(`DELETE FROM crashes WHERE id NOT IN (SELECT id FROM crashes ORDER BY last_seen DESC LIMIT ${ROWS_MOST})`)
    }
    return c.json({ ok: true })
  })

  /** What has crashed, the latest first. */
  app.get('/crash', requireAuth, requireAdmin, async (c) => {
    const { rows } = await pool.query<{ version: string; commit_id: string | null; platforms: string[]; name: string; stack: string; count: number; first_seen: Date; last_seen: Date }>(
      `SELECT version, commit_id, platforms, name, stack, count, first_seen, last_seen FROM crashes WHERE last_seen > now() - interval '${KEPT_DAYS} days' ORDER BY last_seen DESC LIMIT 200`,
    )
    return c.json({
      crashes: rows.map((r) => ({
        version: r.version, commit: r.commit_id, platforms: r.platforms, name: r.name, stack: r.stack ? r.stack.split('\n') : [],
        count: r.count, firstSeen: r.first_seen.toISOString(), lastSeen: r.last_seen.toISOString(),
      })),
    })
  })
}
