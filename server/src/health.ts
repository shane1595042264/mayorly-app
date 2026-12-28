import type { Hono } from 'hono'
import { pool } from './db.js'
import { faults } from './faults.js'
import type { AuthVars } from './auth.js'

// Whether the server is up. `/health` is Railway's, asked before a deploy goes live, and anybody's who watches from
// outside: 200 means that it runs and reaches the database. `/health/deep` is for somebody who looks: it writes a row
// as well, since a database whose disk is full reads as ever and takes nothing, and says how long that took.
// Neither says anything of anybody's.

/** Which commit this is, given at the deploy, or by Railway where it builds from GitHub itself. Null when nobody said. */
export function commitOf(env: Record<string, string | undefined> = process.env): string | null {
  const said = env.MAYORLY_COMMIT?.trim() || env.RAILWAY_GIT_COMMIT_SHA?.trim() || ''
  return /^[0-9a-f]{7,40}\+?$/i.test(said) ? said : null
}

export interface Deep {
  ok: boolean
  commit: string | null
  /** The write and the read of it together. */
  ms: number
  upSeconds: number
  /** Connections to the database: open, free, how many requests wait for one, and the most there may be. */
  pool: { open: number; free: number; waiting: number; most: number }
  /** Promises that failed with nobody waiting, since the start (faults.ts). */
  rejections: number
}

/** A database that has not answered by now is as good as gone. */
const PATIENCE_MS = 5_000
/** An answer is everybody's for this long: whoever asks a thousand times a second writes one row. */
const SHARED_MS = 5_000

async function look(): Promise<Deep> {
  const from = performance.now()
  let ok = false
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const beat = async () => {
      const { rows } = await pool.query<{ beats: string }>(
        `INSERT INTO heartbeat (id, beats, at) VALUES (1, 1, now()) ON CONFLICT (id) DO UPDATE SET beats = heartbeat.beats + 1, at = now() RETURNING beats`,
      )
      const { rows: read } = await pool.query<{ beats: string }>('SELECT beats FROM heartbeat WHERE id = 1')
      return Number(read[0]?.beats) >= Number(rows[0]?.beats)
    }
    ok = await Promise.race([beat(), new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(`no answer in ${PATIENCE_MS / 1000} s`)), PATIENCE_MS)))])
  } catch (err) {
    console.error('[health] the database:', err instanceof Error ? err.message : err)
  } finally {
    clearTimeout(timer)
  }
  return {
    ok,
    commit: commitOf(),
    ms: Math.round(performance.now() - from),
    upSeconds: Math.round(process.uptime()),
    pool: { open: pool.totalCount ?? 0, free: pool.idleCount ?? 0, waiting: pool.waitingCount ?? 0, most: pool.options?.max ?? 0 },
    rejections: faults.rejections,
  }
}

export function mountHealth(app: Hono<{ Variables: AuthVars }>) {
  app.get('/health', async (c) => {
    await pool.query('SELECT 1')
    return c.json({ ok: true, commit: commitOf() })
  })

  let last: { at: number; answer: Promise<Deep> } | null = null
  app.get('/health/deep', async (c) => {
    if (!last || Date.now() - last.at > SHARED_MS) last = { at: Date.now(), answer: look() }
    const deep = await last.answer
    c.header('Cache-Control', 'no-store')
    return c.json(deep, deep.ok ? 200 : 503)
  })
}
