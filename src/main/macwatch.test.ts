import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentPrompt } from '../shared/aiswitch'
import { MAC_APPS, MAC_BOXES, MAC_BROWSERS, MAC_MENU_APPS, MAC_PANELS, MAC_SITES } from '../shared/screenwatch'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' }, powerMonitor: {}, systemPreferences: {} }))
const watching = (await import('./macwatch')).startMacWatch
const { makePace } = await import('./pace')
const { madeUp } = await import('./pace.fixture')

/** At a computer somebody sits at, or this one. */
const startMacWatch = (onPrompt: Parameters<typeof watching>[0], on?: Parameters<typeof watching>[1], bin?: string, browsers?: Record<string, string>, at = madeUp()) => watching(onPrompt, on, bin, browsers, makePace(() => at.system))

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
      '{"hello":1,"trusted":true,"installed":["claude-app"],"browsers":["Firefox","Safari"]}',
      ...[0, 1, 2, 3, 4].map((i) => reading(i, false)),
      reading(5, true),
      reading(6, true),
      '{"t":1797700005600,"trusted":true,"app":null}',
    ])
    const prompts: AgentPrompt[] = []
    const hello: unknown[] = []
    const w = startMacWatch((e) => prompts.push(e), { hello: (installed, trusted, browsers) => hello.push({ installed, trusted, browsers }) }, h.bin)
    await until(() => prompts.length > 0)
    w?.stop()
    expect(hello).toEqual([{ installed: ['claude-app'], trusted: true, browsers: ['Firefox', 'Safari'] }])
    expect(prompts).toEqual([{ at: t0 + 5 * 800, app: 'claude-app', manual: true }])
    expect(w?.installed()).toEqual(['claude-app'])
    expect(w?.browsers()).toEqual(['Firefox', 'Safari'])
    expect(w?.trusted()).toBe(true)
    // It was told its apps, the browsers and sites, and Mayorly's process, so it quits when Mayorly does.
    expect(h.config()).toEqual({ parent: process.pid, every: 800, apps: MAC_APPS, menus: MAC_MENU_APPS, browsers: MAC_BROWSERS, sites: MAC_SITES, panels: MAC_PANELS, boxes: MAC_BOXES })
  })

  it("makes a prompt of a question in Aside's popup over another app, and says nothing of that app", async () => {
    const t0 = 1_797_700_000_000
    const look = (i: number, busy: boolean, key: number) => `{"t":${t0 + i * 200},"panel":"aside","pid":812,"busy":${busy},"page":"dd4a","fresh":false,"tab":"6b70","key":${key},"hand":${key}}`
    const front = '{"t":1797700000000,"trusted":false,"app":null}'
    const h = helper([front, look(0, false, 900), look(1, false, 50), front, look(2, false, 0), look(3, true, 200), look(4, true, 400)])
    const prompts: AgentPrompt[] = []
    const asked: string[] = []
    const w = startMacWatch((e) => prompts.push(e), { untrusted: (a) => asked.push(a) }, h.bin)
    await until(() => prompts.length > 0)
    w?.stop()
    expect([prompts, asked]).toEqual([[{ at: t0 + 600, app: 'aside', manual: true }], []])
  })

  it("makes a prompt of an AI's page in a browser, in the browsers it was given, and none of an answer that started by itself", async () => {
    const r = (t: number, busy: boolean, hand: number) => `{"t":${t},"trusted":true,"app":"chatgpt-web","pid":77,"busy":${busy},"page":"c1","fresh":false,"key":${hand},"hand":${hand}}`
    const h = helper([
      '{"hello":1,"trusted":true,"installed":[],"browsers":["Safari"]}',
      ...[0, 800, 1600, 2400, 3200].map((t) => r(t, false, 200)),
      r(4000, true, 700),
      // Done, idle, and answering again with nothing pressed for a minute: a task of the site's own.
      ...[4800, 5600, 6400, 7200, 8000].map((t) => r(t, false, 60_000)),
      r(8800, true, 60_800),
      // And once more, typed.
      ...[9600, 10400, 11200, 12000, 12800].map((t) => r(t, false, 500)),
      r(13600, true, 900),
    ])
    const prompts: AgentPrompt[] = []
    const w = startMacWatch((e) => prompts.push(e), {}, h.bin, { 'com.apple.Safari': 'Safari' })
    await until(() => prompts.length > 1)
    w?.stop()
    expect(prompts).toEqual([{ at: 4000, app: 'chatgpt-web', manual: true }, { at: 13600, app: 'chatgpt-web', manual: true }])
    // Those browsers and no others: Chrome is left out where the extension speaks.
    expect((h.config() as { browsers: unknown }).browsers).toEqual({ 'com.apple.Safari': 'Safari' })
  })

  it('reads nothing behind a locked screen, and again as it is unlocked, saying what it reads once', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-macwatch-'))
    dirs.push(dir)
    const bin = join(dir, 'ai-watch')
    writeFileSync(bin, `#!/bin/sh\nprintf '%s ' $$ >> "${join(dir, 'runs')}"\nprintf '%s\\n' '{"hello":1,"trusted":true,"installed":["claude-app"],"browsers":["Safari"]}'\nexec sleep 30\n`)
    chmodSync(bin, 0o755)
    const runs = () => { try { return readFileSync(join(dir, 'runs'), 'utf8').trim().split(' ').map(Number) } catch { return [] } }
    const alive = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }
    const at = madeUp()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let hellos = 0
    const w = startMacWatch(() => {}, { hello: () => hellos++ }, bin, undefined, at)
    await until(() => hellos === 1)
    at.tell('lock-screen')
    await until(() => !alive(runs()[0]))
    expect([runs().length, alive(runs()[0])]).toEqual([1, false])
    at.tell('unlock-screen')
    await until(() => runs().length === 2)
    await new Promise((r) => setTimeout(r, 100))
    // The same as before, and no fall of the helper's.
    expect([hellos, alive(runs()[1]), warned.mock.calls]).toEqual([1, true, []])
    expect(w?.installed()).toEqual(['claude-app'])
    w?.stop()
    await until(() => !alive(runs()[1]))
    expect(alive(runs()[1])).toBe(false)
    warned.mockRestore()
  })

  it('says it reads nothing once the helper has fallen over too often to be started again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-macwatch-'))
    dirs.push(dir)
    const bin = join(dir, 'ai-watch')
    writeFileSync(bin, `#!/bin/sh\nprintf x >> "${join(dir, 'runs')}"\nprintf '%s\\n' '{"hello":1,"trusted":true,"installed":["claude-app"],"browsers":["Safari"]}'\nexit 3\n`)
    chmodSync(bin, 0o755)
    const runs = () => { try { return readFileSync(join(dir, 'runs'), 'utf8').length } catch { return 0 } }
    const wait = globalThis.setTimeout
    // Half a minute between two starts, made short.
    const timers = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms?: number) => wait(f, ms === 30_000 ? 5 : ms)) as typeof setTimeout)
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const w = startMacWatch(() => {}, {}, bin, { 'com.apple.Safari': 'Safari' })
    await until(() => runs() === 6 && w?.browsers().length === 0 && w?.installed()?.length === 0)
    timers.mockRestore()
    warned.mockRestore()
    expect(runs()).toBe(6)
    expect([w?.installed(), w?.browsers()]).toEqual([[], []])
    w?.stop()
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

