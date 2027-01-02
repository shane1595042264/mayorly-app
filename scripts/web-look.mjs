#!/usr/bin/env node
/**
 * Opens Mayorly's pages in a browser that is running with --remote-debugging-port and has a window, waits for what has to be
 * on them, takes a picture of each, and fails for anything a page itself says is wrong, and for anything to press that lies
 * where an iPhone Duo has its clock, its camera or its fold. Then it works the app by keys alone, as a keyboard presses them:
 * what the browser itself makes of a key is in no test of ours. No package: Node's own fetch and WebSocket speak Chrome's
 * protocol. scripts/web-open.sh runs it on GitHub, beside the server's own image.
 *
 *   node scripts/web-look.mjs <port> <address> <folder for the pictures>
 *   node scripts/web-look.mjs <port> <address> <folder> --offline     the server is gone, and it opens all the same
 *
 * It goes by the page's own clock and waits as long as that takes: Chrome's --virtual-time-budget runs ahead of what a page
 * asks the browser itself, a lock or its service worker, and dumped a page that had not begun yet.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [port, at, out, offline] = process.argv.slice(2)
if (!out) throw new Error('node scripts/web-look.mjs <port> <address> <folder> [--offline]')
mkdirSync(out, { recursive: true })

/** What a first visit may weigh, as it is sent: the page, its script, its styles, its fonts and its pictures. */
const MOST_KB = 720
const WAIT_MS = 45_000

const PHONE = [390, 844]
const COMPUTER = [1440, 900]
/** An iPhone Duo's three shapes, and what each takes at its edges, as one in the simulator told a page. */
const CLOSED = [466, 678, { right: 84, bottom: 34 }]
const OPEN = [951, 669, { right: 84, bottom: 34 }]
const UPRIGHT = [669, 951, { top: 82, bottom: 34 }]
/** Name, size, address, and words that have to be on it. `first` last: from then on this browser knows Mayorly. */
const LOOKS = offline
  ? [['offline', PHONE, '/app/', /Ledgers|Capture a task/]]
  : [
      ['home', COMPUTER, '/', /The only to-do app\s+you will ever need[\s\S]*Put it on the timer/],
      ['home-phone', PHONE, '/', /The only\s+to-do\s+app\s+you will ever need/],
      ['computer', COMPUTER, '/app/?demo&tab=calendar', /Calendar/],
      ['phone', PHONE, '/app/?demo', /Capture a task|Ledgers/],
      ['duo-closed', CLOSED, '/app/?demo', /Pause[\s\S]*Couch/],
      // The desk on the left page, the ledgers on the right one.
      ['duo-open', OPEN, '/app/?demo', /Pause[\s\S]*Recently added/],
      ['duo-upright', UPRIGHT, '/app/?demo', /Pause[\s\S]*Couch/],
      ['first', PHONE, '/app/', /Bring your tasks with you|Start fresh/],
    ]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const target = async () => {
  // A runner that has much to do takes its time to start a browser: a minute.
  for (let i = 0; i < 300; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => [])
    const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
    if (page) return page.webSocketDebuggerUrl
    await sleep(200)
  }
  throw new Error(`no browser on port ${port}`)
}

