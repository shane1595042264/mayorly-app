import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerTokens, ask, FIRST_MS, IDLE_MS, type AnswerBit, type Asking } from './answer'
import { betterModel } from './catalog'
import { ProviderError } from './providers'

// Asking an AI (MAYOR-89): every provider's stream as it is written on its pages, in one shape. No network.

const Q: Asking = { system: 'Be brief.', before: [{ question: 'How far is the moon?', answer: 'About 384,000 km.' }], question: 'And the sun?', web: true }
type Call = { url: string; body: any; headers: Headers }

let calls: Call[] = []
/** Answers each call with the next of these, cut into pieces at odd places. */
function serve(...answers: (string[] | { status: number; body: unknown } | 'silence')[]) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)), headers: new Headers(init.headers) })
    const a = answers[Math.min(calls.length, answers.length) - 1]
    if (!Array.isArray(a) && a !== 'silence') return Response.json(a.body, { status: a.status })
    const bytes = new TextEncoder().encode(a === 'silence' ? '' : a.join(''))
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 37) c.enqueue(bytes.slice(i, i + 37))
        if (a !== 'silence') return c.close()
        init.signal?.addEventListener('abort', () => c.error(init.signal!.reason))
      },
    })
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
  }))
}
const sse = (e: Record<string, unknown>) => `${e.type ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`
const run = async (provider: Parameters<typeof ask>[0], model: string, q = Q, signal = new AbortController().signal) => {
  const bits: AnswerBit[] = []
  const r = await ask(provider, 'dummy', model, q, (b) => bits.push(b), signal)
  return { r, bits, text: bits.flatMap((b) => (b.kind === 'text' ? [b.text] : [])).join('') }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Claude', () => {
  const start = (usage = 20) => sse({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage, output_tokens: 1 } } })
  const block = (index: number, content_block: object, ...deltas: object[]) => [sse({ type: 'content_block_start', index, content_block }), ...deltas.map((delta) => sse({ type: 'content_block_delta', index, delta })), sse({ type: 'content_block_stop', index })]
  const end = (stop_reason: string, usage: object = { output_tokens: 30 }) => [sse({ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage }), sse({ type: 'message_stop' })]
  const text = (index: number, ...pieces: string[]) => block(index, { type: 'text', text: '' }, ...pieces.map((t) => ({ type: 'text_delta', text: t })))

  it('is told as it is written, with where it was looked up, and thinks only as much as it must', async () => {
    serve([
      start(), ...text(0, 'Let me check.'),
      ...block(1, { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }, { type: 'input_json_delta', partial_json: '{"query":"sun distance"}' }),
      ...block(2, { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://science.nasa.gov/sun', title: 'The Sun', encrypted_content: 'x', page_age: null }] }),
      ...block(3, { type: 'text', text: '', citations: [] }, { type: 'text_delta', text: 'About 150 million' }, { type: 'text_delta', text: ' km.' }, ...[1, 2].map(() => ({ type: 'citations_delta', citation: { type: 'web_search_result_location', url: 'https://science.nasa.gov/sun', title: 'The Sun', encrypted_index: 'i', cited_text: '150 million' } }))),
      ...end('end_turn', { output_tokens: 44, server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 } }),
    ])
    const { r, bits } = await run('anthropic', 'claude-sonnet-5-6')
    expect(bits).toEqual([
      { kind: 'text', text: 'Let me check.' }, { kind: 'anew' }, { kind: 'looks' }, { kind: 'text', text: 'About 150 million' }, { kind: 'text', text: ' km.' },
      { kind: 'source', url: 'https://science.nasa.gov/sun', title: 'The Sun' },
    ])
    expect(r).toEqual({ inputTokens: 20, outputTokens: 44, searches: 1, end: 'whole' })
    expect(calls[0].body).toMatchObject({
      model: 'claude-sonnet-5-6', stream: true, system: 'Be brief.', output_config: { effort: 'low' },
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
      messages: [{ role: 'user', content: 'How far is the moon?' }, { role: 'assistant', content: 'About 384,000 km.' }, { role: 'user', content: 'And the sun?' }],
    })
    expect(calls[0].body).not.toHaveProperty('thinking')
  })

  it('keeps what it wrote when it searches again, as a paragraph of its own', async () => {
    const search = (index: number) => block(index, { type: 'server_tool_use', id: `s${index}`, name: 'web_search', input: {} })
    serve([start(), ...text(0, 'Let me check.'), ...search(1), ...text(2, 'The Lakers won 112 to 104.'), ...search(3), ...text(4, 'Doncic scored the most, 34.'), ...end('end_turn')])
    const { bits } = await run('anthropic', 'claude-sonnet-5-6')
    const from = bits.findIndex((b) => b.kind === 'anew')
    expect(bits.slice(from).flatMap((b) => (b.kind === 'text' ? [b.text] : [])).join('')).toBe('The Lakers won 112 to 104.\n\nDoncic scored the most, 34.')
    expect(bits.filter((b) => b.kind === 'anew')).toHaveLength(1)
    // What it wrote at length before the first search is part of the answer.
    const long = 'The Lakers played the Nuggets at home on Wednesday night, and it was their fifth win in a row. '.repeat(2)
    serve([start(), ...text(0, long), ...search(1), ...text(2, 'Doncic scored 34.'), ...end('end_turn')])
    expect((await run('anthropic', 'claude-sonnet-5-6')).text).toBe(`${long}\n\nDoncic scored 34.`)
  })

  it('goes on where it stopped for a breath, and says when it was cut', async () => {
    serve([start(), ...text(0, 'One. '), ...end('pause_turn')], [start(50), ...text(0, 'Two.'), ...end('max_tokens')])
    const { r, text: all } = await run('anthropic', 'claude-haiku-5-5', { ...Q, web: false })
    expect([all, r]).toEqual(['One. Two.', { inputTokens: 70, outputTokens: 60, searches: 0, end: 'long' }])
    expect(calls[1].body.messages.at(-1)).toMatchObject({ role: 'assistant', content: [{ type: 'text', text: 'One. ' }] })
    expect(calls[0].body).toMatchObject({ thinking: { type: 'disabled' } })
    expect(calls[0].body).not.toHaveProperty('tools')
  })

  it('keeps a single budget when only one request is allowed', async () => {
    serve([start(), ...text(0, 'One.'), ...end('pause_turn')])
    const { r } = await run('anthropic', 'claude-sonnet-5-6', { ...Q, once: true })
    expect(r.end).toBe('lost')
    expect(calls).toHaveLength(1)
    expect(calls[0].body.max_tokens).toBe(answerTokens('anthropic', 'claude-sonnet-5-6'))
    expect(calls[0].body.max_tokens).toBe(5596)
  })

  it('a refusal is one of the kinds the others have', async () => {
    serve({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } })
    await expect(run('anthropic', 'claude-haiku-5-5')).rejects.toMatchObject({ name: 'ProviderError', kind: 'auth' })
    serve({ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'Web search is not enabled for this organization' } } })
    await expect(run('anthropic', 'claude-haiku-5-5')).rejects.toMatchObject({ kind: 'other', status: 400 })
  })

  it('says it in the provider\'s words, not as the answer\'s JSON, and what a failure in the middle would have been', async () => {
    const error = (type: string, message: string) => ({ type: 'error', error: { type, message } })
    for (const [status, type, kind] of [[529, 'overloaded_error', 'other'], [429, 'rate_limit_error', 'rate'], [500, 'api_error', 'other']] as const) {
      serve({ status, body: error(type, 'Overloaded') })
      await expect(run('anthropic', 'claude-haiku-5-5')).rejects.toMatchObject({ kind, status, message: 'Overloaded' })
      // A stream that had begun has a 200 of its own.
      serve([start(), ...text(0, 'The sun is'), sse(error(type, 'Overloaded'))])
      await expect(run('anthropic', 'claude-haiku-5-5')).rejects.toMatchObject({ kind, status, message: 'Overloaded' })
    }
    serve({ status: 400, body: error('invalid_request_error', 'Your credit balance is too low to access the Anthropic API.') })
    await expect(run('anthropic', 'claude-haiku-5-5')).rejects.toMatchObject({ kind: 'quota', message: 'Your credit balance is too low to access the Anthropic API.' })
  })

  it('tells one it would not finish from one that is whole', async () => {
    serve([start(), ...text(0, 'I cannot'), ...end('refusal')])
    expect((await run('anthropic', 'claude-haiku-5-5')).r.end).toBe('refused')
    serve([start(), ...text(0, 'Yes.'), ...end('end_turn')])
    expect((await run('anthropic', 'claude-haiku-5-5')).r.end).toBe('whole')
  })
})

