import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, truncateSync, utimesSync, watch, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { AGENT_APPS, type AgentApp, type AgentPrompt } from '../shared/aiswitch'
import { extensionIdOf } from '../shared/chromecopy'
import { handedOver, type Handed } from '../shared/source'
import type { StreamReply } from '../shared/streamdeath'
import type { WebView } from '../shared/weboff'
import type { BellLine } from './bellline'
import type { RestLine } from './restline'
import WATCH from './ai-watch.ps1?raw'
import EYE from './stream-eye.js?raw'
import ICON16 from '../../build/extension/icon16.png?asset'
import ICON32 from '../../build/extension/icon32.png?asset'
import ICON48 from '../../build/extension/icon48.png?asset'
import ICON128 from '../../build/extension/icon128.png?asset'
import { AGENT_PORT, ICONS, extensionFiles, pairRoute } from './extension'
import { helpers } from './helpers'
import { pace as here, type Pace } from './pace'

export { AGENT_PORT, AI_MATCHES, BACKGROUND, CONTENT, MANIFEST, STREAM_MATCHES, pairRoute } from './extension'

// When you send an AI a prompt. Claude Code, Gemini CLI and Codex (ChatGPT's desktop app included,
// which runs on Codex) run AGENT_HOOK from their own prompt hooks (UserPromptSubmit, BeforeAgent;
// claudehook.ts and codexhook.ts add them while the rule is on), which appends one line to AGENT_INBOX: the app,
// the time, and whether a person typed it; never the prompt. The desktop apps without a hook are
// seen on the screen: on Windows by ai-watch.ps1 (startWatcher, below), on a Mac by ai-watch.swift
// (macwatch.ts). ChatGPT, Claude and Gemini in Chrome come through the Mayorly extension in
// EXTENSION_DIR, which posts the same to a listener on 127.0.0.1 with the token in TOKEN_FILE.
// The same extension carries the stream eye (stream-eye.js): on stream sites it says hello, and
// while a stream rule runs it posts a grid of the video's colour to /stream (shared/streamdeath.ts).
// Everything lives in the home folder, not AppData: the Claude desktop app is a packaged Windows
// app, and the AppData its hooks see is a private copy of their own.

export const AGENT_DIR = join(homedir(), '.mayorly')
export const AGENT_INBOX = join(AGENT_DIR, 'ai.jsonl')
export const AGENT_HOOK = join(AGENT_DIR, 'ai-hook.cjs')
export const EXTENSION_DIR = join(AGENT_DIR, 'chrome-extension')
/** Windows: the watcher for the desktop apps and browsers without hooks of their own (ai-watch.ps1). */
export const AGENT_WATCH = join(AGENT_DIR, 'ai-watch.ps1')
const TOKEN_FILE = join(AGENT_DIR, 'token')

/**
 * The hook script: `node ai-hook.cjs <app> prompt`, the hook's JSON on stdin. Prints nothing,
 * except `{}` for Gemini, which reads a hook's stdout as JSON, and for Claude what is new of the team it
 * leads (team.ts). A `done` from a hook 0.1.69 set up on an answer is written too, and ignored.
 */
