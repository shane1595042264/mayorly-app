// The iPhone's page starting as it does in its app, in a window nobody sees: the page as it is built, Capacitor's own
// bridge, and a stand-in for the native side behind it with an empty disk. src/phone/start.test.ts runs it:
//   electron scripts/e2e-phone-start.cjs <the built page> <folder for what came of it>
// Once with a keychain that works, as on any iPhone, and once with one that refuses everything, as in an app nobody signed.
// This file is the window's preload too.
const { readFileSync, readdirSync, statSync, realpathSync, existsSync, writeFileSync, mkdirSync, mkdtempSync } = require('node:fs')
const { join, resolve } = require('node:path')

if (process.type === 'renderer') standIn(require('electron').ipcRenderer)
else start(require('electron'))

/** The parts of the app a page may call, with their methods, out of the Swift itself. */
function headers() {
  const swift = (dir) => readdirSync(dir).flatMap((f) => {
    const at = join(dir, f)
    if (statSync(at).isDirectory()) return /^(node_modules|Tests|ExampleApp|DerivedData)$/.test(f) ? [] : swift(at)
    return f.endsWith('.swift') ? [at] : []
  })
  const packages = realpathSync(resolve('node_modules/@capacitor'))
  const from = [resolve('mobile/ios/App/App'), ...readdirSync(packages).filter((x) => !['cli', 'core', 'android'].includes(x)).map((x) => join(packages, x))]
  const usual = [['addListener', 'callback'], ['removeListener', 'none'], ['removeAllListeners', 'promise'], ['checkPermissions', 'promise'], ['requestPermissions', 'promise']]
  return from.flatMap(swift).flatMap((file) => {
    const src = readFileSync(file, 'utf8')
    const name = src.match(/let jsName = "(\w+)"/)?.[1]
    if (!name) return []
    const own = [...src.matchAll(/CAPPluginMethod\(\s*(?:name: )?"(\w+)",\s*returnType:\s*\.?(\w+)/g)].map(([, m, type]) => [m, /callback/i.test(type) ? 'callback' : /none/i.test(type) ? 'none' : 'promise'])
    return [{ name, methods: [...usual.filter(([m]) => !own.some(([x]) => x === m)), ...own].map(([m, rtype]) => ({ name: m, rtype })) }]
  })
}

function standIn(ipc) {
  const { keychain, parts: heads } = JSON.parse(process.argv.find((x) => x.startsWith('--stand-in=')).slice(11))
  // What is on the disk and in the keychain stays over a reload, as it does over a start.
  const kept = ipc.sendSync('kept')
  const [files, folders, chain] = [new Map(kept.files), new Set(kept.folders), new Map(kept.chain)]
  window.addEventListener('pagehide', () => ipc.sendSync('kept', { files: [...files], folders: [...folders], chain: [...chain] }))

  const at = (p) => String(p ?? '').replace(/^\/+|\/+$/g, '')
  const above = (p) => p.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))
  const file = (p) => {
    if (!files.has(at(p))) throw Object.assign(new Error('File does not exist'), { code: 'OS-PLUG-FILE-0008' })
    return files.get(at(p))
  }
  const seen = (name, x) => ({ name, type: 'file', size: x.data.length, mtime: x.at, ctime: x.at, uri: '' })
  const refused = () => { throw new Error("The keychain said -34018: A required entitlement isn't present.") }
  const parts = {
    Filesystem: {
      readFile: ({ path }) => ({ data: file(path).data }),
      stat: ({ path }) => seen('', file(path)),
      writeFile: ({ path, data }) => {
        above(at(path)).slice(0, -1).forEach((x) => folders.add(x))
        files.set(at(path), { data, at: Date.now() })
        return { uri: '' }
      },
      mkdir: ({ path }) => { above(at(path)).forEach((x) => folders.add(x)) },
      readdir: ({ path }) => {
        if (!folders.has(at(path))) throw new Error('Folder does not exist')
        const inside = `${at(path)}/`
        return { files: [...files].filter(([f]) => f.startsWith(inside) && !f.slice(inside.length).includes('/')).map(([f, x]) => seen(f.slice(inside.length), x)) }
      },
      rename: ({ from, to }) => {
        const x = file(from)
        files.delete(at(from))
        files.set(at(to), x)
      },
      deleteFile: ({ path }) => { file(path), files.delete(at(path)) },
      copy: ({ from, to }) => { files.set(at(to), { ...file(from) }) },
    },
    Kept: keychain
      ? { get: ({ name }) => (chain.has(name) ? { value: chain.get(name) } : {}), put: ({ name, value }) => { chain.set(name, value) }, remove: ({ name }) => { chain.delete(name) }, widgets: () => {} }
      : { get: refused, put: refused, remove: refused, widgets: refused },
    App: { getInfo: () => ({ name: 'Mayorly', id: 'app.mayorly', build: '1', version: '0.0.0' }), getState: () => ({ isActive: true }), getLaunchUrl: () => {} },
    WebView: { getServerBasePath: () => ({ path: 'public' }) },
    LocalNotifications: { checkPermissions: () => ({ display: 'prompt' }), getPending: () => ({ notifications: [] }), getDeliveredNotifications: () => ({ notifications: [] }), schedule: () => ({ notifications: [] }), registerActionTypes: () => {}, cancel: () => {} },
    StatusBar: { setStyle: () => {}, setOverlaysWebView: () => {} },
  }
  const postMessage = ({ type, callbackId, pluginId, methodName, options }) => {
    // A listener is only ever told, and nothing happens here.
    if (type !== 'message' || pluginId === 'Console' || /^(add|remove).*Listener/.test(methodName)) return
    let answer
    try {
      const does = parts[pluginId]?.[methodName]
      if (!does) throw new Error(`${pluginId}.${methodName} is not in the stand-in`)
      answer = { success: true, data: does(options ?? {}) ?? {} }
    } catch (err) {
      answer = { success: false, error: { message: err.message, code: err.code } }
    }
    setTimeout(() => window.Capacitor.fromNative({ callbackId, pluginId, methodName, save: false, ...answer }), 2)
  }
  window.webkit = { messageHandlers: { bridge: { postMessage } } }
  // What the bridge asks as it loads: whether what is fetched goes through the app, and the cookies.
  window.prompt = (x) => String(JSON.parse(x).type === 'CapacitorHttp')
  window.Capacitor = { DEBUG: true, isLoggingEnabled: false, Plugins: {} }
  window.WEBVIEW_SERVER_URL = 'capacitor://localhost'
  require('node:vm').runInThisContext(readFileSync(resolve('node_modules/@capacitor/ios/Capacitor/Capacitor/assets/native-bridge.js'), 'utf8'))
  window.Capacitor.PluginHeaders = heads
  for (const { name, methods } of heads) {
    const calls = Object.fromEntries(methods.map((m) => [m.name, (x, back) => (m.rtype === 'promise' ? window.Capacitor.nativePromise(name, m.name, x) : window.Capacitor.nativeCallback(name, m.name, x, back))]))
    window.Capacitor.Plugins[name] = { ...calls, addListener: (event, back) => window.Capacitor.addListener(name, event, back) }
  }
}

