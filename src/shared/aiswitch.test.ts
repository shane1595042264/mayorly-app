import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { onDeskId, reduce, sampleState, switchBack, type Action, type MayorlyState } from '../core/index'
import { aiOf, alsoPrompted, askedForYou, ASKED_FOR_YOU_MS, beforePrompt, hookSaidUntyped, pairedHook, promptStep, PROMPT_BACK_MS, type AgentPrompt } from './aiswitch'
import { agentRoute, BACKGROUND, CONTENT, eventOf, HOOK, MANIFEST, pairRoute, routeAgentRequest, STREAM_MATCHES } from '../main/agents'
import { AI_MATCHES, extensionFiles } from '../main/extension'
import EYE from '../main/stream-eye.js?raw'
import { Script } from 'node:vm'

const now = Date.parse('2026-11-21T15:00:00Z')

function desk() {
  let n = 0
  const ctx = { now, newId: () => `id${++n}`, random: () => 0.5, device: 'here' }
  let s: MayorlyState = sampleState(now, ctx.newId)
  const act = (a: Action) => (s = reduce(s, a, ctx).state)
  // On beta, having come from alpha: Alt+Q would go back to alpha.
  act({ type: 'entry/capture', text: 'legal: alpha', start: true })
  act({ type: 'entry/capture', text: 'dance: beta', start: true })
  const id = (t: string) => s.entries.find((e) => e.title === t)!.id
  return { get s() { return s }, act, id }
}

const typed = (manual = true, app: AgentPrompt['app'] = 'claude'): AgentPrompt => ({ at: now, app, manual })

/** One prompt through the step, the switch applied as the shell does. */
function prompt(d: ReturnType<typeof desk>, e: AgentPrompt) {
  const step = promptStep(d.s, e)
  if (step.act) d.act(step.act)
  return { switched: !!step.act, why: step.why }
}

describe('an AI prompt', () => {
  it('is Alt+Q: each typed prompt switches to the recent task, from any AI, and nothing switches back on its own', () => {
    const d = desk()
    expect(onDeskId(d.s)).toBe(d.id('beta'))
    expect(prompt(d, typed())).toEqual({ switched: true, why: 'switched' })
    expect(onDeskId(d.s)).toBe(d.id('alpha'))
    // The next prompt, from another AI, switches again: back to beta.
    expect(prompt(d, typed(true, 'chatgpt-web'))).toEqual({ switched: true, why: 'switched' })
    expect(onDeskId(d.s)).toBe(d.id('beta'))
  })

  it('takes a prompt seen twice in a moment, by a hook and by the Stop button of the app, as one', () => {
    const d = desk()
    expect(prompt(d, typed())).toMatchObject({ switched: true })
    const step = promptStep(d.s, typed(true, 'claude-app'), 1200)
    expect(step).toEqual({ act: null, why: 'the same prompt, seen twice' })
    expect(promptStep(d.s, typed(true, 'chatgpt-app'), 6000).act).toEqual({ type: 'desk/switch', prompt: 'chatgpt-app' })
  })

  it('switches from wherever you went yourself, as Alt+Q would', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: gamma' })
    prompt(d, typed())
    d.act({ type: 'desk/select', entryId: d.id('gamma'), ledgerId: d.s.entries.find((e) => e.title === 'gamma')!.ledgerId })
    expect(prompt(d, typed())).toMatchObject({ switched: true })
    expect(onDeskId(d.s)).toBe(d.id('alpha'))
  })

  it('does nothing for a prompt you did not type, in a rest, from an idle desk, or with the rule off', () => {
    const d = desk()
    expect(prompt(d, typed(false))).toEqual({ switched: false, why: 'not typed by you' })
    const off = desk()
    off.act({ type: 'settings/update', patch: { autoSwitch: { aiPrompt: false, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true } } })
    expect(prompt(off, typed())).toEqual({ switched: false, why: 'the rule is off' })
    const idle = desk()
    idle.act({ type: 'desk/standDown' })
    expect(prompt(idle, typed())).toEqual({ switched: false, why: 'the desk is idle' })
    const resting = desk()
    resting.act({ type: 'desk/skip' })
    expect(resting.s.desk.block?.kind).toBe('rest')
    expect(prompt(resting, typed())).toEqual({ switched: false, why: 'resting' })
  })
})

