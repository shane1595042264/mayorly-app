import type Anthropic from '@anthropic-ai/sdk'
import type { AiProvider } from './detect'
import { anthropic, anthropicThinking, bearer, geminiHeaders, geminiThinking, isReasoning, ProviderError, refusedBy, viaSdk } from './providers'

// A question of the person's own to an AI, "ask AI, how far is the sun from Earth?" (MAYOR-89), in a conversation of its
// own: only its words go out, and nothing that is in Mayorly. The answer comes as it is written, looked up on the web
// where that is allowed. Each provider streams and searches in its own way; this is one shape for the four. A plan the
// person pays for goes another road (plans.ts), in the same shape.

/** The screen as it was when they asked, where they have said that it goes along. */
export interface Picture { type: 'image/jpeg' | 'image/png'; /** Base64. */ data: string }

export interface Asking {
  system: string
  /** What was asked and answered before, in the same window. */
  before: readonly { question: string; answer: string }[]
  question: string
  /** May look things up on the web. */
  web: boolean
  picture?: Picture | null
  /** One prompt of Mayorly's own, the clerk's: its instructions go as they are, with nothing about how to answer a person. */
  bare?: boolean
  /** Only one request has been budgeted, even if Claude pauses. */
  once?: boolean
}

/** What is told depends on whether it may look things up, and that on who is asked in the end. */
export type Question = Omit<Asking, 'system'> & { system(web: boolean): string }

export type AnswerBit =
  | { kind: 'text'; text: string }
  /** It looks something up. */
  | { kind: 'looks' }
  /** What it has written so far is no part of the answer: "Let me check." */
  | { kind: 'anew' }
  | { kind: 'source'; url: string; title: string }
  /** The search suggestions that come with what Google looked up: always shown beside the answer, as they are. */
  | { kind: 'shown'; html: string }

export interface Answered {
  inputTokens: number
  outputTokens: number
  searches: number
  /** How it ended: whole, too long, because it would not say more, or in the middle and nobody knows why. */
  end: 'whole' | 'long' | 'refused' | 'lost'
}

export type SeenUsage = Pick<Answered, 'inputTokens' | 'outputTokens' | 'searches'>

/** Longer than anybody reads in a small window. */
const MOST_TOKENS = 1_500
/** So many searches for one question. */
export const SEARCHES = 3
/** What it writes before the first of them is "Let me check", unless it is longer than this. */
const SHORT = 160
/** No sound of the provider for so long is no answer: before its first, and after. */
export const FIRST_MS = 20_000
export const IDLE_MS = 30_000

const reasons = (provider: AiProvider, model: string) => isReasoning(provider, model) || (provider === 'xai' && /^grok-(?:[4-9]|\d\d)/.test(model) && !/non-reasoning|-fast/.test(model))

/** A question has the same room for an answer however long the question. */
export function answerTokens(provider: AiProvider, model: string): number {
  if (provider === 'anthropic') return MOST_TOKENS + anthropicThinking(model).headroom
  return MOST_TOKENS + (provider === 'gemini' || reasons(provider, model) ? 4_096 : 0)
}

/** Gives up when nothing comes for too long, or when it is told to. */
export function watch(outer: AbortSignal, firstMs = FIRST_MS, idleMs = IDLE_MS) {
  const c = new AbortController()
  const late = () => c.abort(new ProviderError('other', 0, 'No answer in time'))
  const stop = () => c.abort(outer.reason)
  let timer = setTimeout(late, firstMs)
  if (outer.aborted) stop()
  else outer.addEventListener('abort', stop, { once: true })
  return {
    signal: c.signal,
    alive() {
      clearTimeout(timer)
      timer = setTimeout(late, idleMs)
    },
    over() {
      clearTimeout(timer)
      outer.removeEventListener('abort', stop)
    },
  }
}

type Json = Record<string, any>

