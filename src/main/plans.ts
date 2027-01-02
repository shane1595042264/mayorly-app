import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { telling, watch, type Answered, type AnswerBit, type Asking, type Question } from '../shared/ai/answer'
import { acpDenied, acpGoOn, acpLocked, acpMay, acpMode, acpModels, acpOver, acpPrompt, acpReading, acpRefused, agyLocked, agyModels, claudeArgs, claudeModels, claudeMessage, claudeReading, claudeRefused, claudeStatus, codexReading, codexRefused, codexStatus, codexThread, codexTurn, GEMINI_AUTO, geminiModels, GET_PLAN, notReady, planUnknown, PLAN_BY, PLAN_IDS, PLAN_NAME, routesOf, SIGN_IN, VERIFY, type PlanId, type PlanStatus } from '../shared/ai/plans'
import { ProviderError, type GenerateResult } from '../shared/ai/providers'
import type { By } from '../shared/ask'
import { acpWork, CODEX_HOLDS, GEMINI_SEES, claudeWork, claudeWorkArgs, codexWork, codexWorkArgs, workMay, type Work, type WorkBit } from '../shared/team'
import { log } from './log'
import { onLinuxPath } from './linux'

// An AI on a plan the person pays for already (MAYOR-101, 130, shared/ai/plans.ts): the makers' own programs on this
// computer, found and started here. Claude Code runs once for each question. Codex, which the ChatGPT app brings along,
// takes three seconds to start and so stays for as long as it is used, and a while after, and so does Google's agy. None
// is given anything but the question, its tools are off or refused but for the web search, and nothing of the person's own
// setup is loaded: no hooks, or each question would be an AI prompt to Mayorly itself. Their sign-ins are theirs: what is
// asked here is only whether there is one, and the button on the AI tab starts the maker's own, in the browser.


const WIN = process.platform === 'win32'
/** Codex goes this long after the last question. */
const WARM_MS = 10 * 60_000
/** Or this long after a look at who is signed in, where nobody asks. */
const LOOKED_MS = 30_000
/** What was found is good for so long; somebody who has just signed in asks for a new look. */
const FRESH_MS = 5 * 60_000
/** Both say that they are at it within a second or two; one whose sign-in has run out may try for half a minute. Then they think, and Codex says nothing meanwhile. */
const FIRST_MS = 12_000
const IDLE_MS = 60_000
/** One that did not answer is not asked by itself for a while, where there is another. */
const REST_MS = 10 * 60_000
/** Claude Code starts, renews its sign-in and asks within a few seconds. */
const USAGE_MS = 45_000
const OFFERS_MS = 6 * 60 * 60_000
/** Somebody who installs one, or signs in, is at it for as long as this at most; and so often it is looked whether it is there. */
const SETUP_MS = 15 * 60_000
const SETUP_LOOK_MS = 3_000
/** The first Codex whose app server was tried with this: an older one on the PATH is not asked. */
const CODEX_LEAST = 179

export type PlanAnswer = Answered & { model: string }
export interface Plans {
  status(): PlanStatus[]
  /** Looks again, unless that was just done; `anew`: whatever is known, since somebody may have signed in. */
  look(anew?: boolean): Promise<PlanStatus[]>
  /** It failed a moment ago. */
  rests(id: PlanId): boolean
  ask(by: PlanId, model: string, q: Question, tell: (b: AnswerBit | By) => void, signal: AbortSignal): Promise<PlanAnswer>
  /** What its program answers when asked how much of the plan is used (shared/usage.ts reads it). No model is asked, so it uses nothing up. Null: there is no such program here. */
  usage(id: PlanId): Promise<unknown>
  /** One prompt of the clerk's, answered whole by the plan's quick model. Throws a ProviderError. */
  read(id: PlanId, input: { system: string; prompt: string }, signal: AbortSignal): Promise<GenerateResult & { model: string }>
  /** The person wants this one: its program is brought here by its maker's own line, in a terminal they see, or its page is opened; or it is signed in, in their browser. Then it is looked for until it is there. */
  setUp(id: PlanId): Promise<void>
  /** Where its program is on this computer. */
  program(id: PlanId): Promise<string | null>
  /** A piece of work in a folder, by its own rules and tools (shared/team.ts), for as long as it takes. Throws a ProviderError. */
  work(id: PlanId, w: Work, prompt: string, tell: (b: WorkBit) => void, signal: AbortSignal): Promise<{ result: string; session: string | null }>
  /** The ChatGPT app's own list of its chats; null without it. */
  threads(): Promise<{ list: unknown; sections: unknown } | null>
  end(): void
}

/** Without what would have a program go by a key, or take itself for a part of the one Mayorly was started from. */
export function planEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env }
  for (const k of Object.keys(out)) if (/^(?:ANTHROPIC_|OPENAI_|CODEX_API_KEY$|CODEX_INTERNAL|CLAUDECODE$|CLAUDE_AGENT_|CLAUDE_CODE_(?!OAUTH_TOKEN$)|CLAUDE_(?:PID|EFFORT)$|AWS_BEARER|GEMINI_API_KEY$|GOOGLE_(?:API_KEY|GEMINI|GENAI)|AGY_ADC)/.test(k)) delete out[k]
  // Whatever of theirs still tells Mayorly of a prompt says nothing of these (ai-hook.cjs).
  out.MAYORLY_ASKS = '1'
  return out
}

const run = (file: string, args: string[], timeout = 15_000): Promise<string> =>
  new Promise((done) => {
    execFile(file, args, { timeout, windowsHide: true, env: planEnv(process.env), cwd: homedir(), maxBuffer: 4 << 20 }, (_err, out) => done(String(out ?? '')))
  })

/** Whether it ends well. */
const exits = (file: string, args: string[], timeout = 15_000): Promise<boolean> =>
  new Promise((done) => {
    execFile(file, args, { timeout, windowsHide: true, env: planEnv(process.env), cwd: homedir() }, (err) => done(!err))
  })

