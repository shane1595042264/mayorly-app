import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnswerBit, Question } from '../shared/ai/answer'
import type { By } from '../shared/ask'

// Asking on a plan, with stand-ins for the programs that speak as the real ones do (Claude Code 2.1.312, Codex 0.179, Antigravity CLI).

vi.mock('./log', () => ({ log: { info: () => {}, warn: vi.fn() } }))
const { askWhoever, historyOf, makePlans, planEnv } = await import('./plans')

const Q: Question = { system: () => 'Be brief.', before: [], question: 'How far is the moon?', web: false }

/** Programs of a line of Node each; what they were given is written beside them. */
function programs(claude: string, codex: string, agy: string | null = null, opened: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'plans-'))
  const make = (name: string, body: string) => {
    const file = join(dir, `${name}.cjs`)
    writeFileSync(file, `#!${process.execPath}\nconst fs = require('node:fs'), dir = ${JSON.stringify(dir)}, args = process.argv.slice(2), say = (x) => console.log(JSON.stringify(x))\nconst lines = (fn) => require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => fn(JSON.parse(l)))\n${body}`)
    chmodSync(file, 0o755)
    return file
  }
  const [c, x] = [make('claude', claude), make('codex', codex)]
  const a = agy === null ? null : make('agy', agy)
  const given = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null)
  const plans = makePlans({ dir: join(dir, 'ask'), changed: () => heard(), version: '0', find: { claude: async () => c, chatgpt: async () => x, gemini: async () => (a && existsSync(a) ? a : null) }, open: (w) => void opened.push(w) })
  open.push(plans)
  return { plans, given, dir }
}
/** What the plans told whoever goes by them. */
let heard = () => {}
const open: { end(): void }[] = []
afterEach(() => open.splice(0).forEach((p) => p.end()))

const CLAUDE = (status: object, answer: string) => `
if (args[0] === 'auth') { say(${JSON.stringify(status)}); process.exit(0) }
const MODELS = [['default', 'Default (recommended)', 'claude-opus-5-5'], ['opus', 'Opus 5.5', 'claude-opus-5-5'], ['claude-fable-5-2', 'Fable 5.2', 'claude-fable-5-2'], ['sonnet', 'Sonnet 5.5', 'claude-sonnet-5-5'], ['haiku', 'Haiku 5.5', 'claude-haiku-5-5']]
lines((m) => {
  if (m.type === 'control_request') return say({ type: 'control_response', response: m.request.subtype === 'initialize' ? { subtype: 'success', response: { models: MODELS.map(([value, displayName, resolvedModel]) => ({ value, displayName, resolvedModel, description: 'For  ' + value, supportedEffortLevels: ['low', 'high'] })) } } : { subtype: 'error', error: 'no' } })
  fs.writeFileSync(dir + '/claude.json', JSON.stringify({ args, env: Object.keys(process.env), cwd: process.cwd() }))
  fs.writeFileSync(dir + '/asked.json', JSON.stringify(m)); say({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-6' }); ${answer} })`
