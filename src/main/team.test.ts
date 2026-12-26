import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync, chmodSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Asker, TeamSettings } from '../core/index'
import type { PlanId, PlanStatus } from '../shared/ai/plans'
import { ProviderError } from '../shared/ai/providers'
import type { Work, WorkBit } from '../shared/team'

// The team from the lead's side: its own small server, started as Claude Code starts it, asks at the door of a Mayorly whose
// AIs are stand-ins. No program of the person's is run, and nothing is written in their home.

const home = mkdtempSync(join(tmpdir(), 'team-home-'))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
vi.mock('./agents', () => ({ AGENT_DIR: join(home, '.mayorly'), AGENT_PORT: 0 }))
vi.mock('./claudehook', () => ({ findNode: async () => process.execPath }))
vi.mock('node:os', async (real) => ({ ...(await real<typeof import('node:os')>()), homedir: () => home }))
const { makeTeam } = await import('./team')

type Do = (w: Work, prompt: string, tell: (b: WorkBit) => void, signal: AbortSignal) => Promise<{ result: string; session: string | null }>
const settings = (over: Partial<TeamSettings> = {}): TeamSettings => ({ on: true, lead: 'claude', roles: { claude: '', chatgpt: '', gemini: '' }, ...over })
const ALL: Asker[] = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]
const until = (signal: AbortSignal) => new Promise<never>((_y, no) => signal.addEventListener('abort', () => no(new Error('stopped'))))

let dir: string
let project: string
const open: (() => void)[] = []
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'team-'))
  project = join(home, 'garden')
  mkdirSync(project, { recursive: true })
})
afterEach(() => open.splice(0).forEach((f) => f()))

function make(does: Partial<Record<PlanId, Do>>, o: { team?: () => TeamSettings; program?: (id: PlanId) => string | null; data?: string } = {}) {
  const got: { id: PlanId; w: Work; prompt: string }[] = []
  const said: string[] = []
  let spent = 0
  const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
  const team = makeTeam({
    dataDir: o.data ?? dir, team: o.team ?? (() => settings()), askers: () => ALL,
    plans: {
      status: () => (['claude', 'chatgpt', 'gemini'] as const).map((id) => ({ id, is: 'ready' }) as PlanStatus), look: async () => [],
      program: async (id) => o.program?.(id) ?? null,
      work: (id, w, prompt, tell, signal) => (got.push({ id, w, prompt }), (does[id] ?? (async () => ({ result: `${id} did it`, session: `${id}-1` })))(w, prompt, tell, signal)),
    },
    usage: () => ({ plans: [], spells: null, reading: [] }), spent: () => void spent++, sessions: async () => [], changed: () => {}, say: (t) => void said.push(t),
  }, at)
  open.push(() => team.end())
  return { team, got, said, at, spent: () => spent }
}

