// Deploys mayorly-api to Railway. The server bundles src/core (the product's rules) at build time,
// and Railway builds from what it is sent, so this sends a staging folder shaped like the repository:
// server/ (no node_modules), the files of src/ the bundle reads, and the Dockerfile at its root.
// The service's settings (that Dockerfile, the /health check, the restart policy) are in
// .railway/railway.ts, which Railway reads only when it is applied. Every deploy plans it first and
// uploads only when the plan changes nothing. A change (an edit there, or a dashboard edit the file
// would undo, since a deploy setting the file does not write goes back to Railway's default) stops
// the deploy with the plan shown; `npm run deploy -- --settings` applies it, then uploads. The
// Railway CLI takes RAILWAY_API_TOKEN from the environment or from ../.env.local, never printed.
//
// What goes out is a commit, never a working tree: with anything the image is made of changed since the last commit it
// stops and says what, since nobody could tell later what runs, nor go back to it. The commit goes into the image
// (MAYORLY_COMMIT), /health says it, and this waits for that: Railway keeps the server from before when the new one
// never answers, and an upload that went well would look like a deploy.
// Usage: npm run deploy [-- --dry-run | -- --settings] (the dry run checks, plans and stages, and uploads nothing)
//        node scripts/deploy.mjs --image <folder>       only what would be uploaded, for docker build (.github/workflows/web.yml)
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const server = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(server, '..')
const dry = process.argv.includes('--dry-run')
const settings = process.argv.includes('--settings')
const image = process.argv.includes('--image') ? resolve(process.argv[process.argv.indexOf('--image') + 1]) : null
/** Where it runs, and how long a new one may take: Railway builds the image for a minute or two first. */
const HEALTH = `${process.env.MAYORLY_API_URL || 'https://mayorly-api-production.up.railway.app'}/health`
const LIVE_MS = 5 * 60_000
/** The CLI gets the token of the whole project, so it is one version, changed here, and not whatever was published today. */
const RAILWAY_CLI = '@railway/cli@5.91.2'

const say = (text) => console.log(`[deploy] ${text}`)
const refuse = (why) => {
  console.error(`[deploy] ${why}`)
  process.exit(1)
}
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) refuse(`git ${args[0]} did not work, so there is no telling what this would send: ${(r.stderr || r.error?.message || '').trim()}`)
  return r.stdout
}

