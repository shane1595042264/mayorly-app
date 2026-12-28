import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { kept } from './addresses.js'
import { PUBLIC_URL } from './connector/oauth.js'
import { pool } from './db.js'
import { noted } from './events.js'
import { onTell } from './live.js'
import { mayCall, refusalOf, send } from './outgoing.js'

// The addresses that hear of what changed on somebody's list, one a token of the API (api.ts). What to say is noted with
// the write itself (events.ts); here it is sent, signed, one after another and in order. One that does not take a message
// is tried again, later each time, and nothing newer goes there before it. After a day of that it is given up, which
// Settings says beside the token, where it can be turned on again.

/** After each try that failed. Past the last it goes on every two hours, for a day in all. */
const LATER_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000]
const GIVE_UP_MS = 86_400_000
/** Addresses called at the same moment; the others have their turn with the next look. */
const AT_ONCE = 10
const LOOK_MS = 30_000

/** Where a request goes out, for the tests to put a server of their own there. */
export const wire = { send }

export const newSecret = () => `mhs_${randomBytes(32).toString('base64url')}`

/**
 * What a message is signed with, so that whoever hears it knows that it came from here and when: the time and the body
 * under the secret that only the two of them have. As Stripe and others do it, so what people have for that fits.
 */
export function signature(secret: string, body: string, at = Date.now()): string {
  const t = Math.floor(at / 1000)
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`
}

const post = (url: string, secret: string, id: string, body: string) =>
  wire.send(url, { 'Content-Type': 'application/json', 'User-Agent': `Mayorly-Webhooks/1 (+${PUBLIC_URL})`, 'Mayorly-Delivery': id, 'Mayorly-Signature': signature(secret, body) }, body)

// ---- Turning one on and off ----

/**
 * A token's address from now on, with a new secret, seen once. It is asked at once whether it hears: what it said is
 * told, and it is kept either way, since whoever set it may be about to put something there.
 */
export async function setHook(userId: string, tokenId: string, typed: string): Promise<{ secret: string; heard: string | null } | { why: string } | null> {
  const to = mayCall(typed, new URL(PUBLIC_URL).hostname)
  if ('why' in to) return to
  const secret = newSecret()
  const { rows } = await pool.query(
    `UPDATE api_tokens SET hook_url = $3, hook_secret = $4, hook_heard_at = NULL, hook_failing_since = NULL, hook_error = NULL, hook_next_at = NULL, hook_ended_at = NULL
     WHERE id = $1 AND user_id = $2 RETURNING id`, [tokenId, userId, to.url, kept.seal(secret)])
  if (!rows.length) return null
  // What waited was for the one before.
  await pool.query('DELETE FROM hook_events WHERE token_id = $1', [tokenId])
  const id = randomUUID()
  return { secret, heard: refusalOf(await post(to.url, secret, id, JSON.stringify({ id, at: new Date().toISOString(), ping: true, events: [] }))) }
}

export async function dropHook(userId: string, tokenId: string): Promise<boolean> {
  const { rows } = await pool.query(
    `UPDATE api_tokens SET hook_url = NULL, hook_secret = NULL, hook_heard_at = NULL, hook_failing_since = NULL, hook_error = NULL, hook_next_at = NULL, hook_ended_at = NULL
     WHERE id = $1 AND user_id = $2 RETURNING id`, [tokenId, userId])
  if (rows.length) await pool.query('DELETE FROM hook_events WHERE token_id = $1', [tokenId])
  return rows.length > 0
}

/** One that was given up, or that waits for its next try, is tried now, with the secret it has. What it missed while it was given up is not sent. */
export async function wakeHook(userId: string, tokenId: string): Promise<{ heard: string | null } | null> {
  const { rows } = await pool.query<{ hook_url: string; hook_secret: string }>(
    `UPDATE api_tokens SET hook_failing_since = NULL, hook_error = NULL, hook_next_at = NULL, hook_ended_at = NULL
     WHERE id = $1 AND user_id = $2 AND hook_url IS NOT NULL RETURNING hook_url, hook_secret`, [tokenId, userId])
  const secret = rows[0] && kept.open(rows[0].hook_secret)
  if (!rows[0] || !secret) return null
  const id = randomUUID()
  const heard = refusalOf(await post(rows[0].hook_url, secret, id, JSON.stringify({ id, at: new Date().toISOString(), ping: true, events: [] })))
  begin(tokenId)
  return { heard }
}

// ---- Sending ----

let stopping = false
const busy = new Map<string, Promise<void>>()

/** Sends what waits for one address until nothing does, or until it does not take one. */
async function deliver(tokenId: string): Promise<void> {
  while (!stopping) {
    const { rows } = await pool.query<{ id: string; body: string; tries: number; hook_url: string; hook_secret: string }>(
      `SELECT e.id, e.body, e.tries, t.hook_url, t.hook_secret FROM api_tokens t JOIN hook_events e ON e.token_id = t.id
       WHERE t.id = $1 AND t.hook_url IS NOT NULL AND t.hook_ended_at IS NULL AND (t.hook_next_at IS NULL OR t.hook_next_at <= now())
       ORDER BY e.n LIMIT 1`, [tokenId])
    const e = rows[0]
    if (!e) return
    const secret = kept.open(e.hook_secret)
    const said = secret === null ? { why: 'Its secret is lost. Set the address again.' } : await post(e.hook_url, secret, e.id, e.body)
    const why = refusalOf(said)
    // Whoever changed the address meanwhile began anew: this one says nothing of that.
    const ours = [tokenId, e.hook_url, e.hook_secret]
    if (why === null) {
      await pool.query('DELETE FROM hook_events WHERE id = $1', [e.id])
      await pool.query('UPDATE api_tokens SET hook_heard_at = now(), hook_failing_since = NULL, hook_error = NULL, hook_next_at = NULL WHERE id = $1 AND hook_url = $2 AND hook_secret = $3', ours)
      continue
    }
    // 410 is the word for "never again", and one whose secret nobody can open will never be better.
    const over = secret === null || ('status' in said && said.status === 410)
    const wait = LATER_MS[Math.min(e.tries, LATER_MS.length - 1)]
    const { rows: now } = await pool.query<{ ended: boolean }>(
      `UPDATE api_tokens SET hook_error = $4, hook_failing_since = COALESCE(hook_failing_since, now()), hook_next_at = now() + $5 * interval '1 millisecond',
         hook_ended_at = CASE WHEN $6 OR hook_failing_since < now() - $7 * interval '1 millisecond' THEN now() END
       WHERE id = $1 AND hook_url = $2 AND hook_secret = $3 RETURNING hook_ended_at IS NOT NULL AS ended`, [...ours, why, wait, over, GIVE_UP_MS])
    if (now[0]?.ended) {
      await pool.query('DELETE FROM hook_events WHERE token_id = $1', [tokenId])
      console.log(`[hooks] ${tokenId} is given up`)
    } else await pool.query('UPDATE hook_events SET tries = tries + 1 WHERE id = $1', [e.id])
    return
  }
}

function begin(tokenId: string) {
  if (stopping || busy.has(tokenId) || busy.size >= AT_ONCE) return
  const job = deliver(tokenId)
    .catch((err) => console.error('[hooks] could not send:', err instanceof Error ? err.message : err))
    .finally(() => void busy.delete(tokenId))
  busy.set(tokenId, job)
}

/** Whatever is due, of one account or of all. */
export async function look(userId: string | null = null): Promise<void> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT t.id FROM api_tokens t WHERE ($1::uuid IS NULL OR t.user_id = $1) AND t.hook_url IS NOT NULL AND t.hook_ended_at IS NULL AND (t.hook_next_at IS NULL OR t.hook_next_at <= now())
     AND EXISTS (SELECT 1 FROM hook_events e WHERE e.token_id = t.id) ORDER BY t.hook_next_at NULLS FIRST LIMIT $2`, [userId, AT_ONCE * 2])
  for (const r of rows) begin(r.id)
}
const looked = (userId: string | null) => void look(userId).catch((err) => console.error('[hooks] could not look:', err instanceof Error ? err.message : err))

// Told as soon as the write is through, whoever made it (live.ts).
onTell.push((userId) => {
  if (noted.delete(userId)) looked(userId)
})

let timer: NodeJS.Timeout | null = null
export function startHooks(): void {
  timer ??= setInterval(() => looked(null), LOOK_MS).unref()
  looked(null)
}

/** The server is going down: what is on the wire is waited for, and nothing else is begun. What is left goes out when it is up again. */
export async function settleHooks(): Promise<void> {
  stopping = true
  if (timer) clearInterval(timer)
  await Promise.all(busy.values())
}

/** Until nothing is being sent, for the tests. */
export const sent = async () => { while (busy.size) await Promise.all(busy.values()) }