describe('the desk as it was before the prompt', () => {
  const MIN = 60_000
  /** Beta on the desk for ten minutes, come from alpha; then a prompt, which goes to alpha. */
  function sent(before: Action[] = []) {
    let n = 0
    const at = (t: number) => ({ now: now + t, newId: () => `p${++n}`, random: () => 0.5, device: 'here' })
    const d = desk()
    let s = d.s
    const act = (a: Action, t: number) => (s = reduce(s, a, at(t)).state)
    for (const a of before) act(a, 9 * MIN)
    const step = promptStep(s, typed())
    expect(step.act).toEqual({ type: 'desk/switch', prompt: 'claude' })
    act(step.act!, 10 * MIN)
    expect(onDeskId(s)).toBe(d.id('alpha'))
    return { get s() { return s }, act, at, d }
  }

  it('is where the prompt was typed: an agent asked to pause, clear or switch means that task', () => {
    const p = sent()
    const back = beforePrompt(p.s, p.at(10 * MIN + 20_000))!
    expect(onDeskId(back)).toBe(p.d.id('beta'))
    expect(back.desk.status).toBe('running')
    // Alt+Q from there goes to alpha again: the prompt's own detour is no task you came from.
    expect(switchBack(back)?.entryId).toBe(p.d.id('alpha'))
  })

  it('is paused when the prompt itself had started a paused desk', () => {
    const p = sent([{ type: 'desk/pause' }])
    expect(p.s.desk.status).toBe('running')
    const back = beforePrompt(p.s, p.at(10 * MIN + 20_000))!
    expect(onDeskId(back)).toBe(p.d.id('beta'))
    expect(back.desk.status).toBe('paused')
  })

  it('is no more once you did something yourself, a while went by, or no prompt moved it', () => {
    const p = sent()
    expect(beforePrompt(p.s, p.at(10 * MIN + PROMPT_BACK_MS + 1000))).toBeNull()
    const paused = reduce(p.s, { type: 'desk/pause' }, p.at(10 * MIN + 5000)).state
    expect(beforePrompt(paused, p.at(10 * MIN + 6000))).toBeNull()
    // Alt+Q twice comes back to alpha, by hand this time.
    let twice = reduce(p.s, { type: 'desk/switch' }, p.at(10 * MIN + 5000)).state
    twice = reduce(twice, { type: 'desk/switch' }, p.at(10 * MIN + 6000)).state
    expect(onDeskId(twice)).toBe(p.d.id('alpha'))
    expect(beforePrompt(twice, p.at(10 * MIN + 7000))).toBeNull()
    expect(beforePrompt(desk().s, p.at(0))).toBeNull()
  })
})

