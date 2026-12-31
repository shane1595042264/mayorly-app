import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AGENT_PORT, HOOK } from './agents'
import { codexCommand, codexHash, codexHookAt, codexHookKey, codexHookStatus, codexTrust, connectCodexHook, lastHeard, withCodexHook } from './codexhook'

const SCRIPT = '/Users/me/.mayorly/ai-hook.cjs'
const NODE = async () => '/usr/local/bin/node'

// What Codex 0.179 (ChatGPT 26.1215) reported as each hook's currentHash in hooks/list, for hooks
// written as Connect writes them (timeout 10, async), and for two written otherwise.
const CODEX_HASHES: [string, unknown][] = [
  ['sha256:671e5ed707a2810eff527f63bd518015ee1ea7c2a18f93db91279a4b4240c615', { type: 'command', command: `'/usr/local/bin/node' '${SCRIPT}' codex prompt`, timeout: 10, async: true }],
  ['sha256:02336d7f076c5973df3e4b77e92690ab94d0bbfb9c247b3fdf1e999f5ccc26d4', { type: 'command', command: codexCommand('/opt/homebrew/bin/node', "/Users/Ann O'Neil/.mayorly/ai-hook.cjs", false), timeout: 10, async: true }],
  ['sha256:278ad25b7d726f00956ef1dd8a4806588291ec9c26d5a8d13ba6a16d909ad082', { type: 'command', command: "'/usr/local/bin/node' '/Users/李明/.mayorly/ai-hook.cjs' codex prompt", timeout: 10, async: true }],
  ['sha256:f4c43f7a851f8079afd34c4a77d0cbeaa05061cbf9f5d24289ae211361177ca5', { type: 'command', command: codexCommand('node', 'C:\\Users\\me\\.mayorly\\ai-hook.cjs', true), timeout: 10, async: true }],
  ['sha256:96de69d7d560bf7c99962d7c915c3442efe377e059d5ea9efb98c554cc7eaadf', { type: 'command', command: 'echo other' }],
  ['sha256:65644dcf351084274f79d4bb5df3fa1eeb819dffd5e817991c04a37e331a1424', { type: 'command', command: 'echo a', timeout: 10, async: true, statusMessage: 'Telling Mayorly' }],
]

