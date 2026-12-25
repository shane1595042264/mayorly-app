// A window with a film in it, or only a song, for src/main/media.test.ts: says "plays" and "stands" as it does. CI only, since it makes a sound.
const { app, BrowserWindow } = require('electron')
const kind = process.argv.includes('music') ? 'music' : 'video'
// As a browser is called to Windows, which has no other way to tell what plays.
app.setAppUserModelId('chrome.mayorly.e2e')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 900, height: 600, alwaysOnTop: true, webPreferences: { backgroundThrottling: false } })
  w.webContents.on('console-message', (e) => process.stdout.write(`${e.message}\n`))
  await w.loadURL('data:text/html,<title>e2e</title><body style="margin:0;background:black">')
  await w.webContents.executeJavaScript(`(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const x = c.getContext('2d')
    let n = 0; const paint = setInterval(() => { x.fillStyle = 'hsl(' + (n += 9) + ' 70% 50%)'; x.fillRect(0, 0, 640, 360) }, 40)
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination(); g.gain.value = 0.05; o.connect(g).connect(d); o.start()
    const tracks = ${kind === 'video'} ? [...c.captureStream(25).getTracks(), ...d.stream.getTracks()] : d.stream.getTracks()
    const r = new MediaRecorder(new MediaStream(tracks)), parts = []; r.ondataavailable = (e) => parts.push(e.data)
    r.start(); await new Promise((f) => setTimeout(f, 7000)); await new Promise((f) => { r.onstop = f; r.stop() }); clearInterval(paint); await a.close()
    const v = document.createElement('${kind === 'video' ? 'video' : 'audio'}'); v.src = URL.createObjectURL(new Blob(parts, { type: r.mimeType })); v.loop = true; v.style.cssText = 'width:100vw;height:100vh'; document.body.append(v)
    v.onplaying = () => console.log('plays'); v.onpause = () => console.log('stands'); await v.play() })()`)
}).catch((e) => { process.stdout.write(`failed ${e}\n`); app.exit(1) })
setTimeout(() => app.exit(0), 110_000)