/** All it printed, whether or not it ended well. */
const printed = (file: string, args: string[], timeout = 15_000): Promise<string> =>
  new Promise((done) => {
    execFile(file, args, { timeout, windowsHide: true, env: planEnv(process.env), cwd: homedir() }, (_err, out, err) => done(`${out ?? ''}\n${err ?? ''}`)).stdin?.end()
  })

/** By its name, where a shell of theirs would find it: an app opened from the Dock has no PATH to speak of. */
async function onPath(name: string): Promise<string[]> {
  if (process.platform === 'linux') {
    const file = onLinuxPath(name)
    return file ? [file] : []
  }
  const out = WIN ? await run('where.exe', [name], 5_000) : await run(process.env.SHELL || '/bin/zsh', ['-lic', `command -v ${name}`], 5_000)
  return out.split(/\r?\n/).map((l) => l.trim()).filter((l) => (WIN ? /^[a-z]:\\/i.test(l) : l.startsWith('/')) && existsSync(l))
}

/** npm's .cmd cannot be handed a text of several lines; the program it starts can. */
const behindCmd = (path: string, inside: string[]): string | null =>
  !/\.(?:cmd|ps1|bat)$/i.test(path) && !(WIN && !/\.exe$/i.test(path)) ? path : inside.map((x) => join(dirname(path), 'node_modules', x)).find((x) => existsSync(x)) ?? null

const first = (xs: (string | null | undefined)[]) => xs.find((x): x is string => !!x && existsSync(x)) ?? null

async function findClaude(): Promise<string | null> {
  if (process.platform === 'linux') return onLinuxPath('claude')
  const home = homedir()
  const usual = WIN ? [join(home, '.local', 'bin', 'claude.exe')] : [join(home, '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude', join(home, '.claude', 'local', 'claude')]
  return first(usual) ?? first((await onPath('claude')).map((p) => behindCmd(p, ['@anthropic-ai/claude-code/bin/claude.exe'])))
}

/** The one in the ChatGPT app, which keeps itself up to date, before one of their own. */
async function findCodex(): Promise<string | null> {
  const home = homedir()
  const inApp = ['codex-cli/bin/codex', 'codex'].flatMap((x) => ['/Applications', join(home, 'Applications')].flatMap((a) => ['ChatGPT.app', 'Codex.app'].map((n) => join(a, n, 'Contents', 'Resources', x))))
  const app = WIN ? await windowsApp() : process.platform === 'darwin' ? first(inApp) : null
  if (app) return app
  for (const p of [...(process.platform !== 'darwin' ? [] : ['/opt/homebrew/bin/codex', '/usr/local/bin/codex']), ...(await onPath('codex'))]) {
    const file = behindCmd(p, ['@openai/codex/bin/codex.exe'])
    if (!file || !existsSync(file)) continue
    const [, major, minor] = (await run(file, ['--version'], 5_000)).match(/(\d+)\.(\d+)\./) ?? []
    if (Number(major) > 0 || Number(minor) >= CODEX_LEAST) return file
  }
  return null
}

/** On Windows the ChatGPT app is a package of the Store's, whose folder only Windows can name. */
async function windowsApp(): Promise<string | null> {
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage *OpenAI*).InstallLocation'], 10_000)
  const roots = [...out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), join(homedir(), 'AppData', 'Local', 'Programs', 'ChatGPT'), join(homedir(), 'AppData', 'Local', 'Programs', 'Codex')]
  return first(roots.flatMap((r) => ['app\\resources', 'resources'].flatMap((x) => ['codex-cli\\bin\\codex.exe', 'codex.exe'].map((c) => join(r, x, c)))))
}

/** Google's, where its own installer puts it. */
async function findAgy(): Promise<string | null> {
  if (process.platform === 'linux') return onLinuxPath('agy')
  const home = homedir()
  const usual = WIN ? [join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'agy', 'bin', 'agy.exe')] : [join(home, '.local', 'bin', 'agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy']
  // Google's Gemini app for the Mac brings it along, as the ChatGPT app does Codex; one of their own is newer.
  const app = WIN ? [] : ['/Applications', join(home, 'Applications')].map((d) => join(d, 'Gemini.app', 'Contents', 'Helpers', 'agy'))
  return first(usual) ?? first(await onPath('agy')) ?? first(app)
}

/** Whether this version can be held to a folder it only looks at (Work.held). Asked each time: both keep themselves up to date. */
async function holds(id: 'claude' | 'chatgpt', file: string): Promise<boolean> {
  if (id === 'claude') return (await run(file, ['--help'], 10_000)).includes('--restricted')
  if (WIN) return false
  const [, major, minor] = (await run(file, ['--version'], 5_000)).match(/(\d+)\.(\d+)\./) ?? []
  return Number(major) > 0 || Number(minor) >= CODEX_HOLDS
}

/** A worktree has its history in the repository it was cut from, and says where in a file. Only a folder that is one counts: what that file says is the folder's own word. */
export function historyOf(folder: string): string[] {
  try {
    const to = /^gitdir: (.+)$/m.exec(readFileSync(join(folder, '.git'), 'utf8'))?.[1].trim()
    if (!to) return []
    const dir = resolve(folder, to)
    const common = realpathSync(existsSync(join(dir, 'commondir')) ? resolve(dir, readFileSync(join(dir, 'commondir'), 'utf8').trim()) : dir)
    return /\.git$/.test(common) && existsSync(join(common, 'HEAD')) && existsSync(join(common, 'objects')) ? [common] : []
  } catch {
    return []
  }
}

/** One at work may think for long, or build something; after this it hangs. */
const QUIET_MS = 15 * 60_000
/** Stops it when it was told to, or has said nothing for that long. */
function silence(stop: () => void, signal: AbortSignal) {
  let late = false
  let t: NodeJS.Timeout
  const alive = () => {
    clearTimeout(t)
    t = setTimeout(() => ((late = true), stop()), QUIET_MS)
  }
  alive()
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) stop()
  return { alive, late: () => late, over: () => (clearTimeout(t), signal.removeEventListener('abort', stop)) }
}

