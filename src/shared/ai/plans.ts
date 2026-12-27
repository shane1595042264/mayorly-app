import type { Answered, AnswerBit, Asking } from './answer'
import { ProviderError } from './providers'

// An AI on a plan the person already pays for, with no key (MAYOR-101, 130): Claude through Claude Code, ChatGPT through
// Codex and Gemini through Antigravity's command line, `agy`, each the maker's own program as it is installed on this
// computer, signed in by the person with its own sign-in. Google's terms allow its program to be run so and given a window
// of somebody else's, unmodified and by its own ways in (antigravity.google/docs/faq): that is `agy acp`, below.
// Mayorly never sees that sign-in; it starts the program, gives it the question and reads what comes back. Here is what
// they are told and how their answers read, pure; finding and running them is main/plans.ts.

export type PlanId = 'claude' | 'chatgpt' | 'gemini'
export const PLAN_IDS: PlanId[] = ['claude', 'chatgpt', 'gemini']
export const PLAN_NAME: Record<PlanId, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' }
/** The program each goes through. */
export const PLAN_BY: Record<PlanId, string> = { claude: 'Claude Code', chatgpt: 'the ChatGPT app', gemini: "Google's Antigravity CLI" }

export interface Named { id: string; name: string; about?: string; efforts?: string[]; isDefault?: boolean }
export interface PlanStatus {
  id: PlanId
  /** Signed in and there to be asked; not signed in; not on this computer; or nobody has looked yet. */
  is: 'ready' | 'out' | 'missing' | 'unknown'
  /** The plan, as its maker calls it ("plus"), where that is told. */
  plan: string | null
  models: Named[]
  /** The model for a question where none was picked. */
  quick: string
  better: string
  /** Its program is being put on this computer, or signed in, by the person: it is looked at again and again until it is there. */
  doing?: 'install' | 'signIn' | 'verify'
  /** Signed in, but its maker wants the account verified in the browser before its program may use the plan (Google does, of some). */
  verify?: boolean
}

/** What brings a program onto this computer, as its maker's own page has it: a line for a terminal, or a page. */
export const GET_PLAN: Record<PlanId, { page: string; mac: string | null; win: string | null }> = {
  claude: { page: 'https://claude.com/claude-code', mac: 'curl -fsSL https://claude.ai/install.sh | bash', win: 'irm https://claude.ai/install.ps1 | iex' },
  chatgpt: { page: 'https://chatgpt.com/download', mac: null, win: null },
  gemini: { page: 'https://antigravity.google/docs/getting-started/', mac: 'curl -fsSL https://antigravity.google/cli/install.sh | bash', win: 'irm https://antigravity.google/cli/install.ps1 | iex' },
}
/** What signs it in, given to its program: that opens the browser and waits there. */
export const SIGN_IN: Record<PlanId, string[]> = { claude: ['auth', 'login'], chatgpt: ['login'], gemini: ['login'] }

/** Claude Code takes these names for the newest of each. */
export const CLAUDE_MODELS: Named[] = ['sonnet', 'opus', 'haiku', 'fable'].map((id) => ({ id, name: `Claude ${id[0].toUpperCase()}${id.slice(1)}`, efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }))

/** Its own choice of model, for as long as nobody knows which there are. */
export const GEMINI_AUTO = 'gemini'
const FIRST_GUESS: Record<PlanId, Pick<PlanStatus, 'models' | 'quick' | 'better'>> = {
  claude: { models: CLAUDE_MODELS, quick: 'haiku', better: 'sonnet' },
  chatgpt: { models: [], quick: '', better: '' },
  gemini: { models: [{ id: GEMINI_AUTO, name: 'Gemini' }], quick: GEMINI_AUTO, better: GEMINI_AUTO },
}
export const planUnknown = (id: PlanId): PlanStatus => ({ id, is: 'unknown', plan: null, ...FIRST_GUESS[id] })

/**
 * What `claude auth status` says. A plan is a sign-in with a Claude account, or the token that Claude Code makes of one
 * (`token`: there is one). A key is none, nor is a profile of the Claude Console, which it falls back on where the
 * sign-in has ended: that is paid by use, and it says "signed in" of one that has long run out, too.
 */
