import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import type { Asker, TeamSettings } from '../core/index'
import { PLAN_IDS, PLAN_NAME, type PlanId, type PlanStatus } from '../shared/ai/plans'
import { ProviderError } from '../shared/ai/providers'
import {
  folderWhy, goesRound, jobModel, jobView, jobWords, mates, mateWords, standing, standToolOf, standTools, teamModels, teamNews, teamNow, workChoice, SKILL_MARK, TEAM_SERVER, TEAM_TOOLS, teamBrief, teamSkill, whoNext, workPrompt,
  type AiSession, type LeadId, type TeamJob, type TeamView, type Work, type WorkBit, type Wrote,
} from '../shared/team'
import type { UsageView } from '../shared/usage'
import { wolfOf } from '../shared/vacation'
import { AGENT_DIR, AGENT_PORT } from './agents'
import { findNode } from './claudehook'
import { log } from './log'

// The person's AIs as a team (MAYOR-138, shared/team.ts). While orchestrator mode is on, the lead (Claude Code, or the
// ChatGPT app's Codex) has a small MCP server of Mayorly's, which it starts itself and which only passes on what the lead
// asks to this app (TEAM_SCRIPT, over the door in agents.ts). The work is done here: the makers' own programs, each on its
// plan (plans.ts, `work`), in the person's order, and the next one where one is at its limit. What was handed over is kept
// beside the save (team.json), on this computer alone.
//
// Who works changes on its own (shared/vacation.ts), or whether anybody but the lead does, and every conversation of the lead's is to know it at once, those that
// were open before included. So the script holds a request at the door, and as that is answered its list of tools changes,
// which Claude Code tells its model of there and then; whatever the lead asks is answered with what is new; and the hook at
// each prompt (agents.ts), which is a file read anew each time, brings it to one whose script is older than all this.

export const TEAM_FILE = join(AGENT_DIR, 'team.cjs')
/** What the script shows at the door. Not the extension's token, which is given to any extension that asks for it: whoever has this one can put the person's AIs to work. */
const TEAM_KEY = join(AGENT_DIR, 'team.key')
/** So many are kept, and so many run at a time. */
const KEEP = 40
const AT_ONCE = 6
/** So much of what one said on the way is kept, its end. */
const NOTES = 6_000
/** The lead waits no longer than this in one go: Codex gives up on a tool after a minute. */
const WAIT_MS: Record<LeadId, number> = { claude: 240_000, chatgpt: 50_000 }
/** So long a script's question who works is held open before it asks again. */
const HOLD_MS = 240_000
/** Somebody is picked by a reading no older than this, and waits so long for a new one at most. */
const FRESH_MS = 2 * 60_000
const READ_MS = 8_000

export interface TeamDeps {
  dataDir: string
  team(): TeamSettings
  askers(): readonly Asker[]
  plans: {
    status(): PlanStatus[]
    look(): Promise<PlanStatus[]>
    /** Where a maker's program is. */
    program(id: PlanId): Promise<string | null>
    work(id: PlanId, w: Work, prompt: string, tell: (b: WorkBit) => void, signal: AbortSignal): Promise<{ result: string; session: string | null }>
  }
  usage(): UsageView
  /** Read what is left again: a limit was met. */
  spent(): void
  /** What is left of these, read again where that was longer ago than this. */
  fresh(ids: PlanId[], after: number): Promise<unknown>
  sessions(): Promise<AiSession[]>
  changed(v: TeamView): void
  /** A word beside the pet. */
  say(text: string, oops?: boolean): void
  now?(): number
}
type Json = Record<string, unknown>

