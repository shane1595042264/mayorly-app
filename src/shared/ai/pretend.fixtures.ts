import { vi } from 'vitest'
import { AiClerk } from './service'

// Every provider as its pages describe it, for tests: a clerk with keys of the ones named, and no network. What a question
// is answered with is up to the test; the clerk's own requests, and the checks of a key, are answered "ok" unless `other` says otherwise.

type Who = 'anthropic' | 'openai' | 'gemini' | 'xai'
export interface Call { who: Who; model: string; web: boolean; body: any }

const KEYS: Record<Who, string> = { gemini: `AQ.${'gemini_key'.repeat(5)}`, openai: `sk-proj-${'openaikey'.repeat(6)}`, anthropic: `sk-ant-api03-${'claudekey'.repeat(6)}`, xai: `xai-${'grokkey'.repeat(8)}` }
const MODELS: Record<Who, string[]> = { gemini: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], openai: ['gpt-6.2-sol', 'gpt-6-luna'], anthropic: ['claude-sonnet-5-6', 'claude-haiku-5-5'], xai: ['grok-4.7', 'grok-4-1-fast'] }

export const sse = (e: Record<string, unknown>) => `${e.type ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`
export const stream = (...parts: string[]) => new Response(parts.join(''), { headers: { 'Content-Type': 'text/event-stream' } })
/** A provider's refusal, as it words it. */
export const no = (who: Who, status: number, message: string, type = 'invalid_request_error') => Response.json(who === 'anthropic' ? { type: 'error', error: { type, message } } : { error: { code: status, message } }, { status })

const block = (index: number, content_block: object, ...deltas: object[]) => [sse({ type: 'content_block_start', index, content_block }), ...deltas.map((delta) => sse({ type: 'content_block_delta', index, delta })), sse({ type: 'content_block_stop', index })].join('')
export const claude = {
  start: sse({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 1 } } }),
  text: (index: number, ...pieces: string[]) => block(index, { type: 'text', text: '' }, ...pieces.map((t) => ({ type: 'text_delta', text: t }))),
  search: (index: number) => block(index, { type: 'server_tool_use', id: `s${index}`, name: 'web_search', input: {} }, { type: 'input_json_delta', partial_json: '{"query":"it"}' }),
  end: (stop_reason = 'end_turn') => sse({ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 30 } }) + sse({ type: 'message_stop' }),
  error: (type: string, message: string) => sse({ type: 'error', error: { type, message } }),
}
/** An answer, whole, in this provider's own way. */
export const says = (who: Who, ...text: string[]): Response =>
  who === 'anthropic' ? stream(claude.start, claude.text(0, ...text), claude.end())
  : who === 'gemini' ? stream(...text.map((t, i) => sse({ candidates: [{ content: { parts: [{ text: t }] }, ...(i === text.length - 1 ? { finishReason: 'STOP' } : {}) }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 40 } })))
  : stream(...text.map((delta) => sse({ type: 'response.output_text.delta', delta })), sse({ type: 'response.completed', response: { usage: { input_tokens: 90, output_tokens: 25 } } }))

export async function clerkWith(keys: Who[], say: (c: Call) => Response, other: (c: Call) => Response | null = () => null) {
  let checking = true
  const calls: Call[] = []
  const checks: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    const who: Who = url.includes('anthropic') ? 'anthropic' : url.includes('openai') ? 'openai' : url.includes('x.ai') ? 'xai' : 'gemini'
    if (/\/models(\?|$)/.test(url)) {
      const ids = MODELS[who]
      if (who === 'gemini') return Response.json({ models: ids.map((id) => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) })
      return Response.json({ data: ids.map((id) => ({ id, type: 'model', display_name: id, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: ids[0], last_id: ids.at(-1) })
    }
    const body = JSON.parse(String(init.body))
    const [model, what] = who === 'gemini' ? new URL(url).pathname.split('/').at(-1)!.split(':') : [body.model as string, '']
    const c: Call = { who, model, web: !!body.tools, body }
    if (who === 'gemini' ? what === 'streamGenerateContent' : who === 'anthropic' ? body.stream === true : url.endsWith('/responses')) {
      calls.push(c)
      return say(c)
    }
    if (!checking) checks.push(`${who} ${model}`)
    const r = checking ? null : other(c)
    if (r) return r
    if (who === 'gemini') return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
    if (who === 'anthropic') return Response.json({ id: 'm', type: 'message', role: 'assistant', model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } })
    return Response.json({ choices: [{ message: { content: 'ok' } }] })
  }))
  const clerk = new AiClerk({ load: () => null, available: () => true, save: () => {} } as never, () => {})
  for (const k of keys) await clerk.addKey(KEYS[k])
  checking = false
  return { clerk, calls, checks, asked: () => calls.map((c) => `${c.model}${c.web ? ' web' : ''}`) }
}
