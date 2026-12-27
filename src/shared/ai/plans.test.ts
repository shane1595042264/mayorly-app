import { describe, expect, it } from 'vitest'
import type { AnswerBit, Asking } from './answer'
import { claudeArgs, claudeMessage, claudeReading, claudeStatus, codexReading, codexRefused, codexStatus, codexThread, codexTurn, pickOf, planPrompt, planUnknown, routesOf, sourced, type PlanStatus, acpLocked, agyLocked, agyModels, codexModels, CLAUDE_MODELS, geminiModels } from './plans'
import { ProviderError } from './providers'

// Asking on a plan (MAYOR-101): what Claude Code and Codex say, as they were seen to say it, in the shape of a key's answer.

const Q: Asking = { system: 'Be brief.', before: [], question: 'How far is the sun?', web: true }
const line = (x: unknown) => JSON.stringify(x)
const said = (bits: AnswerBit[]) => bits.flatMap((b) => (b.kind === 'text' ? [b.text] : [])).join('')
/** Fed in pieces of so many letters. */
const feed = (text: string, by: number) => {
  const s = sourced()
  const out: AnswerBit[] = []
  for (let i = 0; i < text.length; i += by) out.push(...s.text(text.slice(i, i + by)))
  return [...out, ...s.rest()]
}

