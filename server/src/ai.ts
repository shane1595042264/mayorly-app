import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import type { Asking, Picture } from '../../src/shared/ai/answer'
import { costMicroUsd } from '../../src/shared/ai/catalog'
import { standingOf } from './admin.js'
import { requireAuth, type AuthVars } from './auth.js'
import { pool } from './db.js'
import { jsonOf } from './document.js'
import { houseAnswers, houseReady, houseReads } from './house.js'
import { limited, type Counts } from './limits.js'
import { premiumFor, spend } from './premium.js'
import { selling } from './stripe.js'

// Mayorly's own AI (house.ts) for an account: the clerk's and voice's prompts, and a question of somebody's own. The
// client sends the same system and prompt it would send a provider, so its code is one path whoever pays.
//
// With Premium (premium.ts) an account has a share of it each month, counted by what the answers cost. Without, and only
// while Premium is not on sale, a signed-in person gets FREE_AI_USES filings, counted on their account: a use is counted
// before the call and given back when it fails, so two devices at once cannot both spend the last one. An admin, and an
// email an admin made a member (admin.ts), has Premium without a limit. Nothing that is asked or answered is written down.

export const FREE_AI_USES = Number(process.env.FREE_AI_USES ?? 10)
/** Premium's prompts may be longer: a whole account goes along with a longer request (src/shared/more.ts). */
const MAX = { system: 40_000, prompt: 160_000, tokens: 4_000 }
const MAX_FREE = { system: 12_000, prompt: 24_000, tokens: 1_200 }
/** What a search of the web costs beside the answer, in millionths of a dollar. */
const SEARCH_COST = 14_000
/** Of one account in a minute: more than anybody types or says. */
const A_MINUTE = 60
const QUESTIONS = 12
/** Questions at a time, of everybody: each holds a connection for as long as its answer is written. */
const AT_ONCE = 40
const BEFORE = 12
const PICTURE = 6 * 1024 * 1024

async function freeUsed(userId: string): Promise<number> {
  const { rows } = await pool.query<{ ai_uses: number }>('SELECT ai_uses FROM users WHERE id = $1', [userId])
  return rows[0]?.ai_uses ?? 0
}

const text = (x: unknown, most: number) => (typeof x === 'string' && x.length <= most ? x : null)