export function claudeStatus(out: string, token = false): PlanStatus {
  const x = parse(out.slice(Math.max(0, out.indexOf('{'))))
  const ready = x?.loggedIn === true && (x.authMethod === 'claude.ai' || (token && x.authMethod === 'oauth_token'))
  return { ...planUnknown('claude'), is: ready ? 'ready' : 'out', plan: ready && typeof x!.subscriptionType === 'string' ? x!.subscriptionType : null }
}
/** What Codex says of the account it goes by, and of its models. */
export function codexStatus(account: unknown, models: unknown): PlanStatus {
  const a = (account as Json | null)?.account as Json | null | undefined
  const ready = a?.type === 'chatgpt'
  return { ...planUnknown('chatgpt'), is: ready ? 'ready' : 'out', plan: ready && typeof a!.planType === 'string' ? a!.planType : null, ...codexModels((models as Json | null)?.data) }
}

/** The models Codex names, and which of them answers when none was picked: its own first choice, and the smallest there is. */
export function codexModels(data: unknown): Pick<PlanStatus, 'models' | 'quick' | 'better'> {
  const all = (Array.isArray(data) ? data : []).filter((m) => m && typeof m.id === 'string' && !m.hidden)
  const models: Named[] = all.map((m) => ({
    id: m.id as string, name: String(m.displayName || m.id).replace(/-(?=\D)/g, ' ').replace(/^GPT /, 'GPT-'),
    ...(typeof m.description === 'string' && m.description.trim() ? { about: m.description.replace(/\s+/g, ' ').trim().slice(0, 110) } : {}),
    ...(Array.isArray(m.supportedReasoningEfforts) ? { efforts: [...new Set<string>(m.supportedReasoningEfforts.flatMap((e: Json) => typeof e?.reasoningEffort === 'string' && e.reasoningEffort !== 'persistent' ? [e.reasoningEffort] : []))] } : {}),
    ...(m.isDefault ? { isDefault: true } : {}),
  }))
  const better = all.find((m) => m.isDefault)?.id ?? models[0]?.id ?? ''
  return { models, better, quick: models.find((m) => /luna|mini|nano|flash/i.test(m.id))?.id ?? better }
}

// ---- who is asked ----

/** What was picked in Settings or in the window (`askModel`): a plan or the keys, and the model; null, whichever there is. */
export function pickOf(x: string): { by: PlanId | 'keys'; model: string } | null {
  const [, by, model] = x.match(/^(claude|chatgpt|gemini|keys):(.+)$/) ?? []
  return by ? { by: by as PlanId | 'keys', model } : null
}

export type Route = { by: PlanId; model: string } | { by: 'keys'; model: string | null }

/**
 * Where a question goes, one after the other. `to`: the plans whose turn it is (round.ts), or the one that was asked by
 * name, and those alone. Else a pick is that and nothing else. With neither, the plans that are signed in, and a key only
 * where there is no plan: who has one does not want to pay by the question without knowing.
 */
export function routesOf(pick: string, how: 'quick' | 'better', plans: PlanStatus[], to: readonly PlanId[] | null = null): Route[] {
  const p = pickOf(pick)
  if (to?.length) return to.map((by) => ({ by, model: p?.by === by ? p.model : plans.find((x) => x.id === by)?.[how] || planUnknown(by)[how] }))
  if (p) return [p.by === 'keys' ? { by: 'keys', model: p.model } : { by: p.by, model: p.model }]
  const ready = plans.filter((x) => x.is === 'ready' && x[how])
  return ready.length ? ready.map((x) => ({ by: x.id, model: x[how] })) : [{ by: 'keys', model: null }]
}

/** Why a plan cannot be asked. */
export const notReady = (id: PlanId, is: PlanStatus['is']): string =>
  is === 'missing' ? `${upper(PLAN_BY[id])} is not on this computer. The AI tab has a button that gets it` : `${upper(PLAN_BY[id])} is not signed in. The AI tab has a button for that`
const upper = (x: string) => x[0].toUpperCase() + x.slice(1)

// ---- what they are told ----