export const HOOK = `// Mayorly: one line when you send an AI a prompt, so the desk can switch to your recent task
// meanwhile. Keeps the app and whether you typed it; never the prompt. In Orchestrator mode it also
// tells Claude which of the other AIs went on vacation or came back since this conversation heard.
const fs = require('fs')
const os = require('os')
const path = require('path')
const [app = 'claude', event = 'prompt'] = process.argv.slice(2)
// A question Mayorly itself put to one of them (main/plans.ts) is no prompt of yours.
if (process.env.MAYORLY_ASKS) {
  if (app === 'gemini') process.stdout.write('{}')
  process.exit(0)
}
// Where a Codex session came from, by the first line of its transcript (its session record, which
// Codex writes before the prompt reaches a hook): exec is codex exec, a script's; mcp is Codex run by
// another program; {"subagent":...} and {"internal":...} are Codex's own agents and jobs. Anything
// else (cli, its terminal; vscode, ChatGPT's desktop app; a {"custom":...} client) is a person's.
const scripted = (file) => {
  if (typeof file !== 'string' || !file) return false
  let fd = -1
  try {
    if (!fs.statSync(file).isFile()) return false
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(65536)
    const head = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0)).split('\\n')[0]
    const m = /"source":("[^"]*"|\\{\\s*"(\\w+)")/.exec(head)
    return !!m && (m[1] === '"exec"' || m[1] === '"mcp"' || m[2] === 'subagent' || m[2] === 'internal')
  } catch {
    return false
  } finally {
    if (fd >= 0) try { fs.closeSync(fd) } catch {}
  }
}
// Asked of Mayorly itself, by the conversation's id alone; with the mode off, or Mayorly closed, nothing is said.
const news = (who) => {
  let key = ''
  try { key = fs.readFileSync(path.join(os.homedir(), '.mayorly', 'team.key'), 'utf8').trim() } catch {}
  if (!key || typeof who !== 'string' || !who) return
  const body = JSON.stringify({ name: 'news', args: {}, who })
  const req = require('http').request({ host: '127.0.0.1', port: ${AGENT_PORT}, path: '/team', method: 'POST', timeout: 1500, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Mayorly-Team': key } }, (res) => {
    let out = ''
    res.setEncoding('utf8')
    res.on('data', (c) => { out += c })
    res.on('end', () => {
      try {
        const text = JSON.parse(out).text
        if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } }))
      } catch {}
    })
  })
  req.on('error', () => {})
  req.on('timeout', () => req.destroy())
  req.end(body)
}
let data = ''
let done = false
const finish = () => {
  if (done) return
  done = true
  try {
    const j = JSON.parse(data || '{}')
    // Typed by you, or sent by the tool itself (a scheduled task, a background notice): where the
    // payload says where the prompt came from, that decides; else the way such prompts begin.
    const kind = (j.origin && j.origin.kind) || j.turnOrigin || j.turn_origin || ''
    // Claude Code run headless by a script or a scheduler (claude -p, the Agent SDK) says so in
    // CLAUDE_CODE_ENTRYPOINT (sdk-cli, sdk-ts, sdk-py): nobody typed that prompt. The desktop app
    // is claude-desktop, the terminal cli.
    const headless = /^sdk/i.test(process.env.CLAUDE_CODE_ENTRYPOINT || '')
    // Codex (ChatGPT's desktop app runs on it) runs this hook for prompts nobody typed too: one it
    // gives a subagent of its own names the agent; ChatGPT's helpers that keep no chat (its
    // suggestions and their safety check, the predictions in its message box) have no transcript;
    // codex exec and Codex run by another program say so in their session (scripted). ChatGPT's
    // scheduled tasks start their turns with no text, which reaches no hook at all. A side chat
    // ChatGPT keeps no record of (environment setup) has no transcript either, so a prompt typed
    // there is taken as a helper's: the predictions fire as you type, and must never switch.
    const untyped = app === 'codex' && !!j && typeof j === 'object' && (!!j.agent_id || ('transcript_path' in j && j.transcript_path === null) || scripted(j.transcript_path))
    // The Claude app puts a note of its own (<system-reminder>) ahead of some prompts you type, so
    // that is taken off first: what is left is yours, unless nothing is or it begins like a machine's.
    const text = String(j.prompt || '').replace(/^(\\s*<system-reminder>[\\s\\S]*?<\\/system-reminder>)+/, '').trim()
    const machine = /^(<(scheduled-task|task-notification|system-reminder|side-sessions-event|ci-monitor-event|cross-session-message|heartbeat|codex_automation_message)|Another Claude session sent a message|Task \\(from the session that)/.test(text)
    const manual = event !== 'prompt' ? true : headless || untyped ? false : kind ? kind === 'human' : !machine && (text !== '' || !j.prompt)
    const dir = path.join(os.homedir(), '.mayorly')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'ai.jsonl'), JSON.stringify({ at: Date.now(), app, event, manual }) + '\\n')
    if (app === 'claude' && manual) news(j.session_id)
  } catch {}
  if (app === 'gemini') process.stdout.write('{}')
}
process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => { data += c })
process.stdin.on('end', finish)
// A tool that never closes stdin still gets its line.
setTimeout(finish, 2000).unref()
`

