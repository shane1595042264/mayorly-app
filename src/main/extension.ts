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
  'https://tv.youtube.com/*',
  'https://kick.com/*',
  'https://live.bilibili.com/*',
  'https://www.bilibili.com/*',
  'https://www.huya.com/*',
  'https://www.douyu.com/*',
]

export const MANIFEST = {
  manifest_version: 3,
  name: 'Mayorly',
  version: '1.19.0',
  // The store takes 132 characters at most.
  description: "Turns a page into a task for the Mayorly desk timer, which switches you while an AI answers or at a stream's death or ad break.",
  homepage_url: 'https://shanejli.com/mayorly',
  background: { service_worker: 'background.js' },
  // scripting and the stream sites: the eye goes into stream tabs already open when the extension is installed or reloaded.
  // activeTab: the box the toolbar button opens reads the title and address of the tab it was opened on, and what is
  // selected there, to make a task of it; and its feedback may attach a picture of that tab, when you tick it.
  // contextMenus: Add to Mayorly in the menu of a right click. Chrome warns nobody of it, so an update that asks for it
  // is turned off for nobody, as one with a new site is.
  permissions: ['scripting', 'activeTab', 'contextMenus'],
  action: { default_title: 'Mayorly: add this page, triggers, feedback', default_popup: 'popup.html' },
  // The key opens the box with its line ready. Chrome gives it only where nothing else has it, and
  // chrome://extensions/shortcuts changes it. It is no key of Chrome's or Edge's, nor one of Mayorly's own.
  commands: { _execute_action: { suggested_key: { default: 'Alt+Shift+M' } } },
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
  menus()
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
// The triggers are off for now, all of them: the toolbar button says so. Else it says how many lines wait for the app.
let isOff = false
let waits = 0
const mark = (text) => {
  if (!chrome.action || !chrome.action.setBadgeText) return
  chrome.action.setBadgeBackgroundColor({ color: '#f0ae3c' })
  chrome.action.setBadgeText({ text })
}
const settle = () => mark(isOff ? 'OFF' : waits ? String(waits) : '')
const badge = (off) => {
  if (typeof off !== 'boolean') return
  isOff = off
  settle()
}
// Each start says hello, so the app can tell you the extension is running on this computer, and says
// whether the triggers are off. So does a tab you turn to, since they may have been turned off elsewhere.
let greeted = 0
const hello = () => {
  greeted = Date.now()
  return to('/hello', { version: chrome.runtime.getManifest().version }).then((r) => {
    if (r.status === 200) r.json().then((j) => badge(j.off), () => {})
    // It is there: what was written while it was not goes to it now.
    if (r.status === 200) deliver().catch(() => {})
    return r
  })
}
// The bell: Mayorly rings as the desk moves, and every stream page asks there and then what is to be done. One question for
// all of them, since a browser has six lines to one address and a prompt needs one too. While nobody is at the door, an
// update being put in for instance, it goes on asking by itself: a page nobody sees has its own timers once a minute.
let bell = null
let away = 0
const ring = async (n) => {
  const until = Date.now() + 25000
  for (;;) {
    try {
      const r = await to('/bell', { n })
      away = 0
      return r.ok ? await r.json() : { none: true }
    } catch {
      away++
      if (Date.now() > until) return { away: true }
      await new Promise((go) => setTimeout(go, away > 60 ? 5000 : 1000))
    }
  }
}
// A page, a link or some words as a task. The app may not be running, so each line is put down here first and taken out
// once the app has it: a browser closed in the middle loses none, and what waited goes as soon as the app answers again.
const lines = (mode, act) => new Promise((ok, no) => {
  const o = indexedDB.open('mayorly', 1)
  o.onupgradeneeded = () => { o.result.createObjectStore('lines', { keyPath: 'id' }) }
  o.onerror = () => no(o.error)
  o.onsuccess = () => {
    const t = o.result.transaction('lines', mode)
    const r = act(t.objectStore('lines'))
    t.oncomplete = () => { o.result.close(); ok(r.result) }
    t.onerror = t.onabort = () => { o.result.close(); no(t.error) }
  }
})
const kept = () => lines('readonly', (s) => s.getAll()).then((all) => all.sort((a, b) => a.at - b.at))
// What becomes of one: the app has it; it will never take it, and asking again changes nothing; or it has to wait, and why.
const hand = async (m) => {
  let r
  try { r = await to('/capture', m) } catch { return { kept: 'off' } }
  const j = await r.json().catch(() => null)
  if (r.ok) return { ok: true, says: (j && j.says) || '' }
  if (r.status === 400 || r.status === 413) return { error: (j && j.error) || 'Mayorly answered ' + r.status }
  // An app from before this door answers as it does to a stranger.
  return { kept: r.status === 403 || r.status === 404 ? 'old' : 'busy' }
}
// What came of each, until whoever added it has heard: a round begun by a hello may take a line written a moment ago.
const went = new Map()
const through = async () => {
  let why = ''
  for (const m of await kept()) {
    const r = await hand(m)
    if (r.kept) { why = r.kept; break }
    went.set(m.id, r)
    await lines('readwrite', (s) => s.delete(m.id))
  }
  waits = (await kept()).length
  settle()
  return why
}
// One at a time, or a line would go twice.
let going = Promise.resolve()
const deliver = () => (going = going.then(through, through))
const add = async (x) => {
  const m = { id: crypto.randomUUID(), at: Date.now(), text: x.text, own: x.own === true, title: x.title || '', url: x.url || '', quote: x.quote || '' }
  const down = await lines('readwrite', (s) => s.put(m)).then(() => true, () => false)
  if (!down) return hand(m).then((r) => (r.kept ? { error: 'Mayorly is not running on this computer, and this browser would not keep the line.' } : r))
  const why = await deliver()
  const r = went.get(m.id)
  went.delete(m.id)
  return r || { kept: why || 'busy' }
}
// The menu of a right click.
const menus = () => {
  if (!chrome.contextMenus) return
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'page', title: 'Add this page to Mayorly', contexts: ['page', 'frame', 'image', 'video', 'audio'] })
    chrome.contextMenus.create({ id: 'link', title: 'Add this link to Mayorly', contexts: ['link'] })
    chrome.contextMenus.create({ id: 'words', title: 'Add "%s" to Mayorly', contexts: ['selection'] })
  })
}
// These two run in the page, and only as somebody opens the box on it or picks from its menu: what is selected there,
// never in a password box, and what a link is called.
const selected = () => {
  const at = document.activeElement
  return at && at.type === 'password' ? '' : String(getSelection() || '').slice(0, 4000)
}
const nameOf = (href) => {
  const a = [...document.links].find((x) => x.href === href)
  const img = a && a.querySelector('img')
  return a ? String(a.innerText || a.title || a.getAttribute('aria-label') || (img && img.alt) || '').slice(0, 500) : ''
}
const inPage = (id, func, args) =>
  chrome.scripting.executeScript({ target: { tabId: id }, func, args: args || [] }).then((r) => (r && r[0] && typeof r[0].result === 'string' ? r[0].result : ''), () => '')
