import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, truncateSync, watchFile, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { AGENT_APPS, type AgentApp, type AgentPrompt } from '../shared/aiswitch'
import type { StreamReply } from '../shared/streamdeath'
import WATCH from './ai-watch.ps1?raw'
import EYE from './stream-eye.js?raw'

// When you send an AI a prompt. Claude Code, Gemini CLI and Codex run AGENT_HOOK from their own
// prompt hooks (UserPromptSubmit, BeforeAgent), which appends one line to AGENT_INBOX: the app,
// the time, and whether a person typed it; never the prompt. ChatGPT and Gemini in Chrome come through the Mayorly extension in
// EXTENSION_DIR, which posts the same to a listener on 127.0.0.1 with the token in TOKEN_FILE.
// The same extension carries the stream eye (stream-eye.js): on stream sites it says hello, and
// while a stream rule runs it posts a grid of the video's colour to /stream (shared/streamdeath.ts).
// Everything lives in the home folder, not AppData: the Claude desktop app is a packaged Windows
// app, and the AppData its hooks see is a private copy of their own.

export const AGENT_DIR = join(homedir(), '.mayorly')
export const AGENT_INBOX = join(AGENT_DIR, 'ai.jsonl')
export const AGENT_HOOK = join(AGENT_DIR, 'ai-hook.cjs')
export const EXTENSION_DIR = join(AGENT_DIR, 'chrome-extension')
/** Windows: the watcher for the desktop apps and browsers, which have no hooks (ai-watch.ps1). */
export const AGENT_WATCH = join(AGENT_DIR, 'ai-watch.ps1')
const TOKEN_FILE = join(AGENT_DIR, 'token')
/** The extension's listener. Fixed, so the extension needs no setup beyond loading it. */
export const AGENT_PORT = 47731

/**
 * The hook script: `node ai-hook.cjs <app> prompt`, the hook's JSON on stdin. Prints nothing,
 * except `{}` for Gemini, which reads a hook's stdout as JSON. A `done` from a hook 0.1.69 set up
 * on an answer is written too, and ignored.
 */
export const HOOK = `// Mayorly: one line when you send an AI a prompt, so the desk can switch to your recent task
// meanwhile. Keeps the app and whether you typed it; never the prompt.
const fs = require('fs')
const os = require('os')
const path = require('path')
const [app = 'claude', event = 'prompt'] = process.argv.slice(2)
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
    // The Claude app puts a note of its own (<system-reminder>) ahead of some prompts you type, so
    // that is taken off first: what is left is yours, unless nothing is or it begins like a machine's.
    const text = String(j.prompt || '').replace(/^(\\s*<system-reminder>[\\s\\S]*?<\\/system-reminder>)+/, '').trim()
    const machine = /^(<(scheduled-task|task-notification|system-reminder|side-sessions-event|ci-monitor-event|cross-session-message)|Another Claude session sent a message|Task \\(from the session that)/.test(text)
    const manual = event !== 'prompt' ? true : headless ? false : kind ? kind === 'human' : !machine && (text !== '' || !j.prompt)
    const dir = path.join(os.homedir(), '.mayorly')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'ai.jsonl'), JSON.stringify({ at: Date.now(), app, event, manual }) + '\\n')
  } catch {}
  if (app === 'gemini') process.stdout.write('{}')
}
process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => { data += c })
process.stdin.on('end', finish)
// A tool that never closes stdin still gets its line.
setTimeout(finish, 2000).unref()
`

/** The AI sites whose Stop button is a prompt. */
export const AI_MATCHES = ['https://chatgpt.com/*', 'https://gemini.google.com/*']

/** The stream sites the eye reads. */
export const STREAM_MATCHES = [
  'https://www.twitch.tv/*',
  'https://player.twitch.tv/*',
  'https://www.youtube.com/*',
  'https://kick.com/*',
  'https://live.bilibili.com/*',
  'https://www.bilibili.com/*',
  'https://www.huya.com/*',
  'https://www.douyu.com/*',
]

export const MANIFEST = {
  manifest_version: 3,
  name: 'Mayorly',
  version: '1.7.0',
  description: 'Tells Mayorly on this computer when you send ChatGPT or Gemini a prompt, and, while a stream rule runs, what the stream shows, as a grid of colour (and for GTA, which pixels in its middle are white or red, to read WASTED); mutes the stream when a death or an ad break switches you away, if you let it.',
  background: { service_worker: 'background.js' },
  // scripting and the stream sites: the eye goes into stream tabs already open when the extension is installed or reloaded.
  permissions: ['scripting'],
  content_scripts: [
    { matches: AI_MATCHES, js: ['content.js'], run_at: 'document_idle' },
    { matches: STREAM_MATCHES, js: ['stream-eye.js'], run_at: 'document_idle', all_frames: true },
  ],
  host_permissions: [`http://127.0.0.1:${AGENT_PORT}/*`, ...STREAM_MATCHES, ...AI_MATCHES],
}