/** Said besides to a program that could do more than answer. */
const ONLY_ANSWER = (web: boolean) => `

${web ? 'Your only tool is the web search. When you used it, end with one last line that begins with "Sources:" and has the pages you went by as Markdown links, three at the most; put no links anywhere else. Without it, name no sources.' : 'You have no tools here.'} Read, write and run nothing on this computer.`

/** One message with all of it: neither program can be handed a conversation that it did not have. */
export function planPrompt(q: Pick<Asking, 'before' | 'question'>): string {
  if (!q.before.length) return q.question
  return `What was asked and answered before, in this window:\n\n${q.before.map((x) => `They asked: ${x.question}\nYou answered: ${x.answer}`).join('\n\n')}\n\nNow they ask: ${q.question}`
}
export const planSystem = (q: Asking): string => (q.bare ? q.system : q.system + ONLY_ANSWER(q.web))

// ---- what comes back ----

export interface Reading {
  /** What one line of its output comes to. */
  read(line: string): AnswerBit[]
  /** What is still held back when it is over. */
  rest(): AnswerBit[]
  /** It is over: how it went, or why it did not. */
  over(): Answered | ProviderError | null
  /** The model it says it goes by. */
  model(): string | null
}

const LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g
/**
 * An answer's text as it is written, without its last line of sources, which are told by themselves, and without the marks
 * OpenAI's models put where a page of theirs would show a citation.
 */
