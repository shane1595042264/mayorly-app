import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { pool } from './db.js'
import { requireAuth, type AuthVars } from './auth.js'
import { standingOf } from './admin.js'

// The clerk's free uses. A signed-in person without an AI key of their own gets FREE_AI_USES
// answers from Mayorly's own Gemini key (GEMINI_API_KEY), counted on their account; after that the
// app asks for a key of their own (and later a subscription). The client sends the same system and
// prompt it would send a provider, so the clerk's filing code is one path whoever pays. A use is
// counted before the call and given back when the call fails, so two devices at once cannot both
// spend the last one, and a failed answer costs nothing. An admin, and an email an admin made a
// member (admin.ts), files without the limit; their uses are still counted.

export const FREE_AI_USES = Number(process.env.FREE_AI_USES ?? 10)
const MODEL = process.env.HOUSE_AI_MODEL ?? 'gemini-2.5-flash-lite'
const KEY = () => process.env.GEMINI_API_KEY ?? ''
const TIMEOUT_MS = 20_000
const MAX_SYSTEM = 12_000
const MAX_PROMPT = 24_000
const MAX_TOKENS = 1_200

async function usedBy(userId: string): Promise<number> {
  const { rows } = await pool.query<{ ai_uses: number }>('SELECT ai_uses FROM users WHERE id = $1', [userId])
  return rows[0]?.ai_uses ?? 0
}

async function gemini(system: string, prompt: string, maxTokens: number) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY() },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens + 256, thinkingConfig: { thinkingBudget: 0 } },
    }),
  })
  const body = (await res.json().catch(() => null)) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
    error?: { message?: string }
  } | null
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${body?.error?.message?.slice(0, 200) ?? 'no answer'}`)
  return {
    text: (body?.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join(''),
    inputTokens: body?.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: body?.usageMetadata?.candidatesTokenCount ?? 0,
  }
}

export function mountAi(app: Hono<{ Variables: AuthVars }>) {
  app.get('/ai/allowance', requireAuth, async (c) => {
    const userId = c.get('userId')
    const { admin, unlimited } = await standingOf(userId)
    return c.json({ used: await usedBy(userId), limit: FREE_AI_USES, available: KEY() !== '', unlimited, admin })
  })

  app.post('/ai/generate', requireAuth, bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    if (!KEY()) return c.json({ error: 'Free AI is not set up on this server' }, 503)
    const body = (await c.req.json().catch(() => null)) as { system?: unknown; prompt?: unknown; maxTokens?: unknown } | null
    const system = typeof body?.system === 'string' ? body.system : ''
    const prompt = typeof body?.prompt === 'string' ? body.prompt : ''
    const maxTokens = typeof body?.maxTokens === 'number' ? Math.round(body.maxTokens) : 0
    if (!prompt || system.length > MAX_SYSTEM || prompt.length > MAX_PROMPT || maxTokens < 1 || maxTokens > MAX_TOKENS) return c.json({ error: 'Bad request' }, 400)
    const userId = c.get('userId')
    const { unlimited } = await standingOf(userId)
    const { rows } = await pool.query<{ ai_uses: number }>('UPDATE users SET ai_uses = ai_uses + 1 WHERE id = $1 AND ($3 OR ai_uses < $2) RETURNING ai_uses', [userId, FREE_AI_USES, unlimited])
    if (!rows[0]) return c.json({ error: 'The free AI uses are used up. Add your own AI key in Settings.', used: FREE_AI_USES, limit: FREE_AI_USES }, 402)
    try {
      const r = await gemini(system, prompt, maxTokens)
      return c.json({ ...r, model: MODEL, used: rows[0].ai_uses, limit: FREE_AI_USES, unlimited })
    } catch (err) {
      await pool.query('UPDATE users SET ai_uses = GREATEST(ai_uses - 1, 0) WHERE id = $1', [userId])
      console.error('[ai] free use failed:', err instanceof Error ? err.message : err)
      return c.json({ error: 'The AI did not answer. Try again in a moment.' }, 502)
    }
  })
}