/** The events of a stream of the web's own kind, each a piece of JSON. */
async function* events(url: string, headers: Record<string, string>, body: Json, signal: AbortSignal): AsyncGenerator<Json> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  } catch (err) {
    throw new ProviderError('other', 0, `Could not reach the provider: ${(err as Error).message}`)
  }
  if (!res.ok || !res.body) throw refusedBy(res.status, await res.text().catch(() => ''))
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const parts = rest.split(/\r?\n\r?\n/)
      rest = done ? '' : parts.pop()!
      for (const part of parts) {
        const data = part.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
        if (!data || data === '[DONE]') continue
        let x: Json
        try {
          x = JSON.parse(data) as Json
        } catch {
          continue
        }
        yield x
      }
      if (done) return
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}

/** The bits as a window shows them: no "Let me check" before a search, what was written in two goes as two paragraphs, and each source once. */
export function telling(tell: (b: AnswerBit) => void): (b: AnswerBit) => void {
  const seen = new Set<string>()
  let [wrote, looked, apart] = ['', false, false]
  return (b) => {
    if (b.kind === 'text') {
      // It was written in two goes, with a search between them: two paragraphs.
      if (apart && !b.text.trim()) return
      const text = apart && wrote ? `\n\n${b.text.trimStart()}` : b.text
      if (!text) return
      apart = false
      wrote += text
      return tell({ kind: 'text', text })
    }
    if (b.kind === 'looks') {
      if (!looked && wrote.trim() && wrote.length < SHORT) {
        wrote = ''
        tell({ kind: 'anew' })
      }
      looked = true
      apart = !!wrote.trim()
    }
    if (b.kind === 'source') {
      if (!/^https?:\/\//.test(b.url) || seen.has(b.url)) return
      seen.add(b.url)
    }
    tell(b)
  }
}

/** One question to one model. Every bit is told as it comes; it ends with what it took. */
export async function ask(provider: AiProvider, key: string, model: string, q: Asking, tell: (b: AnswerBit) => void, outer: AbortSignal, seen?: (usage: SeenUsage) => void): Promise<Answered> {
  const w = watch(outer)
  const on = telling(tell)
  try {
    if (provider === 'anthropic') return await viaSdk(() => askClaude(key, model, q, on, w, seen))
    if (provider === 'gemini') return await askGemini(key, model, q, on, w, seen)
    return await askResponses(provider, key, model, q, on, w, seen)
  } catch (err) {
    // It was given up here: why is known better than by whoever was cut off.
    if (w.signal.aborted && w.signal.reason instanceof ProviderError) throw w.signal.reason
    throw err
  } finally {
    w.over()
  }
}

type Watch = ReturnType<typeof watch>

async function askClaude(key: string, model: string, q: Asking, on: (b: AnswerBit) => void, w: Watch, seen?: (usage: SeenUsage) => void): Promise<Answered> {
  const t = anthropicThinking(model)
  const messages: Anthropic.MessageParam[] = [...q.before.flatMap((x): Anthropic.MessageParam[] => [{ role: 'user', content: x.question }, { role: 'assistant', content: x.answer }]), { role: 'user', content: q.picture ? [{ type: 'image', source: { type: 'base64', media_type: q.picture.type, data: q.picture.data } }, { type: 'text', text: q.question }] : q.question }]
  const sum: Answered = { inputTokens: 0, outputTokens: 0, searches: 0, end: 'lost' }
  for (let goes = 0; ; goes++) {
    let [turnIn, turnOut, turnSearches] = [0, 0, 0]
    const stream = (await anthropic(key, true)).messages.stream({
      model,
      max_tokens: answerTokens('anthropic', model),
      system: q.system,
      messages,
      ...(q.web ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: SEARCHES, allowed_callers: ['direct'] } satisfies Anthropic.WebSearchTool20250305] } : {}),
      ...(t.thinking ? { thinking: t.thinking } : {}),
      ...(t.effort ? { output_config: { effort: t.effort } } : {}),
    }, { signal: w.signal })
    for await (const e of stream) {
      w.alive()
      if (e.type === 'message_start') {
        const u = e.message.usage
        turnIn = u.input_tokens ?? 0
        turnOut = u.output_tokens ?? 0
        turnSearches = u.server_tool_use?.web_search_requests ?? 0
        seen?.({ inputTokens: sum.inputTokens + turnIn, outputTokens: sum.outputTokens + turnOut, searches: sum.searches + turnSearches })
      }
      if (e.type === 'message_delta') {
        const u = e.usage as { input_tokens?: number | null; output_tokens?: number | null; server_tool_use?: { web_search_requests?: number | null } | null } | undefined
        if (u?.input_tokens != null) turnIn = u.input_tokens
        if (u?.output_tokens != null) turnOut = u.output_tokens
        if (u?.server_tool_use?.web_search_requests != null) turnSearches = u.server_tool_use.web_search_requests
        seen?.({ inputTokens: sum.inputTokens + turnIn, outputTokens: sum.outputTokens + turnOut, searches: sum.searches + turnSearches })
      }
      if (e.type === 'content_block_start' && e.content_block.type === 'server_tool_use') on({ kind: 'looks' })
      if (e.type !== 'content_block_delta') continue
      if (e.delta.type === 'text_delta') on({ kind: 'text', text: e.delta.text })
      if (e.delta.type === 'citations_delta' && e.delta.citation.type === 'web_search_result_location') on({ kind: 'source', url: e.delta.citation.url, title: e.delta.citation.title ?? '' })
    }
    const m = await stream.finalMessage()
    sum.inputTokens += m.usage.input_tokens
    sum.outputTokens += m.usage.output_tokens
    sum.searches += m.usage.server_tool_use?.web_search_requests ?? 0
    seen?.({ inputTokens: sum.inputTokens, outputTokens: sum.outputTokens, searches: sum.searches })
    sum.end = m.stop_reason === 'max_tokens' || m.stop_reason === 'model_context_window_exceeded' ? 'long' : m.stop_reason === 'refusal' ? 'refused' : m.stop_reason === 'pause_turn' ? 'lost' : 'whole'
    // It stopped for a breath in a long search: it goes on from there.
    if (m.stop_reason !== 'pause_turn' || q.once || goes >= 2) return sum
    messages.push({ role: 'assistant', content: m.content })
  }
}

