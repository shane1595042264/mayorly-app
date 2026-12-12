// Deploys mayorly-api to Railway. The server bundles src/core (the product's rules) at build time,
// and Railway builds from what it is sent, so this sends a staging folder shaped like the repository:
// server/ (no node_modules), the files of src/ the bundle reads, the Dockerfile and railway.toml at
// its root. The Railway CLI takes RAILWAY_API_TOKEN from the environment or from ../.env.local,
// never printed. Usage: npm run deploy [-- --dry-run]
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const server = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(server, '..')
const dry = process.argv.includes('--dry-run')

// What the bundle reads from outside server/: the core and anything it imports.
const { metafile } = await build({ entryPoints: [join(server, 'src/index.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, absWorkingDir: server, logLevel: 'silent' })
const outside = Object.keys(metafile.inputs).map((p) => resolve(server, p)).filter((p) => !p.startsWith(server + '/'))

const stage = mkdtempSync(join(tmpdir(), 'mayorly-api-'))
for (const f of ['package.json', 'package-lock.json', 'tsconfig.json', 'src', 'site']) {
  cpSync(join(server, f), join(stage, 'server', f), { recursive: true, filter: (p) => !p.endsWith('.test.ts') && !p.includes('/src/test') })
}
for (const f of outside) cpSync(f, join(stage, relative(repo, f)))
cpSync(join(server, 'Dockerfile'), join(stage, 'Dockerfile'))
cpSync(join(server, 'railway.toml'), join(stage, 'railway.toml'))
console.log(`[deploy] staged server/ and ${outside.length} files of src/ in ${stage}`)

const env = { ...process.env }
if (!env.RAILWAY_API_TOKEN && !env.RAILWAY_TOKEN && existsSync(join(repo, '.env.local'))) {
  const line = readFileSync(join(repo, '.env.local'), 'utf8').split('\n').find((l) => l.startsWith('RAILWAY_API_TOKEN='))
  if (line) env.RAILWAY_API_TOKEN = line.slice('RAILWAY_API_TOKEN='.length).trim().replace(/^["']|["']$/g, '')
}
if (dry) {
  console.log(`[deploy] dry run: not uploading. Look at ${stage}`)
  process.exit(0)
}
const r = spawnSync('npx', ['-y', '@railway/cli@latest', 'up', stage, '--path-as-root', '--detach', '-m', `mayorly-api ${new Date().toISOString()}`], { cwd: server, env, stdio: 'inherit' })
rmSync(stage, { recursive: true, force: true })
process.exit(r.status ?? 1)