/** A question as a client sends it, checked. */
function askingOf(x: Record<string, unknown> | null): (Asking & { how: 'quick' | 'better' }) | null {
  const system = text(x?.system, MAX.system), question = text(x?.question, 20_000)
  if (!system || !question?.trim()) return null
  const before = (Array.isArray(x?.before) ? x.before : []).slice(-BEFORE).flatMap((b: Record<string, unknown>) => {
    const [q, a] = [text(b?.question, 20_000), text(b?.answer, 40_000)]
    return q && a ? [{ question: q, answer: a }] : []
  })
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
    return c.json({ used: await freeUsed(userId), limit: selling() ? 0 : FREE_AI_USES, available: houseReady(), unlimited, admin })
  })

  /** Whether this account's Premium still has something of the month; the answer to give when not. */
  const may = async (c: Context<{ Variables: AuthVars }>) => {
    const p = await premiumFor(c.get('userId'))
    if (!p.on) return { p, no: c.json({ error: 'This is part of Premium', premium: p }, 402) }
    if (p.ai.limit && p.ai.used >= p.ai.limit) return { p, no: c.json({ error: 'This month\'s share of Mayorly\'s own AI is used up. It begins again on the 1st.', premium: p }, 402) }
    return { p, no: null }
  }

  app.post('/ai/generate', requireAuth, bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
    if (!houseReady()) return c.json({ error: 'Mayorly has no AI of its own on this server' }, 503)
    const userId = c.get('userId')
    if (limited(userId, asks, A_MINUTE, 60_000)) return c.json({ error: 'Too many at once. Try again in a minute.' }, 429)
    const body = jsonOf(await c.req.text()) as { system?: unknown; prompt?: unknown; maxTokens?: unknown } | null
    const { p, no } = await may(c)
    const most = p.on ? MAX : MAX_FREE
    const system = text(body?.system ?? '', most.system), prompt = text(body?.prompt, most.prompt)
    const maxTokens = typeof body?.maxTokens === 'number' ? Math.round(body.maxTokens) : 0
    if (system === null || !prompt || maxTokens < 1 || maxTokens > most.tokens) return c.json({ error: 'Bad request' }, 400)

    if (p.on || selling()) {
      if (no) return no
      try {
        const { provider, ...r } = await houseReads({ system, prompt, maxTokens })
        await spend(userId, costMicroUsd(provider, r.model, r.inputTokens, r.outputTokens))
        const { unlimited } = await standingOf(userId)
        return c.json({ ...r, used: await freeUsed(userId), limit: selling() ? 0 : FREE_AI_USES, unlimited })
      } catch (err) {
        console.error('[ai] no answer:', err instanceof Error ? err.message : err)
        return c.json({ error: 'The AI did not answer. Try again in a moment.' }, 502)
      }
    }

    const { rows } = await pool.query<{ ai_uses: number }>('UPDATE users SET ai_uses = ai_uses + 1 WHERE id = $1 AND ai_uses < $2 RETURNING ai_uses', [userId, FREE_AI_USES])
    if (!rows[0]) return c.json({ error: `The ${FREE_AI_USES} free AI uses are used up. Sign in to your Claude or ChatGPT on a computer, on the AI tab, and the clerk files on that.`, used: FREE_AI_USES, limit: FREE_AI_USES }, 402)
    try {
      const { provider: _, ...r } = await houseReads({ system, prompt, maxTokens })
      return c.json({ ...r, used: rows[0].ai_uses, limit: FREE_AI_USES, unlimited: false })
    } catch (err) {
      await pool.query('UPDATE users SET ai_uses = GREATEST(ai_uses - 1, 0) WHERE id = $1', [userId])
      console.error('[ai] free use failed:', err instanceof Error ? err.message : err)
      return c.json({ error: 'The AI did not answer. Try again in a moment.' }, 502)
    }
  })

  // "Ask AI" for somebody with no plan of their own: the answer as it is written, a line of JSON for each bit of it
  // (AnswerBit in src/shared/ai/answer.ts), then one with how it ended.
  app.post('/ai/ask', requireAuth, bodyLimit({ maxSize: PICTURE }), async (c) => {
    if (!houseReady()) return c.json({ error: 'Mayorly has no AI of its own on this server' }, 503)
    const userId = c.get('userId')
    if (limited(userId, questions, QUESTIONS, 60_000)) return c.json({ error: 'Too many at once. Try again in a minute.' }, 429)
    const q = askingOf(jsonOf(await c.req.text()) as Record<string, unknown> | null)
    if (!q) return c.json({ error: 'Bad request' }, 400)
    const { no } = await may(c)
    if (no) return no
    if (open >= AT_ONCE) return c.json({ error: 'Too busy just now. Try again in a moment.' }, 503)
    open++
    c.header('Content-Type', 'application/x-ndjson')
    c.header('Cache-Control', 'no-store')
    // Railway's edge would otherwise keep it until there is enough to send.
    c.header('X-Accel-Buffering', 'no')
    return stream(c, async (out) => {
      const stop = new AbortController()
      out.onAbort(() => stop.abort())
      let last: Promise<unknown> = Promise.resolve()
      const line = (x: unknown) => { last = last.then(() => out.write(`${JSON.stringify(x)}\n`)) }
      try {
        const r = await houseAnswers(q, q.how, line, stop.signal)
        await spend(userId, costMicroUsd(r.provider, r.model, r.inputTokens, r.outputTokens) + r.searches * SEARCH_COST)
        line({ kind: 'end', end: r.end, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, searches: r.searches })
      } catch (err) {
        if (!stop.signal.aborted) {
          console.error('[ai] a question got no answer:', err instanceof Error ? err.message : err)
          line({ kind: 'failed', error: 'The AI did not answer. Try again in a moment.' })
        }
      } finally {
        open--
        await last.catch(() => {})
      }
    })
  })
}
