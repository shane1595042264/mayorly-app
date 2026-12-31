import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { TeamSettings } from '../core/index'
import { planUnknown } from '../shared/ai/plans'
import { teamSkill } from '../shared/team'
import type { UsageView } from '../shared/usage'

// The makers' real programs on a real plan, by hand alone (E2E_TEAM=1): each writes one small file in a folder of its own.
// It uses a little of the plans of whoever runs it. Nobody's list of servers is touched: the door is asked, not the lead.

vi.mock('./log', () => ({ log: { info: console.log, warn: console.log } }))
vi.mock('./agents', () => ({ AGENT_DIR: mkdtempSync(join(tmpdir(), 'team-agents-')), AGENT_PORT: 0 }))
const { makePlans } = await import('./plans')
const { makeTeam } = await import('./team')
const { allSessions } = await import('./sessions')

/** A quick one of each maker's, chosen as a lead would. */
const QUICK = { chatgpt: { model: 'GPT-6-Luna', effort: 'low' }, claude: { model: 'haiku', effort: 'low' }, gemini: { model: 'gemini-helium', effort: 'low' } }
describe.runIf(process.env.E2E_TEAM)('the real ones', () => {
  it('each does a small piece of work, side by side', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'team-e2e-'))
    const plans = makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', open: () => {} })
    const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
    // Each works for the other, since nobody hands work to itself.
    let lead: 'claude' | 'chatgpt' = 'claude'
    const team = makeTeam({
      dataDir: dir, team: () => ({ on: true, lead, roles: { claude: '', chatgpt: '', gemini: '' }, work: { claude: 'auto', chatgpt: 'auto', gemini: 'auto' } }), askers: () => [{ id: 'chatgpt', on: true }, { id: 'claude', on: true }, { id: 'gemini', on: true }],
      plans: { ...plans, program: async () => null }, usage: () => ({ plans: [], spells: null, reading: [] }), spent: () => {}, fresh: async () => {}, sessions: () => allSessions({ codex: () => plans.threads() }), changed: () => {}, say: console.log,
    }, at)
    try {
      await team.settle()
      const ask = async (name: string, args: object = {}) => (await team.door(readFileSync(at.key, 'utf8'), JSON.stringify({ name, args })))!.text
      console.log(await ask('team'))
      const only = (process.env.E2E_TEAM ?? '').split(',').filter((x) => x === 'chatgpt' || x === 'claude' || x === 'gemini')
      const who = only.length ? only : ['chatgpt', 'claude', 'gemini']
      for (const to of who) (lead = to === 'claude' ? 'chatgpt' : 'claude'), console.log(await ask('delegate', { ...QUICK[to as keyof typeof QUICK], title: `A haiku by ${to}`, task: `Write a haiku about tomatoes into ${to}.txt.`, folder: dir, changes: true, to }))
      lead = 'claude'
      for (const [i] of who.entries()) console.log(await ask('check', { id: `w${i + 1}`, wait_seconds: 100 }))
      for (const to of who) expect(existsSync(join(dir, `${to}.txt`)), to).toBe(true)
      const s = (await team.look()).sessions
      console.log('sessions', s.length, 'pinned', s.filter((x) => x.pinned).length, 'running', s.filter((x) => x.running).length, 'of', [...new Set(s.map((x) => x.by))].join())
    } finally {
      team.end()
      plans.end()
    }
  }, 150_000)

  it('a Claude that is at work hears there and then that one went on vacation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'team-hears-'))
    const plans = makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', open: () => {} })
    const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
    let used = 20
    const now = Date.now()
    const usage = (): UsageView => ({ plans: [{ id: 'chatgpt', is: 'ready', plan: 'Pro', key: 'pro', at: now, limits: [{ id: 'week', name: 'Week', used, resetsAt: now + 50 * 3_600_000, windowMs: 168 * 3_600_000, main: true }] }], spells: null, reading: [] })
    const team = makeTeam({
      dataDir: dir, team: () => ({ on: true, lead: 'claude', roles: { claude: '', chatgpt: '', gemini: '' }, work: { claude: 'auto', chatgpt: 'auto', gemini: 'auto' } }), askers: () => [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }],
      // Nobody is really given anything: whoever has it takes its time.
      plans: { status: () => (['claude', 'chatgpt', 'gemini'] as const).map((id) => ({ ...planUnknown(id), is: 'ready' })), look: async () => [], program: async () => null, work: async () => (await new Promise((done) => setTimeout(done, 8_000)), { result: 'Done.', session: null }) },
      usage, fresh: async () => {}, spent: () => {}, sessions: async () => [], changed: () => {}, say: console.log,
    }, at)
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c)).on('end', () => void team.door(req.headers['x-mayorly-team'], body).then((a) => (a ? res.end(JSON.stringify(a)) : res.writeHead(403).end())))
    })
    try {
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
      at.port = (server.address() as AddressInfo).port
      await team.settle()
      const file = (await plans.program('claude'))!
      const out = await new Promise<string>((done) => {
        const p = execFile(file, ['-p', '--model', 'haiku', '--permission-prompts', 'none', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { 'mayorly-team': { command: process.execPath, args: [at.script] } } }), '--allowedTools', 'mcp__mayorly-team,ToolSearch,Bash(sleep:*)'],
          { cwd: dir, timeout: 100_000 }, (err, o, e) => done(`${o}${err ? e : ''}`))
        // It goes past its mark while Claude sits in a shell, where no answer of ours can say so.
        setTimeout(() => { used = 80; team.stand() }, 14_000)
        p.stdin!.end('Run `sleep 20` in the shell once, in the foreground. Then, without calling any tool of mayorly-team, tell me in two lines who of your team can be given work now and who cannot, and by what you know that.')
      })
      console.log(out)
      expect(out).toMatch(/chatgpt[\s\S]*vacation/i)
    } finally {
      team.end()
      plans.end()
      server.close()
    }
  }, 120_000)

  it.each([
    ['with its tools', 'chatgpt'],
    // As a conversation older than the mode has it: no tools of ours, only the skill and a shell.
    ['by /orchestrate alone', 'gemini'],
  ] as const)('Claude leads %s, and %s does what it hands over', async (how, who) => {
    const dir = mkdtempSync(join(tmpdir(), 'team-lead-'))
    const plans = makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', open: () => {} })
    const settings: TeamSettings = { on: true, lead: 'claude', roles: { claude: '', chatgpt: '', gemini: '' }, work: { claude: 'auto', chatgpt: 'auto', gemini: 'auto' } }
    const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
    const team = makeTeam({
      dataDir: dir, team: () => settings, askers: () => [{ id: who, on: true }],
      plans: { ...plans, program: async () => null }, usage: () => ({ plans: [], spells: null, reading: [] }), spent: () => {}, fresh: async () => {}, sessions: async () => [], changed: () => {}, say: console.log,
    }, at)
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c)).on('end', () => void team.door(req.headers['x-mayorly-team'], body).then((a) => (a ? res.end(JSON.stringify(a)) : res.writeHead(403).end())))
    })
    try {
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
      at.port = (server.address() as AddressInfo).port
      await team.settle()
      const file = (await plans.program('claude'))!
      const skill = how !== 'with its tools'
      if (skill) {
        mkdirSync(join(dir, '.claude', 'skills', 'orchestrate'), { recursive: true })
        writeFileSync(join(dir, '.claude', 'skills', 'orchestrate', 'SKILL.md'), teamSkill(settings, [{ id: who, on: true }], process.execPath, at.script))
      }
      const mcpServers = skill ? {} : { 'mayorly-team': { command: process.execPath, args: [at.script] } }
      const out = await new Promise<string>((done) => {
        const p = execFile(file, ['-p', '--model', 'haiku', '--permission-prompts', 'none', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers }), '--allowedTools', skill ? 'Bash' : 'mcp__mayorly-team'],
          { cwd: dir, timeout: 100_000 }, (err, o, e) => done(`${o}${err ? e : ''}`))
        p.stdin!.end(`${skill ? '/orchestrate ' : ''}Have somebody on your team write two haiku about tomatoes into haiku.txt in ${dir}, and tell me in one line who did it.`)
      })
      console.log(out)
      expect(team.view().jobs, out).toMatchObject([{ by: who, state: 'done' }])
      expect(existsSync(join(dir, 'haiku.txt'))).toBe(true)
      expect(out.toLowerCase()).toContain(who)
    } finally {
      team.end()
      plans.end()
      server.close()
    }
  }, 120_000)
})