export const BACKGROUND = `// Mayorly: hands the pages' news to Mayorly on this computer.
importScripts('config.js')
const to = (path, m) =>
  fetch('http://127.0.0.1:' + self.MAYORLY.port + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Mayorly-Token': self.MAYORLY.token },
    body: JSON.stringify(m),
  })
// Installed or reloaded: stream and AI tabs already open get their script now, not at their next reload.
chrome.runtime.onInstalled.addListener(() => {
  const put = (urls, file, allFrames) =>
    chrome.tabs.query({ url: urls }, (tabs) => {
      for (const t of tabs || []) {
        if (t.id === undefined) continue
        chrome.scripting.executeScript({ target: { tabId: t.id, allFrames }, files: [file] }).catch(() => {})
      }
    })
  put(${JSON.stringify(STREAM_MATCHES)}, 'stream-eye.js', true)
  put(${JSON.stringify(AI_MATCHES)}, 'content.js', false)
})
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  // The stream eye asks, and waits for whether to read the video.
  if (m && m.mayorly === 'stream') {
    const tab = sender.tab ? sender.tab.id + ':' + (sender.frameId || 0) : 'none'
    const off = { armed: false, every: 5000 }
    to('/stream', Object.assign({}, m, { tab, active: !!(sender.tab && sender.tab.active) }))
      .then((r) => (r.ok ? r.json() : off))
      .then((j) => reply(j || off), () => reply(off))
    return true
  }
  to('/agent', m).catch(() => {})
})
`

/** The page is writing an answer while its Stop button shows: that starting is the prompt. */
export const CONTENT = `// Mayorly AI switch: watches for an answer starting to be written (the Stop button), nothing else.
// Only one that starts after the page sat idle a moment counts: an answer that thinks in steps can
// hide and show its Stop button between them, which is not a prompt you typed.
(() => {
  const app = location.host.includes('gemini') ? 'gemini-web' : 'chatgpt-web'
  const busy = () => !!document.querySelector('[data-testid="stop-button"], button[aria-label^="Stop" i], button[aria-label*="stop response" i], button[aria-label*="stop generating" i]')
  let was = busy()
  let idleSince = was ? null : Date.now()
  setInterval(() => {
    const now = busy()
    if (now && !was && idleSince !== null && Date.now() - idleSince >= 2500) {
      try { chrome.runtime.sendMessage({ app, event: 'prompt' }) } catch {}
    }
    if (now) idleSince = null
    else if (was || idleSince === null) idleSince = Date.now()
    was = now
  }, 500)
})()
`

/** A prompt older than this when it is read is history. */
const FRESH_MS = 2 * 60_000
const KEEP_BYTES = 256 * 1024

const writeIfChanged = (file: string, text: string) => {
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
}

/**
 * Writes the hook, the token and the extension, starts the watcher, then hands every fresh prompt
 * to `onPrompt` and every post of the stream eye to `onStream`, whose answer goes back to the tab.
 * Returns a stop for quitting.
 */