async function askGemini(key: string, model: string, q: Asking, on: (b: AnswerBit) => void, w: Watch, seen?: (usage: SeenUsage) => void): Promise<Answered> {
  const sum: Answered = { inputTokens: 0, outputTokens: 0, searches: 0, end: 'lost' }
  const body = {
    systemInstruction: { parts: [{ text: q.system }] },
    contents: [...q.before.flatMap((x) => [{ role: 'user', parts: [{ text: x.question }] }, { role: 'model', parts: [{ text: x.answer }] }]), { role: 'user', parts: [...(q.picture ? [{ inlineData: { mimeType: q.picture.type, data: q.picture.data } }] : []), { text: q.question }] }],
    ...(q.web ? { tools: [{ googleSearch: {} }] } : {}),
    generationConfig: { maxOutputTokens: answerTokens('gemini', model), thinkingConfig: geminiThinking(model) },
  }
  let html = ''
  for await (const e of events(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, geminiHeaders(key), body, w.signal)) {
    w.alive()
    if (e.error) throw refusedBy(Number(e.error.code) || 0, JSON.stringify(e))
    if (e.promptFeedback?.blockReason) return { ...sum, end: 'refused' }
    const c = e.candidates?.[0]
    for (const p of c?.content?.parts ?? []) if (!p.thought) on({ kind: 'text', text: String(p.text ?? '') })
    const g = c?.groundingMetadata
    for (const x of g?.groundingChunks ?? []) if (x?.web?.uri) on({ kind: 'source', url: String(x.web.uri), title: String(x.web.title ?? '') })
    if (g?.webSearchQueries?.length) sum.searches = g.webSearchQueries.length
    html = g?.searchEntryPoint?.renderedContent ?? html
    // Anything else is why it would not go on: SAFETY, RECITATION and their like.
    if (c?.finishReason) sum.end = c.finishReason === 'STOP' ? 'whole' : c.finishReason === 'MAX_TOKENS' ? 'long' : c.finishReason === 'OTHER' ? 'lost' : 'refused'
    if (e.usageMetadata) {
      sum.inputTokens = (e.usageMetadata.promptTokenCount ?? 0) + (e.usageMetadata.toolUsePromptTokenCount ?? 0)
      sum.outputTokens = (e.usageMetadata.candidatesTokenCount ?? 0) + (e.usageMetadata.thoughtsTokenCount ?? 0)
    }
    if (g?.webSearchQueries?.length || e.usageMetadata) seen?.({ inputTokens: sum.inputTokens, outputTokens: sum.outputTokens, searches: sum.searches })
  }
  if (html) on({ kind: 'shown', html })
  return sum
}