const SAYS = (t: string) => `say({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'text_delta', text: ${JSON.stringify(t)} } } }); say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 3, output_tokens: 4 } }); process.exit(0)`
const SIGNED = { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' }

const CODEX = (account: object | null, onTurn: string) => `
fs.appendFileSync(dir + '/starts', 'x')
lines((m) => {
  fs.appendFileSync(dir + '/codex.jsonl', JSON.stringify(m) + '\\n')
  const ok = (result) => say({ id: m.id, result }), note = (method, params) => say({ method, params: { threadId: 'T', ...params } })
  if (m.method === 'initialize') ok({})
  if (m.method === 'account/read') ok({ account: ${JSON.stringify(account)} })
  if (m.method === 'model/list') ok({ data: [{ id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', isDefault: true, description: 'For difficult work.', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }, { reasoningEffort: 'ultra' }, { reasoningEffort: 'persistent' }], defaultReasoningEffort: 'high' }] })
  if (m.method === 'config/read') ok({ config: { mcp_servers: { mail: {} } } })
  if (m.method === 'thread/start') ok({ thread: { id: 'T' } })
  if (m.method === 'turn/start') { ok({ turn: { id: 'U' } }); ${onTurn} }
})`
const TURN = (t: string) => `note('item/agentMessage/delta', { itemId: 'a', delta: ${JSON.stringify(t)} }); note('turn/completed', { turn: { status: 'completed' } })`
const PLUS = { type: 'chatgpt', planType: 'plus' }
/** What `agy models` said on 26 December 2026 with an account Google had not verified. */
const LOCKED = `Fetching available models...\nError: Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue.\n\nAlternatively, try signing in with another personal Google account.\n\nPlease verify your account in your browser to continue:\nhttps://accounts.google.com/v3/signin/continue?a=1&b=2`
/** Google's program as its pages and the Agent Client Protocol have it: `login --status` ends well or not, and `acp` speaks. */
const AGY = (signed: boolean, onPrompt: string, session: object = {}, models = '') => `
if (args[0] === 'login') { fs.appendFileSync(dir + '/login', args.join(' ') + '\\n'); if (args[1] === '--status') process.exit(${signed} || fs.existsSync(dir + '/signed') ? 0 : 1); fs.writeFileSync(dir + '/signed', ''); process.exit(0) }
if (args[0] === 'models') { if (!fs.existsSync(dir + '/locked')) { console.log(${JSON.stringify(models)}); process.exit(0) }; console.error(${JSON.stringify(LOCKED)}); process.exit(1) }
fs.writeFileSync(dir + '/agy.json', JSON.stringify({ args, env: Object.keys(process.env) }))
lines((m) => {
  fs.appendFileSync(dir + '/acp.jsonl', JSON.stringify(m) + '\\n')
  const ok = (result) => say({ jsonrpc: '2.0', id: m.id, result }), no = (error) => say({ jsonrpc: '2.0', id: m.id, error })
  const tell = (update) => say({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'S', update } })
  if (m.method === 'initialize') ok({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } } })
  else if (m.method === 'session/new') ok({ sessionId: 'S', ...${JSON.stringify(session)} })
  else if (m.method === 'session/prompt') { ${onPrompt} }
  else if (m.method && m.id !== undefined) ok({})
})`
const CHUNK = (t: string) => `tell({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: ${JSON.stringify(t)} } });`
const SENT = (given: (n: string) => string | null) => (given('acp.jsonl') ?? '').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { id?: number; method?: string; params?: any; result?: any; error?: unknown })

async function ask(plans: Parameters<typeof askWhoever>[0]['plans'], pick = '', signal = new AbortController().signal) {
  const told: (AnswerBit | By)[] = []
  const keys = vi.fn(async (_model: string | null, tell: (b: AnswerBit | By) => void) => {
    tell({ kind: 'text', text: 'By a key.' })
    return { inputTokens: 0, outputTokens: 0, searches: 0, end: 'whole' as const, model: 'k' }
  })
  const r = await askWhoever({ plans, pick, how: 'better', keys }, Q, (b) => void told.push(b), signal).then((a) => a.model, (err: Error) => err.message)
  return { r, keys: keys.mock.calls.length, text: told.flatMap((b) => (b.kind === 'text' ? [b.text] : [])).join(''), by: told.flatMap((b) => (b.kind === 'by' ? [`${b.model} on ${b.by}`] : [])) }
}