/** A prompt older than this when it is read is history. */
const FRESH_MS = 2 * 60_000
const KEEP_BYTES = 256 * 1024
/** How often the inbox is looked at where the system says nothing of a new line, and where it does. */
export const INBOX_MS = { deaf: 1000, told: 15_000 }
/** The watcher takes PowerShell a second or two to start, so a screen locked for a moment does not end it. */
const WATCH_GRACE_MS = 60_000

const writeIfChanged = (file: string, text: string) => {
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
}

/**
 * Writes the hook, the token and the extension, starts the watcher, then hands every fresh prompt
 * to `onPrompt` and every post of the stream eye to `onStream`, whose answer goes back to the tab.
 * Returns a stop for quitting.
 */
export function watchAgents(onPrompt: (e: AgentPrompt) => void, onStream?: (post: unknown) => StreamReply, ext?: ExtensionHandlers): () => void {
  let token: string
  try {
    mkdirSync(EXTENSION_DIR, { recursive: true })
    // The key is in here, in a file of its own and in the extension's: for this account of the computer alone.
    try {
      chmodSync(AGENT_DIR, 0o700)
    } catch {
      // A disk that knows no such thing. It is as it was.
    }
    writeIfChanged(AGENT_HOOK, HOOK)
    token = existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() : ''
    if (!/^[0-9a-f]{32}$/.test(token)) {
      token = randomBytes(16).toString('hex')
      writeFileSync(TOKEN_FILE, token, { mode: 0o600 })
    }
    // The founder's tomato on the toolbar button, as the store's copy has it. On its own: icons that
    // cannot be written leave the manifest naming none, never the extension or the listener unwritten.
    let icons = false
    try {
      mkdirSync(join(EXTENSION_DIR, 'icons'), { recursive: true })
      const from: Record<string, string> = { '16': ICON16, '32': ICON32, '48': ICON48, '128': ICON128 }
      for (const [n, file] of Object.entries(ICONS)) {
        const bytes = readFileSync(from[n])
        const to = join(EXTENSION_DIR, file)
        if (!existsSync(to) || !readFileSync(to).equals(bytes)) writeFileSync(to, bytes)
      }
      icons = true
    } catch (err) {
      console.warn('[agents] no icons for the Chrome extension:', err instanceof Error ? err.message : String(err))
    }
    for (const [name, text] of Object.entries(extensionFiles(EYE, token, icons))) writeIfChanged(join(EXTENSION_DIR, name), text)
    if (process.platform === 'win32') writeIfChanged(AGENT_WATCH, WATCH.replace(/\r?\n/g, '\r\n'))
    // 0.1.66 to 0.1.68 followed Claude alone, by project folder.
    for (const old of ['claude-hook.cjs', 'claude.jsonl']) rmSync(join(AGENT_DIR, old), { force: true })
  } catch (err) {
    console.warn('[agents] no folder in the home directory:', err instanceof Error ? err.message : String(err))
    return () => {}
  }
  const stopWatch = process.platform === 'win32' ? startWatcher() : () => {}

  const stopInbox = newLines(AGENT_INBOX, (line) => {
    const e = eventOf(line)
    if (e && Date.now() - e.at < FRESH_MS) onPrompt(e)
  })

  // The Chrome extension. Only a request with the token counts, so a web page cannot move the desk.
  const server = createServer((req, res) => {
    // The store's copy and one downloaded from the site carry no token and ask for this one. So may any other extension,
    // which is the person's to say (shared/chromecopy.ts, pairing).
    if (pairRoute(req.method, req.url, req.headers.origin)) {
      const id = extensionIdOf(req.headers.origin)
      void (id && ext ? ext.pair(id) : Promise.resolve(false)).catch(() => false).then((yes) => {
        if (yes) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ token }))
        else res.writeHead(403).end()
      })
      return
    }
    // The AI that leads the others (team.ts), with a key of its own. It has no page behind it, so whatever names one is none.
    if (req.method === 'POST' && req.url === '/team' && ext && !req.headers.origin) {
      let asked = ''
      req.setEncoding('utf8')
      req.on('data', (c: string) => {
        asked += c
        if (asked.length > 256 * 1024) req.destroy()
      })
      req.on('end', () => void ext.team(req.headers['x-mayorly-team'], asked).then(
        (a) => (a ? res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(a)) : res.writeHead(403).end()),
        (err: Error) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: `That went wrong in Mayorly: ${err.message}`, bad: true }))))
      return
    }
    if (!agentRoute(req.method, req.url, token, req.headers['x-mayorly-token'])) {
      res.writeHead(403).end()
      return
    }
    // 1.12.0 and later name their version on every post (1.10.0 and 1.11.0 only in the hello).
    const named = req.headers['x-mayorly-version']
    const said = typeof named === 'string' && named ? named.slice(0, 20) : null
    // Which copy it is: the store's, or one loaded by hand (every post of an extension carries its id).
    const copy = extensionIdOf(req.headers.origin)
    let body = ''
    let over = false
    // A frame of a GTA stream carries two word masks (about 4.6 kB) on top of its grid.
    // Feedback may carry a picture of the tab: too big, it hears why rather than a cut line.
    // A page added from it comes with the words selected there.
    const limit = req.url === '/stream' || req.url === '/capture' ? 16384 : req.url === '/feedback' ? 6 * 1024 * 1024 : 2048
    req.setEncoding('utf8')
    req.on('data', (c: string) => {
      if (over) return
      body += c
      if (body.length <= limit) return
      over = true
      body = ''
      if (req.url !== '/feedback') req.destroy()
    })
    req.on('end', () => {
      if (over) {
        res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'That is too big to send. Untick the picture and try again.' }))
        return
      }
      if (req.url === '/hello') {
        const v = safeJson(body) as { version?: unknown }
        ext?.heard(typeof v.version === 'string' && v.version ? v.version.slice(0, 20) : said, copy)
        // Whether its triggers are off for now, for the toolbar button.
        if (ext) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ off: ext.rules(null).off }))
        else res.writeHead(204).end()
        return
      }
      // Every post shows the extension runs, with its version when it names one; null leaves the app
      // the version of its last hello (none from one older than 1.10.0).
      if (req.url !== '/feedback') ext?.heard(said, copy)
      // The popup: which triggers go, and one of them, or all, turned off or on.
      if (req.url === '/rules') {
        if (ext) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(ext.rules(safeJson(body))))
        else res.writeHead(503).end()
        return
      }
      // A page with a video asks for the eye break, and hears as it begins or ends (restline.ts).
      if (req.url === '/rest') {
        if (!ext) return void res.writeHead(503).end()
        const drop = ext.rest(safeJson(body).rest === true, (r) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r)))
        res.on('close', drop)
        return
      }
      // The stream pages' question that waits until the desk has moved (bellline.ts).
      if (req.url === '/bell') {
        if (!ext) return void res.writeHead(503).end()
        const drop = ext.bell(safeJson(body).n, (r) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r)))
        res.on('close', drop)
        return
      }
      // A page, a link or some words as a task (shared/source.ts checks it). It keeps the line until it hears that it is in.
      if (req.url === '/capture') {
        const reply = (status: number, json: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json))
        const x = handedOver(safeJson(body))
        if ('error' in x) return reply(400, x)
        if (!ext) return reply(503, {})
        try {
          reply(200, { says: ext.capture(x) })
        } catch (err) {
          reply(500, { error: err instanceof Error ? err.message : String(err) })
        }
        return
      }
      if (req.url === '/feedback') {
        const j = (safeJson(body) ?? {}) as Record<string, unknown>
        const s = (k: string, max: number) => (typeof j[k] === 'string' ? (j[k] as string).slice(0, max) : '')
        ext?.heard(said ?? (s('version', 20) || null), copy)
        const text = s('text', 8000).trim()
        const shot = s('screenshot', 6 * 1024 * 1024)
        const reply = (status: number, json: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json))
        if (!text) return reply(400, { error: 'Say something first.' })
        if (!ext) return reply(503, { error: 'This Mayorly cannot send feedback.' })
        ext
          .feedback({ text, screenshot: shot.startsWith('data:image/') ? shot : null, site: s('site', 200), version: s('version', 20) })
          .then((sent) => reply(200, sent), (err: Error) => reply(502, { error: err.message || 'That did not send. Try again.' }))
        return
      }
      const r = routeAgentRequest(req.url, body, { onPrompt, onStream })
      if (r.json === undefined) res.writeHead(r.status).end()
      else res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(r.json))
    })
  })
  const shut = openDoor(server, AGENT_PORT)
  return () => {
    stopWatch()
    stopInbox()
    shut()
  }
}

