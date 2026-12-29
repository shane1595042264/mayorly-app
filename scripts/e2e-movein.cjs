// For src/main/movein.test.ts: another app's made-up database read by Mayorly's own worker (out/main/movein.js, or the one
// inside a packaged app.asar) in Electron, whose Node is not the tests' and has to bring SQLite itself.
//   electron scripts/e2e-movein.cjs <the worker> <what it is given, a JSON file> <where the answer goes>
const { app } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { Worker } = require('node:worker_threads')
const [worker, given, out] = process.argv.slice(-3)
app.setPath('userData', `${out}.data`)
if (process.platform === 'darwin') app.setActivationPolicy('prohibited')
const end = (x) => {
  writeFileSync(out, JSON.stringify(x))
  app.exit(0)
}
void app.whenReady().then(() => {
  const w = new Worker(worker, { workerData: JSON.parse(readFileSync(given, 'utf8')) })
  w.once('message', end)
  w.once('error', (err) => end({ error: String(err?.stack ?? err) }))
  w.once('exit', () => setTimeout(end, 200, { error: 'it went without a word' }))
})
setTimeout(end, 30_000, { error: 'it never answered' })