describe('who is asked', () => {
  const ready = (id: 'claude' | 'chatgpt'): PlanStatus => ({ ...planUnknown(id), is: 'ready', quick: `${id}-quick`, better: `${id}-better` })
  it('takes the plans that are signed in, and a key only where there is none', () => {
    expect(routesOf('', 'better', [ready('claude'), ready('chatgpt')])).toEqual([{ by: 'claude', model: 'claude-better' }, { by: 'chatgpt', model: 'chatgpt-better' }])
    expect(routesOf('', 'quick', [{ ...ready('claude'), is: 'out' }, ready('chatgpt')])).toEqual([{ by: 'chatgpt', model: 'chatgpt-quick' }])
    expect(routesOf('', 'better', [planUnknown('claude'), planUnknown('chatgpt')])).toEqual([{ by: 'keys', model: null }])
  })
  it('asks the one that was picked, and nobody else', () => {
    expect(routesOf('chatgpt:gpt-6.3-astra', 'quick', [ready('claude')])).toEqual([{ by: 'chatgpt', model: 'gpt-6.3-astra' }])
    expect(routesOf('keys:grok-4.7', 'quick', [ready('claude')])).toEqual([{ by: 'keys', model: 'grok-4.7' }])
    expect([pickOf(''), pickOf('claude'), pickOf('elsewhere:x')]).toEqual([null, null, null])
  })
  it('knows a plan from what is paid by use', () => {
    const st = (x: object, token = false) => claudeStatus(`Some warning\n${line(x)}`, token)
    expect(st({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })).toMatchObject({ is: 'ready', plan: 'max', better: 'sonnet' })
    // A profile of the Console, which it goes back to when the sign-in has ended, and says "signed in" of.
    expect(st({ loggedIn: true, authMethod: 'oauth_token' })).toMatchObject({ is: 'out', plan: null })
    expect(st({ loggedIn: true, authMethod: 'oauth_token' }, true).is).toBe('ready')
    expect(st({ loggedIn: true, authMethod: 'api_key' }).is).toBe('out')
    expect([st({ loggedIn: false, authMethod: 'none' }).is, claudeStatus('no such command').is]).toEqual(['out', 'out'])
    const models = { data: [{ id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', isDefault: true }, { id: 'gpt-6-luna', displayName: 'GPT-6-Luna' }, { id: 'x', hidden: true }] }
    expect(codexStatus({ account: { type: 'chatgpt', planType: 'plus' } }, models)).toMatchObject({ is: 'ready', plan: 'plus', better: 'gpt-6.3-astra', quick: 'gpt-6-luna', models: [{ id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' }, { id: 'gpt-6-luna', name: 'GPT-6 Luna' }] })
    expect(codexStatus({ account: { type: 'apiKey' } }, models).is).toBe('out')
    expect(codexStatus({ account: null }, null)).toMatchObject({ is: 'out', models: [] })
  })
})

describe('what they are given', () => {
  it('is the question, the picture, and nothing of the person\'s own setup', () => {
    const picture = { type: 'image/jpeg' as const, data: 'AAAA' }
    const args = claudeArgs('sonnet', Q)
    for (const x of ['--safe-mode', '--strict-mcp-config', '--no-session-persistence']) expect(args).toContain(x)
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch')
    // Without the web it has no tool at all, and what it is asked is on no command line, where anybody could read it.
    const without = claudeArgs('sonnet', { ...Q, web: false })
    expect([without[without.indexOf('--tools') + 1], without.includes('--allowedTools'), args.join(' ').includes('the sun')]).toEqual(['', false, false])
    expect(JSON.parse(claudeMessage({ ...Q, picture })).message.content).toEqual([{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }, { type: 'text', text: 'How far is the sun?' }])
    const t = codexThread('gpt-6-luna', Q, '/tmp/x', ['atlassian'])
    expect(t).toMatchObject({ ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', config: { web_search: 'live', mcp_servers: { atlassian: { enabled: false } }, features: { hooks: false, shell_tool: false } } })
    // The web is looked up through the box its own code runs in.
    expect(t.config.features).not.toHaveProperty('code_mode_host')
    expect(codexThread('gpt-6-luna', { ...Q, web: false }, '/tmp/x', []).config).toMatchObject({ web_search: 'disabled', features: { code_mode_host: false } })
    expect(codexTurn('t1', { ...Q, picture }).input).toEqual([{ type: 'text', text: 'How far is the sun?', text_elements: [] }, { type: 'image', url: 'data:image/jpeg;base64,AAAA' }])
  })
  it('has what went before in the same window', () => {
    expect(planPrompt(Q)).toBe('How far is the sun?')
    expect(planPrompt({ before: [{ question: 'How far is the moon?', answer: '384,000 km.' }], question: 'And the sun?' })).toMatch(/They asked: How far is the moon\?\nYou answered: 384,000 km\.\n\nNow they ask: And the sun\?$/)
  })
})

describe('an answer without its last line of sources', () => {
  const whole = 'About **150 million km**.\n\nIt varies.\n\nSources: [NASA](https://nasa.gov/sun), [ESA](https://esa.int/a)'
  it('tells the sources by themselves, however it is cut', () => {
    for (const by of [1, 2, 7, 500]) {
      const bits = feed(whole, by)
      expect([by, said(bits), bits.filter((b) => b.kind === 'source')]).toEqual([by, 'About **150 million km**.\n\nIt varies.', [{ kind: 'source', title: 'NASA', url: 'https://nasa.gov/sun' }, { kind: 'source', title: 'ESA', url: 'https://esa.int/a' }]])
    }
    expect(feed('Yes.\n**Sources:**\n- https://a.com/x\n- https://b.com', 3).slice(-2)).toEqual([{ kind: 'source', title: '', url: 'https://a.com/x' }, { kind: 'source', title: '', url: 'https://b.com' }])
  })
  it('keeps what only looks like that line', () => {
    for (const text of ['Open sources: there are many.', 'My sources say so.\nSo do I.', 'Two kinds.\nSource: where a river begins.\nMouth: where it ends.', 'S', 'Some\nS']) for (const by of [1, 4, 90]) expect([text, by, said(feed(text, by))]).toEqual([text, by, text])
  })
  it('drops the marks of a citation', () => {
    expect(said(feed('It is v26.\uE200cite\uE202turn0search0\uE201 Yes.', 2))).toBe('It is v26. Yes.')
  })
})

describe('Claude Code', () => {
  const run = (lines: unknown[]) => {
    const r = claudeReading()
    const bits = lines.flatMap((x) => r.read(typeof x === 'string' ? x : line(x)))
    return { r, bits: [...bits, ...r.rest()], over: r.over() }
  }
  const delta = (text: string) => ({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } })
  const init = { type: 'system', subtype: 'init', model: 'claude-sonnet-5-6' }

  it('is read as it writes, with its searches', () => {
    const { r, bits, over } = run([
      init, 'not json', delta('Let me check.'),
      { type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'WebSearch' } } },
      delta('It is '), delta('v26.\n\nSources: [Node](https://nodejs.org/en)'),
      { type: 'assistant', message: { content: [{ type: 'text', text: 'It is v26.' }] } },
      { type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: 'It is v26.', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 } },
    ])
    expect(r.model()).toBe('claude-sonnet-5-6')
    expect(bits.map((b) => (b.kind === 'text' ? b.text : b.kind))).toEqual(['Let me check.', 'looks', 'It is ', 'v26.', 'source'])
    expect(over).toEqual({ inputTokens: 15, outputTokens: 7, searches: 1, end: 'whole' })
  })
  it('says why there is no answer', () => {
    const no = (error: string | null, result: string) => {
      const { over } = run([init, ...(error ? [{ type: 'assistant', error, message: { content: [{ type: 'text', text: result }] } }] : []), { type: 'result', subtype: 'success', is_error: true, result }])
      return over instanceof ProviderError ? [over.kind, over.message] : over
    }
    // As it is in 2.1.312.
    expect(no('authentication_failed', 'Not logged in · Please run /login')).toEqual(['auth', expect.stringContaining('Claude Code is not signed in')])
    expect(no('invalid_request', 'Login expired · Run /login to sign in again, or re-authenticate your Anthropic profile')).toEqual(['auth', expect.stringContaining('Claude Code is not signed in')])
    expect(no('rate_limit', "You've hit your limit · resets 3pm (America/New_York)")).toEqual(['rate', 'Your Claude plan is at its limit: it resets 3pm (America/New_York)'])
    expect(no(null, 'Something broke')).toEqual(['other', 'Something broke'])
    expect(run([init]).over).toBeNull()
  })
})

describe('Codex', () => {
  const T = 't-1'
  const run = (notes: [string, object][]) => {
    const r = codexReading(T)
    const bits = notes.flatMap(([method, params]) => r.read(line({ method, params: { threadId: T, ...params } })))
    return { r, bits: [...bits, ...r.rest()], over: r.over() }
  }
  it('is read as it writes, without what it says on its way or in another conversation', () => {
    const { bits, over } = run([
      ['item/started', { item: { type: 'agentMessage', id: 'a', phase: 'commentary' } }], ['item/agentMessage/delta', { itemId: 'a', delta: 'I will look.' }],
      ['item/started', { item: { type: 'webSearch', id: 'w', query: '' } }],
      ['item/started', { item: { type: 'agentMessage', id: 'b', phase: 'final_answer' } }], ['item/agentMessage/delta', { itemId: 'b', delta: 'It is **v26**.' }],
      ['item/agentMessage/delta', { threadId: 'other', itemId: 'b', delta: 'Not this.' }],
      ['thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens: 100, outputTokens: 9 } } }],
      ['turn/completed', { turn: { status: 'completed', error: null } }],
    ])
    expect(bits).toEqual([{ kind: 'looks' }, { kind: 'text', text: 'It is **v26**.' }])
    expect(over).toEqual({ inputTokens: 100, outputTokens: 9, searches: 1, end: 'whole' })
  })
  it('says why there is no answer', () => {
    const no = (e: object) => ((x) => [x.kind, x.message])(codexRefused(e))
    expect(no({ message: 'You have hit your usage limit. Try again at 5 PM.', codexErrorInfo: 'usageLimitExceeded' })).toEqual(['rate', 'You have hit your usage limit. Try again at 5 PM.'])
    expect(no({ message: 'x', codexErrorInfo: 'unauthorized' })).toEqual(['auth', expect.stringContaining('The ChatGPT app is not signed in')])
    expect(no({ message: "The 'gpt-0' model is not supported when using Codex with a ChatGPT account.", codexErrorInfo: null })).toEqual(['model', expect.stringContaining('no such model')])
    expect(no({ message: 'stream closed', codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: 502 } } })).toEqual(['other', 'stream closed'])
    // One that it tries again by itself is no end.
    const { over } = run([['error', { willRetry: true, error: { message: 'again' } }], ['error', { willRetry: false, error: { message: 'gone', codexErrorInfo: 'serverOverloaded' } }], ['turn/completed', { turn: { status: 'failed', error: null } }]])
    expect(over).toMatchObject({ kind: 'rate' })
  })
})

describe("Google's program", () => {
  it('goes by a Flash for a quick question, else by its own model thinking the least', () => {
    const m = (...ids: string[]) => ids.map((id) => ({ id, name: id }))
    expect(geminiModels(m('gemini-3.8-pro', 'gemini-3.8-flash')).quick).toBe('gemini-3.8-flash')
    const now = m('gemini-helium-high', 'gemini-helium-xhigh', 'gemini-helium-low', 'gemini-4-hydrogen-low')
    expect(geminiModels(now, 'gemini-helium-high')).toMatchObject({ quick: 'gemini-helium-low', better: 'gemini' })
    expect(geminiModels(now).quick).toBe('gemini')
    expect(geminiModels(now, 'gemini-helium-low').quick).toBe('gemini')
  })

  it('tells an account that is not verified from any other trouble', () => {
    expect(['\n⚠ Verification Required\n', 'Verification required'].map(acpLocked)).toEqual([true, true])
    expect(['', 'Two-step verification required a phone.', 'Ready.'].map(acpLocked)).toEqual([false, false, false])
    expect(agyLocked('Error: Verify your account to continue.\nhttps://accounts.google.com/v3/x?a=1&b=2\n')).toEqual({ link: 'https://accounts.google.com/v3/x?a=1&b=2' })
    expect(agyLocked('Verify your account: https://accounts.google.com.evil.test/x')).toEqual({ link: null })
    expect(agyLocked('dial tcp: no such host')).toBeNull()
  })
})


describe('models for delegated work', () => {
  it('keeps the maker descriptions and efforts, except persistent, without changing quick and better', () => {
    const p = codexModels([
      { id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', description: 'A '.repeat(90), isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'ultra' }, { reasoningEffort: 'persistent' }, {}] },
      { id: 'gpt-6-luna', displayName: 'GPT-6-Luna', supportedReasoningEfforts: [{ reasoningEffort: 'max' }] },
      { id: 'hidden', hidden: true },
    ])
    expect(p).toMatchObject({ quick: 'gpt-6-luna', better: 'gpt-6.3-astra', models: [
      { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', isDefault: true, efforts: ['low', 'ultra'] },
      { id: 'gpt-6-luna', efforts: ['max'] },
    ] })
    expect(p.models[0].about).toHaveLength(110)
    expect(CLAUDE_MODELS.map((m) => m.id)).toEqual(['sonnet', 'opus', 'haiku', 'fable'])
    for (const m of CLAUDE_MODELS) expect(m.efforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })

  it('reads only model lines from agy and adds the effort encoded in each id', () => {
    expect(agyModels('Fetching models...\ngemini-helium-high\tGemini Helium (High)\r\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)')).toEqual([
      { id: 'gemini-helium-high', name: 'Gemini Helium (High)', efforts: ['high'] },
      { id: 'gemini-4-hydrogen-low', name: 'Gemini 4 Hydrogen (Low)', efforts: ['low'] },
    ])
    for (const out of ['', 'hello', 'Error:\tno models', 'gemini-helium-high', 'gemini-helium-high\t', '{}']) expect(agyModels(out)).toEqual([])
    const models = agyModels(['low', 'medium', 'high', 'xhigh'].map((e) => `gemini-helium-${e}\tGemini Helium (${e})`).join('\n'))
    expect(models.map((m) => m.efforts)).toEqual([['low'], ['medium'], ['high'], ['xhigh']])
    expect(geminiModels(models, 'gemini-helium-high')).toMatchObject({ quick: 'gemini-helium-low', better: 'gemini', models: expect.arrayContaining([expect.objectContaining({ id: 'gemini-helium-high', isDefault: true })]) })
  })
})