/**
 * The door the extension and the leading AI knock at. Its port may still be taken as Mayorly starts, by the one before it that
 * is just going down for an update: tried again until it opens, since without it no stream is heard of until the next start.
 */
export function openDoor(server: Server, port: number, { first = 500, most = 30_000 } = {}): () => void {
  let wait = first
  let tries = 0
  let again: NodeJS.Timeout | null = null
  let over = false
  const open = () => void server.listen(port, '127.0.0.1')
  server.on('error', (err) => {
    if (over) return
    if (!tries++) console.warn('[agents] no listener for the Chrome extension yet:', err.message)
    again = setTimeout(open, wait)
    wait = Math.min(wait * 2, most)
  })
  server.on('listening', () => tries && console.info(`[agents] the Chrome extension is listened to now; tries that failed: ${tries}`))
  open()
  return () => {
    over = true
    if (again) clearTimeout(again)
    server.close()
  }
}

/**
 * Each line added to a file from now on, as it is added: the system says that its folder changed, within a few ms. A
 * look at the file itself every second finds what the system does not tell of, until it has told of one, and seldom
 * from then on. It is emptied once it has grown. Gives how to stop it.
 */
export function newLines(file: string, onLine: (line: string) => void, pace: Pace = here): () => void {
  const size = () => {
    try {
      return statSync(file).size
    } catch {
      return 0
    }
  }
  let offset = size()
  let tells = false
  const read = (): boolean => {
    const is = size()
    if (is < offset) offset = 0
    if (is === offset) return false
    let text = ''
    try {
      const fd = openSync(file, 'r')
      const buf = Buffer.alloc(is - offset)
      readSync(fd, buf, 0, buf.length, offset)
      closeSync(fd)
      text = buf.toString('utf8')
    } catch {
      return false
    }
    offset = is
    for (const line of text.split('\n')) if (line) onLine(line)
    if (offset > KEEP_BYTES) {
      try {
        truncateSync(file, 0)
        offset = 0
      } catch {
        // Held open by a hook this instant: the next read tries again.
      }
    }
    return true
  }
  let folder: ReturnType<typeof watch> | undefined
  try {
    folder = watch(dirname(file), { persistent: false }, (_e, name) => {
      if (name !== null && name !== basename(file)) return
      tells = true
      read()
    })
    folder.on('error', (err) => {
      tells = false
      console.warn('[agents] the inbox is looked at by the clock:', err.message)
    })
    // Touched, so that it is known from the start whether the system tells.
    if (existsSync(file)) utimesSync(file, new Date(), new Date())
  } catch (err) {
    console.warn('[agents] the inbox is looked at by the clock:', err instanceof Error ? err.message : String(err))
  }
  const stop = pace.poll(
    () => {
      // Nobody told of this one.
      if (read()) tells = false
    },
    () => (pace.away() ? (tells ? null : INBOX_MS.told) : tells ? INBOX_MS.told : INBOX_MS.deaf),
  )
  return () => {
    stop()
    folder?.close()
  }
}