type Json = Record<string, any>
interface Server {
  /** `ms`: how long its answer may take; 0, however long it does. */
  call(method: string, params: unknown, ms?: number): Promise<Json>
  /** Without an answer. */
  note(method: string, params?: unknown): void
  /** Every line it says, for as long as somebody listens. */
  on(fn: (line: string) => void): () => void
  gone: Promise<string>
  stop(): void
}

/** One of them that stays: JSON a line each way. `may`: what it asks back, answered; null for whatever it may not. */
function serve(file: string, o: { args: string[]; name: string; /** It wants every message to say what kind it is, which Codex's leaves out. */ v2?: boolean; refused(e: Json): Error; may?(method: string, params: Json): Json | null }): Server {
  const p = spawn(file, o.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: planEnv(process.env), cwd: homedir() })
  const waits = new Map<number, { yes(x: Json): void; no(e: Error): void }>()
  const subs = new Set<(line: string) => void>()
  let n = 0
  let err = ''
  p.stderr.on('data', (d: Buffer) => (err = `${err}${d}`.slice(-600)))
  p.stdin.on('error', () => {})
  const gone = new Promise<string>((done) => {
    const over = (why: string) => {
      for (const w of waits.values()) w.no(new ProviderError('other', 0, `${o.name} stopped`))
      waits.clear()
      done(why)
    }
    p.on('error', (e) => over(e.message))
    p.on('exit', (code) => over(code ? `code ${code} ${err.trim().split('\n').at(-1)?.slice(0, 200) ?? ''}` : ''))
  })
  const say = (x: Json) => void (p.stdin.writable && p.stdin.write(`${JSON.stringify(o.v2 ? { jsonrpc: '2.0', ...x } : x)}\n`))
  createInterface({ input: p.stdout }).on('line', (line) => {
    let x: Json
    try {
      x = JSON.parse(line) as Json
    } catch {
      return
    }
    if (x.method && x.id !== undefined) {
      const result = o.may?.(String(x.method), (x.params ?? {}) as Json)
      return say(result ? { id: x.id, result } : { id: x.id, error: { code: -32601, message: 'Mayorly allows nothing but an answer' } })
    }
    if (x.id === undefined) return subs.forEach((f) => f(line))
    const w = waits.get(x.id as number)
    waits.delete(x.id as number)
    if (x.error) w?.no(o.refused(x.error as Json))
    else w?.yes((x.result ?? {}) as Json)
  })
  return {
    call: (method, params, ms = 20_000) => new Promise((yes, no) => {
      const id = ++n
      const late = ms ? setTimeout(() => (waits.delete(id), no(new ProviderError('other', 0, `${o.name} does not answer`))), ms) : undefined
      waits.set(id, { yes: (x) => (clearTimeout(late), yes(x)), no: (e) => (clearTimeout(late), no(e)) })
      say({ id, method, params })
    }),
    note: (method, params) => say({ method, ...(params === undefined ? {} : { params }) }),
    on: (fn) => (subs.add(fn), () => void subs.delete(fn)),
    gone,
    stop: () => void p.kill(),
  }
}

/** One that stays up for as long as it is asked, and a while after; `T`: what it says of itself as it starts. */
function warm<T>(name: string, start: () => { is: Server; ready: Promise<T> }) {
  let up: { is: Server; ready: Promise<T> } | null = null
  let cool: NodeJS.Timeout | undefined
  /** Whether anything was asked of it, or it was only looked at. */
  let asked = false
  function stop() {
    clearTimeout(cool)
    up?.is.stop()
    up = null
    asked = false
  }
  function keep() {
    clearTimeout(cool)
    cool = setTimeout(stop, asked ? WARM_MS : LOOKED_MS)
  }
  return {
    stop, keep,
    asked: () => ((asked = true), keep()),
    get() {
      if (up) return up
      const mine = (up = start())
      mine.ready.catch(() => {})
      void mine.is.gone.then((why) => {
        if (why) log.warn('[ask]', `${name} stopped:`, why)
        if (up === mine) up = null
      })
      keep()
      return mine
    },
  }
}

