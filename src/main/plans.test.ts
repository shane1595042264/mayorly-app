import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnswerBit, Question } from '../shared/ai/answer'
import type { By } from '../shared/ask'

// Asking on a plan, with stand-ins for the two programs that speak as the real ones do (Claude Code 2.1.312, Codex 0.179).

vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
const { askWhoever, makePlans, planEnv } = await import('./plans')

const Q: Question = { system: () => 'Be brief.', before: [], question: 'How far is the moon?', web: false }

/** Programs of a line of Node each; what they were given is written beside them. */
function programs(claude: string, codex: string) {
  const dir = mkdtempSync(join(tmpdir(), 'plans-'))
  const make = (name: string, body: string) => {
    const file = join(dir, name)
    writeFileSync(file, `#!${process.execPath}\nconst fs = require('node:fs'), dir = ${JSON.stringify(dir)}, args = process.argv.slice(2), say = (x) => console.log(JSON.stringify(x))\nconst lines = (fn) => require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => fn(JSON.parse(l)))\n${body}`)
    chmodSync(file, 0o755)
    return file
  }
  const [c, x] = [make('claude', claude), make('codex', codex)]
  const given = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null)
  const plans = makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', find: { claude: async () => c, chatgpt: async () => x } })
  open.push(plans)
  return { plans, given }
}
const open: { end(): void }[] = []
afterEach(() => open.splice(0).forEach((p) => p.end()))

const CLAUDE = (status: object, answer: string) => `
if (args[0] === 'auth') { say(${JSON.stringify(status)}); process.exit(0) }
fs.writeFileSync(dir + '/claude.json', JSON.stringify({ args, env: Object.keys(process.env), cwd: process.cwd() }))
lines((m) => { fs.writeFileSync(dir + '/asked.json', JSON.stringify(m)); say({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-6' }); ${answer} })`
const SAYS = (t: string) => `say({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'text_delta', text: ${JSON.stringify(t)} } } }); say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 3, output_tokens: 4 } }); process.exit(0)`
const SIGNED = { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' }

const CODEX = (account: object | null, onTurn: string) => `
fs.appendFileSync(dir + '/starts', 'x')
lines((m) => {
  fs.appendFileSync(dir + '/codex.jsonl', JSON.stringify(m) + '\\n')
  const ok = (result) => say({ id: m.id, result }), note = (method, params) => say({ method, params: { threadId: 'T', ...params } })
  if (m.method === 'initialize') ok({})
  if (m.method === 'account/read') ok({ account: ${JSON.stringify(account)} })
  if (m.method === 'model/list') ok({ data: [{ id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', isDefault: true }] })
  if (m.method === 'config/read') ok({ config: { mcp_servers: { mail: {} } } })
  if (m.method === 'thread/start') ok({ thread: { id: 'T' } })
  if (m.method === 'turn/start') { ok({ turn: { id: 'U' } }); ${onTurn} }
})`
const TURN = (t: string) => `note('item/agentMessage/delta', { itemId: 'a', delta: ${JSON.stringify(t)} }); note('turn/completed', { turn: { status: 'completed' } })`
const PLUS = { type: 'chatgpt', planType: 'plus' }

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
    expect(plans.status().map((p) => [p.id, p.is, p.plan])).toEqual([['claude', 'ready', 'max'], ['chatgpt', 'ready', 'plus']])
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
    expect(await ask(plans, 'claude:opus')).toMatchObject({ r: expect.stringContaining('claude auth login'), keys: 0 })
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

it('leaves out of their environment what is Mayorly\'s, or a key', () => {
  const env = planEnv({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'u', OPENAI_API_KEY: 'k', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'x', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CONFIG_DIR: '/c', CODEX_HOME: '/x' })
  expect(Object.keys(env).sort()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'HOME', 'PATH'])
})
