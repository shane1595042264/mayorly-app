// A stream's sound and the desk, for real: the extension's own files in a real Chromium, and behind them the door they knock at and
// the rule, as Mayorly has them (e2e-eye.mjs puts them together and starts this). The page stands in for Twitch's, its player as slow
// as a real one. Nothing shows, nothing is heard, and the Mayorly of whoever runs it is left alone: other ports, another home.
//
// Each room is a browser of its own with one desk, and all of them go at once, since what takes long is waiting.
const { app, BrowserWindow, session } = require('electron')
const http = require('node:http')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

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
const { App, streamRule, watchAgents, extensionFiles, EYE, OLDER } = require(bundle)

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const FILM = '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'
const PAGE = `<!doctype html><meta charset="utf-8"><title>someone - Twitch</title><body style="margin:0">
<video loop playsinline style="display:block;width:1280px;height:720px"></video>
<a data-a-target="stream-game-link">Just Chatting</a><button data-a-target="player-mute-unmute-button">Mute</button>
<script>
  // As Twitch's player: it remembers whether it is muted, begins silent and then asks for its sound, and its button is a moment
  // ahead of the sound.
  const v = document.querySelector('video')
  let muted = localStorage.muted === '1'
  window.sound = []
  const note = () => sound.push([Date.now(), v.muted || v.volume === 0, v.paused])
  v.addEventListener('volumechange', note)
  v.addEventListener('pause', note)
  v.addEventListener('play', note)
  document.querySelector('button').onclick = () => {
    muted = !muted
    localStorage.muted = muted ? '1' : '0'
    const to = muted
    // Its own work, which goes on where nobody sees the page: a timer of the page would come once a minute there.
    later.onmessage = () => (v.muted = to)
    later.postMessage(50)
  }
  const later = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data)'])))
  v.muted = true
  v.src = 'data:video/webm;base64,${FILM}'
  v.play().then(() => (v.muted = muted))
</script>`

let rooms = 0
/** A browser with one stream in it, a desk on the stream's task, and the extension between them. */
async function room({ ext = 'now', hidden = false, touch = true } = {}) {
  const n = ++rooms
  const port = 47800 + Math.floor(Math.random() * 1500) + n * 1500
  const desk = new App(streamRule)
  let close = null
  const open = () => {
    desk.start()
    globalThis.MAYORLY_PORT = port
    const before = new Set(servers)
    const end = watchAgents(() => {}, (p) => desk.rule.onStream(p), {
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
  ses.protocol.handle('https', () => new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  const dir = join(folder, `extension${n}`)
  let loaded = false
  mkdirSync(dir, { recursive: true })
  const load = async (which) => {
    const files = extensionFiles(EYE, '')
    if (which === 'older') {
      files['stream-eye.js'] = OLDER.eye
      files['background.js'] = OLDER.background
      files['manifest.json'] = files['manifest.json'].replace(/"version": "[^"]+"/, `"version": "${OLDER.version}"`)
    }
    // Chrome tells an extension that it was updated, and Electron does not: told here, and all that comes of it is its own.
    if (loaded) files['background.js'] = files['background.js'].replace('chrome.runtime.onInstalled.addListener(', '((f) => (chrome.runtime.onInstalled.addListener(f), setTimeout(() => f({ reason: "update" }), 50)))(')
    loaded = true
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text.replaceAll('47731', String(port)))
    await ses.extensions.loadExtension(dir)
  }
  await load(ext)
  const win = new BrowserWindow({ show: false, width: 1400, height: 900, paintWhenInitiallyHidden: !hidden, webPreferences: { session: ses, autoplayPolicy: 'document-user-activation-required' } })
  win.webContents.setAudioMuted(true)
  const page = win.webContents
  const click = async () => {
    for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x: 1340, y: 800, button: 'left', clickCount: 1 })
    await wait(50)
  }
  desk.go(desk.stream)
  await page.loadURL('https://www.twitch.tv/someone')
  if (touch) {
    await click()
    // Its sound, asked for before that click, was refused: once more, as the person would.
    await page.executeJavaScript('v.muted = false; v.play()', true)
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
  const go = async (id, silent, most) => {
    const from = Date.now()
    desk.go(id)
    return until(silent, most, from)
  }
  await wait(3000)
  return { desk, page, win, now, until, click, load, wait, leave: (most) => go(desk.alpha, true, most), back: (most) => go(desk.stream, false, most), update: async (ms) => { close(); await wait(ms); open() }, end: () => close() }
}

const SOON = 1000
const secs = (ms) => (ms === null ? 'never' : `${(ms / 1000).toFixed(2)} s`)
const worst = (list) => (list.includes(null) ? null : Math.max(...list))

const checks = {
  'goes quiet as the desk leaves, and is heard as it comes back': async (need) => {
    const r = await room()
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
    // Back before the mute was even there: never silent once one is.
    for (const away of [5, 30, 120, 400]) {
      r.desk.go(r.desk.alpha)
      await wait(away)
      r.desk.go(r.desk.stream)
      await wait(700)
      const s = await r.now()
      need(!s.silent && !s.paused, `silent, though the desk was back after ${away} ms`)
    }
    // Loaded anew while muted.
    await r.leave(SOON)
    r.page.reload()
    await wait(3000)
    need((await r.now()).silent, 'heard after a reload while the desk was elsewhere')
    await r.click()
    const after = await r.back(SOON)
    need(after !== null, 'not heard again after a reload')
    r.end()
    return `quiet ${secs(worst(quiet))} after the switch at most, heard ${secs(worst(heard))}, five times; never silent on a quick return; heard ${secs(after)} after a reload`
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
  'with the extension people have from the store, and as the new one takes its place': async (need) => {
    const r = await room({ ext: 'older' })
    const quiet = [await r.leave(2000)]
    await wait(1500)
    const heard = [await r.back(4000)]
    await wait(1500)
    quiet.push(await r.leave(2000))
    await r.update(3000)
    await wait(6000)
    heard.push(await r.back(6500))
    need(worst(quiet) !== null && worst(heard) !== null, `quiet after ${quiet.map(secs)}, heard after ${heard.map(secs)}`)
    await wait(1500)
    need((await r.leave(2000)) !== null, 'did not go quiet before the new extension')
    const old = await r.page.executeJavaScript("document.documentElement.getAttribute('data-mayorly-eye')")
    await r.load('now')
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
  },
  'where the browser gives no sound to a page nobody has touched': async (need) => {
    const r = await room({ touch: false })
    await r.page.executeJavaScript("localStorage.muted = '1'")
    r.page.reload()
    await wait(2500)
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

app.whenReady().then(async () => {
  const only = process.env.EYE_ONLY
  const said = await Promise.all(
    Object.entries(checks).filter(([name]) => !only || name.includes(only)).map(async ([name, run]) => {
      const fail = []
      let says = ''
      try {
        says = await run((ok, what) => void (ok || fail.push(what)))
      } catch (err) {
        fail.push(err && err.stack ? err.stack : String(err))
      }
      return { name, says, fail }
    }),
  )
  writeFileSync(join(folder, 'result.json'), JSON.stringify({ said, lines: lines.slice(-400) }))
  app.exit(0)
})
app.on('window-all-closed', () => {})
