import Anthropic from '@anthropic-ai/sdk'
import type { AiProvider } from './detect'

// The four providers behind one shape, for the desktop's main process and the phone alike: list the key's models, and answer one
// prompt. Anthropic goes through its SDK; the others through their HTTP APIs.
// Every call has a deadline and every failure becomes a ProviderError with a
// kind the key check and the settings page can act on.

const TIMEOUT_MS = 20_000

export type ProviderErrorKind = 'auth' | 'quota' | 'model' | 'rate' | 'other'

export class ProviderError extends Error {
  constructor(readonly kind: ProviderErrorKind, readonly status: number, message: string) {
    super(message)
    this.name = 'ProviderError'
  }
}

export interface GenerateInput {
  system: string
  prompt: string
  maxTokens: number
  /** Not sent a second time by itself when the provider is busy: the caller goes on to another. */
  once?: boolean
}

export interface GenerateResult {
  text: string
  inputTokens: number
  outputTokens: number
}

function classify(status: number, message: string): ProviderErrorKind {
  const m = message.toLowerCase()
  if (status === 401 || status === 403 || m.includes('api key not valid') || m.includes('invalid api key') || m.includes('incorrect api key') || m.includes('invalid x-api-key')) return 'auth'
  if (status === 402 || m.includes('credit balance') || m.includes('insufficient_quota') || m.includes('exceeded your current quota') || m.includes('billing')) return 'quota'
  if (status === 404 || m.includes('no longer available') || m.includes('does not exist') || m.includes('not found') || m.includes('not supported for generatecontent')) return 'model'
  if (status === 429) return 'rate'
  return 'other'
}

function providerMessage(body: unknown, fallback: string): string {
  const b = body as { error?: { message?: string } | string; message?: string } | null
  const msg = (typeof b?.error === 'string' ? b.error : b?.error?.message) ?? b?.message ?? fallback
  return String(msg).replace(/\s+/g, ' ').slice(0, 300)
}

async function call(url: string, init: RequestInit): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (err) {
    throw new ProviderError('other', 0, `Could not reach the provider: ${(err as Error).message}`)
  }
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  if (!res.ok) {
    const message = providerMessage(body, `HTTP ${res.status}`)
    throw new ProviderError(classify(res.status, message), res.status, message)
  }
  return body
}

const bearer = (key: string) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' })
const geminiHeaders = (key: string) => ({ 'x-goog-api-key': key, 'Content-Type': 'application/json' })
// On the phone the clerk runs in the app's web view, which the SDK treats as a browser. The key
// is the user's own and never leaves their device except to call Anthropic, so it is allowed there.
const anthropic = (key: string, once = false) => new Anthropic({ apiKey: key, timeout: TIMEOUT_MS, maxRetries: once ? 0 : 1, dangerouslyAllowBrowser: 'window' in globalThis })

/**
 * The clerk's calls are short JSON answers, so thinking is turned off where the model allows it.
 * Claude Sonnet 5.5 refuses `disabled` and takes `between_tools` (no tools here, so no thinking);
 * Claude Opus 5.5 and 5.6, Sonnet 5.6, Fable and Mythos always think, so they get low effort and room
 * to think in before the answer. Every other model takes `disabled`. Until 2026-12-07 the call sent nothing,
 * and Claude Sonnet 5's default thinking used up the 160-token budget: the answer was empty and
 * the line stayed in the tray.
 */
export function anthropicThinking(model: string): { thinking?: Anthropic.ThinkingConfigParam; effort?: 'low'; headroom: number } {
  if (/^claude-(opus-5-[5-9]|sonnet-5-[6-9]|fable|mythos)/.test(model)) return { effort: 'low', headroom: 4096 }
  if (/^claude-sonnet-5-5/.test(model)) return { thinking: { type: 'between_tools' }, headroom: 1024 }
  return { thinking: { type: 'disabled' }, headroom: 0 }
}

/** The SDK's typed errors, mapped to the same kinds as the HTTP providers. */
async function viaSdk<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw new ProviderError('auth', err.status ?? 401, err.message)
    if (err instanceof Anthropic.NotFoundError) throw new ProviderError('model', 404, err.message)
    if (err instanceof Anthropic.RateLimitError) throw new ProviderError('rate', 429, err.message)
    if (err instanceof Anthropic.APIError) throw new ProviderError(classify(err.status ?? 0, err.message), err.status ?? 0, err.message)
    throw new ProviderError('other', 0, err instanceof Error ? err.message : String(err))
  }
}