// The helper itself (npm run build has it made: node scripts/mac-watch.mjs) against a window as Gemini's, which nobody
// sees: E2E_WATCH=1 on a Mac where whatever runs this may read other apps, as on CI's.
describe.skipIf(!process.env.E2E_WATCH)('the Mac app watcher, for real', () => {
  it("knows when Gemini is idle with a sidebar full of chats, and that it answers wherever the cursor is", { timeout: 90_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-watchbox-'))
    dirs.push(dir)
    const macos = join(dir, 'Standin.app', 'Contents', 'MacOS')
    mkdirSync(macos, { recursive: true })
    writeFileSync(join(macos, '..', 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>app.mayorly.standin</string></dict></plist>')
    execFileSync('swiftc', [resolve('scripts/e2e-watch-box.swift'), '-o', join(macos, 'Standin')], { stdio: 'inherit' })
    const standin = spawn(join(macos, 'Standin'), { stdio: ['pipe', 'pipe', 'inherit'] })
    const heard = () => new Promise<void>((r) => standin.stdout.once('data', () => r()))
    await heard()
    const config = { parent: process.pid, every: 800, apps: {}, boxes: { 'app.mayorly.standin': MAC_BOXES['com.google.GeminiMacOS'] } }
    const eye = spawn(resolve('build/mac/ai-watch'), ['--pid', String(standin.pid), JSON.stringify(config)], { stdio: ['ignore', 'pipe', 'inherit'] })
    let rest = ''
    const looks: (boolean | null)[] = []
    let trusted: unknown = null
    eye.stdout.on('data', (d) => {
      rest += String(d)
      for (let i = rest.indexOf('\n'); i >= 0; i = rest.indexOf('\n')) {
        const r = JSON.parse(rest.slice(0, i)) as { hello?: number; trusted?: boolean; panel?: string; busy?: boolean | null }
        rest = rest.slice(i + 1)
        if (r.hello) trusted = r.trusted
        else if (r.panel === 'gemini-app') looks.push(r.busy ?? null)
      }
    })
    const next = async (say?: string) => {
      if (say) {
        const done = heard()
        standin.stdin.write(`${say}\n`)
        await done
      }
      // The look that was on as it changed may be of either.
      const from = looks.length + 1
      await until(() => looks.length >= from + 2, 15_000)
      return looks.slice(from, from + 2)
    }
    try {
      await until(() => trusted !== null, 10_000)
      expect(trusted, 'whatever runs this may not read other apps').toBe(true)
      expect(await next()).toEqual([false, false])
      expect(await next('busy')).toEqual([true, true])
      expect(await next('message')).toEqual([true, true])
      expect(await next('idle')).toEqual([false, false])
      expect(await next('box')).toEqual([false, false])
    } finally {
      eye.kill()
      standin.kill()
    }
  })
})
