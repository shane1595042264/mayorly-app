// The sound of a stream goes with the desk, tried in a real browser engine: quiet as the desk leaves the stream's task, heard
// again as it comes back, with nobody at the page. Nothing shows and nothing is heard; it takes about a minute.
//
//   node scripts/e2e-eye.mjs            0: it holds, 1: it does not, 3: it cannot be tried on this computer
//   EYE_SRC=<another checkout>/src/main node scripts/e2e-eye.mjs       the same of another copy of the code
//   EYE_REAL=https://www.twitch.tv/<somebody live> node scripts/e2e-eye.mjs       on the real page, by hand (EYE_EXT=1.18.0: with that one of the store's)
//   EYE_MORE=<a file> EYE_ONLY=<words of a check's name> node scripts/e2e-eye.mjs       checks of one's own beside these
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(process.env.EYE_SRC ?? join(root, 'src/main'))
if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
  console.log('There is no screen here to open a window on, seen or unseen.')
  process.exit(3)
}
let electron
try {
  electron = createRequire(join(root, 'package.json'))('electron')
  if (typeof electron !== 'string' || !existsSync(electron)) throw new Error('its program is missing')
} catch (err) {
  console.log(`Electron is not here (${err.message}).`)
  process.exit(3)
}

const folder = mkdtempSync(join(tmpdir(), 'mayorly-eye-'))
try {
  const bundle = join(folder, 'mayorly.cjs')
  await build({
    stdin: {
      contents: `
        export { App } from '${join(root, 'src/main/streamroom.fixture').replaceAll('\\', '/')}'
        export { IN_THE_STORE } from '${join(root, 'src/main/olderextension.fixture').replaceAll('\\', '/')}'
        export { streamRule } from './streamwatch'
        export { watchAgents } from './agents'
        export { extensionFiles } from './extension'
        export { default as EYE } from './stream-eye.js?raw'`,
      resolveDir: src,
      loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: bundle, logLevel: 'error',
    alias: { '@core': resolve(src, '../core') },
    plugins: [{
      name: 'as the app is built',
      setup(b) {
        b.onResolve({ filter: /\?(raw|asset)$/ }, (x) => ({ path: resolve(x.resolveDir, x.path), namespace: x.path.endsWith('?raw') ? 'raw' : 'asset' }))
        b.onLoad({ filter: /./, namespace: 'raw' }, (x) => ({ contents: readFileSync(x.path.replace(/\?raw$/, ''), 'utf8'), loader: 'text' }))
        b.onLoad({ filter: /./, namespace: 'asset' }, (x) => ({ contents: x.path.replace(/\?asset$/, ''), loader: 'text' }))
        // Its log is read here, and its door is opened beside the real one.
        b.onLoad({ filter: /[\\/]main[\\/]log\.ts$/ }, () => ({ contents: "const at = (...a) => void globalThis.MAYORLY_LINES.push(a.join(' '))\nexport const log = { info: at, warn: at, error: at }", loader: 'ts' }))
        b.onLoad({ filter: /[\\/]main[\\/]agents\.ts$/ }, (x) => {
          const text = readFileSync(x.path, 'utf8')
          const way = ['openDoor(server, AGENT_PORT)', '.listen(AGENT_PORT,'].find((w) => text.includes(w))
          if (!way) throw new Error('agents.ts opens its door in another way than this check knows')
          return { contents: text.replace(way, way.replace('AGENT_PORT', '(globalThis as unknown as { MAYORLY_PORT: number }).MAYORLY_PORT')), loader: 'ts' }
        })
      },
    }],
  })
  const home = join(folder, 'home')
  mkdirSync(home)
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env
  const run = spawnSync(electron, [...(process.platform === 'linux' ? ['--no-sandbox'] : []), join(root, 'scripts/e2e-eye.cjs'), bundle, folder], { encoding: 'utf8', timeout: 150_000, env: { ...env, HOME: home, USERPROFILE: home } })
  const result = existsSync(join(folder, 'result.json')) ? JSON.parse(readFileSync(join(folder, 'result.json'), 'utf8')) : null
  if (!result) {
    console.log(`It did not come to an end.\n${(run.stderr ?? '').split('\n').slice(-15).join('\n')}`)
    process.exitCode = 1
  } else {
    for (const s of result.said) console.log(s.fail.length ? `✗ ${s.name}:\n${s.fail.map((f) => `    ${f}`).join('\n')}` : `✓ ${s.name}: ${s.says}`)
    const bad = result.said.some((s) => s.fail.length)
    if (result.still > (bad ? 100 : 500)) console.log(`This computer stood still for ${(result.still / 1000).toFixed(1)} s at a time meanwhile.`)
    if (bad) console.log(result.lines.slice(-40).join('\n'))
    for (const was of result.again) console.log(`An extension had to be loaded twice, ${was}`)
    // A public repository's logs need a sign-in to read, its annotations do not.
    if (process.env.GITHUB_ACTIONS) console.log(`::notice title=The sound of a stream::${result.said.map((s) => `${s.name}: ${s.fail.length ? `NOT: ${s.fail[0].split('\n')[0]}, ${s.fail.at(-1)}` : s.says}`).concat(result.again.map((was) => `an extension had to be loaded twice, ${was}`)).join('; ')}`)
    process.exitCode = bad || !result.said.length ? 1 : 0
  }
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
