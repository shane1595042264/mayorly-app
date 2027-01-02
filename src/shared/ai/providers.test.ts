import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectProvider } from './detect'
import { anthropicThinking, generate, generateTokens, listModels } from './providers'

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['gemini', 'gemini-2.5-flash', 1184], ['anthropic', 'claude-opus-5-5', 4256],
  ['openai', 'gpt-4.1', 160], ['openai', 'gpt-5-mini', 1184], ['xai', 'grok-3-mini', 1184], ['xai', 'grok-4', 160],
] as const)('sends exactly the output budget for %s %s', async (provider, model, limit) => {
  const input = { system: 's', prompt: 'p', maxTokens: 160 }
  expect(generateTokens(provider, model, input)).toBe(limit)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } })))
  await generate(provider, 'dummy', model, input)
  const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))
  expect(body.max_tokens ?? body.max_completion_tokens ?? body.generationConfig.maxOutputTokens).toBe(limit)
})

describe('Gemini generation settings', () => {
  it.each([
    ['gemini-3.5-flash-lite', { thinkingLevel: 'minimal' }],
    ['gemini-3.1-flash-lite-preview', { thinkingLevel: 'minimal' }],
    ['gemini-3.8-flash', { thinkingLevel: 'low' }],
    ['gemini-3.1-pro-preview', { thinkingLevel: 'low' }],
    ['gemini-4-argon', { thinkingLevel: 'low' }],
    ['gemini-2.5-flash-lite', { thinkingBudget: 0 }],
    ['gemini-2.5-flash', { thinkingBudget: 0 }],
    ['gemini-2.5-pro', { thinkingBudget: 128 }],
    ['gemini-2.0-flash', undefined],
    ['gemini-flash-lite-latest', undefined],
  ] as const)('uses supported thinking controls for %s', async (model, thinkingConfig) => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      expect(body.generationConfig.thinkingConfig).toEqual(thinkingConfig)
      expect(body.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(160)
      return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
    })
    vi.stubGlobal('fetch', fetch)
    expect((await generate('gemini', 'dummy', model, { system: 'File the task.', prompt: 'Read a book', maxTokens: 160 })).text).toBe('ok')
  })

  it('passes only the answer to the clerk when Google returns thought parts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [
        { thought: true, text: 'A thought summary.' },
        { text: '{"ledgerId":"legal",' }, { text: '"title":"Read the lease"}' },
      ] } }],
    })))
    const result = await generate('gemini', 'dummy', 'gemini-3.5-flash-lite', { system: 'File the task.', prompt: 'Read the lease', maxTokens: 160 })
    expect(JSON.parse(result.text)).toEqual({ ledgerId: 'legal', title: 'Read the lease' })
  })
})

describe('Gemini key validation requests', () => {
  it.each([
    ['authorization', `AQ.${'dummy_'.repeat(8)}`],
    ['standard', `AIza${'a'.repeat(35)}`],
  ])('uses an %s key unchanged in the Google header for listing and generation', async (_, key) => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ models: [
        { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      ] }))
      .mockResolvedValueOnce(Response.json({
        candidates: [{ content: { parts: [{ text: 'ok' }] } }],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1 },
      }))
    vi.stubGlobal('fetch', fetch)
    const detection = detectProvider(key)
    expect(detection.provider).toBe('gemini')
    if (!detection.provider) throw new Error('Key was not recognized')
    const models = await listModels(detection.provider, key)
    expect(models).toEqual(['gemini-2.5-flash-lite'])
    expect(await generate(detection.provider, key, models[0], {
      system: 'Reply with one word.', prompt: 'ok', maxTokens: 8,
    })).toEqual({ text: 'ok', inputTokens: 4, outputTokens: 1 })
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetch.mock.calls) {
      expect(new URL(url).origin).toBe('https://generativelanguage.googleapis.com')
      expect(url).not.toContain(key)
      expect(init.headers['x-goog-api-key']).toBe(key)
      expect(init.headers.Authorization).toBeUndefined()
    }
  })
})

describe('Anthropic filing calls', () => {
  it.each([
    ['claude-sonnet-5', { type: 'disabled' }, undefined],
    ['claude-haiku-5-5', { type: 'disabled' }, undefined],
    ['claude-haiku-4-5', { type: 'disabled' }, undefined],
    ['claude-sonnet-5-5', { type: 'between_tools' }, undefined],
    ['claude-opus-5-5', undefined, { effort: 'low' }],
    ['claude-opus-5-6', undefined, { effort: 'low' }],
    ['claude-sonnet-5-6', undefined, { effort: 'low' }],
    ['claude-fable-5-2', undefined, { effort: 'low' }],
  ] as const)('keeps thinking out of the answer budget for %s', async (model, thinking, output_config) => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      expect(body.thinking).toEqual(thinking)
      expect(body.output_config).toEqual(output_config)
      expect(body.max_tokens).toBe(160 + anthropicThinking(model).headroom)
      return Response.json({ id: 'm', type: 'message', role: 'assistant', model, stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '{"ok":1}' }], usage: { input_tokens: 1, output_tokens: 1 } })
    })
    vi.stubGlobal('fetch', fetch)
    expect((await generate('anthropic', 'sk-ant-dummy', model, { system: 'File the task.', prompt: 'IEM 12/8', maxTokens: 160 })).text).toBe('{"ok":1}')
  })

  it('throws when the model spent its budget thinking and answered nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5', stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '', signature: 's' }], usage: { input_tokens: 1, output_tokens: 160 } })))
    await expect(generate('anthropic', 'sk-ant-dummy', 'claude-sonnet-5', { system: 's', prompt: 'p', maxTokens: 160 })).rejects.toThrow(/no answer \(max_tokens\)/)
  })
})

describe('OpenAI generation settings', () => {
  it.each([
    ['gpt-6-luna', 'none'], ['gpt-6.1-terra', 'none'], ['gpt-6.2-sol', 'low'], ['gpt-6.3-astra', 'low'], ['gpt-5.4-nano', 'low'], ['o4-mini', 'low'], ['gpt-4.1-nano', undefined],
  ] as const)('leaves %s room for the answer after what it thinks', async (model, effort) => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      expect(body.reasoning_effort).toBe(effort)
      expect(body.max_completion_tokens).toBe(effort ? 160 + 1024 : 160)
      return Response.json({ choices: [{ message: { content: 'ok' } }] })
    })
    vi.stubGlobal('fetch', fetch)
    expect((await generate('openai', 'dummy', model, { system: 'File the task.', prompt: 'Read a book', maxTokens: 160 })).text).toBe('ok')
  })
})
