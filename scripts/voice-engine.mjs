// Voice's engine for the Mac this is not built on. One arm64 runner builds both Macs, and npm leaves out a package made
// for the other processor, so the workflow (dist.yml) runs this: the version and the checksum are package-lock.json's.
//   node scripts/voice-engine.mjs darwin-x64
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const at = `node_modules/sherpa-onnx-${process.argv[2]}`
const { resolved, integrity, version } = JSON.parse(readFileSync(resolve('package-lock.json'), 'utf8')).packages[at] ?? {}
if (!resolved) throw new Error(`package-lock.json has no ${at}`)
async function get() {
  const res = await fetch(resolved)
  if (!res.ok) throw new Error(`${resolved}: ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
// A registry that blinks once is no reason for a push to go without its release.
const again = (ms) => (err) => (console.warn(`${err.message}, again in ${ms / 1000} s`), new Promise((r) => setTimeout(r, ms)).then(get))
const tgz = await get().catch(again(3000)).catch(again(15000))
const [kind, sum] = integrity.split('-', 2)
if (createHash(kind).update(tgz).digest('base64') !== sum) throw new Error(`${at} ${version} is not what package-lock.json says`)
const tmp = mkdtempSync(join(tmpdir(), 'voice-engine-'))
writeFileSync(join(tmp, 'engine.tgz'), tgz)
rmSync(resolve(at), { recursive: true, force: true })
mkdirSync(resolve(at), { recursive: true })
execFileSync('tar', ['-xzf', join(tmp, 'engine.tgz'), '--strip-components', '1', '-C', resolve(at)])
rmSync(tmp, { recursive: true, force: true })
console.log(`${at} ${version}`)