/** Mayorly's door as agents.ts has it, and the lead's own copy of the script. */
async function lead(t: ReturnType<typeof make>, env: Record<string, string> = {}) {
  const server: Server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => void t.team.door(req.headers['x-mayorly-team'], body).then((a) => (a ? res.end(JSON.stringify(a)) : res.writeHead(403).end())))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.at.port = (server.address() as AddressInfo).port
  await t.team.settle()
  const p: ChildProcess = spawn(process.execPath, [t.at.script], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] })
  open.push(() => (p.kill(), server.close()))
  const waits = new Map<number, (x: any) => void>()
  createInterface({ input: p.stdout! }).on('line', (l) => {
    const m = JSON.parse(l) as { id: number }
    waits.get(m.id)?.(m)
  })
  let n = 0
  const call = (method: string, params: object = {}) => new Promise<any>((done) => {
    waits.set(++n, done)
    p.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`)
  })
  const tool = async (name: string, args: object = {}) => {
    const { result } = await call('tools/call', { name, arguments: args })
    return { text: result.content[0].text as string, bad: result.isError === true }
  }
  return { call, tool, server }
}

describe('the lead', () => {
  it('is told how to lead, sees five tools, hands work over, and reads the report', async () => {
    const t = make({ gemini: async (_w, _p, tell) => (tell({ does: 'looks up frost' }), { result: 'Frost is on May 3.', session: null }) })
    const l = await lead(t)
    const hello = await l.call('initialize', { protocolVersion: '2025-06-18' })
    expect(hello.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'mayorly-team' } })
    expect(hello.result.instructions).toContain('Orchestrator mode is on')
    expect((await l.call('tools/list')).result.tools.map((x: { name: string }) => x.name)).toEqual(['team', 'delegate', 'check', 'follow_up', 'stop'])
    expect((await l.tool('team')).text).toMatch(/^gemini \(Gemini\): can be given work[\s\S]*chatgpt \(ChatGPT\)[\s\S]*Nothing is handed over/)
    expect(await l.tool('delegate', { title: 'Frost dates', task: 'Find the last frost.', folder: project })).toEqual({ text: '[w1] Gemini has started on it. Go on with something else, or wait with check.', bad: false })
    expect((await l.tool('check', { wait_seconds: 5 })).text).toMatch(/^\[w1\] Frost dates: done by Gemini in .*\nIts report: Frost is on May 3\.$/)
    expect((await l.tool('check', { wait_seconds: 0 })).text).toMatch(/Nothing runs/)
    expect(t.got).toMatchObject([{ id: 'gemini', w: { folder: project, changes: false, internet: false, session: null } }])
    expect(t.got[0].prompt).toMatch(/Only look: change no file[\s\S]*Find the last frost\.$/)
  })

  it('goes on in the same conversation, and waits for one that still works', async () => {
    let go: () => void = () => {}
    const t = make({ chatgpt: async (w) => (w.session ? { result: 'Mended.', session: 'C' } : (await new Promise<void>((y) => (go = y)), { result: 'Built.', session: 'C' })) })
    const l = await lead(t)
    await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, changes: true, internet: true, to: 'chatgpt' })
    expect((await l.tool('follow_up', { id: 'w1', message: 'And?' })).text).toContain('still on it')
    const waits = l.tool('check', { id: 'w1', wait_seconds: 20 })
    setTimeout(() => go(), 50)
    expect((await waits).text).toContain('Built.')
    await l.tool('follow_up', { id: 'w1', message: 'Mend the title.' })
    expect((await l.tool('check')).text).toContain('Mended.')
    expect(t.got.map((g) => [g.w.session, g.w.changes])).toEqual([[null, true], ['C', true]])
    expect(t.got[1].prompt).toBe('Mend the title.')
  })

  it("one of the team's own has no such tools, and nobody has them without the key", async () => {
    const t = make({})
    const mate = await lead(t, { MAYORLY_ASKS: '1' })
    expect((await mate.call('tools/list')).result.tools).toEqual([])
    expect((await mate.call('initialize')).result.instructions).toBeUndefined()
    expect((await mate.call('tools/call', { name: 'delegate' })).error).toBeTruthy()
    expect(await t.team.door('guess', JSON.stringify({ name: 'team' }))).toBeNull()
    expect(await t.team.door(undefined, '{}')).toBeNull()
    // Windows keeps a home folder to its owner by itself.
    if (process.platform !== 'win32') expect(statSync(t.at.key).mode & 0o77).toBe(0)
    expect((await t.team.door(readFileSync(t.at.key, 'utf8'), 'rubbish'))?.bad).toBe(true)
  })

  it('hears that Mayorly is closed, or that the mode is off, and does it itself', async () => {
    let on = true
    const t = make({}, { team: () => settings({ on }) })
    const l = await lead(t)
    on = false
    expect(await l.tool('delegate', { title: 'x', task: 'y', folder: project })).toMatchObject({ bad: true, text: expect.stringContaining('Orchestrator mode is off') })
    l.server.close()
    l.server.closeAllConnections()
    expect(await l.tool('team')).toMatchObject({ bad: true, text: expect.stringContaining('Mayorly is not open') })
  })
})

describe('the work', () => {
  const key = (t: ReturnType<typeof make>) => readFileSync(t.at.key, 'utf8')
  const asks = async (t: ReturnType<typeof make>) => {
    await t.team.settle()
    return async (name: string, args: object = {}) => (await t.team.door(key(t), JSON.stringify({ name, args })))!
  }
  it('goes on with the next one where a plan is at its limit, who hears what there is already', async () => {
    const t = make({
      gemini: async (_w, _p, tell) => (tell({ does: 'writes a.ts' }), Promise.reject(new ProviderError('rate', 429, 'its limit is reached'))),
      chatgpt: async () => ({ result: 'Finished it.', session: 'C' }),
    })
    const ask = await asks(t)
    await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, changes: true })
    expect((await ask('check')).text).toMatch(/done by ChatGPT \(after Gemini: its limit is reached\)[\s\S]*Finished it\./)
    expect(t.got.map((g) => g.id)).toEqual(['gemini', 'chatgpt'])
    expect(t.got[1].prompt).toMatch(/Gemini had this before you and ran out in the middle, at: writes a\.ts/)
    expect(t.said).toEqual(['Gemini is out: ChatGPT goes on with "Build"'])
    expect(t.spent()).toBe(1)
    expect(t.team.view().jobs[0]).toMatchObject({ by: 'chatgpt', before: ['gemini'], state: 'done' })
  })

  it('anything else that goes wrong is for the lead to see, and one stopped is stopped', async () => {
    const t = make({ gemini: async () => Promise.reject(new Error('no such model')), chatgpt: (_w, _p, _t, signal) => until(signal) })
    const ask = await asks(t)
    await ask('delegate', { title: 'One', task: 'a', folder: project })
    expect((await ask('check')).text).toMatch(/not done, Gemini had it\.\nWhy: no such model/)
    expect(t.got).toHaveLength(1)
    await ask('delegate', { title: 'Two', task: 'b', folder: project, to: 'chatgpt' })
    expect((await ask('check', { id: 'w2', wait_seconds: 0 })).text).toContain('ChatGPT is on it')
    expect((await ask('stop', { id: 'w2' })).text).toBe('It is stopping.')
    expect((await ask('check', { id: 'w2' })).text).toContain('stopped, ChatGPT had it')
    expect((await ask('stop', { id: 'w2' })).bad).toBe(true)
  })

  it('refuses what makes no sense, and says why', async () => {
    const ask = await asks(make({}))
    const good = { title: 't', task: 'x', folder: project }
    for (const [args, why] of [[{ ...good, title: '' }, /title and a task/], [{ ...good, folder: 'garden' }, /absolute path/], [{ ...good, folder: join(home, 'nowhere') }, /no such folder/], [{ ...good, folder: '~', changes: true }, /too much/], [{ ...good, to: 'claude' }, /That is you/]] as const) {
      expect(await ask('delegate', args)).toMatchObject({ bad: true, text: expect.stringMatching(why) })
    }
    expect((await ask('check', { id: 'w9' })).bad).toBe(true)
    expect((await ask('sing')).bad).toBe(true)
  })

  it('is still there after a restart, and what ran then is said to have stopped', async () => {
    const t = make({ gemini: (_w, _p, _t, signal) => until(signal) })
    const ask = await asks(t)
    await ask('delegate', { title: 'Long', task: 'a', folder: project })
    const kept = join(dir, 'team.json')
    writeFileSync(kept, readFileSync(kept))
    // As it falls over: nobody told it to stop.
    const again = make({}, { data: dir })
    expect(again.team.view().jobs[0]).toMatchObject({ title: 'Long', state: 'stopped', result: 'Mayorly was closed in the middle of it.' })
  })
})

describe("the lead's own list of servers", () => {
  /** A `claude` and a `codex` that keep what they are told in a file, as the real ones do. */
  const program = (name: string) => {
    const file = join(dir, name)
    writeFileSync(file, `#!${process.execPath}
const fs = require('node:fs'), a = process.argv.slice(2), at = ${JSON.stringify(name === 'claude' ? join(home, '.claude.json') : join(dir, 'codex.json'))}
fs.appendFileSync(${JSON.stringify(join(dir, 'calls'))}, ${JSON.stringify(name)} + ' ' + a.join(' ') + '\\n')
const x = fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : { mcpServers: {} }
const n = a.find((w) => w.startsWith('mayorly'))
if (a[1] === 'get') process.exit(x.mcpServers[n] ? 0 : 1)
if (a[1] === 'add') x.mcpServers[n] = a.slice(a.indexOf('--') + 1)
if (a[1] === 'remove') delete x.mcpServers[n]
fs.writeFileSync(at, JSON.stringify(x))
`)
    chmodSync(file, 0o755)
    return file
  }
  const claude = () => (existsSync(join(home, '.claude.json')) ? (JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')) as { mcpServers: object }).mcpServers : {})
  const codex = () => (existsSync(join(dir, 'codex.json')) ? (JSON.parse(readFileSync(join(dir, 'codex.json'), 'utf8')) as { mcpServers: object }).mcpServers : {})

  // The stand-ins are scripts, which Windows does not run by themselves.
  it.skipIf(process.platform === 'win32')('has the tools while the mode is on, and only the one that leads', async () => {
    const files = { claude: program('claude'), chatgpt: program('codex'), gemini: null }
    let is = settings({ on: false })
    const t = make({}, { team: () => is, program: (id) => files[id] })
    await t.team.settle()
    // Never turned on: nobody's list is looked into.
    expect(existsSync(join(dir, 'calls'))).toBe(false)
    is = settings()
    await t.team.settle()
    expect(claude()).toEqual({ 'mayorly-team': [process.execPath, t.at.script] })
    expect(t.team.view().ready).toBe('on')
    is = settings({ lead: 'chatgpt' })
    await t.team.settle()
    expect(claude()).toEqual({})
    expect(codex()).toEqual({ 'mayorly-team': [process.execPath, t.at.script] })
    expect(readFileSync(t.at.script, 'utf8')).toContain('- claude (Claude)')
    is = settings({ on: false, lead: 'chatgpt' })
    await t.team.settle()
    expect(codex()).toEqual({})
    expect(t.team.view().ready).toBe('off')
  })

  it('says so where its program is not here', async () => {
    const t = make({})
    await t.team.settle()
    expect(t.team.view().ready).toEqual({ not: 'Claude Code is not on this computer.' })
  })
})