const ws = new WebSocket(await target())
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('the browser would not talk')) })
let n = 0
const waits = new Map()
const heard = new Map()
const on = (event, fn) => heard.set(event, fn)
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (!m.id) return heard.get(m.method)?.(m.params)
  const { ok, no } = waits.get(m.id)
  waits.delete(m.id)
  if (m.error) no(new Error(m.error.message))
  else ok(m.result)
}
const ask = (method, params = {}) => new Promise((ok, no) => { waits.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params })) })
const value = async (expression) => (await ask('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value

/** What the page says is wrong with it, and what it took. */
let wrong = []
let bytes = 0
on('Runtime.exceptionThrown', (p) => wrong.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
on('Log.entryAdded', ({ entry }) => { if (entry.level === 'error' && (!offline || entry.source === 'security')) wrong.push(`${entry.text} ${entry.url ?? ''}`) })
on('Network.loadingFinished', (p) => { bytes += p.encodedDataLength })
for (const area of ['Page', 'Runtime', 'Log', 'Network']) await ask(`${area}.enable`)

/** What one can press that reaches into the room the device takes at a side, or lies across the fold of one that is open. */
const inTheWay = ({ left = 0, right = 0 } = {}) => `(() => {
  const two = matchMedia('(min-width: 900px) and (min-height: 480px)').matches
  return [...document.querySelectorAll('button, a, input, textarea, [role=tab]')].filter((e) => {
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    return r.left < ${left} - 1 || r.right > innerWidth - ${right} + 1 || (two && r.left < innerWidth / 2 - 1 && r.right > innerWidth / 2 + 1)
  }).map((e) => (e.getAttribute('aria-label') ?? e.innerText ?? e.tagName).slice(0, 50))
})()`

/** The clock and its task in one card, all of the figures inside it, and the buttons where they are as the block is paused and goes on (MAYOR-215). */
const oneCard = `(async () => {
  const at = (q) => document.querySelector(q)?.getBoundingClientRect()
  const holds = () => {
    const [card, clock, task, under] = ['.now', '.now .clock', '.now .task', '.controls'].map(at)
    return !!card && !!clock && !!task && !!under && clock.right <= card.right && clock.bottom <= task.top && task.bottom <= card.bottom && under.top >= card.bottom ? under.top : 0
  }
  const before = holds()
  for (let i = 0; i < 2; i++) { document.querySelector('.controls .primary').click(); await new Promise((r) => setTimeout(r, 600)) }
  return before > 0 && holds() === before
})()`

for (const [name, [width, height, insets], path, words] of LOOKS) {
  wrong = []
  bytes = 0
  await ask('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await ask('Emulation.setSafeAreaInsetsOverride', { insets: insets ?? {} })
  await ask('Page.navigate', { url: at + path })
  const until = Date.now() + WAIT_MS
  let text = ''
  while (Date.now() < until && !words.test(text)) {
    await sleep(250)
    text = (await value('document.body?.innerText ?? ""').catch(() => '')) ?? ''
  }
  const kb = Math.round(bytes / 1024)
  // What comes in after the words, fonts and an animation's end, is on the picture too.
  await sleep(1500)
  writeFileSync(join(out, `${name}.png`), Buffer.from((await ask('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  if (!words.test(text)) throw new Error(`${name}: ${words} is not on it after ${WAIT_MS / 1000} s, but: ${text.slice(0, 600) || 'nothing at all'}\n${wrong.join('\n')}`)
  if (wrong.length) throw new Error(`${name}: the page says that something is wrong:\n${wrong.join('\n')}`)
  if (await value('document.documentElement.scrollWidth > innerWidth + 1')) throw new Error(`${name}: it is wider than its window`)
  if (path.startsWith('/app/')) {
    const there = await value(inTheWay(insets))
    if (there.length) throw new Error(`${name}: under the clock and the camera, or on the fold: ${there.join(' | ')}`)
  }
  if (path === '/app/?demo' && !(await value(oneCard))) throw new Error(`${name}: the timer and its task are not in one card, or the buttons under it moved`)
  if (path === '/app/?demo&tab=calendar') {
    // The first of them with nothing kept from before.
    if (kb > MOST_KB) throw new Error(`the first visit takes ${kb} KB, and ${MOST_KB} is the most: something heavy came into the first script (src/phone/weight.test.ts, vite.icons.ts)`)
    console.log(`a first visit takes ${kb} KB`)
  }
  console.log(`${name} opens`)
}

/** The key goes down, and up again unless it is held. What a letter writes goes with it, as from a keyboard. */
const VK = { Enter: 13, Escape: 27 }
const send = (type, key) => {
  const code = /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key
  const text = key === 'Enter' ? '\r' : key.length === 1 ? key : undefined
  return ask('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: VK[key] ?? key.toUpperCase().charCodeAt(0), ...(type === 'keyDown' && text ? { text } : {}) })
}
const down = (key) => send('keyDown', key)
const up = (key) => send('keyUp', key)
const press = async (key) => { await down(key); await up(key) }
/** Until the page says yes to it, or `no` is what went wrong. */
async function until(expression, no) {
  for (const end = Date.now() + 10_000; !(await value(`!!(${expression})`).catch(() => false)); await sleep(100)) if (Date.now() > end) throw new Error(`by keys: ${no}`)
}

if (!offline) {
  wrong = []
  await ask('Emulation.setFocusEmulationEnabled', { enabled: true })
  await ask('Emulation.setDeviceMetricsOverride', { width: COMPUTER[0], height: COMPUTER[1], deviceScaleFactor: 1, mobile: false })
  await ask('Emulation.setSafeAreaInsetsOverride', { insets: {} })
  await ask('Page.navigate', { url: `${at}/app/?demo` })
  await until(`/Recently added/.test(document.body?.innerText ?? '')`, 'the page did not come')
  // J held and a number: so many rows down.
  await down('j')
  await until(`document.querySelector('.key-number')`, 'no numbers beside the rows')
  await press('4')
  await up('j')
  await until(`[...document.querySelectorAll('.stage:not(.stage-desk) .row')].indexOf(document.querySelector('[data-key-row]')) === 3`, 'J held and 4 is not the fourth row')
  // A letter on everything, a field by its cursor, and Enter: the event is there once, and its form is gone for good.
  await press('3')
  await until(`document.querySelector('.stage[data-place=calendar] .cal')`, '3 is not the calendar')
  await sleep(800)
  await press('f')
  const letters = `[...document.querySelectorAll('button')].find((b) => /New event/.test(b.ariaLabel ?? b.textContent) && b.ariaKeyShortcuts)?.ariaKeyShortcuts`
  await until(letters, 'F puts no letter on New event')
  for (const k of (await value(letters)).split(' ')) await press(k)
  await until(`document.activeElement?.id === 'cal-title'`, 'the form of a new event has no cursor in its title')
  await ask('Input.insertText', { text: 'Call the lamp shop' })
  await press('Enter')
  await until(`/Added Call the lamp shop/.test(document.querySelector('.toast')?.textContent ?? '')`, 'Enter did not add the event')
  await sleep(800)
  writeFileSync(join(out, 'keys.png'), Buffer.from((await ask('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  if (await value(`!!document.querySelector('#cal-title')`)) throw new Error('by keys: the Enter that added the event opened the form again')
  if (wrong.length) throw new Error(`by keys: the page says that something is wrong:\n${wrong.join('\n')}`)
  console.log('it goes by keys')
}

if (!offline) {
  // It is kept for a visit with no network, and the way in is not asked for twice: the home page goes on to the tasks here.
  if (!(await value(`Promise.race([navigator.serviceWorker.ready.then(() => caches.keys()).then((k) => k.length > 0), new Promise((r) => setTimeout(r, ${WAIT_MS}, false))])`))) throw new Error('nothing is kept for a visit with no network')
  await value(`localStorage.setItem('mayorly.welcome', localStorage.getItem('mayorly.welcome') ?? 'done')`)
  await ask('Page.navigate', { url: `${at}/` })
  for (const until = Date.now() + WAIT_MS; !(await value('location.pathname').catch(() => ''))?.startsWith('/app/');) {
    if (Date.now() > until) throw new Error('the home page does not go on to the tasks of somebody who has them here')
    await sleep(250)
  }
  console.log('the home page goes on to the tasks')
}
ws.close()