export function watchAgents(onPrompt: (e: AgentPrompt) => void, onStream?: (post: unknown) => StreamReply): () => void {
  let token: string
  try {
    mkdirSync(EXTENSION_DIR, { recursive: true })
    writeIfChanged(AGENT_HOOK, HOOK)
    token = existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() : ''
    if (!/^[0-9a-f]{32}$/.test(token)) {
      token = randomBytes(16).toString('hex')
      writeFileSync(TOKEN_FILE, token)
    }
    writeIfChanged(join(EXTENSION_DIR, 'manifest.json'), JSON.stringify(MANIFEST, null, 2))
    writeIfChanged(join(EXTENSION_DIR, 'background.js'), BACKGROUND)
    writeIfChanged(join(EXTENSION_DIR, 'content.js'), CONTENT)
    writeIfChanged(join(EXTENSION_DIR, 'stream-eye.js'), EYE)
    writeIfChanged(join(EXTENSION_DIR, 'config.js'), `self.MAYORLY = ${JSON.stringify({ port: AGENT_PORT, token })}\n`)
    if (process.platform === 'win32') writeIfChanged(AGENT_WATCH, WATCH.replace(/\r?\n/g, '\r\n'))
    // 0.1.66 to 0.1.68 followed Claude alone, by project folder.
    for (const old of ['claude-hook.cjs', 'claude.jsonl']) rmSync(join(AGENT_DIR, old), { force: true })
  } catch (err) {
    console.warn('[agents] no folder in the home directory:', err instanceof Error ? err.message : String(err))
    return () => {}
  }
  const stopWatch = process.platform === 'win32' ? startWatcher() : () => {}

  const size = () => {
    try {
      return statSync(AGENT_INBOX).size
    } catch {
      return 0
    }
  }
  let offset = size()
  watchFile(AGENT_INBOX, { interval: 1000 }, (cur) => {
    if (cur.size < offset) offset = 0
    if (cur.size === offset) return
    let text = ''
    try {
      const fd = openSync(AGENT_INBOX, 'r')
      const buf = Buffer.alloc(cur.size - offset)
      readSync(fd, buf, 0, buf.length, offset)
      closeSync(fd)
      text = buf.toString('utf8')
    } catch {
      return
    }
    offset = cur.size
    for (const line of text.split('\n')) {
      const e = eventOf(line)
      if (e && Date.now() - e.at < FRESH_MS) onPrompt(e)
    }
    if (offset > KEEP_BYTES) {
      try {
        truncateSync(AGENT_INBOX, 0)
        offset = 0
      } catch {
        // Held open by a hook this instant: the next read tries again.
      }
    }
  })

  // The Chrome extension. Only a request with the token counts, so a web page cannot move the desk.
  const server = createServer((req, res) => {
    if (!agentRoute(req.method, req.url, token, req.headers['x-mayorly-token'])) {
      res.writeHead(403).end()
      return
    }
    let body = ''
    // A frame of a GTA stream carries two word masks (about 4.6 kB) on top of its grid.
    const limit = req.url === '/stream' ? 16384 : 2048
    req.setEncoding('utf8')
    req.on('data', (c: string) => {
      body += c
      if (body.length > limit) req.destroy()
    })
    req.on('end', () => {
      const r = routeAgentRequest(req.url, body, { onPrompt, onStream })
      if (r.json === undefined) res.writeHead(r.status).end()
      else res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(r.json))
    })
  })
    .on('error', (err) => console.warn('[agents] no listener for the Chrome extension:', err.message))
    .listen(AGENT_PORT, '127.0.0.1')
  return () => {
    stopWatch()
    server.close()
  }
}

/** The extension's two doors, and only with the token: /agent for a prompt, /stream for the stream eye. */
export function agentRoute(method: string | undefined, url: string | undefined, token: string, given: unknown): boolean {
  return method === 'POST' && (url === '/agent' || url === '/stream') && typeof given === 'string' && given === token
}

/** What a request with the token does: a prompt from ChatGPT or Gemini in Chrome, or the stream eye's post and its answer. */
export function routeAgentRequest(url: string | undefined, body: string, h: { onPrompt: (e: AgentPrompt) => void; onStream?: (post: unknown) => StreamReply }): { status: number; json?: unknown } {
  if (url === '/stream') return { status: 200, json: h.onStream ? h.onStream(safeJson(body)) : { armed: false, every: 5000 } }
  const e = eventOf(JSON.stringify({ ...safeJson(body), at: Date.now(), manual: true }))
  if (e && (e.app === 'chatgpt-web' || e.app === 'gemini-web')) h.onPrompt(e)
  return { status: 204 }
}

/**
 * Windows: the desktop apps (Claude, ChatGPT and Codex, Gemini) and the browsers have no hooks, so a
 * small PowerShell process watches the app in front for its Stop button (ai-watch.ps1) and writes a
 * prompt to the inbox like a hook. One at a time, hidden, gone when Mayorly is; started again a few
 * times if it falls over.
 */
function startWatcher(): () => void {
  let child: ChildProcess | null = null
  let stopped = false
  let restarts = 0
  const run = () => {
    if (stopped) return
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', AGENT_WATCH, '-Parent', String(process.pid)], { windowsHide: true, stdio: 'ignore' })
    child.on('error', (err) => console.warn('[agents] the app watcher did not start:', err.message))
    child.on('exit', (code) => {
      child = null
      if (stopped || restarts >= 5) return
      restarts++
      console.warn(`[agents] the app watcher stopped (${code}); starting it again`)
      setTimeout(run, 30_000)
    })
  }
  run()
  return () => {
    stopped = true
    child?.kill()
  }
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