/** `once`: not asked a second time by itself, where somebody is waiting. */
export async function listModels(provider: AiProvider, key: string, once = false): Promise<string[]> {
  switch (provider) {
    case 'openai': {
      const b = (await call('https://api.openai.com/v1/models', { headers: bearer(key) })) as { data?: { id: string }[] }
      return (b.data ?? []).map((m) => m.id)
    }
    case 'xai': {
      const b = (await call('https://api.x.ai/v1/models', { headers: bearer(key) })) as { data?: { id: string }[] }
      return (b.data ?? []).map((m) => m.id)
    }
    case 'anthropic':
      return viaSdk(async () => {
        const ids: string[] = []
        for await (const m of anthropic(key, once).models.list({ limit: 100 })) ids.push(m.id)
        return ids
      })
    case 'gemini': {
      const b = (await call('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: geminiHeaders(key) })) as {
        models?: { name: string; supportedGenerationMethods?: string[] }[]
      }
      return (b.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace(/^models\//, ''))
    }
  }
}

/** Reasoning models spend hidden tokens before the visible answer. */
const isReasoning = (provider: AiProvider, model: string) =>
  (provider === 'openai' && /^(gpt-5|o\d)/.test(model)) || (provider === 'xai' && model.includes('grok-3-mini'))

// generateContent uses token budgets for 2.5 and thinking levels for 3 and later.
// Sending thinkingBudget to newer models produces a bare INVALID_ARGUMENT error.
// Unknown aliases use the model's default instead of guessing its generation.
function geminiThinking(model: string) {
  if (/^gemini-2\.5-pro(?:-|$)/.test(model)) return { thinkingBudget: 128 }
  if (/^gemini-2\.5-flash(?:-|$)/.test(model)) return { thinkingBudget: 0 }
  if (Number(model.match(/^gemini-(\d+)/)?.[1]) >= 3) {
    const minimal = /^gemini-3\.(?:1|5)-flash-lite(?:-|$)/.test(model)
    return { thinkingLevel: minimal ? 'minimal' : 'low' }
  }
  return undefined
}

export async function generate(provider: AiProvider, key: string, model: string, input: GenerateInput): Promise<GenerateResult> {
  switch (provider) {
    case 'openai':
    case 'xai': {
      const reasoning = isReasoning(provider, model)
      const url = provider === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://api.x.ai/v1/chat/completions'
      const b = (await call(url, {
        method: 'POST',
        headers: bearer(key),
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: input.system }, { role: 'user', content: input.prompt }],
          ...(provider === 'openai' ? { max_completion_tokens: input.maxTokens + (reasoning ? 1024 : 0) } : { max_tokens: input.maxTokens + (reasoning ? 1024 : 0) }),
          ...(reasoning ? { reasoning_effort: 'low' } : {}),
        }),
      })) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } }
      return { text: b.choices?.[0]?.message?.content ?? '', inputTokens: b.usage?.prompt_tokens ?? 0, outputTokens: b.usage?.completion_tokens ?? 0 }
    }
    case 'anthropic':
      return viaSdk(async () => {
        const t = anthropicThinking(model)
        const r = await anthropic(key, input.once).messages.create({
          model,
          max_tokens: input.maxTokens + t.headroom,
          system: input.system,
          messages: [{ role: 'user', content: input.prompt }],
          ...(t.thinking ? { thinking: t.thinking } : {}),
          ...(t.effort ? { output_config: { effort: t.effort } } : {}),
        })
        const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('')
        // A model that spent the whole budget thinking answers nothing: say so, so the caller
        // tries its next model instead of reading silence as "no idea".
        if (!text.trim()) throw new ProviderError('other', 200, `${model} returned no answer (${r.stop_reason ?? 'no stop reason'})`)
        return { text, inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens }
      })
    case 'gemini': {
      const b = (await call(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: geminiHeaders(key),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.system }] },
          contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
          generationConfig: { maxOutputTokens: input.maxTokens + 1024, thinkingConfig: geminiThinking(model) },
        }),
      })) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } }
      return {
        text: (b.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join(''),
        inputTokens: b.usageMetadata?.promptTokenCount ?? 0,
        // What it thinks before it answers is paid for as well.
        outputTokens: (b.usageMetadata?.candidatesTokenCount ?? 0) + (b.usageMetadata?.thoughtsTokenCount ?? 0),
      }
    }
  }
}
