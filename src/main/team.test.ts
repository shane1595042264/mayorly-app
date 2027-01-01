import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, chmodSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Asker, TeamSettings } from '../core/index'
import { agyModels, codexModels, geminiModels, planUnknown, type PlanId, type PlanStatus } from '../shared/ai/plans'
import { ProviderError } from '../shared/ai/providers'
import type { Work, WorkBit } from '../shared/team'
import type { PlanUsage, UsageView } from '../shared/usage'

// The team from the lead's side: its own small server, started as Claude Code starts it, asks at the door of a Mayorly whose
// AIs are stand-ins. No program of the person's is run, and nothing is written in their home.

const home = mkdtempSync(join(tmpdir(), 'team-home-'))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
vi.mock('./agents', () => ({ AGENT_DIR: join(home, '.mayorly'), AGENT_PORT: 0 }))
vi.mock('./claudehook', () => ({ findNode: async () => process.execPath }))
vi.mock('node:os', async (real) => ({ ...(await real<typeof import('node:os')>()), homedir: () => home }))
const { changedIn, makeTeam } = await import('./team')

type Do = (w: Work, prompt: string, tell: (b: WorkBit) => void, signal: AbortSignal) => Promise<{ result: string; session: string | null }>
const settings = (over: Partial<TeamSettings> = {}): TeamSettings => ({ on: true, lead: 'claude', roles: { claude: '', chatgpt: '', gemini: '' }, auto: 'balanced', work: { claude: 'auto', chatgpt: 'auto', gemini: 'auto' }, ...over })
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