describe('an agent answering one of several prompts', () => {
  const MIN = 60_000
  /** Beta on the desk, come from alpha; then a prompt to each of these, half a minute apart, each a switch. */
  function sent(...apps: AgentPrompt['app'][]) {
    let n = 0
    const at = (t: number) => ({ now: now + t, newId: () => `q${++n}`, random: () => 0.5, device: 'here' })
    const d = desk()
    let s = d.s
    const act = (a: Action, t: number) => (s = reduce(s, a, at(t)).state)
    apps.forEach((app, i) => act(promptStep(s, { ...typed(), app }).act!, 10 * MIN + i * 30_000))
    const last = 10 * MIN + (apps.length - 1) * 30_000
    const asked = (agent?: string, t = last + 10_000) => {
      const back = beforePrompt(s, at(t), agent)
      return back ? (onDeskId(back) === d.id('beta') ? 'beta' : 'alpha') : null
    }
    /** The other tasks prompts of its own were typed on. */
    const doubts = (agent?: string, t = last + 10_000) => alsoPrompted(s, at(t), agent).map((x) => (x.entryId === d.id('beta') ? 'beta' : 'alpha'))
    return { get s() { return s }, act, at, d, last, asked, doubts }
  }

  it('finds the task its own prompt was typed on, whatever was sent to another AI since', () => {
    // "Pause this" to Claude on beta, then one to ChatGPT from alpha: the desk is back on beta, where Claude was asked.
    const p = sent('claude-app', 'chatgpt-web')
    expect(onDeskId(p.s)).toBe(p.d.id('beta'))
    expect(p.asked('Claude')).toBeNull()
    expect(p.asked('ChatGPT')).toBe('alpha')
    // And with a third, to Gemini, each still finds its own.
    const three = sent('claude-app', 'chatgpt-web', 'gemini-app')
    expect(onDeskId(three.s)).toBe(three.d.id('alpha'))
    expect([three.asked('Claude'), three.asked('ChatGPT'), three.asked('Gemini')]).toEqual(['beta', null, 'beta'])
  })

  it('goes by the latest of its own prompts, and says where another was typed', () => {
    // Two to Claude, one on each task: it turns to the desk seconds after the second. Leaving the desk where that put it would be to take it for the first.
    const two = sent('claude-app', 'claude')
    expect([two.asked('Claude'), two.doubts('Claude')]).toEqual(['alpha', ['beta']])
    // And with no name to go by.
    const any = sent('claude-app', 'chatgpt-web')
    expect([any.asked(), any.doubts(), any.asked('ChatGPT'), any.doubts('ChatGPT'), any.doubts('Claude')]).toEqual(['alpha', ['beta'], 'alpha', [], []])
    // Three of its own, each named once; one to another AI since has the desk where the latest of its own was typed already.
    const three = sent('claude-app', 'claude', 'claude-app')
    expect([three.asked('Claude'), three.doubts('Claude')]).toEqual(['beta', ['alpha']])
    const since = sent('claude-app', 'claude', 'chatgpt-web')
    expect([onDeskId(since.s), since.asked('Claude'), since.doubts('Claude')]).toEqual([since.d.id('alpha'), null, ['beta']])
    // The latest was typed on a task that is gone since: the desk stays, and nothing is said of it.
    const gone = sent('claude-app', 'claude')
    gone.act({ type: 'entry/complete', id: gone.d.id('alpha') }, gone.last + 5000)
    expect([gone.asked('Claude'), gone.doubts('Claude')]).toEqual([null, []])
    // One long ago is no doubt.
    expect(two.doubts('Claude', 10 * MIN + PROMPT_BACK_MS + 5000)).toEqual([])
  })

  it('leaves the desk alone when it was asked by other means', () => {
    // Sent to another AI: this one was asked by other means.
    expect(sent('chatgpt-web').asked('Claude')).toBeNull()
    expect(['Codex', 'OpenAI', 'Google', 'Gemini CLI'].map((agent) => sent('claude-app').asked(agent))).toEqual([null, null, null, null])
    expect([sent('codex').asked('ChatGPT'), sent('gemini').asked('Google')]).toEqual(['beta', 'beta'])
    // A side panel or an agent of no known maker may be any of them.
    expect([sent('browser').asked('Claude'), sent('claude-app').asked('My own agent')]).toEqual(['beta', 'beta'])
  })

  it('tells time in one ledger from time in another', () => {
    // Nothing open in either: from the one to the other by hand, then a prompt to Claude typed on each.
    const p = sent()
    for (const [name, code] of [['Plants', 'PLT'], ['Fish', 'FSH']]) p.act({ type: 'ledger/create', name, code, criterion: name, glyph: 'plant' }, 10 * MIN)
    const [a, b] = p.s.ledgers.slice(-2).map((l) => l.id)
    p.act({ type: 'desk/select', ledgerId: a, entryId: null }, 10 * MIN)
    p.act({ type: 'desk/select', ledgerId: b, entryId: null }, 11 * MIN)
    p.act({ type: 'desk/switch', prompt: 'claude-app' }, 12 * MIN)
    expect(beforePrompt(p.s, p.at(12 * MIN + 5000), 'Claude')?.desk.block).toMatchObject({ entryId: null, ledgerId: b })
    p.act({ type: 'desk/switch', prompt: 'claude' }, 12 * MIN + 30_000)
    expect(beforePrompt(p.s, p.at(12 * MIN + 35_000), 'Claude')?.desk.block).toMatchObject({ entryId: null, ledgerId: a })
    expect(alsoPrompted(p.s, p.at(12 * MIN + 35_000), 'Claude').map((x) => x.ledgerId)).toEqual([b])
  })

  it('goes by the prompts of the last two minutes, and none from before you moved the desk yourself', () => {
    const p = sent('claude-app', 'claude')
    // Two to Claude, from different tasks; once the first is long ago, the second is the one.
    expect(p.asked('Claude', 10 * MIN + PROMPT_BACK_MS + 5000)).toBe('alpha')
    const q = sent('claude-app')
    q.act({ type: 'desk/switch' }, 11 * MIN)
    expect(onDeskId(q.s)).toBe(q.d.id('beta'))
    q.act({ type: 'desk/switch', prompt: 'claude' }, 11 * MIN + 10_000)
    expect(q.s.desk.prompted?.sent).toHaveLength(1)
    expect(q.asked('Claude', 11 * MIN + 20_000)).toBe('beta')
  })

  it('stays where the desk is when the task it was typed on is gone', () => {
    const p = sent('claude-app')
    p.act({ type: 'entry/complete', id: p.d.id('beta') }, p.last + 5000)
    expect(p.asked('Claude')).toBeNull()
    const q = sent('claude-app')
    q.act({ type: 'entry/delete', id: q.d.id('beta') }, q.last + 5000)
    expect(q.asked('Claude')).toBeNull()
  })
})

