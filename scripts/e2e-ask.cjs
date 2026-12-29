// For src/main/answerwindow.test.ts: the window of Ask AI as it really is, its shell (src/main/answer.ts, bundled), its
// page and preload (npm run build) and a made-up AI that writes a short answer and then a long one. Where the window was
// and how tall, every few milliseconds, and what was in it go into one file, with a picture of each stage beside it.
//   electron scripts/e2e-ask.cjs <the bundled shell> <a folder>
// With ASK_UNSEEN=1 it can be run beside somebody at work: wholly see-through, deaf to the pointer, never with the keyboard.
const { app, BrowserWindow, screen } = require('electron')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const [shell, out] = process.argv.slice(-2)
const unseen = process.env.ASK_UNSEEN === '1'
mkdirSync(out, { recursive: true })
app.setPath('userData', join(out, 'data'))
if (process.platform === 'darwin') app.setActivationPolicy('accessory')
if (unseen) {
  const { showInactive } = BrowserWindow.prototype
  BrowserWindow.prototype.showInactive = BrowserWindow.prototype.show = function () {
    this.setOpacity(0)
    this.setIgnoreMouseEvents(true)
    showInactive.call(this)
  }
  BrowserWindow.prototype.focus = () => {}
}

const SHORT = 'About **150 million kilometres**. Its light takes a little over eight minutes to get here, so you always see it as it was eight minutes ago.'
const LONG = Array.from({ length: 40 }, (_, i) => `${i + 1}. A line of an answer that goes on for longer than its window may be tall.`).join('\n')
/** The screen as it was when it was asked for: one dot of it will do. */
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const said = { ok: false, stages: {}, course: [] }
const keep = () => writeFileSync(join(out, 'ask.json'), JSON.stringify(said, null, 1))

async function play() {
  const { makeAnswers } = await import(pathToFileURL(resolve(shell)))
  const home = () => screen.getPrimaryDisplay().workArea
  let writes = SHORT
  let over = () => {}
  const answers = makeAnswers({
    dataDir: out, home, free: () => 'left', tz: () => 'UTC', how: () => ({ web: false, screen: false }), look: async () => ({ type: 'image/png', data: DOT }),
    async answer(_q, tell) {
      tell({ kind: 'by', model: 'Sample', by: 'a test' })
      await wait(300)
      for (const word of writes.split(/(?<= )/)) {
        tell({ kind: 'text', text: word })
        await wait(writes === SHORT ? 40 : 4)
      }
      setTimeout(over, 0)
      return { model: 'Sample', ms: 1, inputTokens: 1, outputTokens: 1, searches: 0, end: 'whole' }
    },
    about: () => ({ canSay: false, hears: false, text: 1, sound: false, who: { pick: '', with: 'better', plans: [{ id: 'claude', is: 'ready', models: [{ id: 'sample', name: 'Sample' }], why: null }], keys: [], screen: 'off', sees: null, place: 'window', round: [], by: 'order', next: null } }),
    listen() {}, set() {}, check() {}, letSee() {}, setUp() {}, read: () => null, reads: () => false, keys() {}, changed() {}, tell() {}, covered: () => false, dark: () => false, immersive: () => false, under() {},
  })
  const win = () => BrowserWindow.getAllWindows()[0]
  // What its page had to complain of.
  said.console = []
  app.on('web-contents-created', (_e, c) => c.on('console-message', (e) => (e.level === 'error' || e.level === 'warning') && said.console.push(String(e.message).slice(0, 600))))
  const t0 = Date.now()
  const watch = setInterval(() => {
    const w = win()
    if (w && !w.isDestroyed() && w.isVisible()) said.course.push([Date.now() - t0, w.getBounds().y, w.getBounds().height])
  }, 12)
  const stage = async (name) => {
    const page = await win().webContents.executeJavaScript(`(() => {
      const body = document.querySelector('.answer-body')
      const panel = document.querySelector('.answer')?.getBoundingClientRect()
      return { wide: innerWidth, panel: panel ? [panel.left, panel.top, panel.width, panel.height] : null, inner: innerHeight, page: document.documentElement.scrollHeight, active: document.activeElement?.tagName ?? null, scrolls: body ? body.scrollHeight - body.clientHeight : null, text: document.body.innerText.slice(0, 300) }
    })()`)
    said.stages[name] = { at: Date.now() - t0, area: home(), box: win().getBounds(), focused: win().isFocused(), ...page }
    keep()
    const picture = await Promise.race([win().webContents.capturePage(), wait(4000)])
    if (picture && !picture.isEmpty()) writeFileSync(join(out, `ask-${name}.png`), picture.toPNG())
  }
  const comes = async () => {
    const from = Date.now()
    answers.open()
    while (!win()?.isVisible()) {
      if (Date.now() - from > 15_000) throw new Error('it never came up')
      await wait(5)
    }
    const took = Date.now() - from
    await wait(500)
    return took
  }
  const ask = async (words) => {
    const done = new Promise((r) => (over = r))
    win().webContents.insertText(words)
    await wait(200)
    for (const type of ['keyDown', 'char', 'keyUp']) win().webContents.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Return' })
    await Promise.race([done, wait(20_000).then(() => Promise.reject(new Error(`nobody was asked: ${words}`)))])
    await wait(700)
  }

  said.area = home()
  said.came = await comes()
  await stage('line')
  await ask('How far away is the sun?')
  await stage('short')
  writes = LONG
  await ask('Now in forty lines')
  await stage('long')
  answers.close()
  await wait(300)
  said.hidden = !win()?.isVisible()
  said.again = await comes()
  await stage('again')
  clearInterval(watch)
  answers.close()
  said.ok = true
}

app.on('window-all-closed', () => {})
void app.whenReady().then(play).catch((err) => (said.error = String(err?.stack ?? err))).finally(() => {
  keep()
  app.exit(said.ok ? 0 : 1)
})
setTimeout(() => app.exit(1), 90_000)
