import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { createServer, get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { madeUp } from './pace.fixture'

vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))
const { newLines, openDoor, routeAgentRequest } = await import('./agents')
const { bellLine } = await import('./bellline')
const { makePace } = await import('./pace')

// The hooks of Claude Code, Codex and Gemini CLI each write a line here as a prompt is sent.
let dir = ''
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'mayorly-inbox-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const until = async (ok: () => boolean, ms = 4000) => {
  const end = Date.now() + ms
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5))
}

describe('the inbox of prompts', () => {
  it('is heard line by line as each is written, and none of what was there before', async () => {
    const file = join(dir, 'ai.jsonl')
    writeFileSync(file, 'old\n')
    const lines: string[] = []
    const stop = newLines(file, (l) => lines.push(l), makePace(() => madeUp().system))
    appendFileSync(file, 'one\n')
    await until(() => lines.length === 1)
    appendFileSync(file, 'two\nthree\n')
    await until(() => lines.length === 3)
    expect(lines).toEqual(['one', 'two', 'three'])
    stop()
    appendFileSync(file, 'four\n')
    await new Promise((r) => setTimeout(r, 150))
    expect(lines).toHaveLength(3)
  })

  it('is heard where the file only comes with its first line, and is emptied once it has grown', async () => {
    const file = join(dir, 'ai.jsonl')
    const lines: string[] = []
    const stop = newLines(file, (l) => lines.push(l), makePace(() => madeUp().system))
    appendFileSync(file, 'first\n')
    await until(() => lines.length === 1)
    appendFileSync(file, `${'x'.repeat(256 * 1024)}\n`)
    await until(() => lines.length === 2)
    expect(statSync(file).size).toBe(0)
    appendFileSync(file, 'after\n')
    await until(() => lines.length === 3)
    expect([lines[0], lines[2]]).toEqual(['first', 'after'])
    stop()
  })
})

describe('the stream and bell doors', () => {
  it('passes a page report to the rule and returns its sound answer as JSON', () => {
    const post = { tab: '4:2', kind: 'hello', held: true, silent: true }
    const onStream = vi.fn(() => ({ armed: false, every: 5000, mute: false }))
    const onPrompt = vi.fn()
    expect(routeAgentRequest('/stream', JSON.stringify(post), { onStream, onPrompt })).toEqual({ status: 200, json: { armed: false, every: 5000, mute: false } })
    expect(onStream).toHaveBeenCalledExactlyOnceWith(post)
    expect(onPrompt).not.toHaveBeenCalled()
  })

  /** Run the shipped bell branch without starting watchers, opening a socket or reading account files. */
  function door() {
    const source = readFileSync(new URL('./agents.ts', import.meta.url), 'utf8')
    const start = source.indexOf("      if (req.url === '/bell') {")
    const finish = source.indexOf('      // A page, a link or some words as a task', start)
    expect(start).toBeGreaterThan(0)
    expect(finish).toBeGreaterThan(start)
    const bell = bellLine(1000, 7)
    const ask = vi.fn(bell.ask)
    const handle = new Function('req', 'res', 'ext', 'safeJson', 'body', source.slice(start, finish))
    const req = Object.assign(new EventEmitter(), { url: '/bell', method: 'POST', headers: {}, setEncoding: () => {} })
    class Response extends EventEmitter {
      writeHead = vi.fn((_status: number, _headers: Record<string, string>) => this)
      end = vi.fn()
    }
    const res = new Response()
    const { end } = res
    handle(req, res, { bell: ask }, JSON.parse, JSON.stringify({ n: 7 }))
    return { bell, ask, res, end }
  }

  it('holds the count the page knows and answers when it changes', () => {
    vi.useFakeTimers()
    try {
      const d = door()
      expect(d.ask.mock.calls[0][0]).toBe(7)
      expect(d.end).not.toHaveBeenCalled()
      d.bell.ring()
      expect(d.res.writeHead).toHaveBeenCalledWith(200, { 'Content-Type': 'application/json' })
      expect(d.end).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ n: 8 }))
    } finally { vi.clearAllTimers(); vi.useRealTimers() }
  })

  it('releases a bell question when its response connection closes', () => {
    vi.useFakeTimers()
    try {
      const d = door()
      d.res.emit('close')
      d.bell.ring()
      vi.advanceTimersByTime(2000)
      expect(d.end).not.toHaveBeenCalled()
    } finally { vi.clearAllTimers(); vi.useRealTimers() }
  })
})

describe('the door the extension knocks at', () => {
  it('opens once its port is free, where the Mayorly before this one still had it as this one began', async () => {
    // Until 1 January 2027 it was tried once: with the port taken, no stream and no prompt was heard of until the next start.
    const before = createServer()
    await new Promise<void>((done) => before.listen(0, '127.0.0.1', done))
    const { port } = before.address() as AddressInfo
    const said = [vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'info').mockImplementation(() => {})]
    const server = createServer((_, res) => void res.end('in'))
    const shut = openDoor(server, port, { first: 10, most: 40 })
    try {
      await new Promise((r) => setTimeout(r, 120))
      expect(server.listening).toBe(false)
      await new Promise((done) => before.close(done))
      await until(() => server.listening)
      const heard = await new Promise<string>((done) => void get({ host: '127.0.0.1', port, agent: false }, (r) => void r.setEncoding('utf8').on('data', done)))
      expect(heard).toBe('in')
      // Said once as it fails and once as it opens, and not at each try.
      expect(said.map((s) => s.mock.calls.length)).toEqual([1, 1])
    } finally {
      shut()
      for (const s of said) s.mockRestore()
    }
  })

  it('stays shut once Mayorly goes, though its port comes free only then', async () => {
    const before = createServer()
    await new Promise<void>((done) => before.listen(0, '127.0.0.1', done))
    const said = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = createServer()
    const shut = openDoor(server, (before.address() as AddressInfo).port, { first: 10, most: 10 })
    await new Promise((r) => setTimeout(r, 50))
    shut()
    await new Promise((done) => before.close(done))
    await new Promise((r) => setTimeout(r, 60))
    expect(server.listening).toBe(false)
    said.mockRestore()
  })
})