// The stand-ins are scripts, which Windows does not start by themselves.
describe.skipIf(process.platform === 'win32')('asking on a plan', () => {
  it('asks Claude Code first, with nothing of the person\'s own around it', async () => {
    const { plans, given } = programs(CLAUDE(SIGNED, SAYS('384,000 km.')), CODEX(PLUS, TURN('No.')))
    process.env.ANTHROPIC_API_KEY = 'made-up'
    try {
      expect(await ask(plans)).toEqual({ r: 'claude-sonnet-5-6', keys: 0, text: '384,000 km.', by: ['claude-sonnet on your Claude plan', 'claude-sonnet-5-6 on your Claude plan'] })
    } finally {
      delete process.env.ANTHROPIC_API_KEY
    }
    const c = JSON.parse(given('claude.json')!) as { args: string[]; env: string[]; cwd: string }
    // With a key in its environment it would go by that and not by the plan.
    expect([c.env.includes('ANTHROPIC_API_KEY'), c.cwd.endsWith('/ask'), c.args.includes('--safe-mode')]).toEqual([false, true, true])
    expect(given('asked.json')).toContain('How far is the moon?')
    expect(plans.status().map((p) => [p.id, p.is, p.plan])).toEqual([['claude', 'ready', 'max'], ['chatgpt', 'ready', 'plus'], ['gemini', 'missing', null]])
  })

  it('goes on to ChatGPT where Claude Code is signed out or turned away, and never to a key by itself', async () => {
    const out = programs(CLAUDE({ loggedIn: false, authMethod: 'none' }, ''), CODEX(PLUS, TURN('384,000 km.')))
    expect(await ask(out.plans)).toMatchObject({ r: 'gpt-6.3-astra', keys: 0, text: '384,000 km.' })
    expect(out.given('claude.json')).toBeNull()
    // It says that it is signed in, and is not any more.
    const stale = programs(CLAUDE(SIGNED, "say({ type: 'result', subtype: 'success', is_error: true, result: 'Login expired · Run /login to sign in again' }); process.exit(1)"), CODEX(PLUS, TURN('384,000 km.')))
    expect(await ask(stale.plans)).toMatchObject({ r: 'gpt-6.3-astra', text: '384,000 km.' })
    expect([stale.plans.status()[0].is, stale.plans.rests('claude')]).toEqual(['out', true])
    // At its limit: that is said, and no money spent instead.
    const full = programs(CLAUDE({ loggedIn: false }, ''), CODEX(PLUS, "note('turn/completed', { turn: { status: 'failed', error: { message: 'You have hit your usage limit.', codexErrorInfo: 'usageLimitExceeded' } } })"))
    expect(await ask(full.plans)).toMatchObject({ r: 'You have hit your usage limit.', keys: 0 })
  })

  it('asks a key only where there is no plan', async () => {
    const { plans } = programs(CLAUDE({ loggedIn: false }, ''), CODEX(null, ''))
    expect(await ask(plans)).toMatchObject({ r: 'k', keys: 1, text: 'By a key.' })
    expect(await ask(plans, 'claude:opus')).toMatchObject({ r: expect.stringContaining('Claude Code is not signed in'), keys: 0 })
  })

  it('keeps Codex for the next question, refuses all it asks for, and starts none of the person\'s servers', async () => {
    const { plans, given } = programs(CLAUDE({ loggedIn: false }, ''), CODEX(PLUS, `say({ id: 99, method: 'item/commandExecution/requestApproval', params: { threadId: 'T' } }); ${TURN('Yes.')}`))
    await ask(plans)
    expect(await ask(plans, 'chatgpt:gpt-6.3-astra')).toMatchObject({ text: 'Yes.' })
    expect(given('starts')).toBe('x')
    const sent = given('codex.jsonl')!.trim().split('\n').map((l) => JSON.parse(l) as { id?: number; method?: string; params?: any; error?: unknown })
    expect(sent.filter((m) => m.id === 99).every((m) => !!m.error)).toBe(true)
    expect(sent.find((m) => m.method === 'thread/start')!.params.config.mcp_servers).toEqual({ mail: { enabled: false } })
  })

  it('says that a plan is at its limit as it is, since what waits goes by who is there to read it', async () => {
    const { plans } = programs(CLAUDE(SIGNED, `say({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your usage limit" })`), CODEX(null, ''))
    await plans.look()
    const rests: boolean[] = []
    heard = () => void rests.push(plans.rests('claude'))
    expect((await ask(plans)).text).toBe('')
    expect(rests).toContain(true)
    heard = () => {}
  })

  it('takes a program that fell over for no sign-out: what was there is there', async () => {
    const { plans } = programs(CLAUDE({ loggedIn: false }, ''), `if (fs.existsSync(dir + '/dead')) process.exit(1)\n${CODEX(PLUS, `fs.writeFileSync(dir + '/dead', ''); process.exit(1)`)}`)
    await plans.look()
    expect(plans.status().find((p) => p.id === 'chatgpt')?.is).toBe('ready')
    await ask(plans)
    await plans.look(true)
    expect(plans.status().find((p) => p.id === 'chatgpt')?.is).toBe('ready')
  })

  it('stops in the middle when it is told to', async () => {
    const { plans, given } = programs(CLAUDE({ loggedIn: false }, ''), CODEX(PLUS, "note('item/agentMessage/delta', { itemId: 'a', delta: 'Well, ' })"))
    await plans.look()
    const c = new AbortController()
    const asked = ask(plans, '', c.signal)
    await vi.waitFor(() => expect(given('codex.jsonl')).toContain('turn/start'), 5_000)
    setTimeout(() => c.abort(new Error('stopped')), 50)
    expect(await asked).toMatchObject({ r: 'stopped', keys: 0 })
    await vi.waitFor(() => expect(given('codex.jsonl')).toContain('turn/interrupt'), 5_000)
  })
})

