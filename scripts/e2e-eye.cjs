// A stream's sound and the desk, for real: the extension's own files in a real Chromium, and behind them the door they knock at and
// the rule, as Mayorly has them (e2e-eye.mjs puts them together and starts this). The page stands in for Twitch's, its player as slow
// as a real one. Nothing shows, nothing is heard, and the Mayorly of whoever runs it is left alone: other ports, another home.
//
// Each room is a browser of its own with one desk, and all of them go at once, since what takes long is waiting.
const { app, BrowserWindow, session } = require('electron')
const http = require('node:http')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const [bundle, folder] = process.argv.slice(-2)
app.setPath('userData', join(folder, 'electron'))
app.commandLine.appendSwitch('use-mock-keychain')
// Chrome's own clock for a page nobody sees: after this long once a minute, where Chrome waits for five.
app.commandLine.appendSwitch('enable-features', 'IntensiveWakeUpThrottling:grace_period_seconds/5')
if (app.dock) app.dock.hide()

// Every server the door opens, so that it can go as it does when Mayorly goes: with whoever waits there.
const servers = new Set()
const create = http.createServer
http.createServer = (...a) => {
  const s = create(...a)
  servers.add(s)
  return s
}
const lines = (globalThis.MAYORLY_LINES = [])
const { App, streamRule, watchAgents, extensionFiles, EYE, IN_THE_STORE } = require(bundle)

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const FILM = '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'
const PAGE = `<!doctype html><meta charset="utf-8"><title>someone - Twitch</title><body style="margin:0">
<video loop playsinline style="display:block;width:1280px;height:720px"></video>
<a data-a-target="stream-game-link">Just Chatting</a><button data-a-target="player-mute-unmute-button">Mute</button>
<script>
  // As Twitch's player: each press of its mute button is written down for the site's next page, which begins by it; where the
  // browser refuses it its sound as it begins, it goes without; and its button is a moment ahead of the sound.
  const v = document.querySelector('video')
  let muted = /true/.test(localStorage.getItem('video-muted') || '')
  window.sound = []
  const note = () => sound.push([Date.now(), v.muted || v.volume === 0, v.paused])
  v.addEventListener('volumechange', note)
  v.addEventListener('pause', note)
  v.addEventListener('play', note)
  document.querySelector('button').onclick = () => {
    muted = !muted
    localStorage.setItem('video-muted', JSON.stringify({ default: muted }))
    const to = muted
    // Its own work, which goes on where nobody sees the page: a timer of the page would come once a minute there.
    later.onmessage = () => (v.muted = to)
    later.postMessage(50)
  }
  const later = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data)'])))
  v.muted = muted
  v.src = 'data:video/webm;base64,${FILM}'
  v.play().catch(() => {
    muted = v.muted = true
    return v.play()
  })
</script>`

// A film on YouTube in a tab of its own, which stands until somebody presses on its picture.
const WORK = `<!doctype html><meta charset="utf-8"><title>How to mend a tap - YouTube</title><body style="margin:0">
<video loop playsinline style="display:block;width:1280px;height:720px" src="data:video/webm;base64,${FILM}"></video><button class="ytp-mute-button">Mute</button>
<script>
  const v = document.querySelector('video')
  v.onclick = () => (v.paused ? v.play() : v.pause())
  document.querySelector('button').onclick = () => (v.muted = !v.muted)
</script>`

let rooms = 0
// What is to be seen of each of them, for a check that did not hold.
const seen = new Map()
// What there was where an extension had to be loaded twice.
const again = []
/**
 * A browser with one stream in it, a desk on the stream's task, and the extension between them: this one, or one of those the
 * store has given out. `free`: the browser knows the site as one that is listened to, and gives its pages their sound from their
 * first moment, as Chrome does then.
 */
