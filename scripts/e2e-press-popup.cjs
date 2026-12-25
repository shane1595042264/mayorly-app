// For src/main/press.test.ts on CI alone (.github/workflows/ci.yml, jobs press and shot): a box as Aside's popup is one, a page of
// Chromium's in a window that floats over everything, comes up at Ctrl+Alt+J and goes at the next, and leaves the keyboard
// where it was; Esc closes it. "mail" is what somebody is writing in meanwhile. What came of it is written into a file.
const { app, BrowserWindow, globalShortcut } = require('electron')
const { writeFileSync, existsSync, rmSync } = require('node:fs')
const [kind, file] = process.argv.slice(-2)
app.setPath('userData', `${file}.data`)
const mac = process.platform === 'darwin'
const at = { pressed: 0, up: false, text: '', entered: 0, focused: false }
const PAGE = `<body style="margin:0;font:16px sans-serif"><p>Something to read</p><button>New chat</button><input type="password"><textarea style="position:fixed;left:8px;bottom:8px;width:90%;height:50px"></textarea><script>
  const t = document.querySelector('textarea')
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (document.activeElement === t) document.title = 'entered ' + Date.now() } if (e.key === 'Escape') document.title = 'escape ' + Date.now() })
</script>`
app.whenReady().then(async () => {
  const mail = kind === 'mail'
  const w = new BrowserWindow({ x: mail ? 40 : 520, y: mail ? 60 : 300, width: 420, height: 220, show: false, frame: mail, alwaysOnTop: !mail, skipTaskbar: !mail, ...(mac && !mail ? { type: 'panel' } : {}) })
  await w.loadURL('data:text/html,' + encodeURIComponent(PAGE))
  w.webContents.on('page-title-updated', (_, title) => {
    if (title.startsWith('entered')) at.entered++
    if (title.startsWith('escape') && !mail) w.hide()
  })
  if (mail) {
    w.show()
    app.focus({ steal: true })
    await w.webContents.executeJavaScript('t.focus()')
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
  setInterval(async () => {
    if (existsSync(`${file}.end`)) return app.exit(0)
    if (existsSync(`${file}.front`)) {
      rmSync(`${file}.front`)
      w.show()
      app.focus({ steal: true })
    }
    at.up = w.isVisible()
    at.focused = w.isFocused()
    at.text = await w.webContents.executeJavaScript('t.value')
    writeFileSync(file, JSON.stringify(at))
  }, 60)
})
