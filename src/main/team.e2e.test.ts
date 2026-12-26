import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

// The makers' real programs on a real plan, by hand alone (E2E_TEAM=1): each writes one small file in a folder of its own.
// It uses a little of the plans of whoever runs it. Nobody's list of servers is touched: the door is asked, not the lead.

vi.mock('./log', () => ({ log: { info: console.log, warn: console.log } }))
vi.mock('./agents', () => ({ AGENT_DIR: mkdtempSync(join(tmpdir(), 'team-agents-')), AGENT_PORT: 0 }))
const { makePlans } = await import('./plans')
const { makeTeam } = await import('./team')
const { allSessions } = await import('./sessions')

describe.runIf(process.env.E2E_TEAM)('the real ones', () => {
  it('each does a small piece of work, side by side', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'team-e2e-'))
    const plans = makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', open: () => {} })
    const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
    // Each works for the other, since nobody hands work to itself.
    let lead: 'claude' | 'chatgpt' = 'claude'
    const team = makeTeam({
      dataDir: dir, team: () => ({ on: true, lead, roles: { claude: '', chatgpt: '', gemini: '' } }), askers: () => [{ id: 'chatgpt', on: true }, { id: 'claude', on: true }, { id: 'gemini', on: true }],
      plans: { ...plans, program: async () => null }, usage: () => ({ plans: [], spells: null, reading: [] }), spent: () => {}, sessions: () => allSessions({ codex: () => plans.threads() }), changed: () => {}, say: console.log,
    }, at)
    try {
      await team.settle()
      const ask = async (name: string, args: object = {}) => (await team.door(readFileSync(at.key, 'utf8'), JSON.stringify({ name, args })))!.text
      console.log(await ask('team'))
      const only = (process.env.E2E_TEAM ?? '').split(',').filter((x) => x === 'chatgpt' || x === 'claude' || x === 'gemini')
      const who = only.length ? only : ['chatgpt', 'claude', 'gemini']
      for (const to of who) (lead = to === 'claude' ? 'chatgpt' : 'claude'), console.log(await ask('delegate', { title: `A haiku by ${to}`, task: `Write a haiku about tomatoes into ${to}.txt.`, folder: dir, changes: true, to }))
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

  it('Claude leads, and ChatGPT does what it hands over', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'team-lead-'))
    const plans = makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', open: () => {} })
    const at = { script: join(dir, 'team.cjs'), key: join(dir, 'team.key'), port: 0 }
    const team = makeTeam({
      dataDir: dir, team: () => ({ on: true, lead: 'claude', roles: { claude: '', chatgpt: '', gemini: '' } }), askers: () => [{ id: 'chatgpt', on: true }],
      plans: { ...plans, program: async () => null }, usage: () => ({ plans: [], spells: null, reading: [] }), spent: () => {}, sessions: async () => [], changed: () => {}, say: console.log,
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
        const p = execFile(file, ['-p', '--model', 'haiku', '--permission-prompts', 'none', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { 'mayorly-team': { command: process.execPath, args: [at.script] } } }), '--allowedTools', 'mcp__mayorly-team'],
          { cwd: dir, timeout: 100_000 }, (err, o, e) => done(`${o}${err ? e : ''}`))
        p.stdin!.end(`Have somebody on your team write two haiku about tomatoes into haiku.txt in ${dir}, and tell me in one line who did it.`)
      })
      expect(team.view().jobs, out).toMatchObject([{ by: 'chatgpt', state: 'done' }])
      expect(existsSync(join(dir, 'haiku.txt'))).toBe(true)
      expect(out).toMatch(/chatgpt/i)
    } finally {
      team.end()
      plans.end()
      server.close()
    }
  }, 120_000)
})