/** What the lead starts: it says itself what the tools are, so a session begun while Mayorly is closed has them too, and asks Mayorly for the rest. */
export const teamScript = (brief: string, port: number, secret: string, lead: LeadId): string => `// Mayorly: the tools the leading AI hands work to the others with. Written by Mayorly at every launch; nothing here to edit.
const http = require('node:http')
const fs = require('node:fs')
const LEAD = ${JSON.stringify(lead)}
const BRIEF = ${JSON.stringify(brief)}
const TOOLS = ${JSON.stringify(TEAM_TOOLS)}
// One of the team never leads: it was started by Mayorly itself.
const mate = !!process.env.MAYORLY_ASKS
const say = (x) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...x }) + '\\n')
// Two conversations may lead at once: each hears of the work it handed over.
const who = process.env.CLAUDE_CODE_SESSION_ID || (process.argv[2] ? '' : Math.random().toString(36).slice(2))
function ask(name, args) {
  return new Promise((done) => {
    const closed = { text: 'Mayorly is not open on this computer, so nobody can be given work. Ask the person to open it, or do it yourself.', bad: true }
    let secret
    try { secret = fs.readFileSync(${JSON.stringify(secret)}, 'utf8').trim() } catch { return done(closed) }
    const body = JSON.stringify({ name, args, who })
    const req = http.request({ host: '127.0.0.1', port: ${port}, path: '/team', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Mayorly-Team': secret } }, (res) => {
      let out = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { out += c })
      res.on('end', () => { try { done(JSON.parse(out)) } catch { done({ text: 'Mayorly did not take that (' + res.statusCode + ').', bad: true }) } })
    })
    req.on('error', () => done(closed))
    req.end(body)
  })
}
// Who works, held open at Mayorly's door until that changes: then the tools do, which is what the lead's program tells it of.
// None at all while the mode is off or another one leads.
let now = { sign: '', on: true, tools: [], says: '' }
let listed = false
const tools = () => (mate || !now.on ? [] : [...TOOLS, ...now.tools])
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
async function stand() {
  for (;;) {
    const r = await ask('stand', { had: now.sign, lead: LEAD })
    // Mayorly is closed, or is one that knows nothing of this.
    if (typeof r.sign !== 'string' || !Array.isArray(r.tools)) { await pause(20000); continue }
    const news = r.sign !== now.sign
    now = r
    if (!news) await pause(1000)
    else if (listed) say({ method: 'notifications/tools/list_changed' })
  }
}
// By hand, from a shell: the skill's way, for a conversation that has no tools of ours.
async function typed(name, words) {
  if (mate) return end('You are one of the team yourself: do it, and hand nothing on.', true)
  const a = {}
  for (let i = 0; i < words.length; i++) {
    const k = words[i].replace(/^--/, '')
    if (k === words[i]) return end('Not understood: ' + words[i], true)
    if (k === 'changes' || k === 'internet') a[k] = true
    else if (words[++i] === undefined) return end('--' + k + ' needs something after it.', true)
    else if (k === 'wait') a.wait_seconds = Number(words[i])
    else a[k] = words[i]
  }
  if (name === 'delegate' || name === 'follow_up') {
    let t = ''
    process.stdin.setEncoding('utf8')
    if (!process.stdin.isTTY) for await (const c of process.stdin) t += c
    a[name === 'delegate' ? 'task' : 'message'] = t
  }
  if (name === 'check' && a.wait_seconds === undefined) a.wait_seconds = 0
  for (;;) {
    const r = await ask(name === 'wait' ? 'check' : name, name === 'wait' ? { ...a, wait_seconds: 240 } : a)
    if (name !== 'wait' || !r.more) return end(r.text, r.bad)
  }
}
const end = (text, bad) => process.stdout.write(text + '\\n', () => process.exit(bad ? 1 : 0))
let rest = ''
if (process.argv[2]) void typed(process.argv[2], process.argv.slice(3))
else {
process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => {
  rest += c
  for (let i = rest.indexOf('\\n'); i >= 0; i = rest.indexOf('\\n')) {
    const line = rest.slice(0, i).trim()
    rest = rest.slice(i + 1)
    if (line) void hear(line)
  }
})
process.stdin.on('end', () => process.exit(0))
if (!mate) void stand()
}
async function hear(line) {
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.id === undefined || !m.method) return
  if (m.method === 'initialize') {
    // A moment for who works, which stands near the top: what is over two kilobytes is cut off by the lead's program.
    for (let i = 0; i < 20 && !mate && !now.sign; i++) await pause(50)
    return say({ id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: ${JSON.stringify(TEAM_SERVER)}, title: "Mayorly's team", version: '1' }, ...(mate ? {} : { instructions: now.says ? BRIEF.replace('\\n\\n', () => '\\n\\n' + now.says + '\\n\\n') : BRIEF }) } })
  }
  if (m.method === 'ping') return say({ id: m.id, result: {} })
  if (m.method === 'tools/list') {
    listed = true
    return say({ id: m.id, result: { tools: tools() } })
  }
  if (m.method === 'tools/call' && !mate) {
    const r = await ask(String(m.params && m.params.name), (m.params && m.params.arguments) || {})
    return say({ id: m.id, result: { content: [{ type: 'text', text: String(r.text) }], ...(r.bad ? { isError: true } : {}) } })
  }
  say({ id: m.id, error: { code: -32601, message: 'Unknown method' } })
}
`

const run = (file: string, args: string[]): Promise<{ ok: boolean; out: string }> =>
  new Promise((done) => {
    // A shim of npm's on Windows is no program by itself; plans.ts finds the one behind it.
    execFile(file, args, { timeout: 30_000, windowsHide: true, cwd: homedir() }, (err, out, e) => done({ ok: !err, out: `${out ?? ''}${e ?? ''}`.trim() }))
  })

const CLOSED = 'Mayorly was closed in the middle of it.'

