import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Asking, Picture } from '../../src/shared/ai/answer'
import type { Premium } from '../../src/shared/premium'
import { standingOf } from './admin.js'
import { requireAuth, type AuthVars } from './auth.js'
import { jsonOf } from './document.js'
import { houseAnswers, houseReady, houseReads, plain, ShareUsed } from './house.js'
import { limited, type Counts } from './limits.js'
import { premiumFor, purseFor } from './premium.js'

// Mayorly's own AI (house.ts) for an account: the clerk's and voice's prompts, and a question of somebody's own. The
// client sends the same system and prompt it would send a provider, so its code is one path whoever pays.
//
// Only an account with Premium gets an answer here, whether or not Premium is on sale just now, and only out of its share
// (house.ts). Nothing that is asked or answered is written down.

/** A whole account goes along with a longer request (src/shared/more.ts). */
const MAX = { system: 40_000, prompt: 160_000, tokens: 4_000 }
/**
 * All of it together, in bytes. Makers charge more for each word of a very long one, from 200,000 tokens on, and a token is a
 * byte at the least: so that never happens. The account of somebody busy for years, in Chinese, is 80,000.
 */
const LONG = 150_000
const bytes = (...all: string[]) => all.reduce((n, s) => n + Buffer.byteLength(s), 0)
/** Of one account in a minute: more than anybody types or says. */
const A_MINUTE = 60
const QUESTIONS = 12
/** Questions at a time, of everybody: each holds a connection for as long as its answer is written. */
const AT_ONCE = 40
const BEFORE = 12
const PICTURE = 6 * 1024 * 1024

function refused(c: Context, premium: Premium) {
  const error = premium.via === 'trial' ? `${premium.on ? 'Too little is left of your trial for this' : 'Your trial is over'}. An AI of your own does it for free.`
    : !premium.on ? 'Mayorly\'s own AI is part of Premium'
      : 'This month\'s share of Mayorly\'s own AI is used up, or too little of it is left for this. It begins again on the 1st.'
  return c.json({ error, premium }, 402)
}

const text = (x: unknown, most: number) => (typeof x === 'string' && x.length <= most ? x : null)

/** A question as a client sends it, checked. */
function askingOf(x: Record<string, unknown> | null): (Asking & { how: 'quick' | 'better' }) | null {
  const system = text(x?.system, MAX.system), question = text(x?.question, 20_000)
  if (!system || !question?.trim() || bytes(system, question) > LONG) return null
  const before = (Array.isArray(x?.before) ? x.before : []).slice(-BEFORE).flatMap((b: Record<string, unknown>) => {
    const [q, a] = [text(b?.question, 20_000), text(b?.answer, 40_000)]
    return q && a ? [{ question: q, answer: a }] : []
  })
  // What was said longest ago goes first.
  while (bytes(system, question, ...before.flatMap((b) => [b.question, b.answer])) > LONG) before.shift()
  const p = x?.picture as Partial<Picture> | null | undefined
  const picture = p && (p.type === 'image/jpeg' || p.type === 'image/png') && typeof p.data === 'string' && /^[\w+/=]+$/.test(p.data) ? { type: p.type, data: p.data } : null
  return { system, question, before, web: x?.web === true, picture, how: x?.how === 'quick' ? 'quick' : 'better' }
}

export function mountAi(app: Hono<{ Variables: AuthVars }>) {
  const asks: Counts = new Map(), questions: Counts = new Map()
  let open = 0

  app.get('/ai/allowance', requireAuth, async (c) => {
    const userId = c.get('userId')
    const { admin, unlimited } = await standingOf(userId)
    return c.json({ used: 0, limit: 0, available: houseReady(), unlimited, admin })
  })

  app.post('/ai/generate', requireAuth, bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
    const userId = c.get('userId')
    const p = await premiumFor(userId)
    if (!p.on) return refused(c, p)
    if (!p.ai.ready) return c.json({ error: 'Mayorly has no AI of its own on this server' }, 503)
    if (limited(userId, asks, A_MINUTE, 60_000)) return c.json({ error: 'Too many at once. Try again in a minute.' }, 429)
    const body = jsonOf(await c.req.text()) as { system?: unknown; prompt?: unknown; maxTokens?: unknown } | null
    const system = text(body?.system ?? '', MAX.system), prompt = text(body?.prompt, MAX.prompt)
    const maxTokens = typeof body?.maxTokens === 'number' ? Math.round(body.maxTokens) : 0
    if (system === null || !prompt || bytes(system, prompt) > LONG || maxTokens < 1 || maxTokens > MAX.tokens) return c.json({ error: 'Bad request' }, 400)
    try {
      const { provider: _, ...r } = await houseReads({ system, prompt, maxTokens }, 'lines', purseFor(userId, p))
      return c.json({ ...r, used: 0, limit: 0, unlimited: !p.ai.limit })
    } catch (err) {
      if (err instanceof ShareUsed) return refused(c, p)
      console.error('[ai] no answer:', err instanceof Error ? plain(err.message) : err)
      return c.json({ error: 'The AI did not answer. Try again in a moment.' }, 502)
    }
  })

  // "Ask AI" for somebody with no plan of their own: the answer as it is written, a line of JSON for each bit of it
  // (AnswerBit in src/shared/ai/answer.ts), then one with how it ended.
  app.post('/ai/ask', requireAuth, bodyLimit({ maxSize: PICTURE }), async (c) => {
    const userId = c.get('userId')
    const p = await premiumFor(userId)
    if (!p.on) return refused(c, p)
    if (!p.ai.ready) return c.json({ error: 'Mayorly has no AI of its own on this server' }, 503)
    if (limited(userId, questions, QUESTIONS, 60_000)) return c.json({ error: 'Too many at once. Try again in a minute.' }, 429)
    const q = askingOf(jsonOf(await c.req.text()) as Record<string, unknown> | null)
    if (!q) return c.json({ error: 'Bad request' }, 400)
    if (open >= AT_ONCE) return c.json({ error: 'Too busy just now. Try again in a moment.' }, 503)
    open++
    // Whether there is enough left is known once a model is chosen, so the first bit of the answer is waited for.
    let start!: (ok: boolean) => void
    const ready = new Promise<boolean>((resolve) => { start = resolve })
    const stop = new AbortController()
    const body = new ReadableStream<Uint8Array>({
      cancel: () => stop.abort(),
      async start(out) {
        const encoder = new TextEncoder()
        const line = <T extends { kind: string }>(x: T) => {
          if (x.kind !== 'by') start(true)
          if (!stop.signal.aborted) out.enqueue(encoder.encode(`${JSON.stringify(x)}\n`))
        }
        try {
          const { end, model, inputTokens, outputTokens, searches } = await houseAnswers(q, q.how, line, stop.signal, purseFor(userId, p))
          line({ kind: 'end', end, model, inputTokens, outputTokens, searches })
        } catch (err) {
          if (err instanceof ShareUsed) start(false)
          else if (!stop.signal.aborted) {
            console.error('[ai] a question got no answer:', err instanceof Error ? plain(err.message) : err)
            line({ kind: 'failed', error: 'The AI did not answer. Try again in a moment.' })
          }
        } finally {
          start(false)
          open--
          if (!stop.signal.aborted) out.close()
        }
      },
    })
    if (!await ready) return refused(c, p)
    c.header('Content-Type', 'application/x-ndjson')
    c.header('Cache-Control', 'no-store')
    // Railway's edge would otherwise keep it until there is enough to send.
    c.header('X-Accel-Buffering', 'no')
    return c.body(body)
  })
}