describe('a line from an AI hook', () => {
  it('is read when it is a prompt from a known app, and refused otherwise', () => {
    expect(eventOf('{"at":1,"app":"gemini","event":"prompt","session":"x","manual":true}')).toEqual({ at: 1, app: 'gemini', manual: true })
    expect(eventOf('{"at":1,"app":"codex","event":"prompt"}')?.manual).toBe(false)
    // An answer from a hook set up for 0.1.69's way back: nothing to do.
    expect(eventOf('{"at":1,"app":"claude","event":"done","manual":true}')).toBeNull()
    expect(eventOf('{"at":1,"app":"copilot","event":"prompt"}')).toBeNull()
    expect(eventOf('not json')).toBeNull()
  })
})

/** The hook as Claude Code runs it: its payload on stdin, Claude Code's environment, a home of its own. */
function hookLine(payload: Record<string, unknown>, entrypoint: string) {
  const home = mkdtempSync(join(tmpdir(), 'mayorly-hook-'))
  try {
    const script = join(home, 'ai-hook.cjs')
    writeFileSync(script, HOOK)
    spawnSync(process.execPath, [script, 'claude', 'prompt'], {
      input: JSON.stringify(payload),
      env: { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CODE_ENTRYPOINT: entrypoint },
      encoding: 'utf8',
    })
    return eventOf(readFileSync(join(home, '.mayorly', 'ai.jsonl'), 'utf8').trim())
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

// Six real node processes: slow on a busy computer or runner.
describe('the hook', { timeout: 30_000 }, () => {
  it('counts a prompt typed in the desktop app or the terminal, and not one a script, a schedule or a notice sent', () => {
    expect(hookLine({ session_id: 's', prompt: 'fix the drag' }, 'claude-desktop')?.manual).toBe(true)
    expect(hookLine({ session_id: 's', prompt: 'fix the drag' }, 'cli')?.manual).toBe(true)
    // claude -p from a scheduler: the hourly AUTHOK check and /jira-worker switched the desk on the hour.
    expect(hookLine({ session_id: 's', prompt: 'Reply with exactly: AUTHOK' }, 'sdk-cli')?.manual).toBe(false)
    expect(hookLine({ session_id: 's', prompt: '/jira-worker' }, 'sdk-ts')?.manual).toBe(false)
    expect(hookLine({ session_id: 's', prompt: 'done', origin: { kind: 'task-notification' } }, 'claude-desktop')?.manual).toBe(false)
    expect(hookLine({ session_id: 's', prompt: '<scheduled-task name="x">' }, 'claude-desktop')?.manual).toBe(false)
  })

  it('counts a typed prompt the Claude app put a note of its own ahead of, and not a note alone or another session', () => {
    const note = '<system-reminder>\nLinked sessions now: one (idle).\n</system-reminder>\n'
    const typed = (prompt: string) => hookLine({ session_id: 's', prompt }, 'claude-desktop')?.manual
    expect(typed(`${note}fix the drag`)).toBe(true)
    expect(typed(`${note}${note}\n<pasted_content id="1">fix it</pasted_content>`)).toBe(true)
    expect(typed(note)).toBe(false)
    expect(typed(`${note}<side-sessions-event>None of the sessions is working</side-sessions-event>`)).toBe(false)
    expect(typed('Another Claude session sent a message:\n<cross-session-message from="a">hi</cross-session-message>')).toBe(false)
  })
})

describe('the extension', () => {
  it('carries the stream eye beside the prompt watcher, and both scripts parse', () => {
    expect(MANIFEST.version).toBe('1.18.0')
    expect(MANIFEST.content_scripts[1]).toMatchObject({ js: ['stream-eye.js'], matches: STREAM_MATCHES, all_frames: true })
    expect(STREAM_MATCHES).toContain('https://www.twitch.tv/*')
    expect(() => new Script(BACKGROUND)).not.toThrow()
    expect(() => new Script(EYE)).not.toThrow()
  })

  it('hears only its own doors, and only with the token', () => {
    expect(agentRoute('POST', '/stream', 'tok', 'tok')).toBe(true)
    expect(agentRoute('POST', '/agent', 'tok', 'tok')).toBe(true)
    expect(agentRoute('POST', '/stream', 'tok', 'nope')).toBe(false)
    expect(agentRoute('POST', '/stream', 'tok', undefined)).toBe(false)
    expect(agentRoute('GET', '/stream', 'tok', 'tok')).toBe(false)
    expect(agentRoute('POST', '/other', 'tok', 'tok')).toBe(false)
    expect(agentRoute('POST', '/hello', 'tok', 'tok')).toBe(true)
    expect(agentRoute('POST', '/feedback', 'tok', 'tok')).toBe(true)
    expect(agentRoute('POST', '/feedback', 'tok', 'nope')).toBe(false)
    for (const door of ['/rules', '/rest', '/capture']) expect([agentRoute('POST', door, 'tok', 'tok'), agentRoute('POST', door, 'tok', 'nope'), agentRoute('GET', door, 'tok', 'tok')]).toEqual([true, false, false])
  })

  it('hands the token only to an extension that asks at /pair, with a POST', () => {
    expect(pairRoute('POST', '/pair', 'chrome-extension://abcdef')).toBe(true)
    expect(pairRoute('POST', '/pair', 'https://evil.example')).toBe(false)
    expect(pairRoute('POST', '/pair', 'null')).toBe(false)
    expect(pairRoute('POST', '/pair', undefined)).toBe(false)
    expect(pairRoute('POST', '/other', 'chrome-extension://abcdef')).toBe(false)
    // Chrome sends an extension's GET to a host it may reach with no Origin, so a GET never pairs.
    expect(pairRoute('GET', '/pair', 'chrome-extension://abcdef')).toBe(false)
  })

  it('makes a copy for anyone with no token, which pairs before it posts', () => {
    const files = extensionFiles('// eye', '')
    expect(files['config.js']).toBe('self.MAYORLY = {"port":47731,"token":""}\n')
    expect(JSON.parse(files['manifest.json']).version).toBe('1.18.0')
    expect(files['background.js']).toContain("fetch(base + '/pair', { method: 'POST' })")
    expect(extensionFiles('// eye', 'tok')['config.js']).toContain('"token":"tok"')
  })

  it('pairs once, then posts a prompt with the token it was given', async () => {
    const calls: { url: string; token?: string }[] = []
    let listener: ((m: unknown, sender: unknown, reply: (x: unknown) => void) => unknown) | null = null
    const sandbox = {
      self: {} as { MAYORLY?: unknown },
      importScripts: () => { sandbox.self.MAYORLY = { port: 47731, token: '' } },
      fetch: async (url: string, init?: { method?: string; headers?: Record<string, string> }) => {
        calls.push({ url, token: init?.headers?.['X-Mayorly-Token'] })
        expect(init?.method).toBe('POST')
        // Every post but the pairing names the version, so a missed hello costs the app nothing.
        if (!url.endsWith('/pair')) expect(init?.headers?.['X-Mayorly-Version']).toBe('1.16.0')
        if (url.endsWith('/pair')) return { ok: true, status: 200, json: async () => ({ token: 'tok' }) }
        return { ok: true, status: 204, json: async () => null }
      },
      chrome: { runtime: { getManifest: () => ({ version: '1.16.0' }), onInstalled: { addListener: () => {} }, onMessage: { addListener: (f: typeof listener) => { listener = f } } } },
    }
    new Script(BACKGROUND).runInNewContext(sandbox)
    listener!({ app: 'chatgpt-web', event: 'prompt' }, {}, () => {})
    await new Promise((r) => setTimeout(r, 10))
    expect(calls).toEqual([
      { url: 'http://127.0.0.1:47731/pair', token: undefined },
      { url: 'http://127.0.0.1:47731/hello', token: 'tok' },
      { url: 'http://127.0.0.1:47731/agent', token: 'tok' },
    ])
  })

  it("sends the popup's feedback to the app and hands back the ticket, or why not", async () => {
    const bodies: unknown[] = []
    let listener: ((m: unknown, sender: unknown, reply: (x: unknown) => void) => unknown) | null = null
    let up = true
    const sandbox = {
      self: {} as { MAYORLY?: unknown },
      importScripts: () => { sandbox.self.MAYORLY = { port: 47731, token: 'tok' } },
      fetch: async (url: string, init?: { body?: string }) => {
        if (!up) throw new Error('refused')
        if (url.endsWith('/feedback')) bodies.push(JSON.parse(init!.body!))
        return { ok: true, status: 200, json: async () => ({ key: 'MAYOR-99' }) }
      },
      chrome: { runtime: { getManifest: () => ({ version: '1.16.0' }), onInstalled: { addListener: () => {} }, onMessage: { addListener: (f: typeof listener) => { listener = f } } } },
    }
    new Script(BACKGROUND).runInNewContext(sandbox)
    const ask = (m: unknown) => new Promise((ok) => expect(listener!(m, {}, ok)).toBe(true))
    expect(await ask({ mayorly: 'feedback', text: 'the popup works', site: 'gemini.google.com' })).toEqual({ key: 'MAYOR-99' })
    expect(bodies).toEqual([{ text: 'the popup works', screenshot: null, site: 'gemini.google.com', version: '1.16.0' }])
    up = false
    expect(await ask({ mayorly: 'feedback', text: 'and now?' })).toEqual({ error: 'Mayorly is not running on this computer' })
  })

  it('tells the popup whether the app answers, so it can say so before anything is written', async () => {
    let listener: ((m: unknown, sender: unknown, reply: (x: unknown) => void) => unknown) | null = null
    let answer: 'up' | 'down' | 'refused' = 'up'
    const posted: string[] = []
    const sandbox = {
      self: {} as { MAYORLY?: unknown },
      importScripts: () => { sandbox.self.MAYORLY = { port: 47731, token: 'tok' } },
      fetch: async (url: string) => {
        if (answer === 'down') throw new Error('refused')
        posted.push(url.replace('http://127.0.0.1:47731', ''))
        if (answer === 'refused') return { ok: false, status: url.endsWith('/pair') ? 403 : 403, json: async () => null }
        return { ok: true, status: 204, json: async () => null }
      },
      chrome: { runtime: { getManifest: () => ({ version: '1.16.0' }), onInstalled: { addListener: () => {} }, onMessage: { addListener: (f: typeof listener) => { listener = f } } } },
    }
    new Script(BACKGROUND).runInNewContext(sandbox)
    const ask = (m: unknown) => new Promise((ok) => expect(listener!(m, {}, ok)).toBe(true))
    expect(await ask({ mayorly: 'ping' })).toEqual({ ok: true, status: 204 })
    // A ping is a hello, never a prompt: it must not switch the desk.
    expect(posted.filter((u) => u === '/agent')).toEqual([])
    answer = 'down'
    expect(await ask({ mayorly: 'ping' })).toEqual({ ok: false, status: 0 })
    answer = 'refused'
    expect(await ask({ mayorly: 'ping' })).toEqual({ ok: false, status: 403 })
  })

  it("carries the popup's switches and a video's question to the app, and says OFF on its button", async () => {
    let listener: ((m: unknown, sender: unknown, reply: (x: unknown) => void) => unknown) | null = null
    let turned: (() => void) | null = null
    const posted: [string, unknown][] = []
    const badges: string[] = []
    let answer: Record<string, unknown> | null = { '/hello': { off: false }, '/rules': { off: true, key: 'Option+Shift+X', triggers: [] }, '/rest': { rest: true, since: 12 } }
    const sandbox = {
      self: {} as { MAYORLY?: unknown },
      importScripts: () => { sandbox.self.MAYORLY = { port: 47731, token: 'tok' } },
      fetch: async (url: string, init?: { body?: string }) => {
        if (!answer) throw new Error('refused')
        const door = new URL(url).pathname
        posted.push([door, init?.body ? JSON.parse(init.body) : null])
        return door in answer ? { ok: true, status: 200, json: async () => answer![door] } : { ok: false, status: 403, json: async () => null }
      },
      chrome: {
        runtime: { getManifest: () => ({ version: '1.16.0' }), onInstalled: { addListener: () => {} }, onMessage: { addListener: (f: typeof listener) => { listener = f } } },
        tabs: { onActivated: { addListener: (f: typeof turned) => { turned = f } } },
        action: { setBadgeText: (b: { text: string }) => badges.push(b.text), setBadgeBackgroundColor: () => {} },
      },
    }
    new Script(BACKGROUND).runInNewContext(sandbox)
    await new Promise((r) => setTimeout(r, 5))
    expect(badges).toEqual([''])
    const ask = (m: unknown) => new Promise((ok) => expect(listener!(m, {}, ok)).toBe(true))
    expect(await ask({ mayorly: 'rules', ask: { on: false, min: 60 } })).toMatchObject({ off: true })
    expect(posted.at(-1)).toEqual(['/rules', { on: false, min: 60 }])
    expect(badges.at(-1)).toBe('OFF')
    expect(await ask({ mayorly: 'rest', rest: false })).toEqual({ rest: true, since: 12 })
    // A tab turned to a moment after the last hello asks nothing.
    const before = posted.length
    turned!()
    expect(posted).toHaveLength(before)
    // An app from before these doors, and none at all.
    answer = { '/hello': null }
    expect(await ask({ mayorly: 'rest', rest: false })).toEqual({ rest: false, none: true })
    expect(await ask({ mayorly: 'rules', ask: {} })).toBeNull()
    answer = null
    expect(await ask({ mayorly: 'rest', rest: true })).toBeNull()
  })

  it('puts its scripts into open tabs when it is installed or updated, never when Chrome updates', async () => {
    let installed: ((d?: { reason: string }) => void) | null = null
    const injected: string[] = []
    const sandbox = {
      self: {} as { MAYORLY?: unknown },
      importScripts: () => { sandbox.self.MAYORLY = { port: 47731, token: 'tok' } },
      fetch: async () => ({ ok: true, status: 204, json: async () => null }),
      chrome: {
        runtime: { getManifest: () => ({ version: '1.16.0' }), onInstalled: { addListener: (f: typeof installed) => { installed = f } }, onMessage: { addListener: () => {} } },
        tabs: { query: (_q: unknown, f: (tabs: { id: number }[]) => void) => f([{ id: 7 }]) },
        scripting: { executeScript: async (o: { files: string[] }) => { injected.push(...o.files) } },
      },
    }
    new Script(BACKGROUND).runInNewContext(sandbox)
    installed!({ reason: 'chrome_update' })
    expect(injected).toEqual([])
    installed!({ reason: 'update' })
    expect(injected.sort()).toEqual(['content.js', 'stream-eye.js'])
  })

  it('answers the stream eye with what the rule says, and a prompt as before', () => {
    const prompts: string[] = []
    const h = { onPrompt: (e: AgentPrompt) => prompts.push(e.app), onStream: (p: unknown) => ({ armed: (p as { site?: string }).site === 'twitch', every: 500 }) }
    expect(routeAgentRequest('/stream', '{"site":"twitch"}', h)).toEqual({ status: 200, json: { armed: true, every: 500 } })
    expect(routeAgentRequest('/stream', 'not json', h)).toEqual({ status: 200, json: { armed: false, every: 500 } })
    expect(routeAgentRequest('/stream', '{}', { onPrompt: h.onPrompt })).toEqual({ status: 200, json: { armed: false, every: 5000 } })
    expect(routeAgentRequest('/agent', '{"app":"chatgpt-web","event":"prompt"}', h)).toEqual({ status: 204 })
    expect(routeAgentRequest('/agent', '{"app":"claude","event":"prompt"}', h)).toEqual({ status: 204 })
    expect(routeAgentRequest('/agent', '{"app":"claude-web","event":"prompt"}', h)).toEqual({ status: 204 })
    expect(prompts).toEqual(['chatgpt-web', 'claude-web'])
  })
})

describe('ChatGPT, Claude or Gemini in Chrome', () => {
  it('names each site, claude.ai included, and the extension watches all three', () => {
    expect(AI_MATCHES).toContain('https://claude.ai/*')
    expect(MANIFEST.host_permissions).toContain('https://claude.ai/*')
    for (const [host, app] of [['chatgpt.com', 'chatgpt-web'], ['gemini.google.com', 'gemini-web'], ['claude.ai', 'claude-web']]) {
      vi.useFakeTimers()
      try {
        let busy = false
        const sent: unknown[] = []
        new Function('document', 'location', 'chrome', 'setInterval', CONTENT)({ querySelector: () => (busy ? {} : null) }, { host }, { runtime: { sendMessage: (m: unknown) => sent.push(m) } }, setInterval)
        vi.advanceTimersByTime(3000)
        busy = true
        vi.advanceTimersByTime(1000)
        expect(sent).toEqual([{ app, event: 'prompt' }])
      } finally {
        vi.useRealTimers()
      }
    }
  })

  it('keeps the manifest within the store: a description of 132 characters at most, and icons in the zip only', () => {
    expect(MANIFEST.description.length).toBeLessThanOrEqual(132)
    expect(JSON.parse(extensionFiles('', 't')['manifest.json']).icons).toBeUndefined()
    const popup = extensionFiles('', '')
    expect(JSON.parse(popup['manifest.json']).action.default_popup).toBe('popup.html')
    expect(popup['popup.html']).toContain('<script src="popup.js">')
    expect(popup['popup.html'] + popup['popup.js']).not.toMatch(/\u2014/)
    expect(() => new Script(popup['popup.js'])).not.toThrow()
    // The popup says at once when the app does not answer, with where to get it.
    expect(popup['popup.html']).toContain('<p id="app" class="note" role="status" hidden></p>')
    expect(popup['popup.js']).toContain("chrome.runtime.sendMessage({ mayorly: 'ping' }")
    expect(JSON.parse(extensionFiles('', '', true)['manifest.json']).action.default_icon).toEqual(JSON.parse(extensionFiles('', '', true)['manifest.json']).icons)
    expect(JSON.parse(extensionFiles('', '', true)['manifest.json']).icons).toEqual({ 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' })
  })

  it('takes a Stop button as a prompt only after the page sat idle a moment, not between steps of one answer', () => {
    vi.useFakeTimers()
    try {
      let busy = false
      const sent: unknown[] = []
      const run = new Function('document', 'location', 'chrome', 'setInterval', CONTENT)
      run({ querySelector: () => (busy ? {} : null) }, { host: 'chatgpt.com' }, { runtime: { sendMessage: (m: unknown) => sent.push(m) } }, setInterval)
      const hold = (on: boolean, ms: number) => {
        busy = on
        vi.advanceTimersByTime(ms)
      }
      hold(false, 5000)
      hold(true, 3000)
      expect(sent).toHaveLength(1)
      // Thinking in steps: the Stop button gone for a second, then back.
      hold(false, 1000)
      hold(true, 3000)
      expect(sent).toHaveLength(1)
      // Read, then typed the next prompt.
      hold(false, 6000)
      hold(true, 2000)
      expect(sent).toEqual([{ app: 'chatgpt-web', event: 'prompt' }, { app: 'chatgpt-web', event: 'prompt' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes a page opened while it is still answering as no prompt', () => {
    vi.useFakeTimers()
    try {
      let busy = true
      const sent: unknown[] = []
      const run = new Function('document', 'location', 'chrome', 'setInterval', CONTENT)
      run({ querySelector: () => (busy ? {} : null) }, { host: 'gemini.google.com' }, { runtime: { sendMessage: (m: unknown) => sent.push(m) } }, setInterval)
      vi.advanceTimersByTime(4000)
      busy = false
      vi.advanceTimersByTime(800)
      busy = true
      vi.advanceTimersByTime(2000)
      expect(sent).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the Claude app\'s Stop button and Claude Code\'s hook', () => {
  it('leaves a prompt to the hook when it spoke about the same moment, whatever it said', () => {
    const stop: AgentPrompt = { at: now, app: 'claude-app', manual: true }
    expect(pairedHook(stop, [{ at: now + 800, app: 'claude', manual: false }])).toMatchObject({ manual: false })
    expect(pairedHook(stop, [{ at: now - 1200, app: 'claude', manual: true }])).toMatchObject({ manual: true })
    // Plain Claude chat: no hook spoke, the Stop button decides.
    expect(pairedHook(stop, [{ at: now - 9000, app: 'claude', manual: true }])).toBeNull()
    expect(pairedHook(stop, [{ at: now, app: 'codex', manual: true }])).toBeNull()
    // Apps with no hook are not paired at all.
    expect(pairedHook({ at: now, app: 'chatgpt-app', manual: true }, [{ at: now, app: 'claude', manual: false }])).toBeNull()
  })
  it('lets a session in Claude Duet go when Claude Code\'s hook just said nobody typed it', () => {
    const session: AgentPrompt = { at: now, app: 'claude-duet', manual: true, session: true }
    expect(hookSaidUntyped(session, [{ at: now - 900, app: 'claude', manual: false }])).toBe(true)
    // One you typed, or one long ago, is not that.
    expect(hookSaidUntyped(session, [{ at: now - 900, app: 'claude', manual: true }])).toBe(false)
    expect(hookSaidUntyped(session, [{ at: now - 9000, app: 'claude', manual: false }])).toBe(false)
    // The chat has nothing to do with the sessions running beside it.
    expect(hookSaidUntyped({ at: now, app: 'claude-duet', manual: true, session: false }, [{ at: now - 900, app: 'claude', manual: false }])).toBe(false)
  })
})

describe("a question Mayorly types into an AI's box for you", () => {
  it('is a prompt to that AI, by the app it was typed into on either system', () => {
    expect(['at.studio.AsideBrowser', 'com.anthropic.claudefordesktop', 'com.openai.chat', 'com.google.GeminiMacOS', 'Claude', 'aside'].map(aiOf)).toEqual(['aside', 'claude-app', 'chatgpt-app', 'gemini-app', 'claude-app', 'aside'])
    expect(['com.openai.codex', 'com.apple.Notes', ''].map(aiOf)).toEqual(['chatgpt-app', null, null])
    expect(promptStep(desk().s, { at: now, app: 'aside', manual: true, forYou: true }).act).toEqual({ type: 'desk/switch', prompt: 'aside' })
  })
  it('counts once, however late its Stop button shows, and the next one you type counts again', () => {
    const asked: AgentPrompt = { at: now, app: 'aside', manual: true, forYou: true }
    const seen = (ms: number, app: AgentPrompt['app'] = 'aside'): AgentPrompt => ({ at: now + ms, app, manual: true })
    expect([seen(900), seen(9_000), seen(ASKED_FOR_YOU_MS), seen(900, 'claude-app')].map((e) => askedForYou(asked, e))).toEqual([true, true, false, false])
    expect([askedForYou(null, seen(900)), askedForYou(asked, { ...asked, at: now + 900 })]).toEqual([false, false])
    // ChatGPT's app may tell of it twice: by its Stop button, and in a Codex chat by Codex's hook.
    expect((['chatgpt-app', 'codex', 'chatgpt-web', 'aside'] as const).map((app) => askedForYou({ ...asked, app: 'chatgpt-app' }, seen(9_000, app)))).toEqual([true, true, false, false])
  })
})