// What the bundle reads from outside server/: the core and anything it imports.
const { metafile } = await build({ entryPoints: [join(server, 'src/index.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, absWorkingDir: server, logLevel: 'silent' })
const outside = Object.keys(metafile.inputs).map((p) => resolve(server, p)).filter((p) => !p.startsWith(server + '/'))
/** What Mayorly in a browser is made of (src/webapp.ts), beside the packages: built here, since the image has none of its sources. */
const PAGE = ['src/site', 'vite.site.config.ts', 'src/phone', 'src/shared', 'src/core', 'src/renderer/src', 'build/web', 'NOTES.md', 'build-info.ts', 'vite.phone.config.ts', 'vite.icons.ts']
const sent = ['package.json', 'package-lock.json', 'tsconfig.json', 'src', 'site']

const commit = git('rev-parse', 'HEAD').trim()
const loose = () => git('status', '--porcelain', '--untracked-files=all', '--', ...[...sent, 'Dockerfile', '.railway'].map((f) => `server/${f}`), ...outside.map((f) => relative(repo, f)), ...PAGE)
const changed = loose()
if (changed) {
  const why = `these are not as in ${commit.slice(0, 7)}:\n${changed.trimEnd()}`
  if (dry) say(`a deploy would stop here, since ${why}`)
  else refuse(`commit first, or put them back: ${why}`)
}
// By hand it goes live as a push does: proven, every test and the types, on this very commit (../scripts/check.mjs). On GitHub the
// workflow has waited for the same.
if (!dry && !image && process.env.CI === undefined && spawnSync(process.execPath, [join(repo, 'scripts/check.mjs'), '--install'], { cwd: repo, stdio: 'inherit' }).status !== 0) {
  refuse('not proven, so nothing was uploaded')
}
// The image is bundled by esbuild, which reads no types.
const types = spawnSync('npx', ['tsc', '--noEmit', '-p', 'tsconfig.json'], { cwd: server, stdio: 'inherit' })
if (types.status !== 0) refuse('the type check above does not pass, so nothing was uploaded')

const stage = mkdtempSync(join(tmpdir(), 'mayorly-api-'))
for (const f of sent) {
  cpSync(join(server, f), join(stage, 'server', f), { recursive: true, filter: (p) => !p.endsWith('.test.ts') && !p.includes('/src/test') })
}
for (const f of outside) cpSync(f, join(stage, relative(repo, f)))
cpSync(join(server, 'Dockerfile'), join(stage, 'Dockerfile'))
const page = spawnSync('npx', ['vite', 'build', '--config', 'vite.phone.config.ts', '--outDir', join(stage, 'server', 'web'), '--logLevel', 'warn'], { cwd: repo, stdio: 'inherit', env: { ...process.env, MAYORLY_WEB: '1' } })
if (page.status !== 0 || !existsSync(join(stage, 'server', 'web', 'index.html'))) {
  rmSync(stage, { recursive: true, force: true })
  refuse('Mayorly in a browser did not build, so nothing was uploaded')
}
const home = spawnSync('npx', ['vite', 'build', '--config', 'vite.site.config.ts', '--configLoader', 'runner', '--outDir', join(stage, 'server', 'home'), '--logLevel', 'warn'], { cwd: repo, stdio: 'inherit' })
if (home.status !== 0 || !existsSync(join(stage, 'server', 'home', 'index.html'))) {
  rmSync(stage, { recursive: true, force: true })
  refuse('The home page did not build, so nothing was uploaded')
}
// It was proven, its types were read and its pages were built, and all of that took minutes.
if (!dry && (git('rev-parse', 'HEAD').trim() !== commit || loose())) {
  rmSync(stage, { recursive: true, force: true })
  refuse(`this folder went on while ${commit.slice(0, 7)} was made ready, so nothing was uploaded`)
}
// In the image and not among the service's variables, so that one Railway goes back to says its own.
appendFileSync(join(stage, 'Dockerfile'), `\nENV MAYORLY_COMMIT=${commit}\n`)
say(`staged server/ and ${outside.length} files of src/ as in ${commit.slice(0, 7)} in ${stage}`)
if (image) {
  cpSync(stage, image, { recursive: true })
  rmSync(stage, { recursive: true, force: true })
  say(`it is in ${image}. Railway was asked nothing`)
  process.exit(0)
}

const env = { ...process.env }
// Railway's package asks whatever program stands in $_ how old the CLI is. A Mac's shell writes the CLI itself in there; that of
// a runner of GitHub's leaves what the line began with, which was node, and "node --version" was too old a CLI for it.
delete env._
if (!env.RAILWAY_API_TOKEN && !env.RAILWAY_TOKEN && existsSync(join(repo, '.env.local'))) {
  const line = readFileSync(join(repo, '.env.local'), 'utf8').split('\n').find((l) => l.startsWith('RAILWAY_API_TOKEN='))
  if (line) env.RAILWAY_API_TOKEN = line.slice('RAILWAY_API_TOKEN='.length).trim().replace(/^["']|["']$/g, '')
}
/** Runs the Railway CLI and gives its exit code (1 when it could not start). */
const railway = (...args) => {
  const r = spawnSync('npx', ['-y', RAILWAY_CLI, ...args], { cwd: server, env, stdio: 'inherit' })
  if (r.error) console.error(`[deploy] could not run the Railway CLI: ${r.error.message}`)
  return r.status ?? 1
}
const stop = (code, why) => {
  rmSync(stage, { recursive: true, force: true })
  console.error(`[deploy] ${why}`)
  process.exit(code)
}

// The file is named, so a missing one is an error: without --file, a plan or apply with --yes that
// finds none writes a starter file of the CLI's own and plans that. Exit 0: nothing would change;
// 2: something would; anything else: the plan failed.
const file = join(server, '.railway', 'railway.ts')
/** Which project, said each time: only a folder somebody has linked by hand knows it, and a runner of GitHub's never is one. */
const OF = ['--project', /\bid: '([0-9a-f-]{36})'/.exec(readFileSync(file, 'utf8'))?.[1] ?? 'mayorly', '--environment', 'production']
const planned = railway('config', 'plan', '--file', file, '--detailed-exit-code', ...OF)
if (dry) {
  say(`dry run: not uploading. Look at ${stage}`)
  process.exit(planned === 2 ? 0 : planned)
}
if (planned !== 0 && planned !== 2) stop(planned, 'could not plan .railway/railway.ts, so nothing was uploaded')
if (planned === 2 && !settings) {
  stop(1, 'the plan above changes mayorly-api on Railway, so nothing was uploaded. Write the setting into .railway/railway.ts, or if the plan is what you want, run npm run deploy -- --settings')
}
if (planned === 2) {
  // --yes answers the CLI's prompt. Deleting a resource still stops here, since that needs
  // --confirm-destructive, which this never passes; resetting a setting does not.
  const applied = railway('config', 'apply', '--yes', '--file', file, ...OF)
  if (applied !== 0) stop(applied, 'the settings in .railway/railway.ts did not apply, so nothing was uploaded')
}

/** What /health answers: the commit that runs, '' from a server that does not say, null with no answer. */
const running = async () => {
  try {
    const res = await fetch(HEALTH, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const { commit: at } = await res.json()
    return typeof at === 'string' ? at : ''
  } catch {
    return null
  }
}
/** Whether the server going out says its commit at all. */
const code = join(stage, 'server', 'src')
const tells = readdirSync(code, { recursive: true }).some((f) => f.endsWith('.ts') && readFileSync(join(code, f), 'utf8').includes('MAYORLY_COMMIT'))
const short = commit.slice(0, 7)
const before = await running()

const r = railway('up', stage, '--path-as-root', '--detach', ...OF, '--service', 'mayorly-api', '-m', `mayorly-api ${short} ${new Date().toISOString()}`)
if (r !== 0) stop(r, 'the upload did not go through. What ran before still runs')
rmSync(stage, { recursive: true, force: true })

const back = () => {
  say('To go back: on Railway, mayorly-api, Deployments, the one before, Rollback. That builds nothing and takes a minute.')
  if (before && before !== commit) say(`Or from the code: git worktree add ../mayorly-back ${before}, then npm ci there and in its server/, then npm run deploy in its server/ with RAILWAY_API_TOKEN set.`)
}
if (!tells || before === commit) {
  say(`uploaded. ${tells ? `${short} ran already` : 'This server does not say which commit it is (/health)'}, so only Railway can say whether it came up.`)
  back()
  process.exit(0)
}
say(`uploaded. Waiting for ${HEALTH} to say ${short}${before ? `, where ${before.slice(0, 7)} runs now` : ''}`)
const began = Date.now()
let live = false
while (!live && Date.now() - began < LIVE_MS) {
  await new Promise((done) => setTimeout(done, 5_000))
  const at = await running()
  live = !!at && at.length >= 7 && commit.startsWith(at)
}
if (!live) console.error(`[deploy] it still does not after ${LIVE_MS / 60_000} minutes. Look at the deploy's log on Railway: one that never answers is let go, and what ran before stays up`)
else say(`live: ${short}, ${Math.round((Date.now() - began) / 1000)} s after the upload`)
back()
process.exit(live ? 0 : 1)
