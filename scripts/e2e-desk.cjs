const { app, BrowserWindow, session } = require('electron')
const { createServer } = require('node:http')
const { readFileSync, writeFileSync, existsSync, mkdirSync } = require('node:fs')
const { join, extname, resolve, sep } = require('node:path')
const { Driver } = require('./e2e-desk/driver.cjs')
const folder = process.argv.at(-1)
app.setPath('userData', join(folder, 'electron'))
app.setPath('sessionData', join(folder, 'session'))
app.setPath('logs', join(folder, 'logs'))
app.commandLine.appendSwitch('use-mock-keychain')
app.commandLine.appendSwitch('disable-background-timer-throttling')
if (app.dock) app.dock.hide()
const scenarios = ['switching', 'capture', 'panels', 'flow', 'couch', 'calendar', 'settings', 'team'].flatMap((name) => require(`./e2e-desk/${name}.cjs`))
const chosen = scenarios.filter((s) => (!process.env.ONLY || s.name.toLowerCase().includes(process.env.ONLY.toLowerCase())) && (process.env.DESK_BREAK !== '1' || [2,3,5,6,10,11,18,19].includes(s.id))).sort((a, b) => Number(b.id === 13) - Number(a.id === 13))
// The size of the screen they are done on. A PC of GitHub's has 1024 by 768.
const [width, height] = (process.env.DESK_SIZE || '1440x1000').split('x').map(Number)
let server
const windows = new Set()
const close = () => { for (const win of windows) win.destroy(); server?.closeAllConnections(); server?.close(); app.quit() }
process.once('SIGTERM', close)
process.once('SIGINT', close)
app.whenReady().then(async () => {
  server = createServer((req, res) => {
    const path = resolve(folder, 'web', '.' + new URL(req.url, 'http://localhost').pathname)
    if (!path.startsWith(join(folder, 'web') + sep) && path !== join(folder, 'web')) { res.writeHead(403).end(); return }
    const file = path === join(folder, 'web') ? join(path, 'index.html') : path
    if (!existsSync(file)) { res.writeHead(404).end(); return }
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' })[extname(file)] || 'application/octet-stream')
    res.end(readFileSync(file))
  })
  do {
    await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) })
    if (server.address().port !== 47731) break
    await new Promise((ok) => server.close(ok))
  } while (true)
  const origin = `http://127.0.0.1:${server.address().port}`
  let next = 0
  const result = { pass: 0, fail: 0, total: chosen.length }
  async function worker() {
    while (next < chosen.length) {
      const s = chosen[next++]
      const ses = session.fromPartition(`desk-${next}`)
      ses.setPermissionRequestHandler((_w, _p, cb) => cb(false))
      ses.setPermissionCheckHandler(() => false)
      ses.on('will-download', (e) => e.preventDefault())
      // No request may leave this run's server, including the preview's background photograph.
      ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith(origin + '/') && !d.url.startsWith('data:') && !d.url.startsWith('blob:') }))
      const win = new BrowserWindow({ show: false, width: s.size?.[0] ?? width, height: s.size?.[1] ?? height, enableLargerThanScreen: true, frame: false, webPreferences: { session: ses, offscreen: true, backgroundThrottling: false } })
      windows.add(win)
      const p = new Driver(win)
      const at = Date.now()
      try {
        win.webContents.setFrameRate(60)
        win.webContents.setAudioMuted(true)
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin + '/')) e.preventDefault() })
        await win.loadURL('about:blank')
        win.webContents.debugger.attach('1.3')
        await win.webContents.debugger.sendCommand('Page.enable')
        await win.webContents.debugger.sendCommand('Runtime.enable')
        win.webContents.debugger.on('message', (_e, method, params) => { if (method === 'Runtime.exceptionThrown') p.errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text) })
        // A made-up Monday, with real seconds still passing. DESK_TIME can exercise another date.
        await win.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `{
          const RealDate = Date, start = RealDate.now(), base = Date.parse(${JSON.stringify(process.env.DESK_TIME || '2026-11-16T10:00:00Z')});
          class Clock extends RealDate { constructor(...args) { super(...(args.length ? args : [base + RealDate.now() - start])) } static now() { return base + RealDate.now() - start } }
          window.Date = Clock;
        }` })
        await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
        await win.loadURL(origin + '/?demo' + (process.env.DESK_BREAK === '1' ? `&desk-case=${s.id}` : ''))
        await p.until('the demo desk is ready', () => p.read('!!window.__mayorly?.state() && !!document.querySelector(".pet")'), 20000)
        // Drawn is not listening yet: until it has nothing more to do, as a person's first key comes long after.
        await p.read('new Promise(ok => setTimeout(() => requestIdleCallback(() => ok(true), { timeout: 2000 }), 200))')
        await s.run(p)
        await p.healthy()
        result.pass++
        console.log(`✓ ${s.name} (${((Date.now() - at) / 1000).toFixed(2)} s)`)
      } catch (failure) {
        let e = failure
        try { await p.healthy() } catch (health) { e = health }
        result.fail++
        console.log(`✗ ${s.name}\n    expected: ${e.expected || e.message}\n    found: ${e.found || await p.describe().catch(() => 'page unavailable')}\n    keys: ${p.keys.join(' → ') || '(none)'}`)
        if (process.env.GITHUB_ACTIONS) {
          const text = `${s.name}: ${e.message}\nfound: ${String(e.found || '').slice(0, 2500)}\nkeys: ${p.keys.join(' → ')}`
          console.log(`::error title=The desk by its keys::${text.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}`)
        }
        if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${s.id}.png`), (await win.webContents.capturePage()).toPNG()) }
      } finally { windows.delete(win); win.destroy() }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, chosen.length) }, worker))
  writeFileSync(join(folder, 'result.json'), JSON.stringify(result))
}).catch((e) => { console.error(e.stack); process.exitCode = 1 }).finally(() => {
  close()
})
