import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentPrompt } from '../shared/aiswitch'
import { MAC_APPS, MAC_MENU_APPS } from '../shared/screenwatch'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' } }))
const { startMacWatch } = await import('./macwatch')

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** A stand-in for ai-watch: writes the config it was given beside itself, then prints these lines. */
function helper(lines: string[]): { bin: string; config: () => unknown } {
  const dir = mkdtempSync(join(tmpdir(), 'mayorly-macwatch-'))
  dirs.push(dir)
  const bin = join(dir, 'ai-watch')
  const body = lines.map((l) => `printf '%s\\n' '${l}'`).join('\n')
  writeFileSync(bin, `#!/bin/sh\nprintf '%s' "$1" > "${join(dir, 'config.json')}"\n${body}\nsleep 5\n`)
  chmodSync(bin, 0o755)
  return { bin, config: () => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as unknown }
}

const until = async (ok: () => boolean, ms = 4000) => {
  const end = Date.now() + ms
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 20))
}

describe('the Mac app watcher', () => {
  it('is nothing in a build without the helper', () => {
    expect(startMacWatch(() => {}, {}, '/nowhere/ai-watch')).toBeNull()
  })
})

// The stand-in helper is a shell script, which Windows cannot run; the watcher runs only on a Mac.
describe.skipIf(process.platform === 'win32')('the Mac app watcher, reading', () => {
  it('makes a prompt of the Stop button appearing in Claude, idle in front a moment before', async () => {
    const t0 = 1_797_700_000_000
    const reading = (i: number, busy: boolean, extra = '') => `{"t":${t0 + i * 800},"trusted":true,"app":"claude-app","pid":812,"busy":${busy}${extra}}`
    const h = helper([
      '{"hello":1,"trusted":true,"installed":["claude-app"]}',
      ...[0, 1, 2, 3, 4].map((i) => reading(i, false)),
      reading(5, true),
      reading(6, true),
      '{"t":1797700005600,"trusted":true,"app":null}',
    ])
    const prompts: AgentPrompt[] = []
    const hello: unknown[] = []
    const w = startMacWatch((e) => prompts.push(e), { hello: (installed, trusted) => hello.push({ installed, trusted }) }, h.bin)
    await until(() => prompts.length > 0)
    w?.stop()
    expect(hello).toEqual([{ installed: ['claude-app'], trusted: true }])
    expect(prompts).toEqual([{ at: t0 + 5 * 800, app: 'claude-app', manual: true }])
    expect(w?.installed()).toEqual(['claude-app'])
    expect(w?.trusted()).toBe(true)
    // It was told its apps and Mayorly's process, so it quits when Mayorly does.
    expect(h.config()).toEqual({ parent: process.pid, every: 800, apps: MAC_APPS, menus: MAC_MENU_APPS })
  })

  it('makes a prompt of a new chat\'s first message, which turns its page into the chat\'s', async () => {
    const r = (t: number, busy: boolean, page: string, fresh: boolean) => `{"t":${t},"trusted":true,"app":"claude-app","pid":812,"busy":${busy},"page":"${page}","fresh":${fresh}}`
    const h = helper([
      '{"hello":1,"trusted":true,"installed":["claude-app"]}',
      ...[0, 800, 1600, 2400, 3200].map((t) => r(t, false, 'f00d', true)),
      r(4000, true, 'c4a7', false),
      r(4800, true, 'c4a7', false),
    ])
    const prompts: AgentPrompt[] = []
    const w = startMacWatch((e) => prompts.push(e), {}, h.bin)
    await until(() => prompts.length > 0)
    w?.stop()
    expect(prompts).toEqual([{ at: 4000, app: 'claude-app', manual: true }])
  })

  it('makes a prompt of Claude Duet starting to answer, by its menu, even after you left it', async () => {
    const front = (t: number) => `{"t":${t},"trusted":true,"app":"claude-duet","pid":61,"busy":null,"page":null,"fresh":false,"key":null}`
    const look = (t: number, on: boolean, hand: number) => `{"t":${t},"menu":"claude-duet","pid":61,"part":"chat","on":${on},"page":null,"fresh":false,"hand":${hand}}`
    const h = helper([
      '{"hello":1,"trusted":true,"installed":["claude-app","claude-duet"]}',
      ...[0, 800, 1600, 2400, 3200].flatMap((t) => [front(t), look(t, false, 200)]),
      // Enter, and off to another app before Claude starts.
      '{"t":4000,"trusted":true,"app":null}',
      look(4000, false, 900),
      '{"t":4800,"trusted":true,"app":null}',
      look(4800, true, 1700),
      look(5600, true, 2500),
    ])
    const prompts: AgentPrompt[] = []
    const w = startMacWatch((e) => prompts.push(e), {}, h.bin)
    await until(() => prompts.length > 0)
    w?.stop()
    expect(prompts).toEqual([{ at: 4800, app: 'claude-duet', manual: true, session: false }])
  })

  it('asks for Accessibility when one of its apps comes to the front, not for the one in front as it starts', async () => {
    const h = helper([
      '{"hello":1,"trusted":false,"installed":["claude-app"]}',
      // In front as Mayorly started (a login item reopening Claude): not asked.
      '{"t":200,"trusted":false,"app":"claude-app","pid":812,"busy":null}',
      '{"t":1000,"trusted":false,"app":"claude-app","pid":812,"busy":null}',
      // Another app, then Claude brought to the front: asked.
      '{"t":1800,"trusted":false,"app":null}',
      '{"t":2600,"trusted":false,"app":"claude-app","pid":812,"busy":null}',
      '{"t":3400,"trusted":false,"app":"claude-app","pid":812,"busy":null}',
      // The last line: Accessibility turned on.
      '{"t":4200,"trusted":true,"app":"claude-app","pid":812,"busy":false}',
    ])
    const untrusted: string[] = []
    const trust: boolean[] = []
    const w = startMacWatch(() => {}, { untrusted: (a) => untrusted.push(a), trust: (t) => trust.push(t) }, h.bin)
    await until(() => trust.length > 0)
    w?.stop()
    expect(untrusted).toEqual(['claude-app'])
  })

  it('says when an app is in front it may not read, then when Accessibility is turned on, and reads nothing before', async () => {
    const h = helper([
      '{"hello":1,"trusted":false,"installed":["claude-app","gemini-app"]}',
      '{"t":200,"trusted":false,"app":null}',
      '{"t":1000,"trusted":false,"app":"claude-app","pid":812,"busy":null}',
      '{"t":1800,"trusted":true,"app":"claude-app","pid":812,"busy":false}',
    ])
    const trust: boolean[] = []
    const untrusted: string[] = []
    const prompts: AgentPrompt[] = []
    const w = startMacWatch((e) => prompts.push(e), { trust: (t) => trust.push(t), untrusted: (a) => untrusted.push(a) }, h.bin)
    await until(() => trust.length > 0)
    w?.stop()
    // Asked for only with one of its apps in front, not for another app.
    expect(untrusted).toEqual(['claude-app'])
    expect(trust).toEqual([true])
    expect(prompts).toEqual([])
  })

  it('makes nothing of a Stop button already there when the app comes to the front, or of a chat still answering', async () => {
    const r = (t: number, busy: boolean, page: string) => `{"t":${t},"trusted":true,"app":"gemini-app","pid":44,"busy":${busy},"page":"${page}"}`
    const h = helper([
      '{"hello":1,"trusted":true,"installed":["gemini-app"]}',
      // Idle in front for 3.2 s, away for 3 s, back with its Stop button showing: not news.
      ...[0, 800, 1600, 2400, 3200].map((t) => r(t, false, 'a1')),
      r(6200, true, 'a1'),
      'not a line it knows',
      // Another page, idle for 4 s while the first answers, then back to the first: still the same answer.
      ...[7000, 7800, 8600, 9400, 10200, 11000].map((t) => r(t, false, 'c2')),
      r(11800, true, 'a1'),
      // Last: another app, then Gemini as Mayorly may not read it, which says the lines before were all read.
      '{"t":12200,"trusted":true,"app":null}',
      '{"t":12600,"trusted":false,"app":"gemini-app","pid":44,"busy":null}',
    ])
    const prompts: AgentPrompt[] = []
    const untrusted: string[] = []
    const w = startMacWatch((e) => prompts.push(e), { untrusted: (a) => untrusted.push(a) }, h.bin)
    await until(() => untrusted.length > 0)
    w?.stop()
    expect(untrusted).toEqual(['gemini-app'])
    expect(prompts).toEqual([])
  })
})