describe.skipIf(process.platform === 'win32')('Gemini, through Google\'s own program', () => {
  const NONE = [CLAUDE({ loggedIn: false }, ''), CODEX(null, '')] as const

  it('is asked in a conversation of its own, on the plan and with no key', async () => {
    const { plans, given } = programs(...NONE, AGY(true, `${CHUNK('About ')} ${CHUNK('384,000 km.')} ok({ stopReason: 'end_turn', usage: { inputTokens: 9, outputTokens: 5 } })`))
    process.env.GEMINI_API_KEY = 'made-up'
    try {
      expect(await ask(plans)).toEqual({ r: 'gemini', keys: 0, text: 'About 384,000 km.', by: ['gemini on your Gemini plan', 'gemini on your Gemini plan'] })
    } finally {
      delete process.env.GEMINI_API_KEY
    }
    const a = JSON.parse(given('agy.json')!) as { args: string[]; env: string[] }
    expect([a.args, a.env.includes('GEMINI_API_KEY'), a.env.includes('MAYORLY_ASKS')]).toEqual([['acp', '--sandbox'], false, true])
    const sent = SENT(given)
    expect(sent.map((m) => m.method)).toEqual(['initialize', 'session/new', 'session/prompt'])
    expect(sent[2].params.prompt[0].text).toMatch(/^Be brief\.[^]*How far is the moon\?$/)
    expect(plans.status()[2]).toMatchObject({ id: 'gemini', is: 'ready' })
  })

  it('takes the model that was picked and the way of working that asks, and refuses whatever it asks for but the web', async () => {
    const asks = (kind: string, title: string) => `say({ jsonrpc: '2.0', id: '${kind}', method: 'session/request_permission', params: { sessionId: 'S', toolCall: { kind: '${kind}', title: '${title}' }, options: [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] } });`
    const session = { models: { currentModelId: 'gemini-4-pro', availableModels: [{ modelId: 'gemini-4-pro', name: 'Gemini 4 Pro' }, { modelId: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' }] }, modes: { currentModeId: 'auto', availableModes: [{ id: 'auto', name: 'Auto' }, { id: 'default', name: 'Ask first' }] } }
    const { plans, given } = programs(...NONE, AGY(true, `${asks('execute', 'rm -rf')} ${asks('fetch', 'Search the web')} ${CHUNK('Yes.')} ok({ stopReason: 'end_turn' })`, session))
    await ask(plans)
    // Which there are is known from then on.
    expect(plans.status()[2]).toMatchObject({ quick: 'gemini-3.8-flash', better: 'gemini', models: [{ id: 'gemini' }, { id: 'gemini-4-pro' }, { id: 'gemini-3.8-flash' }] })
    expect((await ask(plans, 'gemini:gemini-3.8-flash')).by.at(-1)).toBe('gemini-3.8-flash on your Gemini plan')
    const answered = (n: number) => vi.waitFor(() => expect(SENT(given).filter((m) => m.result)).toHaveLength(n), 5_000)
    await answered(4)
    const sent = SENT(given)
    expect(sent.filter((m) => m.method === 'session/set_mode').map((m) => m.params.modeId)).toEqual(['default', 'default'])
    expect(sent.filter((m) => m.method === 'session/set_model').map((m) => m.params.modelId)).toEqual(['gemini-3.8-flash'])
    // This question was without the web: neither is allowed.
    expect(sent.filter((m) => m.result).map((m) => m.result.outcome.optionId)).toEqual(['no', 'no', 'no', 'no'])
    await plans.ask('gemini', 'gemini', { ...Q, web: true }, () => {}, new AbortController().signal)
    await answered(6)
    expect(SENT(given).filter((m) => m.result).slice(4).map((m) => [m.id, m.result.outcome.optionId])).toEqual([['execute', 'no'], ['fetch', 'yes']])
  })

  it('says so when it is signed out or at its limit, and is left alone meanwhile', async () => {
    const out = programs(...NONE, AGY(true, `no({ code: -32000, message: 'Authentication required' })`))
    expect(await ask(out.plans)).toMatchObject({ r: expect.stringContaining('is not signed in'), keys: 0 })
    expect([out.plans.status()[2].is, out.plans.rests('gemini')]).toEqual(['out', true])
    const full = programs(...NONE, AGY(true, `no({ code: -32603, message: 'Internal error', data: { details: 'Quota exceeded for this model' } })`))
    expect(await ask(full.plans)).toMatchObject({ r: 'Your Gemini plan is at its limit for now' })
  })

  it('is stopped in the middle, and told so', async () => {
    const { plans, given } = programs(...NONE, AGY(true, CHUNK('Well, ')))
    await plans.look()
    const c = new AbortController()
    const asked = ask(plans, '', c.signal)
    await vi.waitFor(() => expect(given('acp.jsonl')).toContain('session/prompt'), 5_000)
    setTimeout(() => c.abort(new Error('stopped')), 50)
    expect(await asked).toMatchObject({ r: 'stopped' })
    await vi.waitFor(() => expect(given('acp.jsonl')).toContain('session/cancel'), 5_000)
  })

  it('is got and signed in from the AI tab, each by its maker\'s own line, and noticed once it is there', async () => {
    const opened: string[] = []
    const none = programs(...NONE, null, opened)
    await none.plans.setUp('gemini')
    expect(none.plans.status()[2]).toMatchObject({ is: 'missing', doing: 'install' })
    // On a Mac it is a file that Terminal runs, with that line and nothing else to it.
    if (process.platform === 'darwin') {
      expect(opened[0]).toMatch(/setup\/Install Antigravity CLI\.command$/)
      expect(readFileSync(opened[0], 'utf8').split('\n').filter((l) => /^(?!echo|clear|#|$)/.test(l))).toEqual(['curl -fsSL https://antigravity.google/cli/install.sh | bash'])
    }
    await none.plans.setUp('chatgpt')
    expect(none.plans.status()[1]).toMatchObject({ is: 'out', doing: 'signIn' })
    const here = programs(...NONE, AGY(false, ''))
    await here.plans.look()
    expect(here.plans.status()[2].is).toBe('out')
    await here.plans.setUp('gemini')
    await vi.waitFor(() => expect(here.plans.status()[2]).toEqual(expect.not.objectContaining({ doing: 'signIn' })), 5_000)
    expect(here.plans.status()[2].is).toBe('ready')
    expect(here.given('login')).toContain('login\n')
  })
})

it('leaves out of their environment what is Mayorly\'s, or a key', () => {
  const env = planEnv({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'u', OPENAI_API_KEY: 'k', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'x', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CONFIG_DIR: '/c', CODEX_HOME: '/x' })
  expect(Object.keys(env).sort()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'HOME', 'MAYORLY_ASKS', 'PATH'])
})

describe.skipIf(process.platform === 'win32')('which models there are', () => {
  it('is what each program says itself, with its own default', async () => {
    const p = programs(CLAUDE(SIGNED, ''), CODEX(PLUS, ''), null)
    await p.plans.look()
    await vi.waitFor(() => expect(p.plans.status()[0].models[0].about).toBe('For opus'), 5_000)
    const claude = p.plans.status()[0]
    expect(claude).toMatchObject({ is: 'ready', quick: 'haiku', better: 'sonnet' })
    expect(claude.models).toEqual([
      { id: 'opus', name: 'Claude Opus 5.5', about: 'For opus', efforts: ['low', 'high'], isDefault: true },
      { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', about: 'For claude-fable-5-2', efforts: ['low', 'high'] },
      { id: 'sonnet', name: 'Claude Sonnet 5.5', about: 'For sonnet', efforts: ['low', 'high'] },
      { id: 'haiku', name: 'Claude Haiku 5.5', about: 'For haiku', efforts: ['low', 'high'] },
    ])
    // Not asked again at every look, and what it said stays.
    await p.plans.look(true)
    expect(p.plans.status()[0].models).toHaveLength(4)
  })
})

describe.skipIf(process.platform === 'win32')('told no of one thing, Gemini ends its turn with nothing said', () => {
  // As agy 1.6.4 did on 26 December 2026: the call fails, and the turn is over.
  const REFUSED = `const n = (global.n = (global.n ?? 0) + 1); if (n === 1) { tell({ sessionUpdate: 'tool_call', toolCallId: 'c', title: 'Run ls', kind: 'execute' }); say({ jsonrpc: '2.0', id: 900, method: 'session/request_permission', params: { sessionId: 'S', toolCall: { toolCallId: 'c', title: 'Run ls', kind: 'execute' }, options: [{ optionId: 'y', kind: 'allow_once' }, { optionId: 'n', kind: 'reject_once' }] } }); setTimeout(() => ok({ stopReason: 'end_turn' }), 60) } else {`
  const PROMPTS = (given: (n: string) => string | null) => SENT(given).filter((m) => m.method === 'session/prompt').map((m) => String(m.params.prompt[0].text))

  it('is sent on without it, at a question and at a piece of work', async () => {
    const p = programs(CLAUDE({ loggedIn: false }, ''), CODEX(null, ''), AGY(true, `${REFUSED} ${CHUNK('It is in one folder.')} ok({ stopReason: 'end_turn' }) }`))
    await p.plans.look()
    expect((await ask(p.plans, 'gemini:gemini')).text).toBe('It is in one folder.')
    expect(PROMPTS(p.given).at(-1)).toMatch(/^That is not allowed here: Run ls\./)
    const w = await p.plans.work('gemini', { folder: p.dir, changes: false, internet: false, session: null }, 'Look.', () => {}, new AbortController().signal)
    expect(w.result).toBe('It is in one folder.')
    expect(PROMPTS(p.given).at(-2)).toMatch(/^Look\.\n\n.*Run no command/s)
    expect(PROMPTS(p.given).at(-1)).toMatch(/^That is not allowed here: Run ls\./)
  })

  it('is asked once more where it said nothing for no reason, and no more than that', async () => {
    const p = programs(CLAUDE({ loggedIn: false }, ''), CODEX(null, ''), AGY(true, `ok({ stopReason: 'end_turn' })`))
    await p.plans.look()
    const a = await ask(p.plans, 'gemini:gemini')
    expect([a.r, a.text]).toEqual(['Gemini ended without an answer', ''])
    expect(PROMPTS(p.given)).toHaveLength(2)
    expect(PROMPTS(p.given)[1]).toMatch(/^You ended without a word\./)
  })
})

describe.skipIf(process.platform === 'win32')('an account Google has not verified', () => {
  const SAYS_SO = `tell({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\\n⚠ Verification Required\\n' } }); ok({ stopReason: 'end_turn' })`
  it('is no plan to ask, says so, and is let in once that is done in the browser', async () => {
    const opened: string[] = []
    const p = programs(CLAUDE({ loggedIn: false }, ''), CODEX(null, ''), AGY(true, SAYS_SO), opened)
    writeFileSync(join(p.dir, 'locked'), '')
    await p.plans.look()
    expect(p.plans.status()[2]).toMatchObject({ is: 'out', verify: true })
    await p.plans.setUp('gemini')
    expect(opened).toEqual(['https://accounts.google.com/v3/signin/continue?a=1&b=2'])
    expect(p.plans.status()[2]).toMatchObject({ verify: true, doing: 'verify' })
    // Done there: it is found by itself, and the button is gone.
    rmSync(join(p.dir, 'locked'))
    await vi.waitFor(() => expect(p.plans.status()[2].is).toBe('ready'), 8_000)
    expect(p.plans.status()[2]).toEqual(expect.not.objectContaining({ verify: true }))
  }, 12_000)

  it("never takes that word for an answer or for work that is done, though it looked fine before", async () => {
    const p = programs(CLAUDE({ loggedIn: false }, ''), CODEX(null, ''), AGY(true, SAYS_SO))
    await p.plans.look()
    writeFileSync(join(p.dir, 'locked'), '')
    expect(await p.plans.work('gemini', { folder: p.dir, changes: true, internet: false, session: null }, 'Build it.', () => {}, new AbortController().signal).catch((e: Error & { kind: string }) => [e.kind, e.message])).toEqual(['auth', expect.stringContaining('verified first')])
    await vi.waitFor(() => expect(p.plans.status()[2]).toMatchObject({ is: 'out', verify: true }), 5_000)
    rmSync(join(p.dir, 'locked'))
    await p.plans.look(true)
    const a = await ask(p.plans, 'gemini:gemini')
    expect(a.text).not.toMatch(/verification/i)
    expect(a.r).toMatch(/verified first/)
  })
})

describe.skipIf(process.platform === 'win32')('work in a folder, for the AI that leads (shared/team.ts)', () => {
  const W = { folder: '', changes: true, internet: false, session: null }
  /** `says`: its help, and its version. */
  const RUN = (body: string, says = 'codex-cli 0.179.0') => `
if (args[0] === '--help' || args[0] === '--version') { console.log(${JSON.stringify(says)}); process.exit(0) }
if (args[0] === 'auth') { say(${JSON.stringify(SIGNED)}); process.exit(0) }
if (args[0] === 'app-server') lines((m) => m.method === 'initialize' ? say({ id: m.id, result: {} }) : m.method === 'account/read' ? say({ id: m.id, result: { account: ${JSON.stringify(PLUS)} } }) : m.method === 'model/list' ? say({ id: m.id, result: { data: [] } }) : m.id !== undefined && say({ id: m.id, result: {} }))
else { let t = ''; process.stdin.on('data', (c) => (t += c)).on('end', () => { fs.writeFileSync(dir + '/run.json', JSON.stringify({ args, cwd: process.cwd(), task: t, asks: process.env.MAYORLY_ASKS, git: process.env.GIT_CONFIG_GLOBAL })); ${body} }) }`
  const work = async (id: 'claude' | 'chatgpt' | 'gemini', p: ReturnType<typeof programs>, over: object = {}, signal = new AbortController().signal) => {
    await p.plans.look()
    const does: string[] = []
    const r = await p.plans.work(id, { ...W, folder: p.dir, ...over }, 'Build it.', (b) => void (b.does && does.push(b.does)), signal).catch((e: Error & { kind?: string }) => ({ no: e.message, kind: e.kind }))
    return { r, does, run: JSON.parse(p.given('run.json') ?? '{}') as { args: string[]; cwd: string; task: string; asks?: string; git?: string } }
  }

  it("Codex in the folder, by its own sandbox, and what it says last is the report", async () => {
    const p = programs(RUN(''), RUN(`say({ type: 'thread.started', thread_id: 'T' }); say({ type: 'item.started', item: { type: 'file_change', changes: [{ path: '/x/a.ts' }] } }); say({ type: 'item.completed', item: { type: 'agent_message', text: 'Built.', phase: 'final_answer' } }); say({ type: 'turn.completed' })`))
    const { r, does, run } = await work('chatgpt', p)
    expect(r).toEqual({ result: 'Built.', session: 'T' })
    expect(does).toEqual(['writes a.ts'])
    expect(run.task).toBe('Build it.')
    expect(run.args.join(' ')).toContain('-s workspace-write')
    // Nobody's hook takes it for a prompt somebody typed, and it hands nothing on.
    expect(run.asks).toBeTruthy()
  })

  it('sends model and effort on new and resumed work', async () => {
    const p = programs(RUN(`say({ type: 'result', subtype: 'success', result: 'Done.' })`), RUN(`say({ type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } }); say({ type: 'turn.completed' })`))
    for (const session of [null, 'S']) {
      const c = await work('chatgpt', p, { model: 'gpt-6.3-astra', effort: 'ultra', session })
      expect(c.run.args.join(' ')).toContain('-m gpt-6.3-astra --effort ultra')
      expect(c.run.args.slice(0, session ? 2 : 1)).toEqual(session ? ['exec', 'resume'] : ['exec'])
      const a = await work('claude', p, { model: 'opus', effort: 'max', session })
      expect(a.run.args.join(' ')).toContain('--model opus --effort max')
      expect(a.run.args.includes('--resume')).toBe(!!session)
    }
  })

  it('discovers model details before any work is given', async () => {
    const p = programs(CLAUDE(SIGNED, ''), CODEX(PLUS, ''), AGY(true, '', {}, 'gemini-helium-high\tGemini Helium (High)\ngemini-helium-low\tGemini Helium (Low)'))
    await p.plans.look()
    expect(p.plans.status().find((s) => s.id === 'gemini')).toMatchObject({ quick: 'gemini-helium-low', better: 'gemini', models: [
      { id: 'gemini' }, { id: 'gemini-helium-high', efforts: ['high'], isDefault: true }, { id: 'gemini-helium-low', efforts: ['low'] },
    ] })
    expect(p.plans.status().find((s) => s.id === 'chatgpt')?.models[0]).toMatchObject({ about: 'For difficult work.', efforts: ['low', 'high', 'ultra'] })
  })

  it('sets Gemini models before prompting by either ACP form, and continues if refused', async () => {
    for (const config of [false, true]) for (const refused of [false, true]) {
      const session = config
        ? { configOptions: [{ id: 'model', category: 'model', currentValue: 'gemini-helium-high', options: [{ value: 'gemini-helium-low', name: 'Gemini Helium (Low)' }] }] }
        : { models: { currentModelId: 'gemini-helium-high', availableModels: [{ modelId: 'gemini-helium-low', name: 'Gemini Helium (Low)' }] } }
      const method = config ? 'session/set_config_option' : 'session/set_model'
      const agy = AGY(true, `${CHUNK('Done.')} ok({ stopReason: 'end_turn' })`, session).replace("else if (m.method && m.id !== undefined) ok({})", `else if (m.method === '${method}' && ${refused}) no({ code: -32602, message: 'No model changes' }); else if (m.method && m.id !== undefined) ok({})`)
      const p = programs(CLAUDE(SIGNED, ''), CODEX(PLUS, ''), agy)
      const { r } = await work('gemini', p, { model: 'gemini-helium-low', effort: 'low' })
      expect(r).toEqual({ result: 'Done.', session: null })
      const sent = SENT(p.given)
      expect(sent.find((m) => m.method === method)?.params).toMatchObject(config ? { sessionId: 'S', configId: 'model', value: 'gemini-helium-low' } : { sessionId: 'S', modelId: 'gemini-helium-low' })
      expect(sent.findIndex((m) => m.method === method)).toBeLessThan(sent.findIndex((m) => m.method === 'session/prompt'))
      if (refused) expect((await import('./log')).log.warn).toHaveBeenCalledWith('[team]', 'Gemini would not take the model; using its own:', expect.any(String))
    }
  })

  it('Claude Code the same, and a plan at its limit is told from other trouble', async () => {
    const fine = await work('claude', programs(RUN(`say({ type: 'system', subtype: 'init', session_id: 'S' }); say({ type: 'result', subtype: 'success', result: 'Done.' })`), RUN('')), { changes: false })
    expect(fine.r).toEqual({ result: 'Done.', session: 'S' })
    expect(fine.run.args.join(' ')).toContain('--permission-mode dontAsk')
    const spent = await work('claude', programs(RUN(`say({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your usage limit" })`), RUN('')))
    expect(spent.r).toMatchObject({ kind: 'rate' })
    const broke = await work('chatgpt', programs(RUN(''), RUN(`console.error('no such flag'); process.exit(2)`)))
    expect(broke.r).toMatchObject({ kind: 'other', no: expect.stringContaining('no such flag') })
  })

  it('is held to the folder where it only looks, by a version that can be', async () => {
    const done = [`say({ type: 'result', subtype: 'success', result: 'Seen.' })`, `say({ type: 'item.completed', item: { type: 'agent_message', text: 'Seen.' } }); say({ type: 'turn.completed' })`]
    const now = programs(RUN(done[0], '  --restricted   Restricted mode'), RUN(done[1], 'codex-cli 0.180.0-alpha.5.1'))
    expect((await work('claude', now, { changes: false })).run.args).toContain('--restricted')
    expect((await work('claude', now)).run.args).not.toContain('--restricted')
    const looks = (await work('chatgpt', now, { changes: false })).run
    if (process.platform === 'win32') expect(looks.args).toContain('-s')
    else expect([looks.args.includes('default_permissions="mayorly"'), looks.args.includes('-s'), looks.git]).toEqual([true, false, '/dev/null'])
    // An older one is asked for nothing it does not know.
    const old = programs(RUN(done[0], '  --resume'), RUN(done[1]))
    expect((await work('claude', old, { changes: false })).run.args).not.toContain('--restricted')
    expect((await work('chatgpt', old, { changes: false })).run.args.join(' ')).toMatch(/-s read-only -$/)
  })

  it('takes the history of a worktree along, and no other place its folder points to', () => {
    const at = mkdtempSync(join(tmpdir(), 'history-'))
    const make = (p: string, text?: string) => (mkdirSync(join(at, p, text === undefined ? '' : '..'), { recursive: true }), text !== undefined && writeFileSync(join(at, p), text))
    make('main/.git/objects')
    make('main/.git/HEAD', 'ref: refs/heads/main')
    make('main/.git/worktrees/ferns/commondir', '../..\n')
    make('ferns/.git', `gitdir: ${join(at, 'main/.git/worktrees/ferns')}\n`)
    expect(historyOf(join(at, 'ferns'))).toEqual([realpathSync(join(at, 'main/.git'))])
    // A repository has its own in it already, and a folder can write anything into that file.
    make('.ssh/id', 'x')
    make('trick/.git', `gitdir: ${join(at, '.ssh')}\n`)
    expect([historyOf(join(at, 'main')), historyOf(join(at, 'trick')), historyOf(join(at, 'nowhere'))]).toEqual([[], [], []])
    rmSync(at, { recursive: true, force: true })
  })

  it('stops when it is told to', async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(new Error('stopped')), 400)
    const { r } = await work('chatgpt', programs(RUN(''), RUN(`say({ type: 'thread.started', thread_id: 'T' }); setInterval(() => {}, 1000)`)), {}, stop.signal)
    expect(r).toMatchObject({ no: 'stopped' })
  })

  it("Google's agy in a conversation of its own there, which may write only where the work may", async () => {
    const onPrompt = `tell({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'I look.' } }); tell({ sessionUpdate: 'tool_call', title: 'Edit a.ts' }); say({ jsonrpc: '2.0', id: 900, method: 'session/request_permission', params: { sessionId: 'S', toolCall: { kind: 'edit' }, options: [{ optionId: 'y', kind: 'allow_once' }, { optionId: 'n', kind: 'reject_once' }] } }); setTimeout(() => { ${CHUNK('All there.')} ok({ stopReason: 'end_turn' }) }, 150)`
    for (const changes of [true, false]) {
      const p = programs(CLAUDE({ loggedIn: false }, ''), CODEX(null, ''), AGY(true, onPrompt))
      const { r, does } = await work('gemini', p, { changes })
      expect(r).toEqual({ result: 'All there.', session: null })
      expect(does).toEqual(['Edit a.ts'])
      const sent = SENT(p.given)
      expect(sent.find((m) => m.method === 'session/new')?.params).toMatchObject({ cwd: p.dir })
      expect(sent.find((m) => m.id === 900)?.result).toEqual({ outcome: { outcome: 'selected', optionId: changes ? 'y' : 'n' } })
    }
  })
})