async function room({ ext = null, hidden = false, touch = true, real = null, free = false } = {}) {
  const n = ++rooms
  const began = Date.now()
  const port = 47800 + Math.floor(Math.random() * 1500) + n * 1500
  const desk = new App(streamRule)
  let close = null
  let posts = 0
  let last = 0
  const open = () => {
    desk.start()
    globalThis.MAYORLY_PORT = port
    const before = new Set(servers)
    const end = watchAgents(() => {}, (p) => (posts++, (last = Date.now()), desk.rule.onStream(p)), {
      pair: async () => true, heard: () => {}, rules: () => ({ off: false }), capture: () => '', feedback: async () => ({}), team: async () => null,
      rest: (_, answer) => {
        const t = setTimeout(() => answer({ rest: false }), 20_000)
        return () => clearTimeout(t)
      },
      bell: (knows, answer) => desk.rule.bell(knows, answer),
    })
    const mine = [...servers].filter((s) => !before.has(s))
    close = () => {
      end()
      for (const s of mine) s.closeAllConnections()
      desk.stop()
    }
  }
  open()
  const ses = session.fromPartition(`persist:room${n}`)
  // What the extension's worker says for itself, and whether there is one: for when nothing is heard of it.
  const said = []
  ses.serviceWorkers.on('console-message', (_, m) => said.push(String(m.message).slice(0, 200)))
  if (!real) ses.protocol.handle('https', (q) => new Response(new URL(q.url).hostname === 'www.youtube.com' ? WORK : PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  const dir = join(folder, `extension${n}`)
  let loaded = false
  mkdirSync(dir, { recursive: true })
  const load = async (older) => {
    const files = extensionFiles(EYE, '')
    if (older) {
      files['stream-eye.js'] = older.eye
      files['background.js'] = older.background
      files['manifest.json'] = files['manifest.json'].replace(/"version": "[^"]+"/, `"version": "${older.version}"`)
    }
    // Chrome tells an extension that it was updated, and Electron does not: told here, and all that comes of it is its own.
    if (loaded) files['background.js'] = files['background.js'].replace('chrome.runtime.onInstalled.addListener(', '((f) => (chrome.runtime.onInstalled.addListener(f), setTimeout(() => f({ reason: "update" }), 50)))(')
    loaded = true
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text.replaceAll('47731', String(port)))
    await ses.extensions.loadExtension(dir)
  }
  await load(ext)
  const win = new BrowserWindow({ show: false, width: 1400, height: 900, paintWhenInitiallyHidden: !hidden, webPreferences: { session: ses, autoplayPolicy: free ? 'no-user-gesture-required' : 'document-user-activation-required' } })
  win.webContents.setAudioMuted(true)
  const page = win.webContents
  const click = async () => {
    for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x: 1340, y: 800, button: 'left', clickCount: 1 })
    await wait(50)
  }
  // Whether the page believes that its window is in front, though nobody sees it.
  const front = async (enabled) => {
    if (!page.debugger.isAttached()) page.debugger.attach('1.3')
    await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled })
  }
  desk.go(desk.stream)
  // Its ads are its own business here: they would switch the desk in the middle of it.
  if (real) desk.act({ type: 'settings/update', patch: { autoSwitch: { ...desk.state.settings.autoSwitch, streamAd: false, streamDeath: false } } })
  // YouTube loads itself once more as it comes up, which ends the first load.
  const openIt = () => page.loadURL(real ?? 'https://www.twitch.tv/someone')
  await openIt().catch((err) => {
    if (!real) return wait(2000).then(openIt)
    console.log(String(err).slice(0, 200))
  })
  // The film, the biggest there is, and each change of its sound, as the stand-in keeps them for itself.
  const has = () => page.executeJavaScript(`(() => {
      const all = [...document.querySelectorAll('video')].filter((x) => !x.paused && x.readyState > 1 && x.videoWidth)
      const v = all.sort((a, b) => b.clientWidth - a.clientWidth)[0]
      if (!v) return false
      if (window.v !== v) {
        window.v = v
        window.sound = [[Date.now(), v.muted || v.volume === 0, v.paused]]
        for (const k of ['volumechange', 'pause', 'play']) v.addEventListener(k, () => sound.push([Date.now(), v.muted || v.volume === 0, v.paused]))
      }
      return true
    })()`)
  if (real) {
    for (let i = 0; i < 60 && !(await has()); i++) {
      // One that waits for somebody to start it.
      if (i % 12 === 8) for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x: 500, y: 350, button: 'left', clickCount: 1 })
      await wait(500)
    }
    await click()
    await wait(1500)
    // Its own button, pressed as a person does, where the page began silent.
    if (await page.executeJavaScript('v.muted || v.volume === 0')) {
      const at = await page.executeJavaScript(`(() => { const b = document.querySelector('[data-a-target="player-mute-unmute-button"], .ytp-mute-button'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
      if (at) {
        page.sendInputEvent({ type: 'mouseMove', ...at })
        for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 })
        await wait(1000)
      }
    }
  } else if (touch) {
    await click()
    // Its sound, asked for before that click, was refused: now by its button, as the person would. And on with it, since Chrome
    // stops a silent one that began where nobody sees it.
    await page.executeJavaScript("if (v.muted) document.querySelector('button').click(); v.play()", true)
  }
  const now = () => page.executeJavaScript('({ silent: v.muted || v.volume === 0, paused: v.paused, hidden: document.hidden, sound })')
  /** Waits until it is silent, or heard. How long that took from `from` on, by the page's own clock, or null where it did not come. */
  const until = async (silent, most, from = Date.now()) => {
    for (;;) {
      const s = await now()
      if (s.silent === silent && !s.paused) {
        const at = s.sound.filter((x) => x[1] === silent).at(-1)?.[0] ?? from
        return Math.max(0, at - from)
      }
      if (Date.now() - from > most) return null
      await wait(15)
    }
  }
  /** Another page of that site, opened by hand in this browser just now: whether it begins silent. */
  const next = async (url = 'https://www.twitch.tv/another') => {
    const w = new BrowserWindow({ show: false, width: 1400, height: 900, webPreferences: { session: ses, autoplayPolicy: 'no-user-gesture-required' } })
    w.webContents.setAudioMuted(true)
    await w.loadURL(url).catch(() => {})
    const begins = () => w.webContents.executeJavaScript(`(() => { const v = [...document.querySelectorAll('video')].filter((x) => !x.paused && x.readyState > 1).sort((a, b) => b.clientWidth - a.clientWidth)[0]; return v ? v.muted || v.volume === 0 : null })()`)
    for (let i = 0; i < 40 && (await begins()) === null; i++) await wait(250)
    await wait(real ? 2500 : 400)
    const silent = await begins()
    w.destroy()
    return silent
  }
  /** A second tab, with that film in it. `play` is the person who comes to it and presses on its picture. */
  const film = async () => {
    const w = new BrowserWindow({ show: false, width: 1400, height: 900, webPreferences: { session: ses, autoplayPolicy: 'document-user-activation-required' } })
    w.webContents.setAudioMuted(true)
    await w.loadURL('https://www.youtube.com/watch?v=tap')
    w.webContents.debugger.attach('1.3')
    return {
      play: async () => {
        await w.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
        await wait(400)
        for (const type of ['mouseDown', 'mouseUp']) w.webContents.sendInputEvent({ type, x: 640, y: 360, button: 'left', clickCount: 1 })
      },
      now: () => w.webContents.executeJavaScript('({ silent: v.muted || v.volume === 0, paused: v.paused })'),
    }
  }
  const go = async (id, silent, most) => {
    const from = Date.now()
    desk.go(id)
    return until(silent, most, from)
  }
  await wait(3000)
  const why = async () => `after ${Math.round((Date.now() - began) / 1000)} s: ${posts} words of the extension were heard, the last ${last ? `${((Date.now() - last) / 1000).toFixed(1)} s ago` : 'never'}; its script is ${(await page.executeJavaScript("document.documentElement.getAttribute('data-mayorly-eye') !== null")) ? 'in the page' : 'NOT in the page'}, its worker ${Object.keys(ses.serviceWorkers.getAllRunning()).length ? 'runs' : 'does NOT run'}${said.length ? `, and said: ${said.slice(-3).join(' / ')}` : ''}${(await page.executeJavaScript("document.documentElement.getAttribute('data-mayorly-trace')").then((x) => x && ` | ${x}`)) ?? ''}`
  seen.set(n, why)
  // Nothing below says anything of an extension that is not there yet: on a computer with too much to do its worker takes its time.
  // In Electron the very first one may never come up, or its script after the page: then it is loaded once more, as one turns it
  // off and on, and the result says so.
  for (let i = 1; i <= 600 && !posts; i++) {
    await wait(100)
    if (i % 150) continue
    const was = await why().catch(() => 'its page is gone')
    lines.push(`[check] room ${n} heard nothing of the extension, so it is loaded again: ${was}`)
    again.push(was)
    await load(ext)
  }
  if (!posts) throw new Error('nothing was heard of the extension')
  return { desk, page, win, ses, now, until, click, load, front, next, film, has, wait, leave: (most) => go(desk.alpha, true, most), back: (most) => go(desk.stream, false, most), update: async (ms) => { close(); await wait(ms); open() }, end: () => close() }
}

const SOON = 1000
const secs = (ms) => (ms === null ? 'never' : `${(ms / 1000).toFixed(2)} s`)
const worst = (list) => (list.includes(null) ? null : Math.max(...list))

const checks = {
  'goes quiet as the desk leaves, and is heard as it comes back': async (need) => {
    const r = await room({ free: true })
    need(!(await r.now()).silent, 'the stream could not be heard to begin with')
    const quiet = []
    const heard = []
    for (let i = 0; i < 5; i++) {
      quiet.push(await r.leave(SOON))
      await wait(300 + 200 * i)
      heard.push(await r.back(SOON))
      await wait(300 + 200 * i)
    }
    need(worst(quiet) !== null && worst(heard) !== null, `quiet after ${quiet.map(secs)}, heard after ${heard.map(secs)}`)
    // Back before the mute was even there: whichever word comes last, it is heard in the end and stays so. On a computer that
    // stands still every now and then both words take longer, so the time there is for it goes by how long this one does.
    for (const away of [5, 30, 120, 400]) {
      r.desk.go(r.desk.alpha)
      await wait(away)
      const from = Date.now()
      r.desk.go(r.desk.stream)
      await wait(700)
      if ((await r.now()).silent) {
        const late = await r.until(false, SOON + 10 * still, from)
        need(late !== null, `silent ${secs(Date.now() - from)} after the desk was back, which it was after ${away} ms`)
        lines.push(`[check] back after ${away} ms it was heard ${secs(late)} later`)
        await wait(700)
      }
      const s = await r.now()
      need(!s.silent && !s.paused, `${s.paused ? 'stopped' : 'silent again'}, though the desk was back after ${away} ms`)
    }
    // The person comes to the page itself: its window in front puts the desk on the stream, and the sound is there by then.
    await r.leave(SOON)
    await wait(800)
    const from = Date.now()
    await r.front(true)
    const front = await r.until(false, 1500, from)
    need(front !== null && r.desk.on() === 'Stream watch', `brought to the front: heard after ${secs(front)}, the desk on ${r.desk.on()}`)
    await wait(600)
    need(!(await r.now()).silent, 'silent again after it was brought to the front')
    await r.front(false)
    await wait(300)
    // Another page opened while this one is muted: the site kept nothing of it, and it begins heard.
    await r.leave(SOON)
    need((await r.next()) === false, 'a page opened while this one was muted begins silent')
    need((await r.now()).silent, 'heard as another page was opened')
    // Loaded anew while muted. The site knows nothing of that, so it begins with its sound and is quiet again at once.
    r.page.reload()
    await wait(3000)
    const s = await r.now()
    need(s.silent, 'heard after a reload while the desk was elsewhere')
    const loud = s.sound.reduce((sum, [at, silent, paused], i) => sum + (silent || paused ? 0 : (s.sound[i + 1]?.[0] ?? Date.now()) - at), 0)
    need(loud > 0, 'silent from the start after a reload: then this shows nothing of who silenced it')
    need(loud < 600, `heard for ${secs(loud)} after a reload while the desk was elsewhere`)
    const after = await r.back(SOON)
    need(after !== null, 'not heard again after a reload')
    r.end()
    return `quiet ${secs(worst(quiet))} after the switch at most, heard ${secs(worst(heard))}, five times; never silent on a quick return; heard ${secs(front)} after its window came to the front, ${secs(after)} after a reload, before which it let out ${secs(loud)}; a page opened meanwhile begins heard`
  },
  'the same on a page nobody sees, for a while, and through an update of Mayorly': async (need) => {
    const r = await room({ hidden: true })
    need((await r.now()).hidden, 'the page is not hidden')
    const quiet = await r.leave(SOON)
    need(quiet !== null, 'did not go quiet')
    await wait(4000)
    // Gone for five seconds, and it remembers nothing of whom it had muted.
    await r.update(5000)
    // Silent for so long that Chrome lets the page's own timers go once a minute.
    await wait(28_000)
    const heard = await r.back(SOON)
    need(heard !== null, 'not heard again after an update of Mayorly')
    await wait(1000)
    const again = await r.leave(SOON)
    need(again !== null, 'did not go quiet after that')
    r.end()
    return `quiet after ${secs(quiet)}; heard ${secs(heard)} after the switch back, with Mayorly updated meanwhile; quiet again after ${secs(again)}`
  },
  'left by Option+Q with its page in front, and its tab only passed over': async (need) => {
    const r = await room({ free: true })
    await r.front(true)
    await wait(1200)
    need(r.desk.on() === 'Stream watch', `to begin with the desk was on ${r.desk.on()}`)
    const quiet = []
    const heard = []
    for (let i = 0; i < 3; i++) {
      // Option goes down in the page, which hears of it; the list comes up and takes the keyboard; it closes, and the page has it back.
      r.page.sendInputEvent({ type: 'keyDown', keyCode: 'Alt', modifiers: ['alt'] })
      await wait(60)
      await r.front(false)
      await wait(140)
      const from = Date.now()
      r.desk.go(r.desk.alpha)
      r.desk.gaveBack = Date.now()
      await r.front(true)
      r.page.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' })
      quiet.push(await r.until(true, SOON, from))
      await wait(1500)
      need(r.desk.on() === 'alpha' && (await r.now()).silent, `time ${i + 1}: a second and a half after it was left the desk is on ${r.desk.on()}, ${(await r.now()).silent ? 'silent' : 'heard'}`)
      heard.push(await r.back(SOON))
      await wait(1200)
    }
    need(worst(quiet) !== null && worst(heard) !== null, `quiet after ${quiet.map(secs)}, heard after ${heard.map(secs)}`)
    await r.front(false)
    await r.leave(SOON)
    // Ctrl+Tab goes through the tabs, and this one is in front on the way.
    await wait(1500)
    for (const ms of [80, 250]) {
      await r.front(true)
      await wait(ms)
      await r.front(false)
      await wait(1200)
      need(r.desk.on() === 'alpha' && (await r.now()).silent, `its tab in front for ${ms} ms put the desk on ${r.desk.on()}`)
    }
    r.end()
    return `quiet ${secs(worst(quiet))} after the switch at most and heard ${secs(worst(heard))}, three times, and nothing switched back; passed over in 80 and 250 ms it stayed away`
  },
  'a film somebody plays at work keeps its sound': async (need) => {
    const r = await room({ free: true })
    const tap = await r.film()
    await wait(1500)
    need((await r.leave(SOON)) !== null, 'the stream did not go quiet')
    await wait(2500)
    await tap.play()
    await wait(3500)
    const film = await tap.now()
    need(!film.paused && !film.silent, `the film: ${JSON.stringify(film)}`)
    need((await r.now()).silent && r.desk.on() === 'alpha', `the stream is ${(await r.now()).silent ? 'silent' : 'heard'}, the desk on ${r.desk.on()}`)
    need((await r.back(SOON)) !== null, 'the stream was not heard again')
    r.end()
    return 'heard from its first moment on, with the stream silent beside it, and the stream heard again after'
  },
  'where the browser gives no sound to a page nobody has touched': async (need) => {
    const r = await room({ touch: false })
    // As it is after a browser started again with a stream that Mayorly had muted.
    await r.page.executeJavaScript("sessionStorage.setItem('mayorly-muted', '1')")
    r.desk.go(r.desk.alpha)
    await wait(300)
    r.page.reload()
    await wait(3000)
    r.desk.go(r.desk.stream)
    await wait(1500)
    const s = await r.now()
    need(!s.paused, 'the stream stopped, since the browser refused its sound')
    need(s.silent, 'it was heard without a click: the browser did not refuse, so this shows nothing')
    const from = Date.now()
    await r.click()
    const heard = await r.until(false, 1500, from)
    need(heard !== null, 'not heard after the click')
    r.end()
    return `it plays on, silent, and is heard ${secs(heard)} after the first click`
  },
}

// Each of those people may still have from the store, and as the new one takes its place.
for (const older of IN_THE_STORE) {
  checks[`with the extension ${older.version} of the store, and as the new one takes its place`] = async (need) => {
    const r = await room({ ext: older })
    const quiet = [await r.leave(2500)]
    await wait(1500)
    const heard = [await r.back(4000)]
    await wait(1500)
    quiet.push(await r.leave(2500))
    await r.update(3000)
    await wait(6000)
    heard.push(await r.back(6500))
    need(worst(quiet) !== null && worst(heard) !== null, `quiet after ${quiet.map(secs)}, heard after ${heard.map(secs)}`)
    await wait(1500)
    need((await r.leave(2500)) !== null, 'did not go quiet before the new extension')
    await wait(500)
    const old = await r.page.executeJavaScript("document.documentElement.getAttribute('data-mayorly-eye')")
    await r.load()
    await wait(3000)
    const copy = await r.page.executeJavaScript("document.documentElement.getAttribute('data-mayorly-eye')")
    need(copy !== old, 'the new extension did not put its script into the open page')
    need((await r.now()).silent, 'heard as the extension was replaced')
    const now = [await r.back(SOON)]
    await wait(600)
    now.push(await r.leave(SOON))
    need(worst(now) !== null, `with the new extension in the page: ${now.map(secs)}`)
    r.end()
    return `quiet ${secs(worst(quiet))} at most, heard ${secs(worst(heard))}, an update of Mayorly in between; ${secs(worst(now))} once the new one is in`
  }
}

// A real page, by hand alone: EYE_REAL=https://www.twitch.tv/somebody, EYE_NEXT=another page of it, EYE_EXT=1.18.0 for that one of
// the store's extensions, EYE_STRICT=1 for a browser that gives no page its sound before a click. Nothing of it is heard or kept.
const STORE = IN_THE_STORE.find((x) => x.version === process.env.EYE_EXT) ?? null
if (process.env.EYE_REAL) {
  for (const k of Object.keys(checks)) delete checks[k]
  checks[`on ${process.env.EYE_REAL}`] = async (need) => {
    const r = await room({ real: process.env.EYE_REAL, ext: STORE, free: !process.env.EYE_STRICT })
    const at = await r.now()
    need(!at.silent && !at.paused, `it could not be heard to begin with: ${JSON.stringify(at).slice(0, 200)}`)
    let extra = ''
    const quiet = []
    const heard = []
    for (let i = 0; i < 5; i++) {
      quiet.push(await r.leave(3500))
      await wait(2500)
      heard.push(await r.back(3500))
      await wait(2500)
    }
    need(worst(quiet) !== null && worst(heard) !== null, `quiet after ${quiet.map(secs)}, heard after ${heard.map(secs)}`)
    for (const away of [5, 120, 500]) {
      r.desk.go(r.desk.alpha)
      await wait(away)
      r.desk.go(r.desk.stream)
      // One of the store's may ask for itself alone, every two seconds while it holds a mute.
      await wait(STORE ? 4000 : 2000)
      need(!(await r.now()).silent, `silent, though the desk was back after ${away} ms`)
    }
    // The next page somebody opens there, while this one is muted.
    if (!STORE) {
      await r.leave(3500)
      await wait(1000)
      need((await r.next(process.env.EYE_NEXT || process.env.EYE_REAL)) === false, 'a page opened while this one was muted begins silent')
      need((await r.now()).silent, 'heard as another page was opened')
      need((await r.back(3500)) !== null, 'not heard again after that')
      await wait(1500)
      // Loaded anew while the desk is elsewhere, as after a browser started again.
      await r.leave(3500)
      r.page.reload()
      await wait(1500)
      for (let i = 0; i < 40 && !(await r.has().catch(() => false)); i++) await wait(250)
      await wait(3000)
      const anew = await r.now()
      need(anew.silent && !anew.paused, `loaded anew while the desk was elsewhere: ${JSON.stringify(anew).slice(0, 200)}`)
      const from = Date.now()
      r.desk.go(r.desk.stream)
      let after = await r.until(false, 3500, from)
      const clicked = after === null
      if (clicked) {
        need(!(await r.now()).paused, 'stopped, as the browser refused its sound after it was loaded anew')
        const at = Date.now()
        await r.click()
        after = await r.until(false, 3500, at)
      }
      need(after !== null, 'not heard again after it was loaded anew, nor after a click')
      extra = `; loaded anew it let out ${secs(anew.sound.reduce((sum, [at, silent, paused], i) => sum + (silent || paused ? 0 : (anew.sound[i + 1]?.[0] ?? at) - at), 0))} and was heard ${secs(after)} after ${clicked ? 'a click' : 'the switch back'}`
    }
    const end = await r.now()
    const label = await r.page.executeJavaScript(`(document.querySelector('[data-a-target="player-mute-unmute-button"], .ytp-mute-button')?.getAttribute('aria-label') ?? document.querySelector('.ytp-mute-button')?.title ?? 'no button')`)
    r.end()
    return `quiet after ${quiet.map(secs).join(', ')}; heard after ${heard.map(secs).join(', ')}; never silent on a quick return; ${end.sound.length} changes of its sound in all; its button says "${label}" with the sound on${extra}`
  }
}

if (process.env.EYE_MORE) require(resolve(process.env.EYE_MORE))({ checks, room, wait, secs, worst, lines, STORE })

// How long this computer stood still at a time. A check of moments says little of one that does.
let still = 0
let looked = Date.now()
setInterval(() => {
  still = Math.max(still, Date.now() - looked - 50)
  looked = Date.now()
}, 50)

app.whenReady().then(async () => {
  const only = process.env.EYE_ONLY
  const said = await Promise.all(
    Object.entries(checks).filter(([name]) => !only || name.includes(only)).map(async ([name, run]) => {
      const fail = []
      // Each begins with a room of its own, there and then.
      const n = rooms + 1
      let says = ''
      try {
        says = await run((ok, what) => void (ok || fail.push(what)))
      } catch (err) {
        fail.push(err && err.stack ? err.stack : String(err))
      }
      if (fail.length) fail.push(await seen.get(n)?.().catch(() => 'its page is gone') ?? 'it has no page')
      return { name, says, fail }
    }),
  )
  writeFileSync(join(folder, 'result.json'), JSON.stringify({ said, still, again, lines: lines.slice(-400) }))
  app.exit(0)
})
app.on('window-all-closed', () => {})