export function sourced() {
  let held = ''
  let tail: string | null = null
  /** Nothing was let go of yet: what is held begins a line. */
  let first = true
  const flush = (all: boolean): string => {
    held = held.replace(/\uE200[^\uE201]*\uE201/g, '')
    const at = held.search(first ? /(?:^|\n)[ \t]*(?:[*_#>-]+[ \t]*)*Sources?[*_]*:/i : /\n[ \t]*(?:[*_#>-]+[ \t]*)*Sources?[*_]*:/i)
    if (at >= 0) {
      const out = held.slice(0, at)
      tail = held.slice(at)
      held = ''
      return out.replace(/\s+$/, '')
    }
    if (all) return ((x) => ((held = ''), x))(held)
    // The last line may still become that one, and a mark may still be open.
    const open = held.lastIndexOf('\uE200')
    const line = held.lastIndexOf('\n') + 1
    const may = (first || line > 0) && /^[ \t]*(?:[*_#>-]+[ \t]*)*(?:S(?:o(?:u(?:r(?:c(?:e(?:s?[*_]*)?)?)?)?)?)?)?$/i.test(held.slice(line))
    const from = Math.min(open < 0 ? held.length : open, may ? held.slice(0, line).trimEnd().length : held.length)
    const out = held.slice(0, from)
    held = held.slice(from)
    return out
  }
  return {
    text(x: string): AnswerBit[] {
      if (tail !== null) return (tail += x), []
      held += x
      const out = flush(false)
      if (out) first = false
      return out ? [{ kind: 'text', text: out }] : []
    },
    rest(): AnswerBit[] {
      let out = tail === null ? flush(true) : ''
      const all = tail ?? ''
      tail = null
      // A line that only looked like that one, or with more of the answer after it, is part of it.
      if (all.split('\n').some((l) => l.trim() && !/https?:\/\//.test(l) && !/^\W*sources?\W*$/i.test(l))) out += all
      const links = [...all.matchAll(LINK)].map((m): AnswerBit => ({ kind: 'source', title: m[1], url: m[2] }))
      const bare = links.length ? [] : [...all.matchAll(/https?:\/\/[^\s)>\]]+/g)].map((m): AnswerBit => ({ kind: 'source', title: '', url: m[0] }))
      first = true
      return [...(out ? [{ kind: 'text' as const, text: out }] : []), ...links, ...bare]
    },
  }
}

type Json = Record<string, any>
const parse = (line: string): Json | null => {
  try {
    const x = JSON.parse(line) as unknown
    return x && typeof x === 'object' ? (x as Json) : null
  } catch {
    return null
  }
}

/** What Claude Code was given to do, and nothing of the person's own setup: no hooks, no memory, no folder, no other tools. */
export const claudeArgs = (model: string, q: Asking): string[] => [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
  '--model', model, '--effort', 'low', '--system-prompt', planSystem(q),
  '--tools', q.web ? 'WebSearch' : '', ...(q.web ? ['--allowedTools', 'WebSearch'] : []),
  '--strict-mcp-config', '--safe-mode', '--disable-slash-commands', '--no-session-persistence', '--permission-prompts', 'none', '--max-turns', '8',
]
export const claudeMessage = (q: Asking): string => `${JSON.stringify({
  type: 'user', parent_tool_use_id: null,
  message: { role: 'user', content: [...(q.picture ? [{ type: 'image', source: { type: 'base64', media_type: q.picture.type, data: q.picture.data } }] : []), { type: 'text', text: planPrompt(q) }] },
})}\n`

/** Claude Code's `stream-json`, a line at a time. */
export function claudeReading(): Reading {
  const text = sourced()
  let over: Answered | ProviderError | null = null
  let model: string | null = null
  let searches = 0
  let failed: string | null = null
  return {
    read(line) {
      const x = parse(line)
      if (!x) return []
      if (x.type === 'system' && x.subtype === 'init' && typeof x.model === 'string') return (model = x.model), []
      if (x.type === 'assistant' && x.error) return (failed = String(x.error)), []
      if (x.type === 'stream_event' && !x.parent_tool_use_id) {
        const e = x.event ?? {}
        if (e.type === 'content_block_start' && /tool_use/.test(e.content_block?.type)) return searches++, [...text.rest(), { kind: 'looks' }]
        if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') return text.text(String(e.delta.text ?? ''))
        return []
      }
      if (x.type !== 'result') return []
      const u = x.usage ?? {}
      const said = String(x.result ?? (Array.isArray(x.errors) ? x.errors.join(' ') : '')).trim()
      const sum = { inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), outputTokens: u.output_tokens ?? 0, searches }
      if (x.is_error || (x.subtype && x.subtype !== 'success')) over = claudeRefused(failed ?? String(x.subtype ?? ''), said)
      else over = { ...sum, end: x.stop_reason === 'refusal' ? 'refused' : x.stop_reason === 'max_tokens' ? 'long' : 'whole' }
      return []
    },
    rest: () => text.rest(),
    over: () => over,
    model: () => model,
  }
}

export function claudeRefused(kind: string, said: string): ProviderError {
  if (/authentication|oauth|billing/.test(kind) || /not logged in|login expired|\/login\b/i.test(said)) return new ProviderError('auth', 401, notReady('claude', 'out'))
  if (/rate_limit/.test(kind) || /limit/i.test(said)) return new ProviderError('rate', 429, `Your Claude plan is at its limit${/resets? ([^.·]+)/i.test(said) ? `: it resets ${said.match(/resets? ([^.·]+)/i)![1].trim()}` : ' for now'}`)
  if (/model/.test(kind) || /issue with the selected model/i.test(said)) return new ProviderError('model', 404, 'Your Claude plan has no such model: pick another one')
  if (/overloaded|server_error/.test(kind)) return new ProviderError('other', 529, 'Claude is overloaded just now')
  return new ProviderError('other', 500, said.slice(0, 200) || 'Claude Code gave no answer')
}

/** Everything in Codex that is not answering, off for this conversation; one it does not know it leaves alone. */
const CODEX_OFF = ['hooks', 'apps', 'plugins', 'remote_plugin', 'shell_tool', 'unified_exec', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation', 'multi_agent', 'multi_agent_v2', 'memories', 'tool_suggest', 'goals', 'sleep_tool', 'skill_mcp_dependency_install']
/** `servers`: the person's own MCP servers by name, none of which starts for this. */
export const codexThread = (model: string, q: Asking, cwd: string, servers: string[]): Json => ({
  model, cwd, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, baseInstructions: planSystem(q),
  config: {
    web_search: q.web ? 'live' : 'disabled', project_doc_max_bytes: 0,
    // The web is reached through the box that code of its own runs in, which has nothing else in it.
    features: Object.fromEntries([...CODEX_OFF, ...(q.web ? [] : ['code_mode_host'])].map((f) => [f, false])),
    ...(servers.length ? { mcp_servers: Object.fromEntries(servers.map((n) => [n, { enabled: false }])) } : {}),
  },
})
export const codexTurn = (threadId: string, q: Asking): Json => ({
  threadId, effort: 'low',
  input: [{ type: 'text', text: planPrompt(q), text_elements: [] }, ...(q.picture ? [{ type: 'image', url: `data:${q.picture.type};base64,${q.picture.data}` }] : [])],
})

/** The notifications of Codex's app server about one conversation. */
export function codexReading(threadId: string): Reading {
  const text = sourced()
  /** What it says on its way, which is no part of the answer. */
  const aside = new Set<string>()
  let over: Answered | ProviderError | null = null
  let model: string | null = null
  let searches = 0
  let why: Json | null = null
  const used = { inputTokens: 0, outputTokens: 0 }
  return {
    read(line) {
      const x = parse(line)
      const p = x?.params as Json | undefined
      if (!x?.method || !p || p.threadId !== threadId) return []
      const item = p.item as Json | undefined
      switch (x.method) {
        case 'item/started':
          if (item?.type === 'webSearch') return searches++, [...text.rest(), { kind: 'looks' }]
          if (item?.type === 'agentMessage' && item.phase === 'commentary') aside.add(String(item.id))
          return []
        case 'item/agentMessage/delta':
          return aside.has(String(p.itemId)) ? [] : text.text(String(p.delta ?? ''))
        case 'model/rerouted':
          if (typeof p.toModel === 'string') model = p.toModel
          return []
        case 'thread/tokenUsage/updated': {
          const t = p.tokenUsage?.total ?? {}
          Object.assign(used, { inputTokens: t.inputTokens ?? 0, outputTokens: t.outputTokens ?? 0 })
          return []
        }
        case 'error':
          if (!p.willRetry) why = p.error ?? null
          return []
        case 'turn/completed':
          over = p.turn?.status === 'completed' ? { ...used, searches, end: 'whole' } : codexRefused(p.turn?.error ?? why)
          return []
        default:
          return []
      }
    },
    rest: () => text.rest(),
    over: () => over,
    model: () => model,
  }
}

export function codexRefused(e: Json | null): ProviderError {
  const info = e?.codexErrorInfo
  const kind = typeof info === 'string' ? info : Object.keys(info ?? {})[0] ?? ''
  const said = String(e?.message ?? '').trim()
  if (/usageLimit|spendLimit/i.test(kind) || /usage limit/i.test(said)) return new ProviderError('rate', 429, /limit/i.test(said) ? said.slice(0, 200) : 'Your ChatGPT plan is at its limit for now')
  if (/rateLimit|Overloaded|Capacity/i.test(kind)) return new ProviderError('rate', 429, 'ChatGPT is too busy just now')
  if (kind === 'unauthorized') return new ProviderError('auth', 401, notReady('chatgpt', 'out'))
  if (kind === 'modelNotFound' || /model .*(?:not supported|not found|does not exist)/i.test(said)) return new ProviderError('model', 404, 'Your ChatGPT plan has no such model: pick another one')
  if (/policy/i.test(kind)) return new ProviderError('other', 451, 'It would not answer that')
  return new ProviderError('other', 500, said.slice(0, 200) || 'ChatGPT gave no answer')
}

// ---- Gemini, by the Agent Client Protocol (agentclientprotocol.com) ----

/** It has no place for a system prompt of somebody else's: what it is told goes in front of the question. */
export const acpPrompt = (q: Asking): Json[] => [
  { type: 'text', text: `${planSystem(q)}\n\n---\n\n${planPrompt(q)}` },
  ...(q.picture ? [{ type: 'image', mimeType: q.picture.type, data: q.picture.data }] : []),
]

export interface AcpModels {
  models: Named[]
  /** The one it goes by when nobody says another. */
  current: string | null
  /** How another one is asked for. */
  pick(sessionId: string, model: string): { method: string; params: Json }
}
/** What Claude Code says of the models this plan has, as it starts: its aliases and the versions beside them, with its own word on each. */
export function claudeModels(data: unknown): Named[] {
  const all = (Array.isArray(data) ? (data as Json[]) : []).filter((m) => typeof m?.value === 'string' && typeof m.displayName === 'string')
  const own = all.find((m) => m.value === 'default')?.resolvedModel
  const models = all.filter((m) => m.value !== 'default')
  const first = models.find((m) => own && m.resolvedModel === own)
  return models.map((m) => ({
    id: m.value as string, name: /^claude/i.test(m.displayName) ? m.displayName : `Claude ${m.displayName}`,
    ...(typeof m.description === 'string' && m.description.trim() ? { about: m.description.replace(/\s+/g, ' ').trim().slice(0, 110) } : {}),
    ...(Array.isArray(m.supportedEffortLevels) ? { efforts: (m.supportedEffortLevels as unknown[]).filter((e): e is string => typeof e === 'string') } : {}),
    ...(m === first ? { isDefault: true } : {}),
  }))
}
/** The tab-separated list from `agy models`; notices and errors are no models. */
export function agyModels(out: string): Named[] {
  const models = new Map<string, Named>()
  for (const line of out.split(/\r?\n/)) {
    const m = line.trim().match(/^(gemini-[a-z0-9]+(?:-[a-z0-9]+)*-(low|medium|high|xhigh))\t([^\t]+)$/)
    if (m) models.set(m[1], { id: m[1], name: m[3].trim(), efforts: [m[2]] })
  }
  return [...models.values()]
}
/** The models a new conversation can go by, in either way the protocol has of saying so; null where it says none. */
export function acpModels(s: Json): AcpModels | null {
  const m = s.models as Json | undefined
  if (Array.isArray(m?.availableModels) && m!.availableModels.length) {
    return { models: m!.availableModels.map((x: Json) => ({ id: String(x.modelId), name: String(x.name || x.modelId) })), current: m!.currentModelId ?? null, pick: (sessionId, modelId) => ({ method: 'session/set_model', params: { sessionId, modelId } }) }
  }
  const o = (Array.isArray(s.configOptions) ? (s.configOptions as Json[]) : []).find((x) => x?.category === 'model' || x?.id === 'model')
  const all = (Array.isArray(o?.options) ? (o!.options as Json[]) : []).flatMap((x) => (Array.isArray(x?.options) ? (x.options as Json[]) : [x])).filter((x) => typeof x?.value === 'string')
  return all.length ? { models: all.map((x) => ({ id: x.value as string, name: String(x.name || x.value) })), current: o!.currentValue ?? null, pick: (sessionId, value) => ({ method: 'session/set_config_option', params: { sessionId, configId: o!.id, value } }) } : null
}
/** Its models as a status has them: the quick one is a Flash, or its own choice thinking the least, and the better one its own choice. */
export const geminiModels = (all: Named[], current: string | null = null): Pick<PlanStatus, 'models' | 'quick' | 'better'> => ({
  models: [...FIRST_GUESS.gemini.models, ...all.map((m) => ({ ...m, ...(m.id.match(/-(low|medium|high|xhigh)$/) ? { efforts: [m.id.split('-').at(-1)!] } : {}), ...(m.id === current ? { isDefault: true } : {}) }))],
  quick: (all.find((m) => /flash/i.test(m.id) && !/lite/i.test(m.id)) ?? all.find((m) => /flash/i.test(m.id))
    ?? all.find((m) => !!current && m.id !== current && m.id === current.replace(/-(?:medium|x?high)$/, '-low')))?.id ?? GEMINI_AUTO,
  better: GEMINI_AUTO,
})
/** The way of working in which it asks before it does anything, so that all but a look at the web can be refused. */
export function acpMode(s: Json): string | null {
  const all = Array.isArray(s.modes?.availableModes) ? (s.modes.availableModes as Json[]) : []
  const is = all.find((m) => /^(?:default|ask|manual|normal|request)/i.test(String(m?.id ?? ''))) ?? all.find((m) => /\b(?:ask|manual|default)/i.test(String(m?.name ?? '')))
  return is && is.id !== s.modes.currentModeId ? String(is.id) : null
}
/** Its question whether it may: the web where it is asked with that, and nothing else, ever. */
export function acpMay(p: Json, web: boolean): Json {
  const call = (p?.toolCall ?? {}) as Json
  const looks = web && (call.kind === 'fetch' || (/\bweb|google|internet/i.test(String(call.title ?? '')) && !/^(?:edit|delete|move|execute)$/.test(String(call.kind ?? ''))))
  const o = (Array.isArray(p?.options) ? (p.options as Json[]) : []).find((x) => x?.kind === (looks ? 'allow_once' : 'reject_once'))
  return { outcome: o ? { outcome: 'selected', optionId: o.optionId } : { outcome: 'cancelled' } }
}

/** What it says of one conversation while it answers; how that ended is in the answer to the prompt itself (`acpOver`). */
export function acpReading(sessionId: string): Omit<Reading, 'over' | 'model'> & { searches(): number } {
  const text = sourced()
  let searches = 0
  return {
    read(line) {
      const p = parse(line)?.params as Json | undefined
      const u = p?.sessionId === sessionId ? (p.update as Json | undefined) : undefined
      if (u?.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') return text.text(String(u.content.text ?? ''))
      if (u?.sessionUpdate === 'tool_call') return searches++, [...text.rest(), { kind: 'looks' }]
      return []
    },
    rest: () => text.rest(),
    searches: () => searches,
  }
}
/** What it was just told no of, by the answer it got; null where it was let. */
export function acpDenied(p: Json, answer: Json): string | null {
  const o = answer.outcome as { outcome?: string; optionId?: unknown }
  const kind = (Array.isArray(p?.options) ? (p.options as Json[]) : []).find((x) => x?.optionId === o.optionId)?.kind
  if (o.outcome === 'selected' && !/^reject/.test(String(kind ?? ''))) return null
  return String((p?.toolCall as Json | undefined)?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'what you just tried'
}
/** Told no of one thing it ends its turn there and then, with nothing said, so it is sent on; and once where it ended so by itself. */
export const acpGoOn = (no: readonly string[]): string =>
  `${no.length ? `That is not allowed here: ${no.join('; ')}. Do not try it again, nor another way to the same. Go on with the rest without it` : 'You ended without a word. Finish what is left'}, and end with your answer in full, saying what you had to leave out.`
/** All it says to a question while the account is not verified, as if that were its answer. */
export const acpLocked = (text: string): boolean => /^\W*verification required\W*$/i.test(text)
export const VERIFY = 'Google wants your account verified first. The AI tab has a button for that'
/** What `agy models` says instead of its models then, and the page of Google's for it. Any other trouble is none of this. */
export function agyLocked(out: string): { link: string | null } | null {
  if (!/verify your account|not eligible/i.test(out)) return null
  return { link: /https:\/\/accounts\.google\.com\/[^\s"'<>\\]+/.exec(out)?.[0] ?? null }
}
export function acpOver(r: Json, searches: number): Answered {
  const u = (r.usage ?? r._meta?.usage ?? {}) as Json
  const n = (...xs: unknown[]) => Number(xs.find((x) => typeof x === 'number') ?? 0)
  return { inputTokens: n(u.inputTokens, u.input_tokens), outputTokens: n(u.outputTokens, u.output_tokens), searches, end: r.stopReason === 'refusal' ? 'refused' : /^max_/.test(String(r.stopReason ?? '')) ? 'long' : 'whole' }
}
export function acpRefused(e: Json | null): ProviderError {
  const said = [e?.message, typeof e?.data === 'string' ? e.data : e?.data?.message ?? e?.data?.details].filter((x) => typeof x === 'string' && x).join(': ').trim()
  if (e?.code === -32000 || /auth(?:entication|orization)? (?:is )?required|not (?:logged|signed) in|unauthenticated|login/i.test(said)) return new ProviderError('auth', 401, notReady('gemini', 'out'))
  if (/quota|usage limit|rate limit|exhausted|\b429\b/i.test(said)) return new ProviderError('rate', 429, 'Your Gemini plan is at its limit for now')
  if (/model/i.test(said) && /not (?:found|supported|available)|unknown|invalid/i.test(said)) return new ProviderError('model', 404, 'Your Gemini plan has no such model: pick another one')
  return new ProviderError('other', 500, said.slice(0, 200) || 'Gemini gave no answer')
}
