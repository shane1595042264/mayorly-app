// node scripts/aloud.mjs <command...>: runs it as it is, and where it fails says what went wrong as an annotation of the
// run, which can be read without signing in to GitHub, as the log cannot.
import { spawn } from 'node:child_process'

const [command, ...args] = process.argv.slice(2)
const child = spawn(command, args, { stdio: ['inherit', 'pipe', 'pipe'] })
let said = ''
for (const to of ['stdout', 'stderr']) {
  child[to].on('data', (d) => {
    process[to].write(d)
    said = (said + d).slice(-400_000)
  })
}
child.on('error', (err) => {
  console.log(`::error title=${command}::${err.message}`)
  process.exit(1)
})
child.on('close', (code) => {
  if (code) {
    const lines = said.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trimEnd()).filter(Boolean)
    const wrong = lines.filter((l) => /\b(error|errors|failed|exception|caused by|could not|cannot|what went wrong|unresolved|missing)\b/i.test(l)).slice(0, 60)
    const text = [...wrong, '---', ...lines.slice(-50)].join('\n').slice(0, 16_000)
    console.log(`::error title=${command}::${text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`)
  }
  process.exit(code ?? 1)
})
