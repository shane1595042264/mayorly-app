// For src/main/press.test.ts on CI alone (.github/workflows/ci.yml, jobs press and shot): a box as Aside's popup is one, a page of
// Chromium's in a window that floats over everything, comes up at Ctrl+Alt+J and goes at the next, and leaves the keyboard
// where it was; Esc closes it. "mail" is what somebody is writing in meanwhile. What came of it is written into a file.
// On a Mac the popup's page is one of an extension's, again as Aside's: it says Stop for some seconds after Enter, beside
// the box, while a button with that word written on it is there all along. And there "mail" hears the shortcut too, as
// Mayorly does beside the app it is for (src/main/hotkeys.ts, hearAlso). Told so (`<file>.tab`), the popup's window goes on to
// a new tab as Aside's is: a page of its own that gives way to the chat's as Enter is pressed, which comes up answering.
// And told so (`<file>.chat`), to a page as every window of ChatGPT's app is: one address, whatever chat is in it, and
// titled as the chat is, which a new one is from its first message on, while the window's own title never changes; `<file>.other` goes to a chat that is answering.
const { app, BrowserWindow, globalShortcut, protocol, session } = require('electron')
const { writeFileSync, existsSync, rmSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const [kind, file] = process.argv.slice(-2)
app.setPath('userData', `${file}.data`)
const mac = process.platform === 'darwin'
const at = { pressed: 0, up: false, text: '', entered: 0, focused: false }
const PAGE = `<body style="margin:0;font:16px sans-serif"><p>Something to read</p><button>New chat</button><input type="password"><textarea style="position:fixed;left:8px;bottom:8px;width:90%;height:50px"></textarea><script>
  const t = document.querySelector('textarea')
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (document.activeElement === t) document.title = 'entered ' + Date.now() } if (e.key === 'Escape') document.title = 'escape ' + Date.now() })
</script>`
const SCRIPT = `const t = document.querySelector('textarea'), send = document.querySelector('#send')
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (document.activeElement !== t) return
    document.title = 'entered ' + Date.now()
    setTimeout(() => (send.ariaLabel = 'Stop'), 300)
    setTimeout(() => (send.ariaLabel = 'Send'), 3300)
  }
  if (e.key === 'Escape') document.title = 'escape ' + Date.now()
})`
const TAB = `document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setTimeout(() => location.replace('main.html#/u/0/tasks/x1/'), 400) } })
document.querySelector('textarea').focus()`
const CHAT = `document.title = 'entered ' + Date.now()
document.querySelector('textarea').focus()
setTimeout(() => (document.querySelector('#send').ariaLabel = 'Send'), 4000)`
const TITLED = `<!DOCTYPE html><title>ChatGPT</title>${PAGE.replace(/<textarea[^]*/, '')}<button>Stop</button><div id="box" role="textbox" aria-multiline="true" contenteditable="true" style="position:fixed;left:8px;bottom:8px;width:90%;height:50px"></div><button id="send" aria-label="Send"><svg width="12" height="12"><rect width="12" height="12"/></svg></button><script>
  const box = document.querySelector('#box'), send = document.querySelector('#send')
  let over = 0
  window.sent = 0
  const answers = (title) => { document.title = title; send.ariaLabel = 'Stop'; clearTimeout(over); over = setTimeout(() => (send.ariaLabel = 'Send'), 3000) }
  window.other = () => answers('Another chat')
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || document.activeElement !== box) return
    e.preventDefault()
    window.sent++
    box.textContent = ''
    setTimeout(() => answers(document.title === 'ChatGPT' ? 'A trip to the moon' : document.title), 200)
  })
  box.focus()
</script>`
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }])
/** The page as one of an extension's, and that extension's id. */
async function panel() {
  const dir = `${file}.ext`
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Popup', version: '1' }))
  writeFileSync(join(dir, 'popup.js'), SCRIPT)
  writeFileSync(join(dir, 'tab.js'), TAB)
  writeFileSync(join(dir, 'chat.js'), CHAT)
  const html = (says, script) => `<!DOCTYPE html>${PAGE.replace(/<script>[^]*/, '')}<button>Stop</button><button id="send" aria-label="${says}"><svg width="12" height="12"><rect width="12" height="12"/></svg></button><script src="${script}"></script>`
  writeFileSync(join(dir, 'minipopup.html'), html('Send', 'popup.js'))
  writeFileSync(join(dir, 'newtab.html'), html('Send', 'tab.js'))
  writeFileSync(join(dir, 'main.html'), html('Stop', 'chat.js'))
  const { id } = await session.defaultSession.extensions.loadExtension(dir)
  return { id, url: `chrome-extension://${id}/minipopup.html#/u/0/minipopup`, tab: `chrome-extension://${id}/newtab.html` }
}
app.whenReady().then(async () => {
  const mail = kind === 'mail'
  protocol.handle('app', () => new Response(TITLED, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  const w = new BrowserWindow({ x: mail ? 40 : 520, y: mail ? 60 : 300, width: 420, height: 220, show: false, frame: mail, alwaysOnTop: !mail, skipTaskbar: !mail, ...(mac && !mail ? { type: 'panel' } : {}) })
  const page = mac && !mail ? await panel() : { url: 'data:text/html,' + encodeURIComponent(PAGE) }
  at.host = page.id
  await w.loadURL(page.url)
  w.on('page-title-updated', (e) => w.webContents.getURL().startsWith('app:') && (e.preventDefault(), w.setTitle('ChatGPT')))
  w.webContents.on('page-title-updated', (_, title) => {
    if (title.startsWith('entered')) at.entered++
    if (title.startsWith('escape') && !mail) w.hide()
  })
  if (mail) {
    w.show()
    app.focus({ steal: true })
    await w.webContents.executeJavaScript('t.focus()')
    if (mac) at.taken = !globalShortcut.register('Ctrl+Alt+J', () => at.pressed++)
  } else {
    if (mac) app.dock.hide()
    // As Mayorly's own messages, over everything, and clicks go through it.
    const veil = new BrowserWindow({ x: 0, y: 0, width: 1000, height: 700, show: false, frame: false, transparent: true, focusable: false, skipTaskbar: true, ...(mac ? { type: 'panel' } : {}) })
    veil.setIgnoreMouseEvents(true)
    veil.setAlwaysOnTop(true, 'screen-saver')
    await veil.loadURL('data:text/html,<body style="background:rgba(0,0,0,.2)">')
    veil.showInactive()
    at.taken = !globalShortcut.register('Ctrl+Alt+J', () => {
      at.pressed++
      if (w.isVisible()) w.hide()
      else w.showInactive()
    })
  }
  // A busy Mac may not give the front at once: asked for again, half a second apart, and never once it has it, since the popup takes it next.
  let wants = false, asked = 0
  setInterval(async () => {
    if (existsSync(`${file}.end`)) return app.exit(0)
    if (existsSync(`${file}.tab`)) {
      rmSync(`${file}.tab`)
      await w.loadURL(page.tab)
    }
    if (existsSync(`${file}.chat`)) {
      rmSync(`${file}.chat`)
      await w.loadURL('app://-/index.html?initialRoute=x')
    }
    if (existsSync(`${file}.other`)) {
      rmSync(`${file}.other`)
      await w.webContents.executeJavaScript('window.other()')
    }
    if (existsSync(`${file}.front`)) {
      rmSync(`${file}.front`)
      wants = true
      asked = 0
    }
    if (w.isFocused()) wants = false
    if (wants && Date.now() - asked > 500) {
      // An app that is in front already is given nothing: the popup has the keyboard over it. So it goes and comes back.
      if (mac && asked) {
        app.hide()
        app.show()
      }
      asked = Date.now()
      w.show()
      w.focus()
      app.focus({ steal: true })
    }
    at.up = w.isVisible()
    at.focused = w.isFocused()
    if (at.focused) wants = false
    at.text = await w.webContents.executeJavaScript(`document.querySelector('textarea')?.value ?? ''`).catch(() => '')
    at.sent = await w.webContents.executeJavaScript('window.sent ?? 0').catch(() => 0)
    writeFileSync(file, JSON.stringify(at))
  }, 60)
})
