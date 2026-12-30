// The pictures of the app on the home page (src/site/pictures), taken of the app itself on its sample data, unseen: a window
// that never shows. Run it again after the app looks different:
//
//   npm run web                                          the app in a browser, at localhost:5199
//   npx electron scripts/site-pictures.cjs               every picture; AT=http://localhost:5199 for another address
const { app, BrowserWindow } = require('electron')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const AT = process.env.AT || 'http://localhost:5199'
const OUT = process.env.OUT || join(__dirname, '..', 'src', 'site', 'pictures')
const only = process.env.ONLY?.split(',')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A key in the page, as the keyboard sends it. */
const press = (key, code, more = '') => `for (const what of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(what, { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true, ${more} }))`
const deck = [`(async () => { for (let i = 0; i < 60 && !document.querySelector('.pet-sprite'); i++) await new Promise((r) => setTimeout(r, 100)) })()`, press('µ', 'KeyM', 'altKey: true')]
const tab = (n) => [...deck, press(String(n), `Digit${n}`)]

const PICTURES = {
  // A task open, with the letter of each of its fields and how many steps it is to the other rows.
  flow: { of: '.deck', do: [...tab(1), press('j', 'KeyJ'), press('j', 'KeyJ'), press(' ', 'Space')] },
}

app.commandLine.appendSwitch('force-device-scale-factor', '2')
app.setPath('userData', mkdtempSync(join(tmpdir(), 'site-pictures-')))
app.whenReady().then(async () => {
  for (const [name, p] of Object.entries(PICTURES)) {
    if (only && !only.includes(name)) continue
    const win = new BrowserWindow({ width: 1360, height: 860, show: false, useContentSize: true, frame: false, webPreferences: { offscreen: true, backgroundThrottling: false } })
    await win.loadURL(`${AT}/?demo`)
    await sleep(1500)
    for (const js of p.do) { await win.webContents.executeJavaScript(js); await sleep(700) }
    await sleep(1200)
    const r = await win.webContents.executeJavaScript(`(({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }))(document.querySelector(${JSON.stringify(p.of)}).getBoundingClientRect())`)
    const png = (await win.webContents.capturePage(r)).toDataURL()
    const webp = await win.webContents.executeJavaScript(`(async () => { const i = new Image(); i.src = ${JSON.stringify(png)}; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.86) })()`)
    const bytes = Buffer.from(webp.split(',')[1], 'base64')
    writeFileSync(join(OUT, `${name}.webp`), bytes)
    console.log(`${name}: ${r.width}x${r.height} at 2x, ${Math.round(bytes.length / 1024)} KB`)
    win.destroy()
  }
  app.quit()
})
app.on('window-all-closed', () => {})
