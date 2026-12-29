// node scripts/aloud.mjs [--twice] <command...>: runs it as it is, and where it fails says what went wrong as an annotation of
// the run, which can be read without signing in to GitHub, as the log cannot. With --twice it is tried once more, all of it
// anew: a runner that has too much to do loses a test's helper or its patience now and then, and a platform would be left out
// of a release for it. Wrong twice is wrong.
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
const twice = args[0] === '--twice' && !!args.shift()
const [command, ...rest] = args

const run = () => new Promise((done) => {
  const child = spawn(command, rest, { stdio: ['inherit', 'pipe', 'pipe'] })
  let said = ''
  for (const to of ['stdout', 'stderr']) {
    child[to].on('data', (d) => {
      process[to].write(d)
      said = (said + d).slice(-400_000)
    })
  }
  child.on('error', (err) => done({ code: 1, text: err.message }))
  child.on('close', (code) => {
    if (!code) return done({ code: code ?? 1, text: '' })
    const lines = said.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trimEnd()).filter(Boolean)
    const wrong = lines.filter((l) => /\b(error|errors|failed|exception|caused by|could not|cannot|what went wrong|unresolved|missing)\b/i.test(l)).slice(0, 60)
    done({ code, text: [...wrong, '---', ...lines.slice(-50)].join('\n').slice(0, 16_000) })
  })
})
const tell = (kind, title, text) => console.log(`::${kind} title=${title}::${text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`)

let { code, text } = await run()
if (code && twice) {
  tell('warning', `${command}, tried once more`, text)
  ;({ code, text } = await run())
}
if (code) tell('error', command, text)
process.exitCode = code
