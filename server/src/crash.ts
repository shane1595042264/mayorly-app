import { createHash } from 'node:crypto'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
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
// by its last name, the line. Neither who sent it nor from where is written down.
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
const FRAMES_KEPT = 30
/** So many frames tell one crash from another. Further down it is how the app came there, which differs each time. */
const FRAMES_TOLD_BY = 5

const PLATFORMS = ['mac', 'windows', 'linux', 'ios', 'web']

const NAME = String.raw`(?:<anonymous>|[A-Za-z_$#][\w$#]*)`
/** A function as code names it: `Engine.run`, `new Store`, `async Object.<anonymous>`. Never a phrase. */
const FUNCTION = new RegExp(`^(?:async )?(?:new )?${NAME}(?:\\.${NAME}){0,5}$`)
/** WebKit's names for what runs in no function. */
const NO_FUNCTION = /^(?:|(?:global|module|eval) code)$/
const FILE = /^[\w.@+-]{1,80}\.(?:[cm]?js|jsx|tsx?|html)$/

/** `file:///Users/pat/x/out/main/index.js:12:34` as `index.js:12:34`; null for what is no place in a file. */
function placeOf(where: string): string | null {
  if (where === '<anonymous>' || where === '[native code]' || where === 'native') return 'native'
  const m = /^(.*?):(\d{1,9})(?::(\d{1,9}))?$/.exec(where.trim())
  if (!m) return null
  const file = m[1].split(/[?#]/)[0].split(/[\\/]/).pop() ?? ''
  // Node's own files are named without an ending: `node:internal/process/task_queues`.
  return FILE.test(file) || /^node:[\w/]{1,80}$/.test(m[1]) ? `${file}:${m[2]}${m[3] ? `:${m[3]}` : ''}` : null
}

/** One line of a stack, as Chromium and Node write it or as WebKit does, cut to what is code. Null for any other line: a message, above all. */
export function frameOf(line: string): string | null {
  const text = line.trim().slice(0, 1_000)
  const v8 = /^at (?:(.*?) \((.*)\)|(.*))$/.exec(text)
  const webkit = v8 ? null : /^([^@]*)@(.*)$/.exec(text)
  const where = v8 ? v8[2] ?? v8[3] : webkit?.[2]
  const place = where === undefined ? null : placeOf(where)
  if (!place) return null
  // `Object.save [as onClick]`: the first of the two is what the code calls it.
  const name = (v8 ? v8[1] ?? '' : webkit![1]).replace(/ \[as .*\]$/, '')
  if (FUNCTION.test(name)) return `${name.slice(0, 120)} ${place}`
  // An address in a message has an @ too: in WebKit's lines what stands before it is a name, or it is no frame.
  return v8 || NO_FUNCTION.test(name) ? `? ${place}` : null
}

export interface Crash { version: string; commit: string | null; platform: string; name: string; stack: string[] }

/** What was sent, down to what may be kept; null when it is no crash report. */
export function crashOf(body: unknown): Crash | null {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b !== 'object') return null
  const { version, commit, platform, name, stack } = b
  if (typeof version !== 'string' || !/^\d{1,5}(\.\d{1,7}){1,3}$/.test(version)) return null
  if (typeof platform !== 'string' || !PLATFORMS.includes(platform)) return null
  const frames = (typeof stack === 'string' ? stack : '').split('\n').map(frameOf).filter((f) => f !== null).slice(0, FRAMES_KEPT)
  return {
    version,
    commit: typeof commit === 'string' && /^[0-9a-f]{7,40}\+?$/i.test(commit) ? commit : null,
    platform,
    // `TypeError`, `RenderProcessGone`: one word that ends no sentence.
    name: typeof name === 'string' && /^[A-Z][A-Za-z0-9]{0,59}$/.test(name) ? name : 'Error',
    stack: frames,
  }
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
