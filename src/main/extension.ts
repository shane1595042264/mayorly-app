/**
 * The Mayorly extension for Chrome, as files. The app writes them to ~/.mayorly/chrome-extension with
 * this computer's token (agents.ts), and every release zips them with no token and the icons
 * (scripts/extension-zip.mts): mayorly-chrome-extension.zip, shanejli.com/mayorly's download, and
 * flat as mayorly-chrome-extension-store-<version>.zip, the Chrome Web Store's package
 * (scripts/cws-publish.mjs publishes a new version). That copy asks the app for the token with a
 * POST of /pair. No imports, so Node can run this file as it is.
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
  version: '1.13.0',
  // The store takes 132 characters at most.
  description: 'Lets the Mayorly desk timer switch your task while an AI chat answers, or when a stream you watch shows a death or an ad break.',
  homepage_url: 'https://shanejli.com/mayorly',
  background: { service_worker: 'background.js' },
  // scripting and the stream sites: the eye goes into stream tabs already open when the extension is installed or reloaded.
  // activeTab: the feedback popup may attach a picture of the tab it was opened on, when you tick it.
  permissions: ['scripting', 'activeTab'],
  action: { default_title: 'Mayorly: send feedback', default_popup: 'popup.html' },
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
// A copy from the store or shanejli.com carries no token: it asks the app for this computer's, which
// answers an extension and never a web page. A POST, since Chrome sends the extension's Origin only
// on that: the host permission takes a GET out of CORS, and with it the Origin header. A token the
// app no longer takes is asked for again. One ask at a time: the hello and a first prompt share it.
let pairing = null
const pair = () =>
  pairing ||
  (pairing = fetch(base + '/pair', { method: 'POST' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { if (j && j.token) token = j.token; return !!(j && j.token) }, () => false)
    .finally(() => { pairing = null }))
// Every post names the version, so the app knows it even when it missed the hello (it was not running then).
const send = (path, m) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Mayorly-Token': token, 'X-Mayorly-Version': chrome.runtime.getManifest().version },
    body: JSON.stringify(m),
  })
const to = async (path, m) => {
  if (!token) await pair()
  const r = await send(path, m)
  return r.status === 403 && (await pair()) ? send(path, m) : r
}
// Installed or reloaded: stream and AI tabs already open get their script now, not at their next reload.
chrome.runtime.onInstalled.addListener((d) => {
  // Not when Chrome itself updates: it restarted, and its tabs load the scripts on their own.
  if (d && d.reason === 'chrome_update') return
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
// Each start says hello, so the app can tell you the extension is running on this computer.
to('/hello', { version: chrome.runtime.getManifest().version }).catch(() => {})
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  // The popup's feedback: the app files it on the founder's Jira board and answers with the ticket.
  if (m && m.mayorly === 'feedback') {
    to('/feedback', { text: m.text, screenshot: m.screenshot || null, site: m.site || '', version: chrome.runtime.getManifest().version })
      .then((r) => r.json().then((j) => reply(r.ok ? j : { error: (j && j.error) || 'Mayorly answered ' + r.status }), () => reply({ error: 'Mayorly answered ' + r.status })))
      .catch(() => reply({ error: 'Mayorly is not running on this computer' }))
    return true
  }
  // The popup asks whether the app answers, so it can say so before anything is written.
  if (m && m.mayorly === 'ping') {
    to('/hello', { version: chrome.runtime.getManifest().version })
      .then((r) => reply({ ok: r.ok, status: r.status }), () => reply({ ok: false, status: 0 }))
    return true
  }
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

/** The toolbar button's popup: feedback to the founder, through the app on this computer. */
export const POPUP_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Mayorly feedback</title>
<style>
  :root { color-scheme: dark; --void: #0b0d0e; --panel: #14181a; --line: #2a3033; --ink: #edf0f1; --ink2: #9aa3a7; --accent: #f0ae3c; }
  * { box-sizing: border-box; }
  body { margin: 0; width: 340px; padding: 16px; background: var(--void); color: var(--ink); font: 14px/1.45 'Barlow Condensed', 'Barlow', system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 20px; font-weight: 600; letter-spacing: 0.02em; }
  p { margin: 0 0 12px; color: var(--ink2); }
  textarea { width: 100%; min-height: 110px; resize: vertical; padding: 10px; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 0; font: inherit; }
  textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  label { display: flex; gap: 8px; align-items: center; margin: 10px 0 14px; color: var(--ink2); }
  button { width: 100%; padding: 10px; border: 0; border-radius: 0; background: var(--accent); color: #1a1205; font: 600 15px 'Barlow Condensed', system-ui, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
  #status { min-height: 1.4em; margin: 10px 0 0; color: var(--ink2); }
  #status.ok { color: var(--accent); }
  #status.bad { color: #f07a6a; }
  p.small { margin: 14px 0 0; font-size: 12px; }
  p.note { padding: 8px 10px; border-left: 3px solid #f07a6a; background: var(--panel); color: var(--ink); }
  p.note a { color: var(--accent); }
</style>
</head>
<body>
<h1>Send feedback</h1>
<p id="app" class="note" role="status" hidden></p>
<p>A bug, an idea, anything. Mayorly on this computer files it for the founder with this site's name, and your account's name and email if you are signed in.</p>
<textarea id="text" aria-label="Your feedback" maxlength="7800" placeholder="What happened, or what would help?"></textarea>
<label><input type="checkbox" id="shot"> Attach a picture of this tab</label>
<button id="send" type="button">Send</button>
<div id="status" role="status"></div>
<p class="small">Besides this button, the extension tells Mayorly on this computer when you prompt ChatGPT, Claude or Gemini, and, on stream sites and in Twitch and YouTube players on other sites, each page's title and game, whether it is live, in front or showing an ad, and how big its video is; while a task watches the stream, also a tiny grid of its colours (for GTA 6, two on-off maps of the frame's middle). Mayorly uses this to switch your task and to mute the streams you leave.</p>
<script src="popup.js"></script>
</body>
</html>
`

export const POPUP_JS = `// Mayorly feedback: the words, the site's name, and a picture of the tab only when ticked.
// The picture is made no longer than 1600 px on its long edge, as the app's own feedback does.
const text = document.getElementById('text')
const shot = document.getElementById('shot')
const send = document.getElementById('send')
const status = document.getElementById('status')
const say = (msg, kind) => { status.textContent = msg; status.className = kind || '' }
text.focus()
// Whether the app answers, said at once: without it nothing here switches a task or sends anything.
const app = document.getElementById('app')
const home = () => {
  const a = document.createElement('a')
  a.href = 'https://shanejli.com/mayorly'
  a.target = '_blank'
  a.rel = 'noopener'
  a.textContent = 'shanejli.com/mayorly'
  return a
}
chrome.runtime.sendMessage({ mayorly: 'ping' }, (r) => {
  if (chrome.runtime.lastError || !r || r.ok) return
  const words = r.status === 0
    ? 'The Mayorly app is not running on this computer, so this extension can do nothing yet. Open it, or get it at '
    : 'The Mayorly app on this computer did not let this extension in. Update the app from '
  app.replaceChildren(words, home(), '.')
  app.hidden = false
})
const site = () => new Promise((ok) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  try { ok(tabs && tabs[0] && tabs[0].url ? new URL(tabs[0].url).host : '') } catch { ok('') }
}))
const shrink = (url) => new Promise((ok) => {
  const img = new Image()
  img.onload = () => {
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    if (k === 1) return ok(url)
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k)
    c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    ok(c.toDataURL('image/jpeg', 0.8))
  }
  img.onerror = () => ok(url)
  img.src = url
})
// Chrome refuses some pages (a file it was not allowed to read, a page a policy blocks): null then.
const picture = (wanted) => new Promise((ok) => {
  if (!wanted) return ok(null)
  chrome.tabs.captureVisibleTab(undefined, { format: 'jpeg', quality: 80 }, (url) => ok(chrome.runtime.lastError || !url ? null : shrink(url)))
})
send.addEventListener('click', async () => {
  const words = text.value.trim()
  if (!words) return say('Say something first.', 'bad')
  // The box as it was at Send, and locked until the answer, so the answer speaks of what was sent.
  const wanted = shot.checked
  send.disabled = true
  shot.disabled = true
  say('Sending...')
  const [host, screenshot] = await Promise.all([site(), picture(wanted)])
  chrome.runtime.sendMessage({ mayorly: 'feedback', text: words, site: host, screenshot }, (r) => {
    send.disabled = false
    shot.disabled = false
    if (chrome.runtime.lastError || !r) return say('Mayorly is not running on this computer.', 'bad')
    if (r.error) return say(r.error, 'bad')
    const without = wanted && !screenshot
    text.value = ''
    shot.checked = false
    say('Sent as ' + r.key + (without ? ', without the picture: Chrome would not take one of this page.' : '. Thank you.'), 'ok')
  })
})
text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send.click() })
`

/** The founder's tomato at whole scales (scripts/make-icon.mjs writes build/extension/icon<size>.png). */
export const ICON_SIZES = [16, 32, 48, 128] as const
export const ICONS = Object.fromEntries(ICON_SIZES.map((n) => [String(n), `icons/${n}.png`]))

/**
 * The extension's text files. `eye` is stream-eye.js; `token` is '' for the copy anyone may download
 * and the store's; `icons` names the icon files in the manifest, which whoever writes these files
 * puts beside them (the zip, and the app's own copy).
 */
export function extensionFiles(eye: string, token: string, icons = false): Record<string, string> {
  return {
    'manifest.json': JSON.stringify(icons ? { ...MANIFEST, icons: ICONS, action: { ...MANIFEST.action, default_icon: ICONS } } : MANIFEST, null, 2),
    'popup.html': POPUP_HTML,
    'popup.js': POPUP_JS,
    'background.js': BACKGROUND,
    'content.js': CONTENT,
    'stream-eye.js': eye,
    'config.js': `self.MAYORLY = ${JSON.stringify({ port: AGENT_PORT, token })}\n`,
  }
}

/**
 * The door that hands out the token: a POST of /pair from an extension. A web page cannot send an
 * extension's Origin, and the answer carries no CORS header, so no page can read it either. Not a
 * GET: an extension's GET to a host it has permission for carries no Origin at all, so in Chrome
 * the GET of 1.8.0 to 1.10.0 was always refused and those downloads never paired.
 */
export function pairRoute(method: string | undefined, url: string | undefined, origin: unknown): boolean {
  return method === 'POST' && url === '/pair' && typeof origin === 'string' && origin.startsWith('chrome-extension://')
}