/** What was changed in a folder in a time, for whoever has to go on from there; undefined where it is too much to look through. */
export async function changedIn(folder: string, from: number, to: number): Promise<{ files: string[]; n: number } | undefined> {
  const got: { file: string; at: number }[] = []
  let seen = 0
  const into = async (dir: string, deep: number): Promise<boolean> => {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (++seen > 20_000) return false
      const file = join(dir, e.name)
      if (e.isDirectory()) {
        if (deep < 8 && !['node_modules', '.git'].includes(e.name) && !(await into(file, deep + 1))) return false
      } else if (e.isFile()) {
        const at = (await stat(file).catch(() => null))?.mtimeMs ?? 0
        // Linux stamps a file by a clock that ticks every few milliseconds, so one written at once seems older than the work.
        if (at >= from - 20 && at <= to) got.push({ file: relative(folder, file), at })
      }
    }
    return true
  }
  if (!(await into(folder, 0))) return undefined
  return { files: got.sort((a, b) => b.at - a.at).slice(0, 12).map((x) => x.file), n: got.length }
}

export function makeTeam(o: TeamDeps, at = { script: TEAM_FILE, key: TEAM_KEY, port: AGENT_PORT }) {
  const now = o.now ?? Date.now
  const file = join(o.dataDir, 'team.json')
  let jobs: TeamJob[] = read()
  const running = new Map<string, AbortController>()
  /** What each was given, to give it to the next one: never kept past the run. */
  const tasks = new Map<string, { task: string; internet: boolean }>()
  /** The lead has read how these ended. */
  const seen = new Set(jobs.map((j) => j.id))
  /** Those of which the lead has heard that they go in circles. */
  const told = new Set<string>()
  /** What each that runs has done. */
  const done = new Map<string, Set<string>>()
  const waits = new Set<() => void>()
  /** Who works, as it stood when it was looked at last; null before the first look. */
  let stood: string | null = null
  /** The scripts that wait for that to change. */
  const held = new Set<() => void>()
  /** What each conversation has heard of it, the last ones last. */
  const heard = new Map<string, string>()
  let back: NodeJS.Timeout | undefined
  let sessions: AiSession[] = []
  let ready: TeamView['ready'] = 'off'
  let telling: NodeJS.Timeout | undefined

  /** Mayorly goes down: whoever leads is not to think that the person stopped it. */
  let closing = false
  function read(): TeamJob[] {
    try {
      const x = JSON.parse(readFileSync(file, 'utf8')) as { jobs?: TeamJob[] }
      return (Array.isArray(x.jobs) ? x.jobs : []).filter((j) => j && typeof j.id === 'string' && PLAN_IDS.includes(j.by)).map((j) => (j.state === 'runs' ? { ...j, state: 'stopped', endedAt: j.endedAt ?? j.at, result: CLOSED } : j))
    } catch {
      return []
    }
  }
  function save() {
    try {
      writeFileSync(file, JSON.stringify({ jobs }))
    } catch (err) {
      log.warn('[team]', 'not kept:', err instanceof Error ? err.message : String(err))
    }
  }
  const view = (): TeamView => ({ jobs: jobs.map(jobView), sessions, ready })
  /** What one does changes many times a second. */
  function tell(at_once = false) {
    if (at_once) {
      clearTimeout(telling)
      telling = undefined
      return o.changed(view())
    }
    telling ??= setTimeout(() => ((telling = undefined), o.changed(view())), 400)
  }
  function put(id: string, patch: Partial<TeamJob>) {
    jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j))
  }
  const job = (id: unknown) => jobs.find((j) => j.id === id)
  const team = () => (o.team().on ? mates({ team: o.team(), askers: o.askers(), plans: o.plans.status(), usage: o.usage() }, now()) : [])
  /** With whose the lead is: a script of the one that led before is to know as well. */
  const sign = (all = team()) => (o.team().on ? `${o.team().lead} ${standing(all)}` : 'off')

  /**
   * Looked at whenever the settings, the plans or what is left of them change, and in the minute somebody's vacation or
   * limit is over, or the mark has caught up with a lone wolf: then it is read again first, since it may have been used
   * elsewhere meanwhile.
   */
  function stand() {
    const all = team()
    const is = sign(all)
    clearTimeout(back)
    const wolf = wolfOf(o.team(), o.usage(), now())
    const soon = [...all, ...(wolf ? [{ id: wolf.lead, until: wolf.until }] : [])].flatMap((m) => (m.until === null ? [] : { id: m.id, at: m.until })).sort((a, b) => a.at - b.at)[0]
    // A timer takes 24 days at most, and none that is over in a moment is looked at over and over.
    if (soon && !closing) back = setTimeout(() => void o.fresh([soon.id], 60_000).catch(() => {}).then(stand), Math.min(2_000_000_000, Math.max(1_000, soon.at - now() + 1_000)))
    if (is === stood) return
    const before = stood
    stood = is
    if (before !== null && o.team().on) {
      const news = teamNews(before, all)
      if (news) log.info('[team]', news)
    }
    for (const f of [...held]) f()
    tell(true)
  }
  /** What is new for this conversation since it heard last, which it has then heard. */
  function news(who: string): string {
    const all = team()
    const is = standing(all)
    const text = teamNews(heard.get(who) ?? '', all)
    hears(who, is)
    return text
  }
  function hears(who: string, is = standing(team())) {
    if (!who) return
    heard.delete(who)
    heard.set(who, is)
    if (heard.size > 200) heard.delete(heard.keys().next().value!)
  }
  /** Those who go by their pace, read again before one of them is picked; what was known has to do where that takes long. */
  async function readAgain(): Promise<void> {
    const ids: PlanId[] = team().filter((m) => m.mode === 'auto' && m.stand !== 'away').map((m) => m.id)
    if (!ids.length) return
    // They wait for a lone wolf, whose own plan says whether they work.
    if (o.team().auto === 'wolf') ids.push(o.team().lead)
    let t: NodeJS.Timeout | undefined
    await Promise.race([o.fresh(ids, FRESH_MS).catch(() => {}), new Promise((done) => { t = setTimeout(done, READ_MS) })])
    clearTimeout(t)
    stand()
  }

  /** What it left in its folder, or has changed there so far. */
  async function wroteOf(j: TeamJob): Promise<Wrote | undefined> {
    // One that ran as Mayorly fell over: nobody knows until when.
    if (!j.changes || (j.result === CLOSED && j.endedAt === j.at)) return undefined
    const to = j.endedAt ?? now()
    const w = await changedIn(j.folder, j.at, to + 1_000)
    const near = (a: string, b: string) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep)
    return w && { ...w, others: jobs.some((k) => k.id !== j.id && k.changes && near(k.folder, j.folder) && k.at < to && (k.endedAt ?? Infinity) > j.at) }
  }
  /** One thing it does. Whoever does the same ones over and over is looked at, and the lead hears of it while there is time. */
  function step(id: string, b: WorkBit) {
    const key = b.key ?? b.does!
    const had = done.get(id) ?? done.set(id, new Set()).get(id)!
    const s = job(id)!.steps ?? { n: 0, again: 0 }
    const steps = { n: s.n + 1, again: s.again + Number(had.has(key)) }
    had.add(key)
    put(id, { does: b.does, steps })
    if (!goesRound(steps) || job(id)!.circles || steps.again % 5) return
    void wroteOf(job(id)!).then((w) => {
      const j = job(id)
      if (j?.state !== 'runs' || (j.changes && (!w || w.n))) return
      put(id, { circles: true })
      log.info('[team]', `${id}: ${PLAN_NAME[j.by]} seems to go in circles, ${steps.again} of ${steps.n} steps done before`)
      tell(true)
      for (const f of [...waits]) f()
    })
  }

  /** The same, kept with one that is over. */
  async function left(j: TeamJob): Promise<Wrote | undefined> {
    const wrote = await wroteOf(j).catch(() => undefined)
    if (j.state !== 'runs' && wrote && job(j.id)?.endedAt === j.endedAt) {
      put(j.id, { wrote })
      save()
      tell(true)
    }
    return wrote
  }
  function ended(id: string, patch: Partial<TeamJob>) {
    put(id, { ...patch, endedAt: now(), last: job(id)?.does, does: '', ...(patch.state === 'done' ? { notes: undefined, steps: undefined, last: undefined } : {}), circles: undefined })
    running.delete(id)
    done.delete(id)
    save()
    tell(true)
    const j = job(id)!
    log.info('[team]', `${j.id}: ${j.state}, ${PLAN_NAME[j.by]}, ${Math.round((j.endedAt! - j.at) / 1000)} s`)
    if (j.state !== 'done' && !closing) void left(j)
    for (const f of [...waits]) f()
    // It has used some of its plan.
    if (!closing) void o.fresh([j.by], 30_000).catch(() => {}).then(stand)
  }

  /** One piece of work, with the first of these that will have it; `session`: more said to whoever did it. */
  async function carry(id: string, first: PlanId, session: string | null) {
    const stop = new AbortController()
    running.set(id, stop)
    const { task, internet } = tasks.get(id)!
    let before: { by: PlanId; does: string } | null = null
    const had: PlanId[] = []
    for (let by: PlanId | undefined = first; by; ) {
      const n = had.push(by) - 1
      put(id, { by, does: '', steps: undefined, notes: undefined, circles: undefined, ...(n ? { model: undefined, modelName: undefined, effort: undefined } : {}) })
      done.delete(id)
      const j = job(id)!
      tell(true)
      try {
        const is = await o.plans.work(by, { folder: j.folder, changes: j.changes, internet, session: n ? null : session, ...(j.model ? { model: j.model } : {}), ...(j.effort ? { effort: j.effort } : {}) }, session && !n ? task : workPrompt(j, task, before), (b) => {
          if (b.session) put(id, { session: b.session })
          if (b.words) put(id, { notes: `${job(id)!.notes ?? ''}\n\n${b.words}`.trim().slice(-NOTES) })
          if (b.does) step(id, b)
          tell()
        }, stop.signal)
        return ended(id, { state: 'done', result: is.result, session: is.session ?? job(id)!.session })
      } catch (err) {
        if (stop.signal.aborted) return ended(id, { state: 'stopped', result: closing ? CLOSED : 'It was stopped.' })
        const why = err instanceof Error ? err.message : String(err)
        log.warn('[team]', `${id}: ${PLAN_NAME[by]}: ${why}`)
        // Its plan is out, or it cannot be asked at all: the next one goes on. Whatever else went wrong is the lead's to see.
        if (!(err instanceof ProviderError) || !['rate', 'auth'].includes(err.kind)) return ended(id, { state: 'failed', result: why })
        o.spent()
        // Who works by now, which may be others than when it began.
        const others = team().filter((m) => !had.includes(m.id))
        const next: PlanId | undefined = whoNext(others, null)[0]
        if (!next) return ended(id, { state: 'failed', result: `${why}${others.length ? ` Nobody else can go on with it: ${others.map((m) => `${PLAN_NAME[m.id]} is ${m.is}`).join(', ')}.` : ''}` })
        before = { by, does: job(id)!.does }
        put(id, { before: [...job(id)!.before, { by, why }], session: null })
        o.say(`${PLAN_NAME[by]} is out: ${PLAN_NAME[next]} goes on with "${j.title}"`)
        by = next
      }
    }
  }

  const bad = (text: string) => ({ text, bad: true })
  /** `more`: nothing has ended, and something still runs. The rest is for the script that asks who works. */
  type Answer = { text: string; bad?: boolean; more?: boolean; sign?: string; tools?: object[]; says?: string; on?: boolean }
  const str = (x: unknown, most: number) => (typeof x === 'string' ? x.trim().slice(0, most) : '')

  /** Why nobody works in this folder, also by where it leads: a link to the home folder is the home folder. */
  const unfit = (folder: string, changes: boolean): string | null =>
    folderWhy(folder, homedir(), changes) ?? (existsSync(folder) && statSync(folder).isDirectory() ? folderWhy(realpathSync(folder), realpathSync(homedir()), changes) : 'there is no such folder')

  async function delegate(a: Json, from: string): Promise<Answer> {
    const title = str(a.title, 90)
    const task = str(a.task, 60_000)
    const folder = str(a.folder, 1_000).replace(/^~(?=$|[\\/])/, homedir())
    const changes = a.changes === true
    if (!title || !task) return bad('Give it a title and a task.')
    const why = unfit(folder, changes)
    if (why) return bad(`Not started: ${why}.`)
    if (running.size >= AT_ONCE) return bad(`${AT_ONCE} pieces of work run already. Wait for one with check.`)
    if (o.plans.status().some((p) => p.is === 'unknown')) await o.plans.look()
    const namedTo = PLAN_IDS.find((id) => id === a.to) ?? null
    if (a.to !== undefined && !namedTo) return bad(`Unknown AI. Available: ${PLAN_IDS.join(', ')}.`)
    await readAgain()
    const all = team()
    const choice = workChoice(o.plans.status(), namedTo ?? (!a.model && a.effort ? whoNext(all, null)[0] ?? null : null), str(a.model, 200), str(a.effort, 40))
    if ('why' in choice) return bad(choice.why)
    const { to, ...picked } = choice
    if (to && to === o.team().lead) return bad('That is you. Name another one, or leave `to` out.')
    const order = whoNext(all, to)
    if (!order.length) return bad(nobody(all))
    const id = `w${(Math.max(0, ...jobs.map((j) => Number(j.id.slice(1)) || 0)) + 1)}`
    jobs = [{ id, title, ...(to === order[0] ? picked : {}), by: order[0], before: [], folder, changes, state: 'runs' as const, at: now(), endedAt: null, does: '', result: '', session: null, ...(from ? { from } : {}) }, ...jobs].slice(0, KEEP)
    tasks.set(id, { task, internet: a.internet === true })
    for (const k of tasks.keys()) if (!job(k)) tasks.delete(k)
    save()
    log.info('[team]', `${id}: to ${PLAN_NAME[order[0]]}, ${changes ? 'may change files' : 'only looks'}`)
    void carry(id, order[0], null)
    const named = to && order[0] !== to ? ` Not ${PLAN_NAME[to]}, which is ${all.find((m) => m.id === to)?.is ?? 'off in Mayorly'}.` : ''
    return { text: `[${id}] ${PLAN_NAME[order[0]]}${jobModel(job(id)!)} has started on it.${named} Go on with something else, or wait with check.` }
  }

  const nobody = (all: ReturnType<typeof team>): string => {
    const alone = all.some((m) => m.stand === 'waits')
    const why = alone ? `Not handed on. ${all[0].lead}` : `Nobody is left to do it: ${all.map((m) => `${PLAN_NAME[m.id]} is ${m.is}`).join(', ') || 'no other AI is on in Mayorly'}. Do it yourself.`
    return `${why}${alone || all.some((m) => m.stand === 'vacation') ? ' The person can put one to work all the same on Mayorly\'s AI tab.' : ''}`
  }

  async function follow(a: Json): Promise<Answer> {
    const j = job(a.id)
    const message = str(a.message, 60_000)
    if (!j) return bad('There is no such piece of work.')
    if (!message) return bad('Say what to do.')
    if (j.state === 'runs') return bad(`${PLAN_NAME[j.by]} is still on it. Wait with check, or stop it.`)
    if (!existsSync(j.folder)) return bad('Its folder is gone.')
    // One of an app from before may have been given more than anybody is now.
    const why = unfit(j.folder, j.changes)
    if (why) return bad(`Not in its folder any more: ${why}. Hand it over anew with delegate.`)
    if (running.size >= AT_ONCE) return bad(`${AT_ONCE} pieces of work run already. Wait for one with check.`)
    if (o.plans.status().some((p) => p.is === 'unknown')) await o.plans.look()
    const model = a.model === undefined ? (a.effort !== undefined && j.by === 'gemini' ? j.model?.replace(/-(?:low|medium|high|xhigh)$/, '') : j.model) : str(a.model, 200)
    await readAgain()
    const all = team()
    const was = all.find((m) => m.id === j.by)
    const can = was?.can
    const choice = !can && a.model === undefined && a.effort === undefined ? { to: j.by } : workChoice(o.plans.status(), j.by, model, a.effort === undefined ? j.effort : str(a.effort, 40))
    if ('why' in choice) return bad(choice.why)
    const order = whoNext(all, j.by)
    if (!order.length) return bad(nobody(all))
    // Whoever takes it from another has heard nothing of it.
    const asked = tasks.get(j.id)?.task ?? j.title
    const task = can && j.session ? message : `${message}\n\nWhat was asked before:\n${asked.slice(0, 20_000)}\n\nWhat came of it:\n${j.result.slice(0, 8_000)}${j.notes ? `\n${j.notes}` : ''}`
    tasks.set(j.id, { task, internet: false })
    put(j.id, { session: can ? j.session : null, model: can ? choice.model : undefined, modelName: can ? choice.modelName : undefined, effort: can ? choice.effort : undefined, state: 'runs', at: now(), endedAt: null, result: '', does: '', before: [], last: undefined, wrote: undefined })
    seen.delete(j.id)
    told.delete(j.id)
    save()
    void carry(j.id, order[0], can ? j.session : null)
    return { text: `[${j.id}] ${PLAN_NAME[order[0]]}${jobModel(job(j.id)!)} is on it${can ? ' again' : `, since ${PLAN_NAME[was?.id ?? j.by]} is ${was?.is ?? 'off in Mayorly'}; it was given what was asked and what came of it`}.` }
  }

  async function check(a: Json, from: string): Promise<Answer> {
    const one = a.id === undefined ? null : job(a.id)
    if (a.id !== undefined && !one) return bad('There is no such piece of work.')
    const ms = Math.min(WAIT_MS[o.team().lead], Math.max(0, (typeof a.wait_seconds === 'number' ? a.wait_seconds : 120) * 1000))
    const mine = (j: TeamJob) => (one ? j.id === one.id : !from || !j.from || j.from === from)
    // One that goes in circles is news as well, once.
    const news = () => jobs.filter((j) => mine(j) && (j.state !== 'runs' ? one || !seen.has(j.id) : j.circles && !told.has(j.id)))
    const runs = () => jobs.filter((j) => mine(j) && j.state === 'runs')
    if (!news().length && runs().length && ms) {
      await new Promise<void>((done) => {
        const over = () => (clearTimeout(t), waits.delete(is), done())
        const is = () => { if (news().length) over() }
        const t = setTimeout(over, ms)
        waits.add(is)
      })
    }
    const fresh = news()
    const list = [...new Set([...fresh, ...runs()])]
    const more = list.length > 0 && !fresh.length
    for (const j of list) if (j.state !== 'runs') seen.add(j.id)
    for (const j of fresh) if (j.state === 'runs') told.add(j.id)
    const text = await Promise.all(list.map(async (j) => jobWords(j, now(), j.state === 'done' ? undefined : j.wrote ?? (await left(j)))))
    return { ...(more ? { more } : {}), text: text.join('\n\n') || 'Nothing runs, and nothing has ended since you looked last.' }
  }

  /** The script's question who works, answered once that is something else than it knows, or after a while, for it to ask again. */
  async function whoWorks(a: Json, from: string): Promise<Answer> {
    if (stood === null) stand()
    const had = str(a.had, 300)
    if (had === stood && !closing) {
      await new Promise<void>((done) => {
        const over = () => (clearTimeout(t), held.delete(over), done())
        const t = setTimeout(over, HOLD_MS)
        held.add(over)
      })
    }
    const t = o.team()
    const on = t.on && a.lead === t.lead
    const all = on ? team() : []
    // It is in what a conversation is told as it begins.
    if (!had && on) hears(from)
    return { text: '', on, sign: stood ?? 'off', tools: on ? standTools(all) : [], says: teamNow(all) }
  }

  async function call(name: string, args: Json, from: string): Promise<Answer> {
    if (name === 'stand') return whoWorks(args, from)
    // The hook's, at a prompt to Claude Code: nothing to say is the rule.
    if (name === 'news') {
      const text = o.team().on && o.team().lead === 'claude' ? news(from) : ''
      return { text: text && `Orchestrator mode in Mayorly: ${text}` }
    }
    if (!o.team().on) return bad('Orchestrator mode is off in Mayorly (its AI tab). Do it yourself, or ask the person to turn it on.')
    const one = standToolOf(name)
    if (name === 'team' || one) return who(one, from)
    const is: Answer = name === 'delegate' ? await delegate(args, from) : name === 'follow_up' ? await follow(args) : name === 'check' ? await check(args, from)
      : name === 'stop' ? (stop(str(args.id, 40)) ? { text: 'It is stopping.' } : bad('That does not run.')) : bad('There is no such tool.')
    // One that goes on waiting in a shell reads no answer but the last.
    const also = from && !is.more && news(from)
    return also && !is.text.includes(also) ? { ...is, text: `${is.text}\n\n${also}` } : is
  }
  /** The team as it stands, or one of it. */
  async function who(one: PlanId | null, from: string): Promise<Answer> {
    if (o.plans.status().some((p) => p.is === 'unknown')) await o.plans.look()
    await readAgain()
    if (!one) hears(from)
    const runs = jobs.filter((j) => j.state === 'runs' && (!one || j.by === one))
    const all = team().filter((m) => !one || m.id === one)
    if (one && !all.length) return { text: `${PLAN_NAME[one]} is not on the team: it leads, or it is off on Mayorly's AI tab.` }
    return { text: [
      ...(all[0]?.lead ? [`${all[0].lead}\n`] : []),
      ...all.map((m) => {
        const p = o.plans.status().find((p) => p.id === m.id)
        const models = m.can && p ? teamModels(p) : ''
        return `${mateWords(m)}${models ? `\n${models}` : ''}`
      }),
      runs.length ? `\nOn it now:\n${runs.map((j) => jobWords(j, now())).join('\n')}` : '\nNothing is handed over just now.',
    ].join('\n') || 'Nobody but you.' }
  }
  function stop(id: string): boolean {
    const c = running.get(id)
    c?.abort()
    return !!c
  }

  // ---- the lead ----

  /** The lead's own list of servers says so; asked of its program, or read where that says it without starting it. */
  async function has(id: LeadId, file: string): Promise<boolean> {
    if (id === 'chatgpt') return (await run(file, ['mcp', 'get', TEAM_SERVER])).ok
    try {
      const x = JSON.parse(readFileSync(join(homedir(), '.claude.json'), 'utf8')) as { mcpServers?: Json }
      return !!x.mcpServers && Object.hasOwn(x.mcpServers, TEAM_SERVER)
    } catch {
      return false
    }
  }
  const where = (id: LeadId) => (id === 'claude' ? ['--scope', 'user'] : [])
  async function give(id: LeadId): Promise<TeamView['ready']> {
    const file = await o.plans.program(id)
    if (!file) return { not: id === 'claude' ? 'Claude Code is not on this computer.' : 'The ChatGPT app is not on this computer.' }
    if (await has(id, file)) return 'on'
    const node = await findNode()
    if (!node) return { not: 'It needs Node.js, which is not on this computer. Install it, then turn this on again.' }
    const r = await run(file, ['mcp', 'add', ...where(id), TEAM_SERVER, '--', node, at.script])
    log.info('[team]', `${PLAN_NAME[id]} leads: ${r.ok ? 'it has the tools' : `not set up: ${r.out.slice(-200)}`}`)
    return r.ok ? 'on' : { not: `${id === 'claude' ? 'Claude Code' : 'The ChatGPT app'} did not take the tools: ${r.out.split('\n').at(-1)?.slice(0, 160) ?? ''}` }
  }
  async function take(id: LeadId): Promise<void> {
    const file = await o.plans.program(id)
    if (!file || !(await has(id, file))) return
    const r = await run(file, ['mcp', 'remove', ...where(id), TEAM_SERVER])
    log.info('[team]', `${PLAN_NAME[id]} leads no more${r.ok ? '' : `, but still has the tools: ${r.out.slice(-200)}`}`)
  }

  const key = (): string => {
    try {
      return readFileSync(at.key, 'utf8').trim()
    } catch {
      return ''
    }
  }
  /** The skill, where the lead's program looks for a person's own; taken away with the mode. One of somebody else's by that name is left alone. */
  function skill(id: LeadId, text: string | null) {
    // Codex reads ~/.codex/skills too, and calls that place the old one.
    const [root, of] = id === 'claude' ? ['.claude', '.claude'] : ['.agents', '.codex']
    const file = join(homedir(), root, 'skills', 'orchestrate', 'SKILL.md')
    const had = existsSync(file) ? readFileSync(file, 'utf8') : null
    if (had !== null && !had.includes(SKILL_MARK)) return log.info('[team]', 'there is a skill named orchestrate already, which stays as it is')
    if (text === null) {
      if (had === null) return
      rmSync(file)
      try {
        rmdirSync(dirname(file))
      } catch {
        // Something else is in there.
      }
    } else if (existsSync(join(homedir(), of)) && had !== text) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
  }
  let doing: Promise<void> = Promise.resolve()
  let is: string | null = null
  /** The settings as they were looked at last: this is asked at every step of the desk. */
  let by: [TeamSettings, readonly Asker[]] | null = null
  /** As the settings stand: the script says what the lead is told, and the lead has it only while the mode is on. */
  function settle(): Promise<void> {
    const t = o.team()
    const askers = o.askers()
    if (by?.[0] !== t || by[1] !== askers) {
      by = [t, askers]
      stand()
    }
    // Who works is asked for at the door; what is written down here says only who leads, what each is for, and whose plan comes first.
    const want = JSON.stringify([t.on, t.lead, t.roles, t.auto, askers.map((a) => [a.id, a.on])])
    if (want === is) return doing
    const first = is === null
    is = want
    // A computer that never had it on is not looked into.
    if (first && !t.on) return doing
    doing = doing.then(async () => {
      // Turned round again meanwhile: each program would be told each time, half a second apiece.
      if (want !== is) return
      if (t.on) {
        mkdirSync(AGENT_DIR, { recursive: true })
        if (!key()) writeFileSync(at.key, randomBytes(24).toString('hex'), { mode: 0o600 })
        const text = teamScript(teamBrief(t, askers), at.port, at.key, t.lead)
        if (!existsSync(at.script) || readFileSync(at.script, 'utf8') !== text) writeFileSync(at.script, text, { mode: 0o600 })
        if (ready !== 'on') ready = 'setting'
        tell(true)
      }
      for (const id of ['claude', 'chatgpt'] as const) if (!t.on || id !== t.lead) skill(id, null), await take(id)
      ready = t.on ? await give(t.lead) : 'off'
      const node = t.on && ready === 'on' ? await findNode() : null
      if (node) skill(t.lead, teamSkill(t, askers, node, at.script))
      tell(true)
    }).catch((err: unknown) => {
      ready = { not: err instanceof Error ? err.message : String(err) }
      tell(true)
    })
    return doing
  }

  return {
    view, stop, settle, stand,
    /** What the script asks; null for anybody who does not have the key. */
    async door(given: unknown, body: string): Promise<Answer | null> {
      const k = key()
      if (!k || given !== k) return null
      let x: Json = {}
      try {
        x = { ...(JSON.parse(body) as Json) }
      } catch {
        // Not of the script's making.
      }
      return call(typeof x.name === 'string' ? x.name : '', x.args && typeof x.args === 'object' ? (x.args as Json) : {}, str(x.who, 80))
    },
    /** The lead did not take the tools: once more. */
    again(): Promise<void> {
      is = ''
      return settle()
    },
    /** The AI tab is looked at. */
    async look(): Promise<TeamView> {
      const had = JSON.stringify(sessions)
      sessions = await o.sessions().catch(() => sessions)
      if (JSON.stringify(sessions) !== had) tell(true)
      return view()
    },
    end() {
      closing = true
      clearTimeout(back)
      for (const f of [...held]) f()
      for (const c of running.values()) c.abort()
      save()
    },
  }
}
export type Team = ReturnType<typeof makeTeam>
