// Deploys mayorly-api to Railway. The server bundles src/core (the product's rules) at build time,
// and Railway builds from what it is sent, so this sends a staging folder shaped like the repository:
// server/ (no node_modules), the files of src/ the bundle reads, and the Dockerfile at its root.
// The service's settings (that Dockerfile, the /health check, the restart policy) are in
// .railway/railway.ts, which Railway reads only when it is applied. Every deploy plans it first and
// uploads only when the plan changes nothing. A change (an edit there, or a dashboard edit the file
// would undo, since a deploy setting the file does not write goes back to Railway's default) stops
// the deploy with the plan shown; `npm run deploy -- --settings` applies it, then uploads. The
// Railway CLI takes RAILWAY_API_TOKEN from the environment or from ../.env.local, never printed.
// Usage: npm run deploy [-- --dry-run | -- --settings] (the dry run plans and stages, and uploads nothing)
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const server = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(server, '..')
const dry = process.argv.includes('--dry-run')
const settings = process.argv.includes('--settings')

// What the bundle reads from outside server/: the core and anything it imports.
const { metafile } = await build({ entryPoints: [join(server, 'src/index.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, absWorkingDir: server, logLevel: 'silent' })
const outside = Object.keys(metafile.inputs).map((p) => resolve(server, p)).filter((p) => !p.startsWith(server + '/'))

const stage = mkdtempSync(join(tmpdir(), 'mayorly-api-'))
for (const f of ['package.json', 'package-lock.json', 'tsconfig.json', 'src', 'site']) {
  cpSync(join(server, f), join(stage, 'server', f), { recursive: true, filter: (p) => !p.endsWith('.test.ts') && !p.includes('/src/test') })
}
for (const f of outside) cpSync(f, join(stage, relative(repo, f)))
cpSync(join(server, 'Dockerfile'), join(stage, 'Dockerfile'))
console.log(`[deploy] staged server/ and ${outside.length} files of src/ in ${stage}`)

const env = { ...process.env }
if (!env.RAILWAY_API_TOKEN && !env.RAILWAY_TOKEN && existsSync(join(repo, '.env.local'))) {
  const line = readFileSync(join(repo, '.env.local'), 'utf8').split('\n').find((l) => l.startsWith('RAILWAY_API_TOKEN='))
  if (line) env.RAILWAY_API_TOKEN = line.slice('RAILWAY_API_TOKEN='.length).trim().replace(/^["']|["']$/g, '')
}
/** Runs the Railway CLI and gives its exit code (1 when it could not start). */
const railway = (...args) => {
  const r = spawnSync('npx', ['-y', '@railway/cli@latest', ...args], { cwd: server, env, stdio: 'inherit' })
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
const planned = railway('config', 'plan', '--file', file, '--detailed-exit-code')
if (dry) {
  console.log(`[deploy] dry run: not uploading. Look at ${stage}`)
  process.exit(planned === 2 ? 0 : planned)
}
if (planned !== 0 && planned !== 2) stop(planned, 'could not plan .railway/railway.ts, so nothing was uploaded')
if (planned === 2 && !settings) {
  stop(1, 'the plan above changes mayorly-api on Railway, so nothing was uploaded. Write the setting into .railway/railway.ts, or if the plan is what you want, run npm run deploy -- --settings')
}
if (planned === 2) {
  // --yes answers the CLI's prompt. Deleting a resource still stops here, since that needs
  // --confirm-destructive, which this never passes; resetting a setting does not.
  const applied = railway('config', 'apply', '--yes', '--file', file)
  if (applied !== 0) stop(applied, 'the settings in .railway/railway.ts did not apply, so nothing was uploaded')
}
const r = railway('up', stage, '--path-as-root', '--detach', '-m', `mayorly-api ${new Date().toISOString()}`)
rmSync(stage, { recursive: true, force: true })
process.exit(r)