describe('Gemini', () => {
  it('leaves out what it thought, and brings the search suggestions along', async () => {
    serve([
      sse({ candidates: [{ content: { parts: [{ text: 'hm', thought: true }, { text: 'Etwa 150' }] } }] }),
      sse({ candidates: [{ content: { parts: [{ text: ' Millionen Kilometer für dich 🌞.' }] }, finishReason: 'STOP', groundingMetadata: { webSearchQueries: ['sun distance'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/a', title: 'nasa.gov' } }], searchEntryPoint: { renderedContent: '<div>chips</div>' } } }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 12, thoughtsTokenCount: 5 } }),
    ])
    const { r, bits, text } = await run('gemini', 'gemini-3.8-flash')
    expect(text).toBe('Etwa 150 Millionen Kilometer für dich 🌞.')
    expect(bits.slice(-2)).toEqual([{ kind: 'source', url: 'https://vertexaisearch.cloud.google.com/a', title: 'nasa.gov' }, { kind: 'shown', html: '<div>chips</div>' }])
    expect(r).toEqual({ inputTokens: 30, outputTokens: 17, searches: 1, end: 'whole' })
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse')
    expect(calls[0].url).not.toContain('dummy')
    expect(calls[0].body).toMatchObject({ tools: [{ googleSearch: {} }], generationConfig: { thinkingConfig: { thinkingLevel: 'low' } }, contents: [{ role: 'user' }, { role: 'model' }, { role: 'user', parts: [{ text: 'And the sun?' }] }] })
  })

  it('says when it would not, and when it broke in the middle', async () => {
    serve([sse({ promptFeedback: { blockReason: 'SAFETY' } })])
    expect((await run('gemini', 'gemini-3.8-flash')).r.end).toBe('refused')
    const half = { content: { parts: [{ text: 'To reset it, first unplug the' }] } }
    for (const [finishReason, end] of [['STOP', 'whole'], ['MAX_TOKENS', 'long'], ['SAFETY', 'refused'], ['RECITATION', 'refused'], ['OTHER', 'lost'], [undefined, 'lost']] as const) {
      serve([sse({ candidates: [{ ...half, finishReason }] })])
      expect([finishReason, (await run('gemini', 'gemini-3.8-flash')).r.end]).toEqual([finishReason, end])
    }
    serve([sse({ candidates: [{ content: { parts: [{ text: 'So' }] } }] }), sse({ error: { code: 429, message: 'You exceeded your current quota' } })])
    await expect(run('gemini', 'gemini-3.8-flash')).rejects.toMatchObject({ kind: 'quota' })
  })
})

describe('OpenAI and xAI', () => {
  const answer = [
    sse({ type: 'response.created', response: {} }), sse({ type: 'response.output_item.added', item: { type: 'web_search_call' } }),
    sse({ type: 'response.output_text.delta', delta: 'About 150 million km' }), sse({ type: 'response.output_text.delta', delta: '.' }),
    sse({ type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'https://example.com/sun', title: 'Sun' } }),
    sse({ type: 'response.completed', response: { usage: { input_tokens: 90, output_tokens: 25 } } }),
  ]

  it.each([['openai', 'gpt-6.2-sol', 'https://api.openai.com/v1/responses', { effort: 'low' }], ['xai', 'grok-4.7', 'https://api.x.ai/v1/responses', { effort: 'low' }], ['xai', 'grok-4-1-fast', 'https://api.x.ai/v1/responses', undefined]] as const)('%s', async (provider, model, url, reasoning) => {
    serve(answer)
    const { r, bits, text } = await run(provider, model)
    expect([text, bits[0], bits.at(-1)]).toEqual(['About 150 million km.', { kind: 'looks' }, { kind: 'source', url: 'https://example.com/sun', title: 'Sun' }])
    expect(r).toEqual({ inputTokens: 90, outputTokens: 25, searches: 1, end: 'whole' })
    expect(calls[0].url).toBe(url)
    // Nothing of it is to be kept there.
    expect(calls[0].body).toMatchObject({ store: false, stream: true, instructions: 'Be brief.', tools: [{ type: 'web_search' }] })
    expect(calls[0].body.reasoning).toEqual(reasoning)
    // What it thinks takes of the same room.
    expect(calls[0].body.max_output_tokens > 1_500).toBe(!!reasoning)
  })

  it('says why it failed', async () => {
    serve([sse({ type: 'response.failed', response: { error: { code: 'server_error', message: 'The model is overloaded' } } })])
    await expect(run('openai', 'gpt-6.2-sol')).rejects.toMatchObject({ kind: 'other', status: 500, message: 'The model is overloaded' })
    serve([sse({ type: 'response.output_text.delta', delta: 'So' }), sse({ type: 'error', code: 'rate_limit_exceeded', message: 'Rate limit reached for gpt-6.2-sol' })])
    await expect(run('openai', 'gpt-6.2-sol')).rejects.toMatchObject({ kind: 'rate', status: 429 })
  })

  it('one that just ends has no end', async () => {
    const some = sse({ type: 'response.output_text.delta', delta: 'To reset it, first unplug the' })
    serve([some])
    expect((await run('openai', 'gpt-6.2-sol')).r.end).toBe('lost')
    for (const [reason, end] of [['max_output_tokens', 'long'], ['content_filter', 'refused']] as const) {
      serve([some, sse({ type: 'response.incomplete', response: { incomplete_details: { reason }, usage: { input_tokens: 9, output_tokens: 9 } } })])
      expect((await run('openai', 'gpt-6.2-sol')).r.end).toBe(end)
    }
  })
})

it.each([
  ['gemini', 'gemini-3.8-flash', 5596], ['openai', 'gpt-4.1', 1500], ['openai', 'gpt-5-mini', 5596],
  ['xai', 'grok-4.7', 5596], ['xai', 'grok-4-fast', 1500],
] as const)('sends the advertised answer limit for %s %s', async (provider, model, limit) => {
  serve([])
  await run(provider, model)
  expect(answerTokens(provider, model)).toBe(limit)
  expect(calls[0].body.max_output_tokens ?? calls[0].body.generationConfig.maxOutputTokens).toBe(limit)
})

describe('waiting for it', () => {
  beforeEach(() => void vi.useFakeTimers())

  it.each(['anthropic', 'gemini', 'openai'] as const)('gives up on %s when nothing comes', async (provider) => {
    serve('silence')
    const it = run(provider, provider === 'gemini' ? 'gemini-3.8-flash' : 'claude-haiku-5-5').catch((e) => e)
    await vi.advanceTimersByTimeAsync(FIRST_MS + 100)
    const err = await it
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.message).toBe('No answer in time')
  })

  it('ends at once when it is closed', async () => {
    serve('silence')
    const c = new AbortController()
    const it = run('gemini', 'gemini-3.8-flash', Q, c.signal).then(() => 'answered', () => 'ended')
    await vi.advanceTimersByTimeAsync(10)
    c.abort()
    await vi.advanceTimersByTimeAsync(10)
    expect(await it).toBe('ended')
    expect(IDLE_MS).toBeGreaterThan(FIRST_MS)
  })
})

describe('partial usage when cut off', () => {
  it('reports tokens and searches heard before the stream fails', async () => {
    const start = sse({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 45, output_tokens: 2 } } })
    const delta = sse({ type: 'message_delta', delta: { stop_reason: null, stop_sequence: null }, usage: { output_tokens: 18, server_tool_use: { web_search_requests: 1 } } })
    serve([start, delta, sse({ type: 'error', error: { type: 'api_error', message: 'Boom' } })])
    let last = { inputTokens: 0, outputTokens: 0, searches: 0 }
    await expect(ask('anthropic', 'dummy', 'claude-sonnet-5-6', Q, () => {}, new AbortController().signal, (u) => (last = u))).rejects.toThrow('Boom')
    expect(last).toEqual({ inputTokens: 45, outputTokens: 18, searches: 1 })

    serve([
      sse({ candidates: [{ content: { parts: [{ text: 'Half' }] }, groundingMetadata: { webSearchQueries: ['sun'] } }], usageMetadata: { promptTokenCount: 22, candidatesTokenCount: 9, thoughtsTokenCount: 4 } }),
      sse({ error: { code: 500, message: 'Lost' } }),
    ])
    last = { inputTokens: 0, outputTokens: 0, searches: 0 }
    await expect(ask('gemini', 'dummy', 'gemini-3.8-flash', Q, () => {}, new AbortController().signal, (u) => (last = u))).rejects.toThrow('Lost')
    expect(last).toEqual({ inputTokens: 22, outputTokens: 13, searches: 1 })

    serve([
      sse({ type: 'response.output_item.added', item: { type: 'web_search_call' } }),
      sse({ type: 'response.failed', response: { error: { code: 'server_error', message: 'Dropped' } } }),
    ])
    last = { inputTokens: 0, outputTokens: 0, searches: 0 }
    await expect(ask('openai', 'dummy', 'gpt-6.2-sol', Q, () => {}, new AbortController().signal, (u) => (last = u))).rejects.toThrow('Dropped')
    expect(last).toEqual({ inputTokens: 0, outputTokens: 0, searches: 1 })
  })
})

describe('which model answers', () => {
  it('is the newest of the bigger ones that is not dear', () => {
    expect(betterModel('anthropic', ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5'])).toBe('claude-sonnet-5-6')
    expect(betterModel('openai', ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.4'])).toBe('gpt-6.2-sol')
    expect(betterModel('gemini', ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview'])).toBe('gemini-3.8-flash')
    expect(betterModel('xai', ['grok-4.7', 'grok-4.20-0309-non-reasoning', 'grok-4-1-fast-non-reasoning'])).toBe('grok-4.7')
    // Where there is none, what there is.
    expect(betterModel('anthropic', ['claude-haiku-5-5'])).toBe('claude-haiku-5-5')
    expect(betterModel('openai', ['gpt-6.3-astra'])).toBe('gpt-6.3-astra')
    expect(betterModel('gemini', [])).toBeNull()
  })
})