describe("Codex's hook, which is how ChatGPT's desktop app tells Mayorly of a prompt", () => {
  let dir = ''
  let home = ''
  let file = ''
  let inbox = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mayorly-codex-'))
    home = join(dir, '.codex')
    file = join(home, 'hooks.json')
    inbox = join(dir, 'ai.jsonl')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** Codex's config.toml with Mayorly's hook at [0, 0] trusted as `hash`, plus `more` lines in its table. */
  const trustAs = (hash: string, more = '') => writeFileSync(join(home, 'config.toml'), `model = "x"\n\n[hooks.state.${JSON.stringify(codexHookKey(file, [0, 0]))}]\ntrusted_hash = "${hash}"\n${more}`)
  const connectedHook = () => {
    mkdirSync(home, { recursive: true })
    const handler = { type: 'command', command: `'/usr/local/bin/node' '${SCRIPT}' codex prompt`, timeout: 10, async: true }
    writeFileSync(file, JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [handler] }] } }))
    return codexHash(handler)!
  }
  /** Both files last changed at `at` (ms), a time the inbox can be before or after. */
  const changedAt = (at: number) => {
    for (const f of [file, join(home, 'config.toml')]) if (existsSync(f)) utimesSync(f, at / 1000, at / 1000)
  }

  it('is added after whatever is there, once, async and short', () => {
    const other = { hooks: [{ type: 'command', command: 'say hi' }] }
    const before = { description: 'mine', hooks: { Stop: [other], UserPromptSubmit: [other] } }
    const command = codexCommand('/opt/homebrew/bin/node', SCRIPT, false)
    const after = withCodexHook(before, command)!
    expect(after).toMatchObject({ description: 'mine', hooks: { Stop: [other] } })
    expect((after.hooks as { UserPromptSubmit: unknown[] }).UserPromptSubmit).toEqual([other, { hooks: [{ type: 'command', command, timeout: 10, async: true }] }])
    expect(codexHookAt(before)).toBeNull()
    // After the hooks already there, so the trust Codex keeps by their place stays theirs.
    expect(codexHookAt(after)).toEqual([1, 0])
    expect(withCodexHook(after, command)).toBe(after)
    expect(withCodexHook({}, command)).toEqual({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 10, async: true }] }] } })
  })

  it('is seen however it was written by hand, and never added to hooks of another shape', () => {
    expect(codexHookAt({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo' }] }, { hooks: [{ type: 'command', command: 'x', commandWindows: `node "${SCRIPT}" codex prompt` }] }] } })).toEqual([1, 0])
    expect(withCodexHook({ hooks: [] }, 'x')).toBeNull()
    expect(withCodexHook({ hooks: { UserPromptSubmit: {} } }, 'x')).toBeNull()
  })

  it('names node and the script so any shell reads them as two words, spaces and quotes included', () => {
    expect(codexCommand('/opt/homebrew/bin/node', SCRIPT, false)).toBe(`'/opt/homebrew/bin/node' '${SCRIPT}' codex prompt`)
    const odd = "/Users/Ann O'Neil/.mayorly/ai-hook.cjs"
    const line = codexCommand('/usr/local/bin/node', odd, false)
    if (process.platform !== 'win32') {
      const words = spawnSync('/bin/sh', ['-c', `for w in ${line}; do echo "[$w]"; done`], { encoding: 'utf8' })
      expect(words.stdout).toBe(`[/usr/local/bin/node]\n[${odd}]\n[codex]\n[prompt]\n`)
    }
    expect(codexCommand('node', 'C:\\Users\\Ann\\.mayorly\\ai-hook.cjs', true)).toBe('node "C:\\Users\\Ann\\.mayorly\\ai-hook.cjs" codex prompt')
  })

  it('hashes a hook exactly as Codex does, and owns up to shapes it cannot be sure of', () => {
    for (const [hash, handler] of CODEX_HASHES) expect(codexHash(handler)).toBe(hash)
    expect(codexHash({ type: 'command', command: 'x', commandWindows: 'y' })).toBeNull()
    expect(codexHash({ type: 'command', command: 'x', timeout: '10' })).toBeNull()
    expect(codexHash({ type: 'prompt', command: 'x' })).toBeNull()
  })

  it("reads Codex's trust as ChatGPT writes it, and only for the hook as it is now", () => {
    const key = codexHookKey('/Users/me/.codex/hooks.json', [0, 0])
    expect(key).toBe('/Users/me/.codex/hooks.json:user_prompt_submit:0:0')
    const [mine] = CODEX_HASHES[0]
    const toml = (lines: string) => `model = "x"\n\n[hooks.state."${key}"]\n${lines}\n\n[notice]\nhide = true\n`
    expect(codexTrust(toml(`trusted_hash = "${mine}"`), [key], mine)).toBe('trusted')
    // Trust left at this place by another hook: Codex calls Mayorly's changed and skips it.
    expect(codexTrust(toml(`trusted_hash = "${CODEX_HASHES[4][0]}"`), [key], mine)).toBe('changed')
    expect(codexTrust(toml(`trusted_hash = "${mine}"`), [codexHookKey('/Users/me/.codex/hooks.json', [1, 0])], mine)).toBe('untrusted')
    expect(codexTrust(toml(`enabled = false\ntrusted_hash = "${mine}"`), [key], mine)).toBe('off')
    expect(codexTrust(toml(`trusted_hash = "${mine}"\nenabled = false`), [key], mine)).toBe('off')
    expect(codexTrust(toml('enabled = true'), [key], mine)).toBe('untrusted')
    expect(codexTrust(`[features]\nhooks = false\n\n[hooks.state."${key}"]\ntrusted_hash = "${mine}"\n`, [key], mine)).toBe('off')
    expect(codexTrust(`features.hooks = false\n[hooks.state."${key}"]\ntrusted_hash = "${mine}"\n`, [key], mine)).toBe('off')
    expect(codexTrust(`# [hooks.state."${key}"]\n# trusted_hash = "${mine}"\n`, [key], mine)).toBe('untrusted')
    // A hook whose hash is not known here: any trust stored for it counts.
    expect(codexTrust(toml('trusted_hash = "sha256:00ff"'), [key], null)).toBe('trusted')
    // A Windows path, as a literal string and as a basic one, at the end of the file, CRLF.
    const win = 'C:\\Users\\me\\.codex\\hooks.json:user_prompt_submit:0:0'
    expect(codexTrust(`[hooks.state.'${win}']\r\ntrusted_hash = "${mine}"`, [win], mine)).toBe('trusted')
    expect(codexTrust(`[hooks.state.${JSON.stringify(win)}]\r\ntrusted_hash = "${mine}"`, [win], mine)).toBe('trusted')
  })

  it('says nothing where Codex never ran, and reads the files where it did', () => {
    expect(codexHookStatus(file, inbox)).toBeNull()
    mkdirSync(home)
    expect(codexHookStatus(file, inbox)).toEqual({ connected: false, trusted: false, off: false, heardAt: null, error: null })
    writeFileSync(file, '{ "hooks": ')
    expect(codexHookStatus(file, inbox)?.error).toContain('not valid JSON')
    const hash = connectedHook()
    expect(codexHookStatus(file, inbox)).toEqual({ connected: true, trusted: false, off: false, heardAt: null, error: null })
    trustAs(hash)
    expect(codexHookStatus(file, inbox)).toEqual({ connected: true, trusted: true, off: false, heardAt: null, error: null })
    appendFileSync(inbox, '{"at":5,"app":"claude","event":"prompt","manual":true}\n{"at":7,"app":"codex","event":"prompt","manual":true}\n{"at":9,"app":"claude","event":"prompt","manual":true}\n')
    expect(codexHookStatus(file, inbox)?.heardAt).toBe(7)
    expect(lastHeard(join(dir, 'none.jsonl'))).toBeNull()
  })

  it('says a hook trusted as another one, or turned off, waits, however long ago it was heard', () => {
    connectedHook()
    const T = 1_790_000_000_000
    appendFileSync(inbox, `{"at":${T - 60_000},"app":"codex","event":"prompt","manual":true}\n`)
    trustAs(CODEX_HASHES[4][0])
    changedAt(T)
    expect(codexHookStatus(file, inbox)).toEqual({ connected: true, trusted: false, off: false, heardAt: T - 60_000, error: null })
    trustAs(connectedHook(), 'enabled = false\n')
    changedAt(T)
    expect(codexHookStatus(file, inbox)).toMatchObject({ connected: true, trusted: false, off: true })
  })

  it('believes a prompt heard since both files last changed over what they seem to say', () => {
    connectedHook()
    const T = 1_790_000_000_000
    trustAs('sha256:00ff')
    changedAt(T)
    appendFileSync(inbox, `{"at":${T + 5000},"app":"codex","event":"prompt","manual":true}\n`)
    expect(codexHookStatus(file, inbox)).toMatchObject({ connected: true, trusted: true, off: false })
  })

  it('counts a hook added by hand to config.toml as connected, so Connect never adds a second, but not one commented out', () => {
    mkdirSync(home)
    const hand = `[[hooks.UserPromptSubmit]]\n[[hooks.UserPromptSubmit.hooks]]\ntype = "command"\ncommand = "node ${SCRIPT} codex prompt"\n`
    writeFileSync(join(home, 'config.toml'), hand)
    expect(codexHookStatus(file, inbox)).toMatchObject({ connected: true, trusted: false })
    writeFileSync(join(home, 'config.toml'), hand.replace(/^/gm, '# '))
    expect(codexHookStatus(file, inbox)?.connected).toBe(false)
  })

  it('connects by writing the hook beside the others, keeping a copy of the file as it was', async () => {
    mkdirSync(home)
    const backup = join(dir, 'kept', 'codex-hooks.before.json')
    const mine = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } })
    writeFileSync(file, mine)
    const st = await connectCodexHook(file, backup, inbox, NODE)
    expect(st).toEqual({ connected: true, trusted: false, off: false, heardAt: null, error: null })
    const after = JSON.parse(readFileSync(file, 'utf8')) as { hooks: Record<string, { hooks: { command: string }[] }[]> }
    expect(after.hooks.Stop).toEqual(JSON.parse(mine).hooks.Stop)
    // Each platform's own form: single quotes for a Mac's shell, double quotes on Windows.
    const form = process.platform === 'win32' ? /^\/usr\/local\/bin\/node ".+ai-hook\.cjs" codex prompt$/ : /^'\/usr\/local\/bin\/node' '.+ai-hook\.cjs' codex prompt$/
    expect(after.hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: 'command', command: expect.stringMatching(form), timeout: 10, async: true }] }])
    expect(readFileSync(backup, 'utf8')).toBe(mine)
    // Connected already: left alone.
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n`)
    const again = readFileSync(file, 'utf8')
    await connectCodexHook(file, backup, inbox, NODE)
    expect(readFileSync(file, 'utf8')).toBe(again)
  })

  it('writes nothing without Node.js', async () => {
    mkdirSync(home)
    writeFileSync(file, '{}')
    expect((await connectCodexHook(file, join(dir, 'kept.json'), inbox, async () => null))?.error).toContain('Node.js')
    expect(readFileSync(file, 'utf8')).toBe('{}')
  })

  it('never writes a hooks file it cannot read or parse', async () => {
    mkdirSync(home)
    writeFileSync(file, '{ broken')
    const st = await connectCodexHook(file, join(dir, 'kept.json'), inbox, NODE)
    expect(st?.error).toContain('not valid JSON')
    expect(readFileSync(file, 'utf8')).toBe('{ broken')
    expect(existsSync(join(dir, 'kept.json'))).toBe(false)
    // There, but no file to read (a folder in its place).
    rmSync(file)
    mkdirSync(file)
    expect((await connectCodexHook(file, join(dir, 'kept.json'), inbox, NODE))?.error).toContain('cannot be read')
    expect(existsSync(join(dir, 'kept.json'))).toBe(false)
  })
})

describe('the hook script', () => {
  let home = ''
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'mayorly-hook-'))
    writeFileSync(join(home, 'ai-hook.cjs'), HOOK)
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))

  const run = (app: string, payload: object, env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [join(home, 'ai-hook.cjs'), app, 'prompt'], {
      input: JSON.stringify(payload),
      env: { PATH: process.env.PATH ?? '', HOME: home, USERPROFILE: home, ...env },
      encoding: 'utf8',
    })
    expect(r.status).toBe(0)
    const lines = readFileSync(join(home, '.mayorly', 'ai.jsonl'), 'utf8').trim().split('\n')
    return JSON.parse(lines[lines.length - 1]) as { app: string; manual: boolean }
  }
  /** A Codex session's transcript, its first line the session record as Codex writes it (long instructions after the source). */
  const transcript = (meta: string) => {
    const f = join(home, `rollout-${Math.random().toString(36).slice(2)}.jsonl`)
    writeFileSync(f, `{"timestamp":"2026-12-19T19:07:39.248Z","ordinal":0,"type":"session_meta","payload":{"session_id":"s","cwd":"/x",${meta},"base_instructions":${JSON.stringify('You are Codex. '.repeat(1500))}}}\n{"type":"turn_context"}\n`)
    return f
  }
  const codex = (transcript_path: string | null) => ({ session_id: 's', turn_id: 't', transcript_path, cwd: '/x', hook_event_name: 'UserPromptSubmit', model: 'm', permission_mode: 'default' })

  it('tells a conversation of Claude what is new of the team it leads, and nobody else anything', async () => {
    const asked: { key: unknown; body: { name: string; who: string } }[] = []
    let text = 'Orchestrator mode in Mayorly: ChatGPT is on vacation until tomorrow 10:20 AM.'
    const door = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c)).on('end', () => (asked.push({ key: req.headers['x-mayorly-team'], body: JSON.parse(body) }), res.end(JSON.stringify({ text }))))
    })
    await new Promise<void>((done) => door.listen(0, '127.0.0.1', done))
    const script = HOOK.replace(`port: ${AGENT_PORT}`, `port: ${(door.address() as AddressInfo).port}`)
    writeFileSync(join(home, 'ai-hook.cjs'), script)
    // The door is in this very process, so it may not wait for the hook as the others do.
    const says = (app: string, payload: object, env: Record<string, string> = {}) => new Promise<string>((done) => {
      const p = spawn(process.execPath, [join(home, 'ai-hook.cjs'), app, 'prompt'], { env: { PATH: process.env.PATH ?? '', HOME: home, USERPROFILE: home, ...env } })
      let out = ''
      p.stdout.on('data', (c) => (out += c))
      p.on('close', () => done(out))
      p.stdin.end(JSON.stringify(payload))
    })
    const typed = { session_id: 'S1', prompt: 'and now the footer' }
    try {
      // Orchestrator mode was never on here: there is no key, and nobody is asked.
      expect(await says('claude', typed)).toBe('')
      mkdirSync(join(home, '.mayorly'), { recursive: true })
      writeFileSync(join(home, '.mayorly', 'team.key'), 'KEY\n')
      expect(JSON.parse(await says('claude', typed))).toEqual({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } })
      expect(asked).toEqual([{ key: 'KEY', body: { name: 'news', args: {}, who: 'S1' } }])
      // Nothing is new; nobody typed it; one that Mayorly itself has work.
      text = ''
      expect(await says('claude', typed)).toBe('')
      text = 'x'
      expect(await says('claude', typed, { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' })).toBe('')
      expect(await says('claude', typed, { MAYORLY_ASKS: '1' })).toBe('')
      expect(await says('codex', { ...codex(null), prompt: 'hi' })).toBe('')
      expect(await says('gemini', { prompt: 'hi' })).toBe('{}')
      expect(asked).toHaveLength(2)
    } finally {
      door.close()
    }
    // Mayorly is closed: the prompt goes on as ever.
    expect(await says('claude', typed)).toBe('')
  })

  it("takes a prompt typed into ChatGPT's app or Codex's terminal as typed", () => {
    expect(run('codex', { ...codex(transcript('"originator":"codex_work_desktop","source":"vscode","thread_source":"avatar_quick_chat"')), prompt: 'what does spleenish mean' })).toMatchObject({ app: 'codex', manual: true })
    expect(run('codex', { ...codex(transcript('"originator":"codex_cli_rs","source":"cli"')), prompt: 'fix the build' })).toMatchObject({ manual: true })
    // An older Codex that names no transcript, and a transcript that is not there to read.
    const { transcript_path: _, ...older } = codex(null)
    expect(run('codex', { ...older, prompt: 'hi' })).toMatchObject({ manual: true })
    expect(run('codex', { ...codex(join(home, 'gone.jsonl')), prompt: 'hi' })).toMatchObject({ manual: true })
    expect(run('codex', { ...codex(home), prompt: 'a folder, not a transcript' })).toMatchObject({ manual: true })
    // A client of Codex's that names itself ({"custom":...}) is a person's, as ChatGPT's own chats are.
    expect(run('codex', { ...codex(transcript('"source":{"custom":"chatgpt"}')), prompt: 'what does this error mean' })).toMatchObject({ manual: true })
    // A payload that is not an object still counts, as before.
    expect(run('codex', 'hello' as unknown as object)).toMatchObject({ app: 'codex', manual: true })
  })

  it('takes the prompts nobody typed as not typed', () => {
    const typed = transcript('"originator":"codex_work_desktop","source":"vscode"')
    // A subagent of Codex's own.
    expect(run('codex', { ...codex(typed), prompt: 'Review the mobile runtime', agent_id: 'a1', agent_type: 'worker' })).toMatchObject({ manual: false })
    // ChatGPT's helpers that keep no chat: its suggestions, their safety check, the message box's predictions.
    expect(run('codex', { ...codex(null), prompt: 'Predict the next message the user will send' })).toMatchObject({ manual: false })
    // codex exec, Codex run by another program, a subagent's session; the thread's own source before it does not fool it.
    expect(run('codex', { ...codex(transcript('"originator":"codex_exec","source":"exec","thread_source":"user"')), prompt: 'summarize the readme' })).toMatchObject({ manual: false })
    expect(run('codex', { ...codex(transcript('"thread_source":"user","source":"mcp"')), prompt: 'review this' })).toMatchObject({ manual: false })
    expect(run('codex', { ...codex(transcript('"source":{"subagent":{"thread_spawn":{"depth":1}}}')), prompt: 'look' })).toMatchObject({ manual: false })
    expect(run('codex', { ...codex(transcript('"source":{"internal":"guardian"}')), prompt: 'check this' })).toMatchObject({ manual: false })
    expect(run('codex', { ...codex(transcript('"thread_source":"exec","source":"vscode"')), prompt: 'mine' })).toMatchObject({ manual: true })
    // A scheduled task's text, should an app ever send one as a prompt.
    expect(run('codex', { ...codex(typed), prompt: '<heartbeat>\n  <automation_id>a</automation_id>\n</heartbeat>' })).toMatchObject({ manual: false })
    expect(run('codex', { ...codex(typed), prompt: '<codex_automation_message>\nAutomation: Watch CI' })).toMatchObject({ manual: false })
  })

  it("leaves Claude Code's prompts as they were", () => {
    expect(run('claude', { prompt: 'fix it', agent_type: 'general-purpose' })).toMatchObject({ app: 'claude', manual: true })
    expect(run('claude', { prompt: 'fix it', transcript_path: null })).toMatchObject({ app: 'claude', manual: true })
    expect(run('claude', { prompt: 'fix it' }, { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' })).toMatchObject({ app: 'claude', manual: false })
  })
})