function make(does: Partial<Record<PlanId, Do>>, o: { team?: () => TeamSettings; program?: (id: PlanId) => string | null; data?: string; plans?: () => PlanStatus[]; usage?: () => UsageView; fresh?: (ids: PlanId[]) => Promise<void> } = {}) {
  const got: { id: PlanId; w: Work; prompt: string }[] = []
  const said: string[] = []
  let spent = 0
  const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
  const team = makeTeam({
    dataDir: o.data ?? dir, team: o.team ?? (() => settings()), askers: () => ALL,
    plans: {
      status: o.plans ?? (() => (['claude', 'chatgpt', 'gemini'] as const).map((id) => ({ ...planUnknown(id), is: 'ready' }))), look: async () => [],
      program: async (id) => o.program?.(id) ?? null,
      work: (id, w, prompt, tell, signal) => (got.push({ id, w, prompt }), (does[id] ?? (async () => ({ result: `${id} did it`, session: `${id}-1` })))(w, prompt, tell, signal)),
    },
    usage: o.usage ?? (() => ({ plans: [], spells: null, reading: [] })), fresh: async (ids) => o.fresh?.(ids), spent: () => void spent++, sessions: async () => [], changed: () => {}, say: (t) => void said.push(t),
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
  /** What it says by itself, and who waits for the next of it. */
  const notes: string[] = []
  let noted: (() => void) | null = null
  createInterface({ input: p.stdout! }).on('line', (l) => {
    const m = JSON.parse(l) as { id?: number; method?: string }
    if (m.id === undefined) return void (notes.push(m.method!), noted?.())
    waits.get(m.id)?.(m)
  })
  const note = () => new Promise<void>((done) => { noted = done })
  let n = 0
  const call = (method: string, params: object = {}) => new Promise<any>((done) => {
    waits.set(++n, done)
    p.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`)
  })
  const tool = async (name: string, args: object = {}) => {
    const { result } = await call('tools/call', { name, arguments: args })
    return { text: result.content[0].text as string, bad: result.isError === true }
  }
  return { call, tool, server, notes, note }
}

const choices = (): PlanStatus[] => [
  { ...planUnknown('claude'), is: 'ready' },
  { ...planUnknown('chatgpt'), is: 'ready', ...codexModels([
    { id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', isDefault: true, description: 'For difficult work.', supportedReasoningEfforts: ['low', 'high', 'ultra', 'persistent'].map((reasoningEffort) => ({ reasoningEffort })) },
    { id: 'gpt-6-luna', displayName: 'GPT-6-Luna', supportedReasoningEfforts: ['low', 'high', 'max'].map((reasoningEffort) => ({ reasoningEffort })) },
  ]) },
  { ...planUnknown('gemini'), is: 'ready', ...geminiModels(agyModels(['gemini-helium', 'gemini-4-hydrogen'].flatMap((id) => ['low', 'medium', 'high', 'xhigh'].map((e) => `${id}-${e}\t${id} (${e})`)).join('\n')), 'gemini-helium-high') },
]

describe('the lead', () => {
  it('is told how to lead, sees five tools, hands work over, and reads the report', async () => {
    const t = make({ gemini: async (_w, _p, tell) => (tell({ does: 'looks up frost' }), { result: 'Frost is on May 3.', session: null }) })
    const l = await lead(t)
    const hello = await l.call('initialize', { protocolVersion: '2025-06-18' })
    expect(hello.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'mayorly-team' } })
    expect(hello.result.instructions).toContain('Orchestrator mode is on')
    expect((await l.call('tools/list')).result.tools.map((x: { name: string }) => x.name)).toEqual(['team', 'delegate', 'check', 'follow_up', 'stop', 'gemini_works', 'chatgpt_works'])
    expect((await l.tool('team')).text).toMatch(/^gemini \(Gemini\): can be given work[\s\S]*chatgpt \(ChatGPT\)[\s\S]*Nothing is handed over/)
    expect(await l.tool('delegate', { title: 'Frost dates', task: 'Find the last frost.', folder: project })).toEqual({ text: '[w1] Gemini has started on it. Go on with something else, or wait with check.', bad: false })
    expect((await l.tool('check', { wait_seconds: 5 })).text).toMatch(/^\[w1\] Frost dates: done by Gemini in .*\nIts report: Frost is on May 3\.$/)
    expect((await l.tool('check', { wait_seconds: 0 })).text).toMatch(/Nothing runs/)
    expect(t.got).toMatchObject([{ id: 'gemini', w: { folder: project, changes: false, internet: false, session: null } }])
    expect(t.got[0].prompt).toMatch(/Only look: change no file[\s\S]*Find the last frost\.$/)
  })

  it('lists the catalogue, infers the AI, remembers choices and lets follow-ups change them', async () => {
    const t = make({}, { plans: choices })
    const l = await lead(t)
    const catalogue = (await l.tool('team')).text
    expect(catalogue).toContain('GPT-6.3 Astra) [default]: For difficult work. efforts: low, high, ultra')
    expect(catalogue).not.toContain('persistent')
    expect(catalogue.split('\n').filter((line) => line.startsWith('  gemini-'))).toHaveLength(2)
    expect((await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, model: 'GPT 6.3 ASTRA', effort: 'high' })).text).toContain('ChatGPT (GPT-6.3 Astra, high) has started')
    await l.tool('check')
    expect(t.got[0]).toMatchObject({ id: 'chatgpt', w: { model: 'gpt-6.3-astra', effort: 'high' } })
    expect(t.team.view().jobs[0]).toMatchObject({ model: 'gpt-6.3-astra', modelName: 'GPT-6.3 Astra', effort: 'high' })
    expect(make({}, { data: dir, plans: choices }).team.view().jobs[0]).toMatchObject({ model: 'gpt-6.3-astra', effort: 'high' })
    await l.tool('follow_up', { id: 'w1', message: 'Mend it.' })
    await l.tool('check')
    expect(t.got[1].w).toMatchObject({ model: 'gpt-6.3-astra', effort: 'high', session: 'chatgpt-1' })
    expect((await l.tool('follow_up', { id: 'w1', message: 'Mend it.', model: 'gpt-6-luna', effort: 'max' })).text).toContain('GPT-6 Luna, max')
    await l.tool('check')
    expect(t.got[2].w).toMatchObject({ model: 'gpt-6-luna', effort: 'max' })
  })

  it('resolves Gemini families and can change just the effort in a follow-up', async () => {
    const t = make({}, { plans: choices })
    const l = await lead(t)
    await l.tool('delegate', { title: 'Look', task: 'Look it up.', folder: project, model: 'gemini-helium', effort: 'low' })
    await l.tool('check')
    expect(t.got[0].w).toMatchObject({ model: 'gemini-helium-low', effort: 'low' })
    await l.tool('follow_up', { id: 'w1', message: 'More.', effort: 'xhigh' })
    await l.tool('check')
    expect(t.got[1].w).toMatchObject({ model: 'gemini-helium-xhigh', effort: 'xhigh' })
    await l.tool('follow_up', { id: 'w1', message: 'More.', model: 'gemini-helium-high', effort: 'low' })
    await l.tool('check')
    expect(t.got[2].w).toMatchObject({ model: 'gemini-helium-high', effort: 'high' })
  })

  it('can follow up elsewhere when the former AI no longer lists its models', async () => {
    let gone = false
    const t = make({}, { plans: () => choices().map((p) => gone && p.id === 'chatgpt' ? { ...p, is: 'out', models: [] } : p) })
    const l = await lead(t)
    await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, model: 'gpt-6.3-astra', effort: 'high' })
    await l.tool('check')
    gone = true
    expect((await l.tool('follow_up', { id: 'w1', message: 'More.' })).bad).toBe(false)
    await l.tool('check')
    expect(t.got[1].id).toBe('gemini')
    expect(t.got[1].w.model).toBeUndefined()
    expect(t.got[1].w.effort).toBeUndefined()
    expect(t.got[1].w.session).toBeNull()
  })

  it('refuses invalid choices before starting or changing work', async () => {
    const t = make({}, { plans: choices })
    const l = await lead(t)
    for (const pick of [{ model: 'missing' }, { model: 'opus', to: 'chatgpt' }, { model: 'gpt-6-luna', effort: 'ultra' }, { model: 'gpt-6.3-astra', effort: 'persistent' }]) {
      expect(await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, ...pick })).toMatchObject({ bad: true, text: expect.stringContaining('Available') })
    }
    expect(t.got).toHaveLength(0)
    expect(t.team.view().jobs).toHaveLength(0)
    await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, model: 'gpt-6-luna', effort: 'max' })
    await l.tool('check')
    expect(await l.tool('follow_up', { id: 'w1', message: 'More.', effort: 'ultra' })).toMatchObject({ bad: true })
    expect(t.got).toHaveLength(1)
    expect(t.team.view().jobs[0]).toMatchObject({ state: 'done', effort: 'max' })
  })

  it('drops choices when another plan takes over, both now and on a follow-up', async () => {
    let spent = false
    const t = make({ chatgpt: async () => { if (spent) throw new ProviderError('rate', 429, 'At its limit'); return { result: 'Done.', session: 'S' } } }, { plans: choices })
    const l = await lead(t)
    await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, model: 'gpt-6.3-astra', effort: 'high' })
    await l.tool('check')
    spent = true
    await l.tool('follow_up', { id: 'w1', message: 'More.' })
    await l.tool('check')
    expect(t.got[1].w).toMatchObject({ model: 'gpt-6.3-astra', effort: 'high', session: 'S' })
    expect(t.got[2]).toMatchObject({ id: 'gemini', w: { session: null } })
    expect(t.got[2].w.model).toBeUndefined()
    expect(t.got[2].w.effort).toBeUndefined()
    expect(t.team.view().jobs[0].model).toBeUndefined()
    await l.tool('delegate', { title: 'Again', task: 'Build it.', folder: project, model: 'gpt-6.3-astra', effort: 'high' })
    await l.tool('check')
    expect(t.got.at(-1)?.id).toBe('gemini')
    expect(t.got.at(-1)?.w.model).toBeUndefined()
    expect(t.got.at(-1)?.w.effort).toBeUndefined()
  })

  it('drops choices when the requested AI is already unavailable', async () => {
    const t = make({}, { plans: () => choices().map((p) => p.id === 'chatgpt' ? { ...p, is: 'out' } : p) })
    const l = await lead(t)
    await l.tool('delegate', { title: 'Build', task: 'Build it.', folder: project, model: 'gpt-6.3-astra', effort: 'high' })
    expect(t.got[0].id).toBe('gemini')
    expect(t.got[0].w.model).toBeUndefined()
    expect(t.got[0].w.effort).toBeUndefined()
  })

  it.runIf(process.platform !== 'win32')('gives nobody the home folder to look through, not by a link to it either', async () => {
    const t = make({})
    const l = await lead(t)
    symlinkSync(home, join(project, 'all'))
    for (const folder of [home, '~', join(project, 'all')]) expect(await l.tool('delegate', { title: 'Look', task: 'Look.', folder }), folder).toMatchObject({ bad: true, text: expect.stringContaining('Not started: that is too much') })
    expect(t.got).toEqual([])
    // Nor does one go on in there that was given it by a Mayorly from before.
    writeFileSync(join(dir, 'team.json'), JSON.stringify({ jobs: [{ id: 'w1', title: 'Look', by: 'chatgpt', before: [], folder: home, changes: false, state: 'done', at: 1, endedAt: 2, does: '', result: 'Seen.', session: 'C' }] }))
    const later = make({})
    const again = await lead(later)
    expect((await again.tool('check', { id: 'w1', wait_seconds: 0 })).text).toContain('Seen.')
    expect(await again.tool('follow_up', { id: 'w1', message: 'And?' })).toMatchObject({ bad: true, text: expect.stringContaining('that is too much') })
    expect(later.got).toEqual([])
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

describe('who works', () => {
  const WEEK = 168 * 3_600_000
  /** So much used of a week of which so much is over. */
  const plan = (id: PlanUsage['id'], used: number, over: number): PlanUsage => ({ id, is: 'ready', plan: 'Pro', key: 'pro', at: Date.now(), limits: [{ id: 'week', name: 'Week', used, resetsAt: Date.now() + WEEK * (1 - over / 100), windowMs: WEEK, main: true }] })
  const view = (...plans: PlanUsage[]): UsageView => ({ plans, spells: null, reading: [] })
  const names = async (l: Awaited<ReturnType<typeof lead>>) => ((await l.call('tools/list')).result.tools as { name: string }[]).map((x) => x.name).filter((x) => /_/.test(x) && x !== 'follow_up')
  const door = async (t: ReturnType<typeof make>) => {
    await t.team.settle()
    return async (name: string, args: object = {}, who = '') => (await t.team.door(readFileSync(t.at.key, 'utf8'), JSON.stringify({ name, args, who })))!
  }

  it('one past its mark is given nothing: the next one is, and with nobody left the lead does it', async () => {
    let gemini = 20
    const t = make({}, { usage: () => view(plan('chatgpt', 80, 70), plan('gemini', gemini, 70)) })
    const ask = await door(t)
    const was = await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, to: 'chatgpt' })
    expect(was.text).toMatch(/^\[w1\] Gemini has started on it\. Not ChatGPT, which is on vacation until .*: 80% of its week is used, and its mark is at 70%\./)
    await ask('check')
    expect(t.got.map((g) => g.id)).toEqual(['gemini'])
    gemini = 71
    const none = await ask('delegate', { title: 'More', task: 'More.', folder: project })
    expect(none).toMatchObject({ bad: true, text: expect.stringMatching(/^Nobody is left to do it: Gemini is on vacation until .*, ChatGPT is on vacation until .*\. Do it yourself\. The person can put one to work all the same on Mayorly's AI tab\.$/) })
    expect((await ask('follow_up', { id: 'w1', message: 'Mend it.' })).bad).toBe(true)
  })

  it('goes by what is so now: read again before one is picked, and once it is through', async () => {
    let used = 20
    const read: string[] = []
    const t = make({}, { usage: () => view(plan('chatgpt', used, 70), plan('gemini', 20, 70)), fresh: async (ids) => { read.push(ids.join()); if (ids.length > 1) used = 90 } })
    const ask = await door(t)
    expect((await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, to: 'chatgpt' })).text).toMatch(/Gemini has started/)
    await ask('check')
    expect(read).toEqual(['gemini,chatgpt', 'gemini'])
  })

  it('by hand one works past its mark, or gets nothing at all', async () => {
    let work: TeamSettings['work'] = { claude: 'auto', chatgpt: 'on', gemini: 'off' }
    const t = make({}, { team: () => settings({ work }), usage: () => view(plan('chatgpt', 80, 70), plan('gemini', 1, 70)) })
    const ask = await door(t)
    expect((await ask('delegate', { title: 'Look', task: 'Look it up.', folder: project, to: 'gemini' })).text).toMatch(/^\[w1\] ChatGPT has started on it\. Not Gemini, which is off until it is turned on again\./)
    await ask('check')
    work = { ...work, chatgpt: 'auto' }
    expect((await ask('delegate', { title: 'More', task: 'More.', folder: project })).bad).toBe(true)
  })

  it('a conversation that is open hears of a change at once: its tools are other ones, and its program is told so', async () => {
    let used = 20
    let over: Partial<TeamSettings> = {}
    const t = make({}, { team: () => settings(over), usage: () => view(plan('chatgpt', used, 70)) })
    const l = await lead(t)
    const hello = await l.call('initialize', { protocolVersion: '2025-06-18' })
    expect(hello.result.capabilities).toEqual({ tools: { listChanged: true } })
    // Near the top: Claude Code cuts what is over two kilobytes.
    expect(hello.result.instructions.split('\n\n').slice(0, 2)).toEqual([expect.stringMatching(/^Orchestrator mode is on/), 'Just now: gemini works; chatgpt works.'])
    expect(await names(l)).toEqual(['gemini_works', 'chatgpt_works'])
    used = 80
    let heard = l.note()
    t.team.stand()
    await heard
    expect(l.notes).toEqual(['notifications/tools/list_changed'])
    expect(await names(l)).toEqual(['gemini_works', 'chatgpt_is_on_vacation'])
    expect((await l.tool('chatgpt_is_on_vacation')).text).toMatch(/^chatgpt \(ChatGPT\): on vacation until .*Give it nothing meanwhile/)
    // Nothing is said while it stands so, whatever its figures do.
    used = 81
    t.team.stand()
    // Turned off, it has no tools of ours at all; nor where another one leads now.
    for (const [change, tools] of [[{ on: false }, 0], [{}, 7], [{ lead: 'chatgpt' }, 0]] as const) {
      heard = l.note()
      over = change
      t.team.stand()
      await heard
      expect((await l.call('tools/list')).result.tools).toHaveLength(tools)
    }
    expect(l.notes).toHaveLength(4)
  })

  it('one whose script is from before hears it with the next thing it asks, and with its next prompt, once', async () => {
    let used = 80
    const t = make({}, { usage: () => view(plan('chatgpt', used, 70)) })
    const ask = await door(t)
    const says = /\n\nChatGPT is on vacation until .*Give it nothing until then\. Gemini works\.$/
    expect((await ask('check', { wait_seconds: 0 }, 'A')).text).toMatch(says)
    expect((await ask('check', { wait_seconds: 0 }, 'A')).text).not.toMatch(/vacation/)
    // Another conversation has heard nothing yet; the hook brings it there, and nothing where nothing is new.
    expect((await ask('news', {}, 'B')).text).toMatch(/^Orchestrator mode in Mayorly: ChatGPT is on vacation until /)
    expect((await ask('news', {}, 'B')).text).toBe('')
    used = 60
    expect((await ask('news', {}, 'B')).text).toBe('Orchestrator mode in Mayorly: ChatGPT is back to work. Gemini works.')
    expect((await ask('stop', { id: 'w9' }, 'A')).text).toMatch(/back to work/)
  })

  it('a plan that runs out in the middle goes on with those who work by then, never with one on vacation', async () => {
    let chatgpt = 20
    const t = make({ gemini: async () => { chatgpt = 80; throw new ProviderError('rate', 429, 'its limit is reached') } }, { usage: () => view(plan('chatgpt', chatgpt, 70)) })
    const ask = await door(t)
    await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, changes: true })
    expect((await ask('check')).text).toMatch(/not done, Gemini had it\.\nWhy: its limit is reached Nobody else can go on with it: ChatGPT is on vacation until /)
    expect(t.got.map((g) => g.id)).toEqual(['gemini'])
  })

  it('is looked at again in the minute a vacation ends, by a new reading', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 18) })
    try {
      const chatgpt = plan('chatgpt', 80, 70)
      let used = 80
      const read: string[] = []
      const t = make({}, { usage: () => view({ ...chatgpt, limits: [{ ...chatgpt.limits[0], used }] }), fresh: async (ids) => { read.push(ids.join()); if (read.length === 1) used = 82 } })
      t.team.stand()
      const stands = async () => (await door(t).then((ask) => ask('stand', { had: '', lead: 'claude' }))).sign
      expect(await stands()).toBe('claude gemini:works chatgpt:vacation')
      // A tenth of a week. Meanwhile it was used in its own app: another two points.
      await vi.advanceTimersByTimeAsync(0.1 * WEEK + 2_000)
      expect([read, await stands()]).toEqual([['chatgpt'], 'claude gemini:works chatgpt:vacation'])
      await vi.advanceTimersByTimeAsync(0.02 * WEEK + 2_000)
      expect([read, await stands()]).toEqual([['chatgpt', 'chatgpt'], 'claude gemini:works chatgpt:works'])
    } finally {
      vi.useRealTimers()
    }
  })
})

const WEEK = 168 * 3_600_000
const plan = (id: PlanUsage['id'], used: number, over: number, at = Date.now()): PlanUsage => ({ id, is: 'ready', plan: 'Pro', key: 'pro', at, limits: [{ id: 'week', name: 'Week', used, resetsAt: at + WEEK * (1 - over / 100), windowMs: WEEK, main: true }] })
const view = (...plans: PlanUsage[]): UsageView => ({ plans, spells: null, reading: [] })
describe('leader lone wolf', () => {
  const wolf = (over: Partial<TeamSettings> = {}) => settings({ auto: 'wolf', ...over })
  const door = async (t: ReturnType<typeof make>) => {
    await t.team.settle()
    return async (name: string, args: object = {}, who = '') => (await t.team.door(readFileSync(t.at.key, 'utf8'), JSON.stringify({ name, args, who })))!
  }

  it('nobody is given anything while the lead is under its mark, and it is told why once', async () => {
    let work = settings().work
    const t = make({}, { team: () => wolf({ work }), usage: () => view(plan('claude', 16, 39), plan('gemini', 10, 70), plan('chatgpt', 10, 70)) })
    const ask = await door(t)
    const says = 'You work alone just now, since the person wants your own plan used first: 16% of your week is used, and its mark is at 39%. Do the work yourself, and hand out nothing until you are past your mark.'
    expect(await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, to: 'chatgpt' }, 'A')).toEqual({ bad: true, text: `Not handed on. ${says} The person can put one to work all the same on Mayorly's AI tab.` })
    expect((await ask('team', {}, 'A')).text).toMatch(new RegExp(`^${says}\n\ngemini \\(Gemini\\): waits while you work alone\\. Give it nothing meanwhile\\.`))
    expect((await ask('gemini_waits_while_you_work_alone', {}, 'A')).text).toContain(says)
    expect((await ask('news', {}, 'A')).text).toBe('')
    expect((await ask('news', {}, 'B')).text).toBe(`Orchestrator mode in Mayorly: ${says}`)
    expect(t.got).toEqual([])
    // By hand one works all the same.
    work = { ...work, gemini: 'on' }
    expect((await ask('delegate', { title: 'Look', task: 'Look it up.', folder: project }, 'A')).text).toMatch(/^\[w1\] Gemini has started on it\./)
    expect((await ask('news', {}, 'B')).text).toBe(`Orchestrator mode in Mayorly: ${says} Only Gemini can be given work all the same.`)
  })

  it('goes by what the lead has used by now: its own plan is read again with the others before one is picked', async () => {
    let claude = 38
    const read: string[] = []
    const t = make({}, { team: () => wolf(), usage: () => view(plan('claude', claude, 39), plan('gemini', 10, 70), plan('chatgpt', 80, 70)), fresh: async (ids) => { read.push(ids.join()); claude = 41 } })
    const ask = await door(t)
    expect((await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, to: 'chatgpt' })).text).toMatch(/^\[w1\] Gemini has started on it\. Not ChatGPT, which is on vacation until /)
    expect(read[0]).toBe('gemini,chatgpt,claude')
  })

  it('a conversation that is open hears there and then that its team is open, and that it is alone again', async () => {
    let claude = 16
    const t = make({}, { team: () => wolf(), usage: () => view(plan('claude', claude, 39), plan('gemini', 10, 70), plan('chatgpt', 80, 70)) })
    const l = await lead(t)
    const hello = await l.call('initialize', { protocolVersion: '2025-06-18' })
    expect(hello.result.instructions.split('\n\n').slice(0, 2)).toEqual([expect.stringMatching(/you are its lone wolf/), expect.stringMatching(/^You work alone just now, /)])
    const names = async () => ((await l.call('tools/list')).result.tools as { name: string }[]).map((x) => x.name).slice(5)
    expect(await names()).toEqual(['gemini_waits_while_you_work_alone', 'chatgpt_waits_while_you_work_alone'])
    for (const [used, tools] of [[40, ['gemini_works', 'chatgpt_is_on_vacation']], [39, ['gemini_waits_while_you_work_alone', 'chatgpt_waits_while_you_work_alone']]] as const) {
      const heard = l.note()
      claude = used
      t.team.stand()
      await heard
      expect(await names()).toEqual(tools)
    }
    expect(l.notes).toEqual(['notifications/tools/list_changed', 'notifications/tools/list_changed'])
  })

  it('is looked at again in the minute the mark has caught up with the lead, by a new reading', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 18) })
    try {
      const at = Date.now()
      let used = 41
      const read: string[] = []
      const t = make({}, { team: () => wolf(), usage: () => view(plan('claude', used, 39, at), plan('gemini', 10, 70, at)), fresh: async (ids) => { read.push(ids.join()); if (read.length === 1) used = 42 } })
      t.team.stand()
      const stands = async () => (await door(t).then((ask) => ask('stand', { had: '', lead: 'claude' }))).sign
      expect(await stands()).toBe('claude gemini:works chatgpt:works')
      // Two points of a week. It went on working meanwhile: another one.
      await vi.advanceTimersByTimeAsync(0.02 * WEEK + 2_000)
      expect([read, await stands()]).toEqual([['claude'], 'claude gemini:works chatgpt:works'])
      await vi.advanceTimersByTimeAsync(0.01 * WEEK + 2_000)
      expect([read, await stands()]).toEqual([['claude', 'claude'], 'claude gemini:waits chatgpt:waits'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('what the lead is told is written anew as the way is turned round', async () => {
    let auto: TeamSettings['auto'] = 'balanced'
    const t = make({}, { team: () => settings({ auto }) })
    await t.team.settle()
    expect(readFileSync(t.at.script, 'utf8')).not.toContain('you are its lone wolf')
    auto = 'wolf'
    await t.team.settle()
    expect(readFileSync(t.at.script, 'utf8')).toContain('you are its lone wolf')
  })
})

describe('sweatshop', () => {
  it('one that is past its mark is given work all the same, and a conversation that is open hears there and then that nobody rests', async () => {
    let auto: TeamSettings['auto'] = 'balanced'
    const t = make({}, { team: () => settings({ auto }), usage: () => view(plan('claude', 16, 39), plan('gemini', 10, 70), plan('chatgpt', 80, 70)) })
    const l = await lead(t)
    await l.call('initialize', { protocolVersion: '2025-06-18' })
    const names = async () => ((await l.call('tools/list')).result.tools as { name: string }[]).map((x) => x.name).slice(5)
    expect(await names()).toEqual(['gemini_works', 'chatgpt_is_on_vacation'])
    const heard = l.note()
    auto = 'sweatshop'
    t.team.stand()
    await heard
    expect(await names()).toEqual(['gemini_works_until_its_plan_runs_out', 'chatgpt_works_until_its_plan_runs_out'])
    const ask = async (name: string, args: object = {}, who = '') => (await t.team.door(readFileSync(t.at.key, 'utf8'), JSON.stringify({ name, args, who })))!
    expect((await ask('delegate', { title: 'Build', task: 'Build it.', folder: project, to: 'chatgpt' })).text).toMatch(/^\[w1\] ChatGPT has started on it\./)
    expect((await ask('news', {}, 'B')).text).toBe('Orchestrator mode in Mayorly: Gemini and ChatGPT work until their plans have run out, whatever the marks say. Keep them busy.')
  })

  it('what the lead is told says so from then on', async () => {
    const t = make({}, { team: () => settings({ auto: 'sweatshop' }) })
    await t.team.settle()
    expect(readFileSync(t.at.script, 'utf8')).toContain('as a sweatshop: nobody rests')
  })
})

describe('by hand, from a shell (/orchestrate in a conversation that has no tools of ours)', () => {
  const typed = (t: ReturnType<typeof make>, words: string[], task = '', env: Record<string, string> = {}) => new Promise<{ code: number | null; out: string }>((done) => {
    const p = spawn(process.execPath, [t.at.script, ...words], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'one', ...env }, stdio: ['pipe', 'pipe', 'inherit'] })
    let out = ''
    p.stdout.on('data', (c) => (out += c))
    p.on('close', (code) => done({ code, out: out.trim() }))
    p.stdin.end(task)
  })

  it('hands over, waits until it is through, says more, and looks', async () => {
    let go: () => void = () => {}
    const t = make({ chatgpt: async (w) => (w.session ? { result: 'Mended.', session: 'C' } : (await new Promise<void>((y) => (go = y)), { result: 'Built.', session: 'C' })) })
    await lead(t)
    expect((await typed(t, ['team'])).out).toMatch(/^gemini \(Gemini\): can be given work/)
    const task = 'Build "it" with `care`.\nAnd $HOME stays as it is.'
    expect(await typed(t, ['delegate', '--title', 'Build it', '--folder', project, '--changes', '--to', 'chatgpt'], task)).toEqual({ code: 0, out: '[w1] ChatGPT has started on it. Go on with something else, or wait with check.' })
    expect(t.got[0]).toMatchObject({ w: { changes: true, internet: false, folder: project } })
    expect(t.got[0].prompt.endsWith(task)).toBe(true)
    expect((await typed(t, ['check'])).out).toContain('ChatGPT is on it')
    const waits = typed(t, ['wait'])
    setTimeout(() => go(), 150)
    expect(await waits).toMatchObject({ code: 0, out: expect.stringContaining('Built.') })
    await typed(t, ['follow_up', '--id', 'w1'], 'Mend the title.')
    expect((await typed(t, ['wait', '--id', 'w1'])).out).toContain('Mended.')
    expect(t.got[1].prompt).toBe('Mend the title.')
    expect((await typed(t, ['wait'])).out).toMatch(/Nothing runs/)
  })

  it('passes model and effort through shell flags, including follow-ups', async () => {
    const t = make({}, { plans: choices })
    await lead(t)
    expect((await typed(t, ['delegate', '--title', 'Build', '--folder', project, '--model', 'GPT-6.3 Astra', '--effort', 'high'], 'Build it.')).code).toBe(0)
    await typed(t, ['wait'])
    expect(t.got[0].w).toMatchObject({ model: 'gpt-6.3-astra', effort: 'high' })
    expect((await typed(t, ['follow_up', '--id', 'w1', '--model', 'gpt-6-luna', '--effort', 'max'], 'More.')).code).toBe(0)
    expect(t.got[1].w).toMatchObject({ model: 'gpt-6-luna', effort: 'max', session: 'chatgpt-1' })
  })

  it('says what is wrong and ends so, and one of the team hands nothing on', async () => {
    const t = make({})
    await lead(t)
    expect(await typed(t, ['delegate', '--title'])).toEqual({ code: 1, out: '--title needs something after it.' })
    expect(await typed(t, ['delegate', 'now'])).toEqual({ code: 1, out: 'Not understood: now' })
    expect(await typed(t, ['delegate', '--title', 'x', '--folder', project])).toMatchObject({ code: 1, out: 'Give it a title and a task.' })
    expect(await typed(t, ['team'], '', { MAYORLY_ASKS: '1' })).toMatchObject({ code: 1, out: expect.stringContaining('one of the team yourself') })
    expect(t.got).toEqual([])
  })

  it('two conversations that lead at once each hear of their own work', async () => {
    const t = make({ gemini: async (_w, p) => ({ result: p.includes('frost') ? 'Frost is on May 3.' : 'Rain on Sunday.', session: null }) })
    await lead(t)
    await typed(t, ['delegate', '--title', 'Frost', '--folder', project], 'Find the frost.')
    await typed(t, ['delegate', '--title', 'Rain', '--folder', project], 'Find the rain.', { CLAUDE_CODE_SESSION_ID: 'two' })
    const two = await typed(t, ['wait'], '', { CLAUDE_CODE_SESSION_ID: 'two' })
    expect(two.out).toContain('Rain on Sunday.')
    expect(two.out).not.toContain('Frost')
    expect((await typed(t, ['wait'])).out).toContain('Frost is on May 3.')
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

  it('says of one stopped what it had done, said and written, and brings that along when somebody goes on', async () => {
    let tells = (_b: WorkBit) => {}
    const t = make({ gemini: (w, _p, tell, signal) => {
      tells = tell
      mkdirSync(join(w.folder, 'notes', 'node_modules'), { recursive: true })
      writeFileSync(join(w.folder, 'notes', 'half.md'), 'x')
      writeFileSync(join(w.folder, 'notes', 'node_modules', 'no.js'), 'x')
      return until(signal)
    } })
    writeFileSync(join(project, 'old.md'), 'x')
    utimesSync(join(project, 'old.md'), 1, 1)
    const ask = await asks(t)
    await ask('delegate', { title: 'Listen', task: 'Listen to all of it.', folder: project, changes: true })
    tells({ does: 'reads part1.mp4', words: 'The first voice is clear.' })
    expect((await ask('check', { wait_seconds: 0 })).text).toContain('Just now: reads part1.mp4. 1 file changed in its folder so far')
    await ask('stop', { id: 'w1' })
    const { text } = await ask('check', { id: 'w1' })
    expect(text).toContain('It was stopped.\nIt had taken 1 steps; the last: reads part1.mp4.\nChanged in its folder in that time: notes/half.md.\nWhat it had said on the way:\nThe first voice is clear.'.replace('notes/', `notes${sep}`))
    expect(t.team.view().jobs[0].wrote).toEqual({ files: [join('notes', 'half.md')], n: 1, others: false })
    await ask('follow_up', { id: 'w1', message: 'Go on.' })
    expect(t.got[1].prompt).toMatch(/Go on\.\n\nWhat was asked before:\nListen to all of it\.\n\nWhat came of it:\nIt was stopped\.\nThe first voice is clear\./)
  })

  it('counts a file written in the first instant, whose time is a little behind the clock, and none from before', async () => {
    const at = Date.now()
    const own = mkdtempSync(join(project, 'own-'))
    for (const [name, before] of [['now.md', 6], ['before.md', 500]] as const) {
      writeFileSync(join(own, name), 'x')
      utimesSync(join(own, name), (at - before) / 1000, (at - before) / 1000)
    }
    expect(await changedIn(own, at, at + 1_000)).toEqual({ files: ['now.md'], n: 1 })
  })

  it('has the lead hear of one that goes in circles while there is time, once', async () => {
    let tells = (_b: WorkBit) => {}
    const t = make({ gemini: (_w, _p, tell, signal) => ((tells = tell), until(signal)) })
    const ask = await asks(t)
    const empty = join(project, 'review')
    mkdirSync(empty)
    await ask('delegate', { title: 'Listen', task: 'a', folder: empty, changes: true })
    const heard = ask('check', { wait_seconds: 20 })
    for (let i = 0; i < 24; i++) tells({ does: 'reads part1.mp4', key: `part1 ${i % 6}` })
    const { text, more } = await heard
    expect(text).toMatch(/seems to go in circles: \d+ of its \d+ steps it had done before, and no file is changed/)
    expect(more).toBeUndefined()
    expect(t.team.view().jobs[0].circles).toBe(true)
    expect((await ask('check', { wait_seconds: 0 })).more).toBe(true)
    // One that writes is getting somewhere, however often it looks at the same thing.
    await ask('delegate', { title: 'Build', task: 'b', folder: project, changes: true })
    writeFileSync(join(project, 'made.md'), 'x')
    for (let i = 0; i < 24; i++) tells({ does: 'runs npm test' })
    await new Promise((r) => setTimeout(r, 60))
    expect(t.team.view().jobs[0].circles).toBeUndefined()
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
    expect(again.team.view().jobs[0]).toMatchObject({ title: 'Long', state: 'stopped', result: expect.stringMatching(/^Mayorly was closed in the middle of it\./) })
    // As it quits, or for an update: no word that somebody stopped it.
    t.team.end()
    await vi.waitFor(() => expect(JSON.parse(readFileSync(kept, 'utf8')).jobs[0]).toMatchObject({ state: 'stopped', result: expect.stringMatching(/^Mayorly was closed/) }))
  })
})

describe("the lead's own list of servers", () => {
  /** A `claude` and a `codex` that keep what they are told in a file, as the real ones do. */
  const program = (name: string) => {
    const file = join(dir, `${name}.cjs`)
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
  const SKILL = (root: string) => join(home, root, 'skills', 'orchestrate', 'SKILL.md')
  const claude = () => (existsSync(join(home, '.claude.json')) ? (JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')) as { mcpServers: object }).mcpServers : {})
  const codex = () => (existsSync(join(dir, 'codex.json')) ? (JSON.parse(readFileSync(join(dir, 'codex.json'), 'utf8')) as { mcpServers: object }).mcpServers : {})

  // The stand-ins are scripts, which Windows does not run by themselves.
  it.skipIf(process.platform === 'win32')('has the tools while the mode is on, and only the one that leads', async () => {
    const files = { claude: program('claude'), chatgpt: program('codex'), gemini: null }
    for (const d of ['.claude', '.codex']) mkdirSync(join(home, d), { recursive: true })
    let is = settings({ on: false })
    const t = make({}, { team: () => is, program: (id) => files[id] })
    await t.team.settle()
    // Never turned on: nobody's list is looked into.
    expect(existsSync(join(dir, 'calls'))).toBe(false)
    is = settings()
    await t.team.settle()
    expect(claude()).toEqual({ 'mayorly-team': [process.execPath, t.at.script] })
    expect(t.team.view().ready).toBe('on')
    // And /orchestrate for the conversations that are open already.
    const skill = readFileSync(SKILL('.claude'), 'utf8')
    expect(skill).toMatch(/^---\nname: orchestrate\ndescription: .+\nargument-hint: .+\n---\n/)
    expect(skill).toContain(`"${process.execPath}" "${t.at.script}" delegate --title`)
    expect(skill).toContain('- gemini (Gemini):')
    is = settings({ lead: 'chatgpt' })
    await t.team.settle()
    expect(claude()).toEqual({})
    expect([existsSync(SKILL('.claude')), existsSync(join(home, '.claude', 'skills', 'orchestrate')), existsSync(SKILL('.agents'))]).toEqual([false, false, true])
    expect(codex()).toEqual({ 'mayorly-team': [process.execPath, t.at.script] })
    expect(readFileSync(t.at.script, 'utf8')).toContain('- claude (Claude)')
    // Turned round and round at once: only where it came to rest counts.
    writeFileSync(join(dir, 'calls'), '')
    for (const id of ['claude', 'chatgpt', 'claude', 'chatgpt'] as const) (is = settings({ lead: id })), void t.team.settle()
    await t.team.settle()
    expect(readFileSync(join(dir, 'calls'), 'utf8')).not.toMatch(/add|remove/)
    expect([claude(), t.team.view().ready]).toEqual([{}, 'on'])
    is = settings({ on: false, lead: 'chatgpt' })
    await t.team.settle()
    expect(codex()).toEqual({})
    expect(t.team.view().ready).toBe('off')
    expect(existsSync(SKILL('.agents'))).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('leaves a skill of their own by that name as it is', async () => {
    const files = { claude: program('claude'), chatgpt: null, gemini: null }
    mkdirSync(join(home, '.claude', 'skills', 'orchestrate'), { recursive: true })
    writeFileSync(SKILL('.claude'), 'mine')
    let is = settings()
    const t = make({}, { team: () => is, program: (id) => files[id] })
    await t.team.settle()
    expect(t.team.view().ready).toBe('on')
    is = settings({ on: false })
    await t.team.settle()
    expect(readFileSync(SKILL('.claude'), 'utf8')).toBe('mine')
    rmSync(SKILL('.claude'))
  })

  it('says so where its program is not here', async () => {
    const t = make({})
    await t.team.settle()
    expect(t.team.view().ready).toEqual({ not: 'Claude Code is not on this computer.' })
  })
})
