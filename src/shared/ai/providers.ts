import type Anthropic from '@anthropic-ai/sdk'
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
/** Why nobody answered, where that is a matter of what is paid for (402), Mayorly's own AI and its share above all: in the words it was refused with. */
export const shareUp = (err: unknown): string | null => (err instanceof ProviderError && err.status === 402 ? err.message : null)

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

/** What a provider's refusal says, as one of ours. */
export function refusedBy(status: number, text: string): ProviderError {
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // Its words as they are.
  }
  const message = providerMessage(body, `HTTP ${status}`)
  return new ProviderError(classify(status, message), status, message)
}

async function call(url: string, init: RequestInit): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (err) {
    throw new ProviderError('other', 0, `Could not reach the provider: ${(err as Error).message}`)
  }
  const text = await res.text()
  if (!res.ok) throw refusedBy(res.status, text)
  try {
    return text ? JSON.parse(text) : null
  } catch {
    return text
  }
}

export const bearer = (key: string) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' })
export const geminiHeaders = (key: string) => ({ 'x-goog-api-key': key, 'Content-Type': 'application/json' })
/** Anthropic's library, fetched with the first question to it: a third of a page that mostly never asks one. */
let sdk: typeof Anthropic | null = null
// On the phone the clerk runs in the app's web view, which the SDK treats as a browser. The key
// is the user's own and never leaves their device except to call Anthropic, so it is allowed there.
export const anthropic = async (key: string, once = false): Promise<Anthropic> => new (sdk ??= (await import('@anthropic-ai/sdk')).default)({ apiKey: key, timeout: TIMEOUT_MS, maxRetries: once ? 0 : 1, dangerouslyAllowBrowser: 'window' in globalThis })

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

/** What a failure told in the middle of a stream, which began with a 200, would have been as an answer of its own. */
const TOLD: Record<string, number> = {
  invalid_request_error: 400, authentication_error: 401, billing_error: 402, permission_error: 403, not_found_error: 404, request_too_large: 413, rate_limit_error: 429, api_error: 500, timeout_error: 504, overloaded_error: 529,
}
/** The SDK's typed errors, mapped to the same kinds as the HTTP providers. Its own message is the whole of the answer as JSON: the provider's words are in there. */
export async function viaSdk<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof ProviderError) throw err
    if (!sdk || !(err instanceof sdk.APIError)) throw new ProviderError('other', 0, err instanceof Error ? err.message : String(err))
    const told = (err.error as { error?: { type?: string; message?: string } } | undefined)?.error
    const status = err.status ?? (told ? TOLD[told.type ?? ''] ?? 500 : 0)
    const message = told?.message?.replace(/\s+/g, ' ').slice(0, 300) || err.message
    if (err instanceof sdk.AuthenticationError || err instanceof sdk.PermissionDeniedError) throw new ProviderError('auth', status, message)
    if (status === 404) throw new ProviderError('model', 404, message)
    const kind = classify(status, message)
    throw new ProviderError(status === 429 && kind === 'other' ? 'rate' : kind, status, message)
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
        for await (const m of (await anthropic(key, once)).models.list({ limit: 100 })) ids.push(m.id)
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
export const isReasoning = (provider: AiProvider, model: string) =>
  (provider === 'openai' && /^(gpt-[5-9]|o\d)/.test(model)) || (provider === 'xai' && model.includes('grok-3-mini'))
/** The least a model thinks before a short answer: the smaller ones of GPT-6 need not at all. */
const leastEffort = (model: string) => (/^gpt-6(?:-luna|\.1-terra)/.test(model) ? 'none' : 'low')

// generateContent uses token budgets for 2.5 and thinking levels for 3 and later.
// Sending thinkingBudget to newer models produces a bare INVALID_ARGUMENT error.
// Unknown aliases use the model's default instead of guessing its generation.
export function geminiThinking(model: string) {
  if (/^gemini-2\.5-pro(?:-|$)/.test(model)) return { thinkingBudget: 128 }
  if (/^gemini-2\.5-flash(?:-|$)/.test(model)) return { thinkingBudget: 0 }
  if (Number(model.match(/^gemini-(\d+)/)?.[1]) >= 3) {
    const minimal = /^gemini-3\.(?:1|5)-flash-lite(?:-|$)/.test(model)
    return { thinkingLevel: minimal ? 'minimal' : 'low' }
  }
  return undefined
}

/** The limit on the wire includes room for what the model thinks. */
export function generateTokens(provider: AiProvider, model: string, input: GenerateInput): number {
  if (provider === 'anthropic') return input.maxTokens + anthropicThinking(model).headroom
  return input.maxTokens + (provider === 'gemini' || isReasoning(provider, model) ? 1024 : 0)
}

export async function generate(provider: AiProvider, key: string, model: string, input: GenerateInput): Promise<GenerateResult> {
  const limit = generateTokens(provider, model, input)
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
          ...(provider === 'openai' ? { max_completion_tokens: limit } : { max_tokens: limit }),
          ...(reasoning ? { reasoning_effort: leastEffort(model) } : {}),
        }),
      })) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } }
      return { text: b.choices?.[0]?.message?.content ?? '', inputTokens: b.usage?.prompt_tokens ?? 0, outputTokens: b.usage?.completion_tokens ?? 0 }
    }
    case 'anthropic':
      return viaSdk(async () => {
        const t = anthropicThinking(model)
        const r = await (await anthropic(key, input.once)).messages.create({
          model,
          max_tokens: limit,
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
          generationConfig: { maxOutputTokens: limit, thinkingConfig: geminiThinking(model) },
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