/** The extension's doors, and only with the token: /agent for a prompt, /stream for the stream eye, /hello, /feedback, /capture for a page added as a task, /rules for the popup's switches, /rest for the eye break and /bell for the stream pages, which hear at once that the desk has moved. */
export const EXTENSION_DOORS = ['/agent', '/stream', '/hello', '/feedback', '/capture', '/rules', '/rest', '/bell']
export function agentRoute(method: string | undefined, url: string | undefined, token: string, given: unknown): boolean {
  return method === 'POST' && EXTENSION_DOORS.includes(url ?? '') && typeof given === 'string' && given === token
}

/** What the app does with the extension's hello and its feedback. */
export interface ExtensionHandlers {
  /**
   * The extension spoke: its version, from its hello (1.10.0 and later, each time Chrome starts it) or
   * from any post (1.12.0 and later), else null (an older one, which names none). And its id, which
   * tells the store's copy from one loaded by hand (shared/chromecopy.ts); null when its Origin names none.
   */
  heard: (version: string | null, id: string | null) => void
  /** An extension asks for the key: whether it gets it. */
  pair: (id: string) => Promise<boolean>
  feedback: (d: { text: string; screenshot: string | null; site: string; version: string }) => Promise<{ key: string }>
  /** The browser's triggers as they stand, after what the popup asked, if anything (shared/weboff.ts). */
  rules: (asked: unknown) => WebView
  /** A page, a link or some words added from the browser; what the box there says of it. The same line twice, its answer having been lost, is one task. */
  capture: (x: Handed) => string
  /** What the leading AI asks of the team; null without its key. */
  team: (key: unknown, body: string) => Promise<{ text: string; bad?: boolean } | null>
  /** A page's question about the eye break (RestLine.ask). */
  rest: RestLine['ask']
  /** The stream pages' question whether the desk has moved (BellLine.ask). */
  bell: BellLine['ask']
}

