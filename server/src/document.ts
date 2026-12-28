import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import type { Context } from 'hono'
import { noteEvents } from './events.js'

// An account's document on its way in and out: how large it may be, and packed or as it is.
//
// A device may send it packed (Content-Encoding: gzip), and is told so in every answer about the document (`takes`),
// so that one that never heard of packing goes on as it did, and one that has, talking to an older server, sends it
// as it is. Of a megabyte about a tenth goes over the line. The limit is of the document itself: a packed one is
// counted as it is unpacked, and unpacking stops at the limit.

/**
 * The most an account's document may come to, as the JSON a device sends. A day of heavy use adds about 16 kB, most of
 * it intervals on the desk: this is some five years of such days.
 */
export const STATE_LIMIT = 32 * 1024 * 1024

/** What this server understands, for a device to go by. */
export const TAKES = { gzip: true, bytes: STATE_LIMIT }

/** Shorter than this, packing saves nothing anybody would notice. */
const PACK_OVER = 16 * 1024

export const pack: (data: string) => Promise<Buffer> = promisify(gzip)
const unpackTo = promisify<Buffer, { maxOutputLength: number }, Buffer>(gunzip)
export const unpack = async (data: Buffer, most = STATE_LIMIT): Promise<string> => (await unpackTo(data, { maxOutputLength: most })).toString('utf8')

/** The words a request came with, unpacked if they were packed, or why they cannot be read. */
export async function bodyText(c: Context): Promise<{ text: string } | { status: 400 | 413 | 415; error: string }> {
  const encoding = (c.req.header('content-encoding') ?? 'identity').trim().toLowerCase()
  if (encoding === 'identity') return { text: await c.req.text() }
  if (encoding !== 'gzip') return { status: 415, error: 'Send it as gzip, or as it is.' }
  // Not in the try: past the body limit this throws, which is that one's to answer.
  const packed = Buffer.from(await c.req.arrayBuffer())
  try {
    return { text: await unpack(packed) }
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') return { status: 413, error: 'too-large' }
    return { status: 400, error: 'That is not gzip.' }
  }
}

const AT_ONCE = 4
let reading = 0
const waiting: (() => void)[] = []

/**
 * So many documents are unpacked and read at a time, and the others wait as they came. A few kilobytes can unpack to
 * the limit, and a hundred such at once would be all the memory there is.
 */
export async function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  if (reading >= AT_ONCE) await new Promise<void>((go) => waiting.push(go))
  else reading++
  try {
    return await fn()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else reading--
  }
}

/** Whether whoever asks reads gzip. */
const readsGzip = (accept: string | undefined) =>
  (accept ?? '').split(',').some((x) => {
    const [name, ...rest] = x.split(';').map((s) => s.trim().toLowerCase())
    return name === 'gzip' && !rest.some((r) => /^q=0(\.0*)?$/.test(r))
  })

/** An answer with the document in it. `state`: the document as the database writes it, which is JSON already. */
export async function answerWith(c: Context, status: 200 | 409, head: Record<string, unknown>, state: string | null) {
  const json = `${JSON.stringify({ ...head, takes: TAKES }).slice(0, -1)},"state":${state ?? 'null'}}`
  c.header('Content-Type', 'application/json')
  c.header('Vary', 'Accept-Encoding')
  if (json.length < PACK_OVER || !readsGzip(c.req.header('accept-encoding'))) return c.body(json, status)
  c.header('Content-Encoding', 'gzip')
  return c.body(new Uint8Array(await pack(json)), status)
}

/** A request's words as JSON, or null. A `c.req.json()` that is caught would hide the body limit as well. */
export function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** What of pg's a transaction here needs. */
export interface Db {
  query<T extends object = object>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}

/** Writes the document as this revision of the account's, inside the caller's transaction and its lock. `json`: as `stored` gives it. */
export async function writeDocument(db: Db, userId: string, revision: number, json: string, writer: string | null): Promise<number> {
  const bytes = Buffer.byteLength(json)
  await noteEvents(db, userId, json)
  await db.query(
    `INSERT INTO states (user_id, revision, state, device, bytes, updated_at) VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (user_id) DO UPDATE SET revision = EXCLUDED.revision, state = EXCLUDED.state, device = EXCLUDED.device, bytes = EXCLUDED.bytes, updated_at = now()`,
    [userId, revision, json, writer, bytes],
  )
  return bytes
}
