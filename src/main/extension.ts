/**
 * The Mayorly extension for Chrome, as files. The app writes them to ~/.mayorly/chrome-extension with
 * this computer's token (agents.ts), and every release zips them with no token and the icons as
 * mayorly-chrome-extension.zip (scripts/extension-zip.mts): the Chrome Web Store's package
 * (scripts/cws-publish.mjs publishes a new version) and shanejli.com/mayorly's download. That copy
 * asks the app for the token at /pair. No imports, so Node can run this file as it is.
 */

/** The extension's listener. Fixed, so the extension needs no setup beyond loading it. */
export const AGENT_PORT = 47731

/** The AI sites whose Stop button is a prompt. */
export const AI_MATCHES = ['https://chatgpt.com/*', 'https://gemini.google.com/*', 'https://claude.ai/*']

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
  version: '1.9.0',
  // The store takes 132 characters at most.
  description: 'Tells the Mayorly app on this computer when you prompt ChatGPT, Claude or Gemini, and what a stream you watch shows.',
  homepage_url: 'https://shanejli.com/mayorly',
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
const base = 'http://127.0.0.1:' + self.MAYORLY.port
let token = self.MAYORLY.token || ''
// A copy downloaded from shanejli.com carries no token: it asks the app for this computer's, which
// answers an extension and never a web page. A token the app no longer takes is asked for again.
const pair = () =>
  fetch(base + '/pair')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { if (j && j.token) token = j.token; return !!(j && j.token) }, () => false)
const send = (path, m) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Mayorly-Token': token },
    body: JSON.stringify(m),
  })
const to = async (path, m) => {
  if (!token) await pair()
  const r = await send(path, m)
  return r.status === 403 && (await pair()) ? send(path, m) : r
}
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
  const app = location.host.includes('gemini') ? 'gemini-web' : location.host.includes('claude') ? 'claude-web' : 'chatgpt-web'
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

/** The founder's tomato at whole scales (scripts/make-icon.mjs writes build/extension/icon<size>.png). */
export const ICON_SIZES = [16, 32, 48, 128] as const
export const ICONS = Object.fromEntries(ICON_SIZES.map((n) => [String(n), `icons/${n}.png`]))

/**
 * The extension's text files. `eye` is stream-eye.js; `token` is '' for the copy anyone may download
 * and the store's; `icons` names the icon files, which only the zip carries (the app's own copy has none).
 */
export function extensionFiles(eye: string, token: string, icons = false): Record<string, string> {
  return {
    'manifest.json': JSON.stringify(icons ? { ...MANIFEST, icons: ICONS } : MANIFEST, null, 2),
    'background.js': BACKGROUND,
    'content.js': CONTENT,
    'stream-eye.js': eye,
    'config.js': `self.MAYORLY = ${JSON.stringify({ port: AGENT_PORT, token })}\n`,
  }
}

/**
 * The door that hands out the token: a GET of /pair from an extension. A web page cannot send an
 * extension's Origin, and the answer carries no CORS header, so no page can read it either.
 */
export function pairRoute(method: string | undefined, url: string | undefined, origin: unknown): boolean {
  return method === 'GET' && url === '/pair' && typeof origin === 'string' && origin.startsWith('chrome-extension://')
}