/** What a request with the token does: a prompt from ChatGPT, Claude or Gemini in Chrome, or the stream eye's post and its answer. */
export function routeAgentRequest(url: string | undefined, body: string, h: { onPrompt: (e: AgentPrompt) => void; onStream?: (post: unknown) => StreamReply }): { status: number; json?: unknown } {
  if (url === '/stream') return { status: 200, json: h.onStream ? h.onStream(safeJson(body)) : { armed: false, every: 5000 } }
  const e = eventOf(JSON.stringify({ ...safeJson(body), at: Date.now(), manual: true }))
  if (e && (e.app === 'chatgpt-web' || e.app === 'gemini-web' || e.app === 'claude-web')) h.onPrompt(e)
  return { status: 204 }
}

/**
 * Windows: the Claude, ChatGPT and Gemini desktop apps and the browsers say nothing to a hook of a
 * prompt typed in them, so a small PowerShell process watches the app in front for its Stop button
 * (ai-watch.ps1) and writes a prompt to the inbox like a hook. Where ChatGPT's app runs on Codex and
 * Codex's hook is connected too, one prompt arrives twice and switches once (PROMPT_ECHO_MS). One at
 * a time, hidden, gone when Mayorly is; started again a few times if it falls over.
 */
function startWatcher(): () => void {
  let child: ChildProcess | null = null
  /** Somebody can be there, so it is to run: behind a locked screen nobody types a prompt. */
  let wanted = false
  let restarts = 0
  const at = helpers.known('apps', () => {
    restarts = 0
    if (wanted) run()
    else at.rests()
  })
  const run = () => {
    if (!wanted || child || restarts > 5) return
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', AGENT_WATCH, '-Parent', String(process.pid)], { windowsHide: true, stdio: 'ignore' })
    child = c
    at.runs()
    const gone = (how: string) => {
      if (child !== c) return
      child = null
      if (restarts++ >= 5) return at.over(how)
      console.warn(`[agents] the app watcher stopped (${how}); starting it again`)
      at.falls(how)
      setTimeout(run, 30_000)
    }
    // One that never started says so here, and has no exit.
    c.on('error', (err) => gone(err.message))
    c.on('exit', (code) => gone(String(code)))
  }
  const stop = here.whileHere(
    () => {
      wanted = true
      run()
    },
    () => {
      wanted = false
      const c = child
      child = null
      if (restarts <= 5) at.rests()
      c?.kill()
    },
    WATCH_GRACE_MS,
  )
  // The rule was turned off: whatever became of it, nothing is missing.
  return () => (stop(), at.rests())
}

function safeJson(text: string): Record<string, unknown> {
  try {
    const j = JSON.parse(text) as unknown
    return j && typeof j === 'object' ? (j as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** One line of the inbox, checked; null when it is not a prompt. */
export function eventOf(line: string): AgentPrompt | null {
  const j = safeJson(line)
  const app = j.app as AgentApp
  if (!AGENT_APPS.includes(app) || j.event !== 'prompt' || typeof j.at !== 'number') return null
  return { at: j.at, app, manual: j.manual === true }
}