const flat = (t) => String(t || '').replace(/\\s+/g, ' ').trim()
const short = (t) => (t.length > 200 ? t.slice(0, 199).replace(/\\s+\\S*$/, '') + '\\u2026' : t)
const web = (u) => (/^https?:/i.test(u || '') ? String(u) : '')
// What the box begins with: the words selected, else what the link or the page is called; and what goes with it to the
// notes. own: words somebody picked, which may say a day. What a page is called is taken as it stands.
const about = async (id, from) => {
  const tab = await chrome.tabs.get(id)
  const words = from ? from.words : await inPage(id, selected)
  const first = short(flat(words.split('\\n').find((l) => l.trim())))
  const link = from ? web(from.link) : ''
  const title = flat(tab.title).replace(/^\\(\\d+\\+?\\)\\s*/, '')
  const url = link || web(tab.url)
  const name = first || short(flat(link ? await inPage(id, nameOf, [from.link]) : title))
  return { text: name || url.replace(/^https?:\\/\\/(www\\.)?/i, '').replace(/\\/$/, ''), own: !!first, title: link ? '' : title.slice(0, 300), url, quote: flat(words) === first ? '' : words.trim().slice(0, 4000) }
}
// Picked from the menu, it opens the box, so the line can be changed. A Chrome that lets no extension open its box (before
// 127) adds it as it is, and the button says so for a moment.
let picked = null
if (chrome.contextMenus) chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || tab.id === undefined || tab.id < 0) return
  picked = { id: tab.id, at: Date.now(), words: info.menuItemId === 'words' ? String(info.selectionText || '') : '', link: info.menuItemId === 'link' ? info.linkUrl : '' }
  const asItIs = () => {
    const from = picked
    picked = null
    if (!from) return
    about(tab.id, from).then(add).then((r) => {
      if (r.kept) return
      mark(r.ok ? '+1' : '!')
      setTimeout(settle, 2000)
    }).catch(() => {})
  }
  Promise.resolve(chrome.action.openPopup ? chrome.action.openPopup({ windowId: tab.windowId }) : Promise.reject(new Error('no box'))).catch(asItIs)
})
// The button has said how many wait since before the browser was closed.
kept().then((all) => { if (all.length && !waits) { waits = all.length; settle() } }, () => {})
hello().catch(() => {})
if (chrome.tabs && chrome.tabs.onActivated) chrome.tabs.onActivated.addListener(() => { if (Date.now() - greeted > 3000) hello().catch(() => {}) })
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
    hello().then((r) => reply({ ok: r.ok, status: r.status }), () => reply({ ok: false, status: 0 }))
    return true
  }
  // The popup's line: what it begins with, and how many wait already.
  if (m && m.mayorly === 'page') {
    const from = picked && picked.id === m.tab && Date.now() - picked.at < 15000 ? picked : null
    picked = null
    Promise.all([about(m.tab, from).catch(() => null), kept().then((all) => all.length, () => 0)]).then(([page, waiting]) => reply({ page, waiting }))
    return true
  }
  // And the line as it was left, with what goes along.
  if (m && m.mayorly === 'add') {
    add(m.line || {}).then(reply, () => reply({ error: 'That did not work. Try once more.' }))
    return true
  }
  // The popup's switches: what it asks for is done, and what is then so comes back. Null from an app older than them.
  if (m && m.mayorly === 'rules') {
    to('/rules', m.ask || {})
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j) badge(j.off); reply(j) }, () => reply(null))
    return true
  }
  // A video on screen asks for the eye break: the app answers as one begins or ends, or after a while.
  if (m && m.mayorly === 'rest') {
    to('/rest', { rest: m.rest === true })
      .then((r) => (r.ok ? r.json() : { rest: false, none: true }))
      .then((j) => reply(j), () => reply(null))
    return true
  }
  // The stream pages wait for the bell, all of them with one question.
  if (m && m.mayorly === 'bell') {
    bell = bell || ring(m.n).finally(() => { bell = null })
    bell.then((j) => reply(j), () => reply(null))
    return true
  }
  // The stream eye asks, and waits for whether to read the video.
  if (m && m.mayorly === 'stream') {
    const tab = sender.tab ? sender.tab.id + ':' + (sender.frameId || 0) : 'none'
    const off = { armed: false, every: 5000 }
    to('/stream', Object.assign({}, m, { tab, active: !!(sender.tab && sender.tab.active) }))
      .then((r) => (r.ok ? r.json() : off))
      .then((j) => { if (j) badge(j.off); reply(j || off) }, () => reply(off))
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

/** The toolbar button's popup: this page as a task, the triggers, off for a while or on, and feedback to the founder, all through the app on this computer. */
export const POPUP_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Mayorly</title>
<style>
  :root { color-scheme: dark; --void: #0b0d0e; --panel: #14181a; --line: #2a3033; --ink: #edf0f1; --ink2: #9aa3a7; --accent: #f0ae3c; }
  * { box-sizing: border-box; }
  body { margin: 0; width: 340px; padding: 12px 16px; background: var(--void); color: var(--ink); font: 14px/1.45 'Barlow Condensed', 'Barlow', system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 20px; font-weight: 600; letter-spacing: 0.02em; }
  p { margin: 0 0 12px; color: var(--ink2); }
  textarea { width: 100%; min-height: 110px; resize: vertical; padding: 10px; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 0; font: inherit; }
  textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  #add h1 { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  #add h1 label { margin: 0; color: inherit; }
  kbd { padding: 0 6px; border: 1px solid var(--line); color: var(--ink2); font: 500 12px 'Barlow Condensed', system-ui, sans-serif; letter-spacing: 0.02em; }
  #line { min-height: 0; height: 60px; margin-top: 4px; resize: none; }
  .row { display: flex; align-items: center; gap: 12px; margin-top: 8px; }
  #with { flex: 1; min-width: 0; margin: 0; }
  #with span { min-width: 0; line-height: 1.3; }
  #from { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--ink); }
  #with input { flex: none; accent-color: var(--accent); }
  #more { margin: 6px 0 0; font-size: 12px; }
  #put { width: auto; margin-left: auto; padding: 8px 22px; }
  #added { min-height: 1.4em; margin: 6px 0 0; color: var(--ink2); }
  #added.ok { color: var(--accent); }
  #added.bad { color: #f07a6a; }
  #with[hidden], #more[hidden], kbd[hidden] { display: none; }
  #rules { margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--line); }
  label { display: flex; gap: 8px; align-items: center; margin: 10px 0 14px; color: var(--ink2); }
  button { width: 100%; padding: 10px; border: 0; border-radius: 0; background: var(--accent); color: #1a1205; font: 600 15px 'Barlow Condensed', system-ui, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
  #status { min-height: 1.4em; margin: 10px 0 0; color: var(--ink2); }
  #status.ok { color: var(--accent); }
  #status.bad { color: #f07a6a; }
  p.small { margin: 14px 0 0; font-size: 12px; }
  p.note { padding: 8px 10px; border-left: 3px solid #f07a6a; background: var(--panel); color: var(--ink); }
  p.note a { color: var(--accent); }
  details { margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
  details p { margin-top: 6px; }
  summary { font-size: 16px; font-weight: 600; cursor: pointer; }
  summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  #all small { display: block; margin-top: 2px; font-size: 12px; font-weight: 500; letter-spacing: 0.02em; text-transform: none; }
  #rules[hidden] { display: none; }
  .for { display: grid; grid-template-columns: repeat(4, auto); margin: 0 0 10px; border: 1px solid var(--line); }
  .for button { width: auto; padding: 7px 4px; background: transparent; color: var(--ink2); font-size: 13px; font-weight: 500; letter-spacing: 0; text-transform: none; }
  .for button[aria-pressed="true"] { background: var(--ink); color: var(--void); }
  #all { margin: 0 0 10px; }
  #all.on { background: var(--panel); color: var(--ink); box-shadow: inset 0 0 0 1px var(--line); }
  .rule { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px 10px; width: 100%; padding: 6px 0; background: transparent; color: var(--ink); border-top: 1px solid var(--line); font-size: 14px; font-weight: 400; letter-spacing: 0; text-transform: none; text-align: left; }
  .rule small { grid-column: 1; color: var(--accent); font-size: 12px; }
  .rule i { grid-column: 2; grid-row: 1 / span 2; width: 34px; height: 18px; padding: 2px; background: var(--line); }
  .rule i::before { content: ''; display: block; width: 14px; height: 14px; background: var(--ink2); }
  .rule[aria-checked="true"] i { background: var(--accent); }
  .rule[aria-checked="true"] i::before { margin-left: 16px; background: var(--void); }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
</head>
<body>
<p id="app" class="note" role="status" hidden></p>
<section id="add" aria-label="Add to Mayorly">
<h1><label for="line">Add to Mayorly</label><kbd id="key" hidden></kbd></h1>
<textarea id="line" autofocus rows="2" maxlength="500" placeholder="What is there to do?"></textarea>
<div class="row">
<label id="with" hidden><input type="checkbox" id="keep" checked> <span>Keep the address <b id="from"></b></span></label>
<button id="put" type="button">Add</button>
</div>
<p id="more" hidden>All the words you selected go to its notes.</p>
<div id="added" role="status"></div>
</section>
<section id="rules" aria-label="Triggers" hidden>
<h1>What may switch your task</h1>
<p id="how"></p>
<div class="for" id="for" role="group" aria-label="Off for how long"></div>
<button id="all" type="button"></button>
<div id="list"></div>
</section>
<details id="feedback">
<summary>Send feedback</summary>
<p>A bug, an idea, anything. Mayorly on this computer files it for the founder with this site's name, and your account's name and email if you are signed in.</p>
<textarea id="text" aria-label="Your feedback" maxlength="7800" placeholder="What happened, or what would help?"></textarea>
<label><input type="checkbox" id="shot"> Attach a picture of this tab</label>
<button id="send" type="button">Send</button>
<div id="status" role="status"></div>
<p class="small">A page you add goes to Mayorly on this computer as you see it above, and nothing of a page before that. Besides this button, the extension tells Mayorly on this computer when you prompt ChatGPT, Claude or Gemini, and, on stream sites and in Twitch and YouTube players on other sites, each page's title and game, whether it is live, in front or showing an ad, and how big its video is; while a task watches the stream, also a tiny grid of its colours (for GTA 6, two on-off maps of the frame's middle). Mayorly uses this to switch your task and to mute the streams you leave. A YouTube video on screen asks it whether an eye break is on, and is paused until that is over.</p>
</details>
<script src="popup.js"></script>
</body>
</html>
`

export const POPUP_JS = `// Mayorly's popup: this page as a task, the triggers' switches, and feedback: the words, the site's name, and a picture of the tab only when ticked.
// The picture is made no longer than 1600 px on its long edge, as the app's own feedback does.
const text = document.getElementById('text')
const shot = document.getElementById('shot')
const send = document.getElementById('send')
const status = document.getElementById('status')
const say = (msg, kind) => { status.textContent = msg; status.className = kind || '' }
// The line: what it begins with is worked out by the worker (the words selected, else what the page is called), and Enter
// adds it. What goes along to the notes stands under it.
const line = document.getElementById('line')
const put = document.getElementById('put')
const keep = document.getElementById('keep')
const added = document.getElementById('added')
let page = null
let first = ''
const tell = (msg, kind) => { added.textContent = msg; added.className = kind || '' }
const waiting = (n) => (n ? (n === 1 ? 'A line waits' : n + ' lines wait') + ' for Mayorly to run.' : '')
const where = (u) => { try { const x = new URL(u); return (x.host + x.pathname).replace(/^www\\./, '').replace(/\\/$/, '') } catch { return '' } }
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  chrome.runtime.sendMessage({ mayorly: 'page', tab: tabs && tabs[0] ? tabs[0].id : null }, (r) => {
    if (chrome.runtime.lastError || !r) return
    if (r.waiting) tell(waiting(r.waiting))
    page = r.page
    if (!page) return
    document.getElementById('from').textContent = where(page.url)
    document.getElementById('with').hidden = !page.url
    document.getElementById('more').hidden = !page.quote
    // Something typed meanwhile stays.
    if (line.value) return
    first = line.value = page.text
    line.select()
  })
})
put.addEventListener('click', () => {
  const words = line.value.trim()
  if (!words) return tell('Write what there is to do first.', 'bad')
  const at = page && keep.checked ? page : { title: '', url: '' }
  put.disabled = true
  chrome.runtime.sendMessage({ mayorly: 'add', line: { text: words, own: !page || page.own || words !== first.trim(), title: at.title, url: at.url, quote: page ? page.quote : '' } }, (r) => {
    put.disabled = false
    if (chrome.runtime.lastError || !r) return tell('That did not work. Try once more.', 'bad')
    if (r.error) return tell(r.error, 'bad')
    // The next line is another task, and nothing of this page goes with it by itself.
    page = null
    first = line.value = ''
    document.getElementById('with').hidden = true
    document.getElementById('more').hidden = true
    line.focus()
    tell(r.ok ? r.says || 'Added to Mayorly.'
      : r.kept === 'old' ? 'Kept: this Mayorly is too old to take it, and gets it once it is updated.'
      : r.kept === 'off' ? 'Kept: Mayorly is not running, and gets it as soon as it is.'
      : 'Kept: Mayorly could not take it just now, and gets it in a moment.', 'ok')
  })
})
line.addEventListener('keydown', (e) => {
  // The Enter that ends a word of an input method is not ours.
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
  e.preventDefault()
  if (!put.disabled) put.click()
})
// The key that opens this box, as this browser has it.
if (chrome.commands) chrome.commands.getAll((all) => {
  const c = (all || []).find((x) => x.name === '_execute_action')
  if (!c || !c.shortcut) return
  const k = document.getElementById('key')
  k.textContent = c.shortcut
  k.hidden = false
})
// The triggers: which go, and for how long one that is turned off stays off. The app has them, so this only asks and shows.
const rules = document.getElementById('rules')
const all = document.getElementById('all')
const FOR = [['15 min', 15], ['1 hour', 60], ['3 hours', 180], ['Until I turn it on', null]]
let min = 60
// With no switches to show (the app is not running, or is older than them), feedback stands open. The cursor stays in the
// line above unless somebody opened it by hand.
const feedback = document.getElementById('feedback')
feedback.addEventListener('toggle', () => { if (feedback.open && document.activeElement !== line) text.focus() })
const ask = (what) => chrome.runtime.sendMessage({ mayorly: 'rules', ask: what }, (r) => {
  if (!chrome.runtime.lastError && r) show(r)
  else if (rules.hidden) feedback.open = true
})
const off = () => (min === null ? { on: false } : { on: false, min })
const lengths = () => document.getElementById('for').replaceChildren(...FOR.map(([name, m]) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = name
  b.setAttribute('aria-pressed', String(min === m))
  b.addEventListener('click', () => { min = m; lengths() })
  return b
}))
const show = (r) => {
  const had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.rule : null
  rules.hidden = false
  document.getElementById('how').textContent = 'Just watching? Turn one off, or all of them, for:'
  all.replaceChildren(r.off ? 'Turn them on' : 'Turn all off')
  if (r.key) {
    const k = document.createElement('small')
    k.textContent = r.key + ', in any window'
    all.append(k)
  }
  all.className = r.off ? '' : 'on'
  all.onclick = () => ask(r.off ? { on: true } : off())
  document.getElementById('list').replaceChildren(...r.triggers.map((t) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'rule'
    b.dataset.rule = t.id
    b.setAttribute('role', 'switch')
    b.setAttribute('aria-checked', String(t.on))
    const name = document.createElement('span')
    name.textContent = t.name
    b.append(name, document.createElement('i'))
    if (t.says) {
      const s = document.createElement('small')
      s.textContent = t.says
      b.append(s)
    }
    b.addEventListener('click', () => ask(Object.assign({ id: t.id }, t.on ? off() : { on: true })))
    return b
  }))
  const again = had && document.querySelector('[data-rule="' + had + '"]')
  if (again) again.focus()
}
lengths()
ask({})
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
    ? 'The Mayorly app is not running on this computer. What you add here waits until it is. Open it, or get it at '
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