function start({ app, BrowserWindow, ipcMain, net, protocol, session }) {
  const [page, out] = process.argv.slice(process.argv.indexOf(__filename) + 1)
  app.setPath('userData', mkdtempSync(join(require('node:os').tmpdir(), 'phone-start-')))
  app.setActivationPolicy?.('prohibited')
  protocol.registerSchemesAsPrivileged([{ scheme: 'capacitor', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
  // One window goes before the next comes.
  app.on('window-all-closed', () => {})
  let kept
  ipcMain.on('kept', (e, x) => { e.returnValue = x ? (kept = x) : kept })
  app.whenReady().then(async () => {
    mkdirSync(out, { recursive: true })
    const came = {}
    for (const keychain of [true, false]) {
      kept = { files: [], folders: [], chain: [] }
      // Each an iPhone of its own, with nothing in its storage.
      const partition = `phone-${keychain}`
      session.fromPartition(partition).protocol.handle('capacitor', (r) => {
        const at = join(page, decodeURIComponent(new URL(r.url).pathname).replace(/^\/$/, '/index.html'))
        return existsSync(at) ? net.fetch(require('node:url').pathToFileURL(at).href) : new Response('', { status: 404 })
      })
      const w = new BrowserWindow({ show: false, width: 402, height: 874, webPreferences: {
        offscreen: true, preload: __filename, contextIsolation: false, sandbox: false, backgroundThrottling: false,
        partition, additionalArguments: [`--stand-in=${JSON.stringify({ keychain, parts: headers() })}`],
      } })
      w.webContents.setAudioMuted(true)
      let said = []
      w.webContents.on('console-message', (e) => said.push(String(e.message).slice(0, 300)))
      const js = (code) => w.webContents.executeJavaScript(code)
      const until = async (is, ms) => {
        for (const from = Date.now(); Date.now() - from < ms; await new Promise((r) => setTimeout(r, 50))) if (await is()) return Date.now() - from
        return null
      }
      const once = async (what) => {
        said = []
        await (what === 'first' ? w.loadURL('capacitor://localhost/') : Promise.all([new Promise((r) => w.webContents.once('did-finish-load', r)), js('void setTimeout(() => location.reload())')]))
        const welcome = `!!document.querySelector('[role=dialog][aria-label="Welcome to Mayorly"]')`
        const after = await until(() => (what === 'first' ? js(welcome).catch(() => false) : said.some((x) => /all up after/.test(x))), 30_000)
        // For the moves to end, and at the second start for a welcome there should not be.
        await new Promise((r) => setTimeout(r, 1500))
        const is = {
          after, up: Number(said.join('\n').match(/all up after (\d+) ms/)?.[1] ?? NaN) || null, wrong: said.filter((x) => /did not (come up whole|start)|did not open/.test(x)),
          ...(await js(`({ platform: Capacitor.getPlatform(), welcome: ${welcome}, words: document.body.innerText.slice(0, 1200) })`)),
        }
        writeFileSync(join(out, `phone-${keychain ? 'signed' : 'unsigned'}-${what}.png`), (await w.webContents.capturePage()).toPNG())
        return is
      }
      const first = await once('first')
      // Left by its own button, which writes down that it was here.
      await js(`[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent === 'Not now')?.click()`)
      await new Promise((r) => setTimeout(r, 1500))
      came[keychain ? 'signed' : 'unsigned'] = { first, second: await once('second') }
      w.destroy()
    }
    writeFileSync(join(out, 'phone.json'), JSON.stringify(came, null, 1))
    app.exit(0)
  }).catch((err) => {
    console.error(err)
    app.exit(1)
  })
}
