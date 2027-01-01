// The everyday things, done by real keys in windows nobody sees: switching, Capture, Find, the swap menu, the deck's pages, the
// couch, the market, the calendar, Settings, the AI team. The app's own pages as `npm run web` has them, with made-up tasks; no
// installed app and no account is touched. Before every push to main and every install (scripts/check.mjs), and on CI.
//
//   node scripts/e2e-desk.mjs                0: it holds, 1: it does not, 3: it cannot be tried on this computer
//   ONLY='calendar' node scripts/e2e-desk.mjs           only what has those words in its name
//   SHOTS=<folder> node scripts/e2e-desk.mjs            a picture of each page that failed
//   DESK_TIME=2031-07-06T18:00:00Z TZ=Asia/Tokyo ...    another day, another place
//   DESK_SIZE=1024x768 ...                              another screen
//   DESK_BREAK=1 node scripts/e2e-desk.mjs              eight things broken on purpose, in a copy: each has to be noticed (1)
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const started = Date.now()
// It takes three quarters of a minute on a computer with nothing else to do.
const MOST = 200_000
if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
  console.log('There is no display here for an unseen Electron window.')
  process.exit(3)
}
let electron
try {
  electron = createRequire(join(root, 'package.json'))('electron')
  if (typeof electron !== 'string' || !existsSync(electron)) throw Error('program missing')
} catch (e) {
  console.log(`Electron is not here (${e.message}).`)
  process.exit(3)
}
// In the checkout, so that a copy of its files finds its packages.
mkdirSync(join(root, '.scratch'), { recursive: true })
const folder = mkdtempSync(join(root, '.scratch/desk-'))
const home = join(folder, 'home')
mkdirSync(home)
const { ELECTRON_RUN_AS_NODE: _, ...inherited } = process.env
const env = { ...inherited, HOME: home, USERPROFILE: home, TMPDIR: folder, TMP: folder, TEMP: folder }
let child
let interrupted = false
const stop = () => { interrupted = true; child?.kill('SIGTERM') }
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

// Both heavy phases run at low priority, one after the other. A hung build has the same deadline as a hung page.
async function run(program, args) {
  if (interrupted) throw Error('The desk check was interrupted.')
  const left = MOST - (Date.now() - started)
  if (left <= 0) throw Error(`The desk was not through after ${MOST / 1000} seconds.`)
  child = spawn(process.platform === 'win32' ? program : 'nice', process.platform === 'win32' ? args : ['-n', '10', program, ...args], {
    cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  let expired = false
  child.stdout.on('data', (b) => process.stdout.write(b))
  child.stderr.on('data', (b) => { stderr = (stderr + b).slice(-8000) })
  const timer = setTimeout(() => { expired = true; child.kill('SIGTERM') }, left)
  const force = setTimeout(() => child.kill('SIGKILL'), left + 1000)
  try {
    const code = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done) })
    if (expired) throw Error(`The desk was not through after ${MOST / 1000} seconds.`)
    if (interrupted) throw Error('The desk check was interrupted.')
    if (code !== 0) throw Error(`The check could not finish (${code}).\n${stderr}`)
    return stderr
  } finally { clearTimeout(timer); clearTimeout(force) }
}

try {
  if (process.env.SHOTS) env.SHOTS = resolve(root, process.env.SHOTS)
  if (process.env.DESK_TIME && !Number.isFinite(Date.parse(process.env.DESK_TIME))) throw Error('DESK_TIME must be a date with a time and zone.')
  await run(process.execPath, [join(root, 'scripts/e2e-desk/build.mjs'), root, folder])
  const stderr = await run(electron, [...(process.platform === 'linux' ? ['--no-sandbox'] : []), join(root, 'scripts/e2e-desk.cjs'), folder])
  const resultFile = join(folder, 'result.json')
  if (!existsSync(resultFile)) throw Error(`The desk did not finish.\n${stderr}`)
  const result = JSON.parse(readFileSync(resultFile, 'utf8'))
  console.log(`${result.pass} of ${result.total} hold, in ${((Date.now() - started) / 1000).toFixed(1)} s with its build.`)
  // A public repository's logs need a sign-in to read, its annotations do not.
  if (process.env.GITHUB_ACTIONS) console.log(`::notice title=The desk by its keys::${result.pass} of ${result.total} hold`)
  process.exitCode = result.fail || !result.total ? 1 : 0
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
} finally {
  if (child && child.exitCode === null) child.kill('SIGKILL')
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  process.removeListener('SIGINT', stop)
  process.removeListener('SIGTERM', stop)
}