/** OpenAI's Responses, and xAI's, which is made after it. Not kept there (`store`). */
async function askResponses(provider: 'openai' | 'xai', key: string, model: string, q: Asking, on: (b: AnswerBit) => void, w: Watch, seen?: (usage: SeenUsage) => void): Promise<Answered> {
  // A Grok thinks hard unless it is told otherwise, and what it thinks takes of the room for the answer.
  const thinks = reasons(provider, model)
  const body = {
    model,
    stream: true,
    store: false,
    instructions: q.system,
    input: [...q.before.flatMap((x) => [{ role: 'user', content: x.question }, { role: 'assistant', content: x.answer }]), { role: 'user', content: q.picture ? [{ type: 'input_image', image_url: `data:${q.picture.type};base64,${q.picture.data}` }, { type: 'input_text', text: q.question }] : q.question }],
    ...(q.web ? { tools: [{ type: 'web_search' }] } : {}),
    ...(thinks ? { reasoning: { effort: 'low' } } : {}),
    max_output_tokens: answerTokens(provider, model),
  }
  const sum: Answered = { inputTokens: 0, outputTokens: 0, searches: 0, end: 'lost' }
  for await (const e of events(`https://api.${provider === 'openai' ? 'openai.com' : 'x.ai'}/v1/responses`, bearer(key), body, w.signal)) {
    w.alive()
    switch (e.type) {
      case 'response.output_text.delta':
        on({ kind: 'text', text: String(e.delta ?? '') })
        break
      case 'response.output_text.annotation.added':
        if (e.annotation?.type === 'url_citation' && e.annotation.url) on({ kind: 'source', url: String(e.annotation.url), title: String(e.annotation.title ?? '') })
        break
      case 'response.output_item.added':
        if (e.item?.type !== 'web_search_call') break
        sum.searches++
        seen?.({ inputTokens: sum.inputTokens, outputTokens: sum.outputTokens, searches: sum.searches })
        on({ kind: 'looks' })
        break
      case 'response.completed':
      case 'response.incomplete':
        sum.end = e.type === 'response.completed' ? 'whole' : e.response?.incomplete_details?.reason === 'content_filter' ? 'refused' : 'long'
        sum.inputTokens = e.response?.usage?.input_tokens ?? 0
        sum.outputTokens = e.response?.usage?.output_tokens ?? 0
        seen?.({ inputTokens: sum.inputTokens, outputTokens: sum.outputTokens, searches: sum.searches })
        return sum
      case 'response.failed':
      case 'error': {
        const { code, message } = (e.response?.error ?? e.error ?? e) as Json
        throw refusedBy(/rate_limit|quota/.test(String(code)) ? 429 : 500, JSON.stringify({ error: { message: `${message ?? 'It failed'}${code === 'insufficient_quota' ? ' (insufficient_quota)' : ''}` } }))
      }
    }
  }
  return sum
}