export function makePlans(o: { /** A folder of Mayorly's own for them to stand in, with nothing in it. */ dir: string; changed(): void; version: string; /** Where the programs are; for the tests. */ find?: Partial<Record<PlanId, () => Promise<string | null>>>; /** Something opened for them: a page, or a file in a terminal. */ open?(what: string): void }): Plans {
  const each = <T>(of: (id: PlanId) => T) => Object.fromEntries(PLAN_IDS.map((id) => [id, of(id)])) as Record<PlanId, T>
  let known = each(planUnknown)
  const file = each((): string | null => null)
  const till = each(() => 0)
  const find: Record<PlanId, () => Promise<string | null>> = { claude: findClaude, chatgpt: findCodex, gemini: findAgy, ...(o.find && { ...each(() => async () => null), ...o.find }) }
  let at = -Infinity
  let looking: Promise<PlanStatus[]> | null = null

  const list = () => PLAN_IDS.map((id) => known[id])
  const place = () => {
    mkdirSync(o.dir, { recursive: true })
    return realpathSync(o.dir)
  }
  const codex = warm("The ChatGPT app's Codex", () => {
    const is = serve(file.chatgpt!, { args: ['app-server'], name: "The ChatGPT app's Codex", refused: codexRefused })
    return {
      is,
      ready: (async () => {
        const hello = is.call('initialize', { clientInfo: { name: 'mayorly', title: 'Mayorly', version: o.version }, capabilities: null })
        is.note('initialized')
        await hello
        const [account, models, config] = await Promise.all([is.call('account/read', { refreshToken: false }), is.call('model/list', {}), is.call('config/read', {}).catch((): Json => ({}))])
        return { account, models, servers: Object.keys((config.config?.mcp_servers as Json | undefined) ?? {}) }
      })(),
    }
  })
  /** The conversations of agy's in which it may look at the web. */
  const looks = new Set<string>()
  /** And what each was told no of, since it was asked last. */
  const denied = new Map<string, string[]>()
  const agy = warm("Google's Antigravity CLI", () => {
    const is = serve(file.gemini!, {
      args: ['acp', '--sandbox'], v2: true, name: "Google's Antigravity CLI", refused: acpRefused,
      may: (method, p) => {
        if (method !== 'session/request_permission') return null
        const id = String(p.sessionId)
        const a = acpMay(p, looks.has(id))
        const no = acpDenied(p, a)
        if (no) denied.get(id)?.push(no)
        return a
      },
    })
    return { is, ready: is.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'mayorly', title: 'Mayorly', version: o.version } }, 45_000) }
  })

  function set(p: PlanStatus) {
    const before = known[p.id]
    const was = JSON.stringify(before)
    // What somebody is at with it goes on until it is there, or they have left it.
    const { doing: _, ...is } = p
    known = { ...known, [p.id]: { ...is, ...(doing[p.id] && p.is !== 'ready' ? { doing: doing[p.id]!.what } : {}) } }
    if (p.is === 'ready') leave(p.id)
    if (was === JSON.stringify(known[p.id])) return
    if (before.is !== p.is || before.plan !== p.plan) log.info('[ask]', `${PLAN_NAME[p.id]}'s plan: ${p.is}${p.plan ? ` (${p.plan})` : ''}${file[p.id] ? '' : ', no program found'}`)
    o.changed()
  }
  /** Which models it said there are, and when it was asked. */
  let offers: PlanStatus['models'] = []
  let offered = 0
  async function lookClaude() {
    file.claude = await find.claude()
    if (!file.claude) return set({ ...planUnknown('claude'), is: 'missing' })
    const is = claudeStatus(await run(file.claude, ['auth', 'status']), !!process.env.CLAUDE_CODE_OAUTH_TOKEN)
    set({ ...is, ...(offers.length ? { models: offers } : {}) })
    if (is.is !== 'ready' || Date.now() - offered < OFFERS_MS) return
    offered = Date.now()
    // Nobody waits for it: one from before it had the request says nothing at all.
    void claudeSays({ subtype: 'initialize' }).then((r) => {
      const models = claudeModels((r as Json | null)?.models)
      // The quick and the better one go by the short names, which every version of it has.
      if (!models.some((m) => m.id === is.quick) || !models.some((m) => m.id === is.better)) return
      offers = models
      if (known.claude.is === 'ready') set({ ...known.claude, models })
    }, () => {})
  }
  let anewCodex: NodeJS.Timeout | undefined
  async function lookCodex() {
    file.chatgpt = await find.chatgpt()
    if (!file.chatgpt) return set({ ...planUnknown('chatgpt'), is: 'missing' })
    // One that was running before they signed in may not know of it.
    if (known.chatgpt.is !== 'ready') codex.stop()
    try {
      const { account, models } = await codex.get().ready
      set(codexStatus(account, models))
    } catch (err) {
      log.warn('[ask]', 'Codex would not say who is signed in:', err instanceof Error ? err.message : String(err))
      // That is no word of being signed out: one that was there stays, until it is asked.
      if (known.chatgpt.is !== 'ready') {
        set({ ...planUnknown('chatgpt'), is: 'out' })
        // A computer that has just started may be too slow for it: once more in a minute.
        if (!anewCodex) anewCodex = setTimeout(() => void lookCodex(), 60_000).unref()
      }
    }
    // Nobody has asked anything yet: it need not stay.
    if (known.chatgpt.is !== 'ready') codex.stop()
  }
  /** Google's page for verifying the account, as it was named last. */
  let verifyAt: string | null = null
  async function lookGemini() {
    file.gemini = await find.gemini()
    if (!file.gemini) return set({ ...planUnknown('gemini'), is: 'missing' })
    const signed = await exits(file.gemini, ['login', '--status'])
    // Signed in is not yet let in: it says so of its models, and with no network it says nothing of the kind.
    const out = signed ? await printed(file.gemini, ['models']) : ''
    const locked = agyLocked(out)
    const models = agyModels(out)
    // It lists its own choice first, and says which that is when it is asked something.
    const own = known.gemini.models.find((m) => m.isDefault)?.id
    verifyAt = locked?.link ?? null
    const ready = signed && !locked
    // Keep the last known list when its program only prints a notice.
    set({ ...(known.gemini.is === 'ready' ? known.gemini : planUnknown('gemini')), is: ready ? 'ready' : 'out', ...(models.length ? geminiModels(models, own && models.some((m) => m.id === own) ? own : models[0].id) : {}), ...(locked ? { verify: true } : {}) })
    if (!ready) agy.stop()
  }
  const LOOK: Record<PlanId, () => Promise<void>> = { claude: lookClaude, chatgpt: lookCodex, gemini: lookGemini }
  function look(anew = false): Promise<PlanStatus[]> {
    if (looking) return looking
    if (anew) for (const id of PLAN_IDS) till[id] = 0
    if (!anew && Date.now() - at < FRESH_MS && list().every((p) => p.is !== 'unknown')) return Promise.resolve(list())
    return (looking = Promise.all(PLAN_IDS.map((id) => LOOK[id]().catch((err: unknown) => log.warn('[ask]', 'a plan was not looked at:', err instanceof Error ? err.message : String(err))))).then(() => {
      at = Date.now()
      looking = null
      return list()
    }))
  }

  /**
   * One request of Claude Code's own that asks no model: its usage meter (`get_usage`), or what it starts with
   * (`initialize`, its models among it). It may have to renew its sign-in first, and one that is
   * killed in the middle of that has none any more: so it is left to end by itself, and stopped only when it hangs.
   */
  const claudeSays = (request: Json): Promise<unknown> => new Promise((yes, no) => {
    const p = spawn(file.claude!, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--strict-mcp-config', '--safe-mode', '--disable-slash-commands', '--no-session-persistence'], { cwd: place(), env: planEnv(process.env), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const hung = setTimeout(() => p.kill(), USAGE_MS)
    let said = false
    p.stdin!.on('error', () => {})
    p.on('error', (e) => no(new Error(`Claude Code did not start: ${e.message}`)))
    p.on('exit', () => {
      clearTimeout(hung)
      if (!said) no(new Error('Claude Code did not say'))
    })
    createInterface({ input: p.stdout! }).on('line', (line) => {
      let x: Json
      try {
        x = JSON.parse(line) as Json
      } catch {
        return
      }
      if (x.type !== 'control_response' || said) return
      said = true
      p.stdin!.end()
      const r = (x.response ?? {}) as Json
      if (r.subtype === 'success') yes(r.response)
      // A Claude Code from before it had the request.
      else no(new Error(String(r.error ?? 'Claude Code would not say').slice(0, 200)))
    })
    p.stdin!.write(`${JSON.stringify({ type: 'control_request', request_id: 'usage', request })}\n`)
  })
  const usageOfClaude = () => claudeSays({ subtype: 'get_usage', skip_behaviors: true })

  /** The one that is asked, up to date where it was not to be asked before. */
  async function ready(id: PlanId) {
    if (known[id].is !== 'ready') await look(true)
    if (known[id].is !== 'ready' || !file[id]) throw new ProviderError('auth', 401, known[id].verify ? VERIFY : notReady(id, known[id].is))
  }

  async function askClaude(model: string, q: Asking, on: (b: AnswerBit) => void, named: (model: string) => void, w: ReturnType<typeof watch>): Promise<PlanAnswer> {
    const p: ChildProcess = spawn(file.claude!, claudeArgs(model, q), { cwd: place(), env: planEnv(process.env), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const r = claudeReading()
    let err = ''
    p.stderr!.on('data', (d: Buffer) => (err = `${err}${d}`.slice(-400)))
    p.stdin!.on('error', () => {})
    const stop = () => void p.kill()
    w.signal.addEventListener('abort', stop, { once: true })
    if (w.signal.aborted) stop()
    try {
      p.stdin!.end(claudeMessage(q))
      let told: string | null = null
      await new Promise<void>((done, no) => {
        p.on('error', (e) => no(new ProviderError('other', 0, `Claude Code did not start: ${e.message}`)))
        createInterface({ input: p.stdout! }).on('line', (line) => {
          w.alive()
          const bits = r.read(line)
          if (r.model() && r.model() !== told) named((told = r.model()!))
          if (!w.signal.aborted) bits.forEach(on)
        }).on('close', done)
      })
      if (w.signal.aborted) throw w.signal.reason
      const over = r.over()
      if (over instanceof ProviderError) throw over
      if (!over) throw new ProviderError('other', 0, `Claude Code gave no answer${err.trim() ? `: ${err.trim().split('\n').at(-1)!.slice(0, 200)}` : ''}`)
      r.rest().forEach(on)
      return { ...over, model: r.model() ?? model }
    } finally {
      w.signal.removeEventListener('abort', stop)
      stop()
    }
  }

  async function askCodex(model: string, q: Asking, on: (b: AnswerBit) => void, named: (model: string) => void, w: ReturnType<typeof watch>): Promise<PlanAnswer> {
    const { is, ready } = codex.get()
    const cut = new Promise<never>((_, no) => {
      const stop = () => no(w.signal.reason as Error)
      if (w.signal.aborted) stop()
      else w.signal.addEventListener('abort', stop, { once: true })
    })
    cut.catch(() => {})
    codex.asked()
    const { servers } = await Promise.race([ready, cut])
    const t = (await Promise.race([is.call('thread/start', codexThread(model, q, place(), servers)), cut])).thread as Json
    const thread = String(t.id)
    const r = codexReading(thread)
    let turn: string | null = null
    let told = model
    let off = () => {}
    try {
      const over = new Promise<Answered>((yes, no) => {
        off = is.on((line) => {
          w.alive()
          const bits = r.read(line)
          if (r.model() && r.model() !== told) named((told = r.model()!))
          if (!w.signal.aborted) bits.forEach(on)
          const x = r.over()
          if (x) x instanceof ProviderError ? no(x) : yes(x)
        })
        void is.gone.then(() => no(new ProviderError('other', 0, 'The ChatGPT app\'s Codex stopped')))
      })
      over.catch(() => {})
      turn = String(((await Promise.race([is.call('turn/start', codexTurn(thread, q)), cut])).turn as Json).id)
      const sum = await Promise.race([over, cut])
      r.rest().forEach(on)
      return { ...sum, model: told }
    } finally {
      off()
      codex.keep()
      if (turn && !r.over()) void is.call('turn/interrupt', { threadId: thread, turnId: turn }).catch(() => {})
      void is.call('thread/unsubscribe', { threadId: thread }).catch(() => {})
    }
  }

  /** A conversation for each question, as with the others: what was said before goes along with it. */
  /** One prompt to its end, however often it stops short of one (`acpGoOn`). */
  async function toItsEnd(say: (prompt?: Json[]) => Promise<Json>, silent: () => boolean, no: string[], times: number): Promise<Json> {
    let end = await say()
    for (let i = 0, bare = 0; silent() && i < times && end.stopReason !== 'refusal' && (no.length || !bare++); i++) {
      log.info('[ask]', `Gemini stopped short of an answer${no.length ? ', told no of something' : ''}: sent on`)
      end = await say([{ type: 'text', text: acpGoOn(no.splice(0)) }])
    }
    return end
  }

  async function askGemini(model: string, q: Asking, on: (b: AnswerBit) => void, named: (model: string) => void, w: ReturnType<typeof watch>): Promise<PlanAnswer> {
    const { is, ready } = agy.get()
    const cut = new Promise<never>((_, no) => {
      const stop = () => no(w.signal.reason as Error)
      if (w.signal.aborted) stop()
      else w.signal.addEventListener('abort', stop, { once: true })
    })
    cut.catch(() => {})
    agy.asked()
    let id: string | null = null
    let over = false
    let locked = false
    let off = () => {}
    try {
      const hello = await Promise.race([ready, cut])
      if (q.picture && hello.agentCapabilities?.promptCapabilities?.image === false) throw new ProviderError('other', 400, 'It takes no picture this way')
      w.alive()
      const s = await Promise.race([is.call('session/new', { cwd: place(), mcpServers: [] }, 45_000), cut])
      id = String(s.sessionId)
      if (q.web) looks.add(id)
      const no: string[] = []
      denied.set(id, no)
      const m = acpModels(s)
      if (m) set({ ...known.gemini, ...geminiModels(m.models, m.current) })
      const wants = m?.models.find((x) => x.id === model)
      const mode = acpMode(s)
      // One it does not take is no reason not to ask: it goes by its own then.
      const tell = (method: string, params: Json) => Promise.race([is.call(method, params).then(() => true, (err: unknown) => (log.warn('[ask]', `Gemini would not hear ${method}:`, err instanceof Error ? err.message : String(err)), false)), cut])
      if (mode) await tell('session/set_mode', { sessionId: id, modeId: mode })
      const other = wants && wants.id !== m!.current ? m!.pick(id, wants.id) : null
      const took = !other || (await tell(other.method, other.params))
      const by = (took ? wants : undefined)?.id ?? m?.current ?? GEMINI_AUTO
      named(by)
      const r = acpReading(id)
      let heard = ''
      off = is.on((line) => {
        w.alive()
        const b = acpWork(line, id!)
        heard = b.does ? '' : heard + (b.bit ?? '')
        const bits = r.read(line)
        if (bits.some((b) => b.kind === 'text' && acpLocked(b.text))) locked = true
        else if (!w.signal.aborted) bits.forEach(on)
      })
      const end = await toItsEnd((prompt) => Promise.race([is.call('session/prompt', { sessionId: id, prompt: prompt ?? acpPrompt(q) }, 0), cut]), () => !heard.trim() && !locked, no, 3)
      over = true
      if (locked) throw new ProviderError('auth', 403, VERIFY)
      if (!heard.trim()) throw new ProviderError('other', 0, 'Gemini ended without an answer')
      r.rest().forEach(on)
      return { ...acpOver(end, r.searches()), model: by }
    } finally {
      off()
      agy.keep()
      if (id) {
        looks.delete(id)
        denied.delete(id)
        if (!over) is.note('session/cancel', { sessionId: id })
      }
    }
  }

  /** One question to one plan, and what its end says of that plan. */
  /** At its limit, or not answering: it is asked nothing for a while, and whoever goes by what there is hears of both ends. */
  function rest(id: PlanId) {
    till[id] = Date.now() + REST_MS
    o.changed()
    setTimeout(o.changed, REST_MS + 100).unref()
  }
  /** Whatever its word for that is, the next question goes elsewhere; and why it was, Gemini is asked there and then. */
  function turnedAway(id: PlanId) {
    set({ ...known[id], is: 'out', plan: null })
    if (id === 'gemini') void lookGemini().catch(() => {})
  }
  async function answered(id: PlanId, model: string, asking: Asking, on: (b: AnswerBit) => void, named: (model: string) => void, signal: AbortSignal): Promise<PlanAnswer> {
    await ready(id)
    const w = watch(signal, FIRST_MS, IDLE_MS)
    try {
      const a = await { claude: askClaude, chatgpt: askCodex, gemini: askGemini }[id](model, asking, on, named, w)
      till[id] = 0
      return a
    } catch (err) {
      if (signal.aborted) throw err
      const late = w.signal.aborted && w.signal.reason instanceof ProviderError
      if (late || (err instanceof ProviderError && err.kind !== 'model')) rest(id)
      // Turned away, whatever its own word for that is: the next question goes elsewhere, or says so.
      if (err instanceof ProviderError && err.kind === 'auth') turnedAway(id)
      throw late ? new ProviderError('other', 0, `${id === 'claude' ? 'Claude Code' : PLAN_NAME[id]} did not answer in time`) : err
    } finally {
      w.over()
    }
  }

  // ---- work, in a folder of the person's ----

  /** Claude Code and Codex: a run of the program, the task on its stdin, and a line for each thing it does. */
  async function workOf(id: 'claude' | 'chatgpt', work: Work, prompt: string, tell: (b: WorkBit) => void, signal: AbortSignal): Promise<{ result: string; session: string | null }> {
    const read = id === 'claude' ? claudeWork : codexWork
    const w = work.changes ? work : { ...work, held: (await holds(id, file[id]!)) ? { also: historyOf(work.folder) } : null }
    if (signal.aborted) throw signal.reason
    const p = spawn(file[id]!, id === 'claude' ? claudeWorkArgs(w) : codexWorkArgs(w), {
      // Held to the folder, git would give up at a settings file it may not read.
      cwd: w.folder, env: { ...planEnv(process.env), ...(w.held ? { GIT_CONFIG_GLOBAL: WIN ? 'NUL' : '/dev/null' } : {}) }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    })
    const name = id === 'claude' ? 'Claude Code' : "The ChatGPT app's Codex"
    let err = ''
    let session: string | null = null
    let said = ''
    let done = false
    let failed: string | null = null
    p.stderr.on('data', (d: Buffer) => (err = `${err}${d}`.slice(-600)))
    p.stdin.on('error', () => {})
    const quiet = silence(() => p.kill(), signal)
    try {
      p.stdin.end(prompt)
      await new Promise<void>((yes, no) => {
        p.on('error', (e) => no(new ProviderError('other', 0, `${name} did not start: ${e.message}`)))
        createInterface({ input: p.stdout }).on('line', (line) => {
          quiet.alive()
          const b = read(line)
          if (b.session) session = b.session
          if (b.says) said = b.says
          // One that ended well has nothing left to fail at.
          if (b.failed && !done) failed = b.failed
          if (b.over) (done = true), (failed = null)
          if (!signal.aborted && (b.session || b.does || b.words)) tell(b)
        }).on('close', yes)
      })
      if (signal.aborted) throw signal.reason
      if (quiet.late()) throw new ProviderError('other', 0, `${name} said nothing for a quarter of an hour`)
      if (failed) throw id === 'claude' ? claudeRefused('', failed) : codexRefused({ message: failed })
      if (!done) throw new ProviderError('other', 0, `${name} stopped in the middle${err.trim() ? `: ${err.trim().split('\n').at(-1)!.slice(0, 200)}` : ''}`)
      return { result: said, session }
    } finally {
      quiet.over()
      p.kill()
    }
  }

  /** Google's agy: a conversation of its own in that folder, which asks before it writes or runs anything. */
  async function workOfGemini(w: Work, prompt: string, tell: (b: WorkBit) => void, signal: AbortSignal): Promise<{ result: string; session: string | null }> {
    const no: string[] = []
    const is = serve(file.gemini!, { args: ['acp', '--sandbox'], v2: true, name: "Google's Antigravity CLI", refused: acpRefused, may: (method, p) => {
      if (method !== 'session/request_permission') return null
      const a = workMay(p, w.changes, w.changes ? null : w.folder)
      const it = acpDenied(p, a)
      if (it) no.push(it)
      return a
    } })
    const quiet = silence(() => is.stop(), signal)
    let said = ''
    try {
      await is.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'mayorly', title: 'Mayorly', version: o.version } }, 45_000)
      const s = await is.call('session/new', { cwd: w.folder, mcpServers: [] }, 45_000)
      const id = String(s.sessionId)
      const mode = acpMode(s)
      if (mode) await is.call('session/set_mode', { sessionId: id, modeId: mode }).catch(() => ({}))
      const models = acpModels(s)
      if (w.model && w.model !== GEMINI_AUTO && w.model !== models?.current) {
        if (models) {
          const pick = models.pick(id, w.model)
          await is.call(pick.method, pick.params).catch((err: unknown) => {
            log.warn('[team]', 'Gemini would not take the model; using its own:', err instanceof Error ? err.message : String(err))
          })
        } else log.warn('[team]', 'Gemini did not offer model selection; using its own.')
      }
      // What it says before it does something is on its way; what it says last is the report.
      is.on((line) => {
        quiet.alive()
        const b = acpWork(line, id)
        if (b.bit) said += b.bit
        if (b.does && !signal.aborted) tell({ ...b, ...(said.trim() ? { words: said.trim() } : {}) }), (said = '')
      })
      // Its conversation is not to be gone on in: the next message brings along what was said.
      const text = `${prompt}\n\n${w.changes ? '' : 'Here you may read files, search and open web pages. Run no command: it would be refused. '}${GEMINI_SEES(w.changes)}`
      await toItsEnd((more) => is.call('session/prompt', { sessionId: id, prompt: more ?? [{ type: 'text', text }] }, 0), () => !said.trim() && !signal.aborted, no, 6)
      if (signal.aborted) throw signal.reason
      if (acpLocked(said)) throw new ProviderError('auth', 403, VERIFY)
      return { result: said.trim(), session: null }
    } catch (err) {
      if (signal.aborted) throw signal.reason
      if (quiet.late()) throw new ProviderError('other', 0, 'Gemini said nothing for a quarter of an hour')
      throw err
    } finally {
      quiet.over()
      is.stop()
    }
  }

  // ---- getting one of them ready ----

  const doing: Partial<Record<PlanId, { what: 'install' | 'signIn' | 'verify'; stop(): void }>> = {}
  function leave(id: PlanId) {
    doing[id]?.stop()
    delete doing[id]
  }
  /** It is looked for every few seconds, for as long as somebody may be at it. */
  function begin(id: PlanId, what: 'install' | 'signIn' | 'verify', p?: ChildProcess) {
    leave(id)
    const until = Date.now() + SETUP_MS
    let busy = false
    const timer = setInterval(() => {
      if (busy) return
      busy = true
      void LOOK[id]().catch(() => {}).finally(() => {
        busy = false
        // Its program is here now: that part is done, and signing in is the next.
        const done = (what === 'install' && known[id].is !== 'missing') || (what === 'verify' && known[id].is === 'ready')
        if (doing[id] !== mine || (!done && Date.now() < until)) return
        leave(id)
        set(known[id])
      })
    }, SETUP_LOOK_MS)
    const mine = (doing[id] = { what, stop: () => (clearInterval(timer), void p?.kill()) })
    p?.on('exit', (code) => {
      if (doing[id] !== mine) return
      log.info('[ask]', `${PLAN_BY[id]}: its sign-in is over${code ? ` with ${code}` : ''}`)
      void LOOK[id]().catch(() => {}).finally(() => {
        if (doing[id] !== mine) return
        leave(id)
        set(known[id])
      })
    })
    set(known[id])
  }
  async function setUp(id: PlanId) {
    await LOOK[id]().catch(() => {})
    if (known[id].is === 'ready') return
    if (known[id].verify && verifyAt) {
      log.info('[ask]', `${PLAN_BY[id]}: the account is to be verified, in their browser`)
      o.open?.(verifyAt)
      return begin(id, 'verify')
    }
    if (file[id]) {
      log.info('[ask]', `${PLAN_BY[id]}: signing in, in their browser`)
      return begin(id, 'signIn', spawn(file[id]!, SIGN_IN[id], { cwd: homedir(), env: planEnv(process.env), windowsHide: true, stdio: 'ignore' }).on('error', (err) => log.warn('[ask]', `${PLAN_BY[id]} did not start:`, err.message)))
    }
    const { page, mac, win } = GET_PLAN[id]
    const line = WIN ? win : process.platform === 'darwin' ? mac : null
    log.info('[ask]', `${PLAN_BY[id]}: ${line ? 'its installer runs in a terminal' : 'its page is open'}`)
    if (!line) o.open?.(process.platform === 'linux' && id === 'chatgpt' ? 'https://developers.openai.com/codex/cli/' : page)
    else if (WIN) spawn('cmd.exe', ['/c', 'start', '', 'powershell.exe', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', line], { cwd: homedir(), detached: true, stdio: 'ignore', windowsVerbatimArguments: false }).unref()
    else {
      // Terminal runs a file like this one as it is opened, and shows what it does.
      const dir = join(dirname(o.dir), 'setup')
      mkdirSync(dir, { recursive: true })
      const at = join(dir, `Install ${id === 'gemini' ? 'Antigravity CLI' : 'Claude Code'}.command`)
      writeFileSync(at, `#!/bin/bash\nclear\necho "This installs ${PLAN_BY[id]}, as its maker's own page has it:"\necho ${JSON.stringify(line)}\necho\n${line}\necho\necho "Done. Close this window and go back to Mayorly, where you sign in."\n`)
      chmodSync(at, 0o755)
      o.open?.(at)
    }
    begin(id, 'install')
  }

  return {
    status: list,
    look,
    rests: (id) => till[id] > Date.now(),
    async ask(id, model, q, tell, signal) {
      const by = `your ${PLAN_NAME[id]} plan`
      const named = (model: string) => tell({ kind: 'by', model, by })
      named(id === 'claude' && !model.startsWith('claude-') ? `claude-${model}` : model)
      return answered(id, model, { ...q, system: q.system(q.web) }, telling(tell), named, signal)
    },
    async read(id, { system, prompt }, signal) {
      let text = ''
      const a = await answered(id, known[id].quick || planUnknown(id).quick, { system, question: prompt, before: [], web: false, bare: true }, (b) => void (b.kind === 'text' && (text += b.text)), () => {}, signal)
      return { text, inputTokens: a.inputTokens, outputTokens: a.outputTokens, model: a.model }
    },
    async usage(id) {
      file[id] ??= await find[id]()
      if (!file[id]) return null
      if (id === 'claude') return usageOfClaude()
      if (id === 'gemini') {
        // Signed out it might begin a sign-in of its own.
        if (!(await exits(file[id]!, ['login', '--status']))) return { signed: false }
        const out = await printed(file[id]!, ['usage', '--json'])
        try {
          return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
        } catch {
          throw new Error(`${PLAN_BY[id]} did not say`)
        }
      }
      const once = async () => {
        const { is, ready } = codex.get()
        // One that is up may be about to go, since nobody had asked it anything.
        codex.keep()
        await ready
        return is.call('account/rateLimits/read', undefined)
      }
      // Nor does it matter if somebody else was done with it in the middle: a new one is asked.
      return once().catch(once)
    },
    setUp,
    async program(id) {
      return (file[id] ??= await find[id]())
    },
    async threads() {
      file.chatgpt ??= await find.chatgpt()
      if (!file.chatgpt) return null
      const { is, ready } = codex.get()
      codex.keep()
      await ready
      const [list, sections] = await Promise.all([is.call('thread/list', { limit: 40 }), is.call('threadSection/list', {}).catch((): Json => ({}))])
      return { list, sections }
    },
    async work(id, w, prompt, tell, signal) {
      await ready(id)
      try {
        return await (id === 'gemini' ? workOfGemini(w, prompt, tell, signal) : workOf(id, w, prompt, tell, signal))
      } catch (err) {
        if (!signal.aborted && err instanceof ProviderError && err.kind === 'auth') turnedAway(id)
        throw err
      }
    },
    end() {
      codex.stop()
      agy.stop()
      for (const id of PLAN_IDS) leave(id)
    },
  }
}

/** A question to whoever was picked, else to whoever is there: the plans first, and the keys only where there is none. */
export async function askWhoever(
  o: { plans: Plans; pick: string; how: 'quick' | 'better'; keys(model: string | null, tell: (b: AnswerBit | By) => void): Promise<Answered & { model: string }> },
  q: Question, tell: (b: AnswerBit | By) => void, signal: AbortSignal, to: PlanId[] | null = null,
): Promise<Answered & { model: string; ms: number }> {
  const started = Date.now()
  let wrote = false
  const on = (b: AnswerBit | By) => {
    wrote = b.kind === 'by' || b.kind === 'anew' ? false : wrote || (b.kind === 'text' && !!b.text.trim())
    tell(b)
  }
  const all = routesOf(o.pick, o.how, o.pick || to ? o.plans.status() : await o.plans.look(), to)
  const fit = all.filter((r) => r.by === 'keys' || !o.plans.rests(r.by))
  const routes = fit.length ? fit : all
  let why: unknown
  for (const r of routes) {
    if (signal.aborted) break
    try {
      const a = r.by === 'keys' ? await o.keys(r.model, on) : await o.plans.ask(r.by, r.model, q, on, signal)
      if (!wrote) throw new ProviderError('other', 200, a.end === 'refused' ? 'It would not answer that' : `${a.model} gave no answer`)
      return { ...a, ms: Date.now() - started }
    } catch (err) {
      if (signal.aborted || wrote) throw err
      if (r.by !== 'keys') log.warn('[ask]', `${PLAN_NAME[r.by]}'s plan gave no answer:`, err instanceof Error ? err.message : String(err))
      why ??= err
    }
  }
  throw why ?? new ProviderError('other', 0, 'Nobody was asked')
}
