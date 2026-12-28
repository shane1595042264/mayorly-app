import { createHash, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cut } from '../../src/core/format'
import { ToolError } from '../../src/shared/views'
import { requireAuth, type AuthVars } from './auth.js'
import { captureFrom } from './connector/account.js'
import { pool } from './db.js'
import { addressOf, limited, type Counts } from './limits.js'
import { writeNext } from './write.js'

// An address of the person's own that adds a task to their account: for a shortcut, a script, a mail rule, a form or a
// service that can call an address and nothing more. It carries its secret itself, as the calendar's does, and it can
// do one thing: put a line in, filed as Capture files it. It reads nothing, clears nothing and says nothing of what
// else there is, so somebody who found it could fill a tray and no more. docs/adding.md is how to use it.

const TOKEN = /^[A-Za-z0-9_-]{32}$/
const newToken = () => randomBytes(24).toString('base64url')
/** Lines by one address of theirs in ten minutes: a list pasted by a script goes through, a loop gone wrong does not. */
const LINES_MAX = 120
/** Knocks from one place in ten minutes, whichever address they try. */
const KNOCKS_MAX = 300
const lines: Counts = new Map()
const knocks: Counts = new Map()
const BODY_MAX = 128 * 1024
const NOTES_MAX = 2000

export interface Line { text: string; notes: string; from: string; id: string | null }

const text = (v: unknown, max: number) => (typeof v === 'string' ? cut(v.replace(/\r\n?/g, '\n').trim(), max) : typeof v === 'number' ? String(v) : '')

/**
 * What was sent, whichever way: `text` with `notes`, `url` and `from`, in JSON or as a form, or the line alone as plain
 * text. The names other services use for the same are taken too, since most let nobody choose. Null for nothing to add.
 */
export function lineOf(type: string, body: string): Line | null {
  let f: Record<string, unknown> = {}
  if (/json/i.test(type) || (!/form|plain/i.test(type) && /^\s*\{/.test(body))) {
    try {
      const v: unknown = JSON.parse(body)
      if (typeof v === 'string') f = { text: v }
      else if (v && typeof v === 'object' && !Array.isArray(v)) f = v as Record<string, unknown>
    } catch {
      return null
    }
  } else if (/x-www-form-urlencoded/i.test(type) && body.includes('=')) f = Object.fromEntries(new URLSearchParams(body))
  else {
    // The first line is the task and the rest its notes, as in a mail.
    const [first, ...rest] = body.replace(/\r\n?/g, '\n').trim().split('\n')
    f = { text: first, notes: rest.join('\n') }
  }
  const pick = (...names: string[]) => names.map((n) => f[n]).find((v) => (typeof v === 'string' && v.trim()) || typeof v === 'number')
  const line = text(pick('text', 'title', 'line', 'task', 'subject', 'content', 'name'), 500).replace(/\s+/g, ' ')
  if (!line) return null
  const url = text(pick('url', 'link'), 1000)
  const said = text(pick('notes', 'note', 'description', 'body'), NOTES_MAX)
  const web = /^https?:\/\/\S+$/i.test(url) && !said.includes(url) ? url : ''
  // The address last and whole: of a long note the end gives way, never the link.
  const notes = web ? [cut(said, NOTES_MAX - web.length - 1), web].filter(Boolean).join('\n') : said
  return { text: line, notes, from: text(pick('from', 'source', 'app'), 40).replace(/[^\p{L}\p{N} .&'-]/gu, '').replace(/\s+/g, ' ').trim(), id: text(pick('id'), 200) || null }
}

export function mountDoor(app: Hono<{ Variables: AuthVars }>) {
  app.get('/add/address', requireAuth, async (c) => {
    const { rows } = await pool.query<{ token: string }>('SELECT token FROM door_tokens WHERE user_id = $1', [c.get('userId')])
    return c.json({ token: rows[0]?.token ?? null })
  })
  /** The one there is, made now if there is none; with /rotate a new one, and the old address ends at once. */
  for (const fresh of [false, true]) {
    app.post(fresh ? '/add/address/rotate' : '/add/address', requireAuth, async (c) => {
      const { rows } = await pool.query<{ token: string }>(
        `INSERT INTO door_tokens (user_id, token) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET ${fresh ? 'token = EXCLUDED.token, created_at = now()' : 'token = door_tokens.token'}
         RETURNING token`,
        [c.get('userId'), newToken()],
      )
      return c.json({ token: rows[0].token })
    })
  }
  app.delete('/add/address', requireAuth, async (c) => {
    await pool.query('DELETE FROM door_tokens WHERE user_id = $1', [c.get('userId')])
    return c.json({ ok: true })
  })

  // Opened in a browser it says what it is for, and adds nothing: a preview of a link must never make a task. The same
  // for one that is not there, so nobody learns which are.
  app.get('/add/:token', (c) => c.text('This address adds a task to a Mayorly account. Send it a line with POST: {"text": "water the ferns tomorrow"}.\n'))

  app.post('/add/:token', bodyLimit({ maxSize: BODY_MAX, onError: (c) => c.json({ ok: false, error: 'Too long: 128 kB at most.' }, 413) }), async (c) => {
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), knocks, KNOCKS_MAX)) return c.json({ ok: false, error: 'Too many at once. Try again in a few minutes.' }, 429)
    const token = c.req.param('token')
    const { rows } = TOKEN.test(token) ? await pool.query<{ user_id: string }>('SELECT user_id FROM door_tokens WHERE token = $1', [token]) : { rows: [] }
    const user = rows[0]?.user_id
    if (!user) return c.json({ ok: false, error: 'There is no such address. Mayorly shows yours in Settings.' }, 404)
    if (limited(user, lines, LINES_MAX)) return c.json({ ok: false, error: 'Too many at once. Try again in a few minutes.' }, 429)
    const line = lineOf(c.req.header('content-type') ?? '', await c.req.text())
    if (!line) return c.json({ ok: false, error: 'Nothing to add: send the task as text.' }, 400)
    // Called twice with one id, as a service does that heard no answer, it is one task.
    const id = line.id && `add:${createHash('sha256').update(`${user}\n${line.id}`).digest('base64url').slice(0, 24)}`
    try {
      const filed = await writeNext(user, `connector:${line.from || 'your address'}`, (raw, now) => captureFrom(raw, line, id, now))
      return c.json({ ok: true, ...filed })
    } catch (err) {
      if (err instanceof ToolError) return c.json({ ok: false, error: err.message }, 409)
      throw err
    }
  })
}
