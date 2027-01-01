// A tree earns its proof in one clean worktree. Checking loose files earns none.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { deadLock, failureLines, oldProofs, parts, proofMatches, pushCommits, testEnvironment, uncovered, vitestResult } from './check-lib.mjs'

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 }).trim()
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const present = (file) => { try { lstatSync(file); return true } catch (error) { if (error.code === 'ENOENT') return false; throw error } }
const seconds = (start) => Math.round((performance.now() - start) / 100) / 10
const count = (n) => n.toLocaleString('en-US')
// A stream's sound in a real browser engine nobody sees.
const STREAM = { name: 'stream', dir: '', tool: 'stream', file: 'scripts/e2e-eye.mjs' }
const children = new Set()
let stopping = false

// Keep the lock until children have stopped, even when a terminal closes.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {
  stopping = true
  for (const child of children) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      else process.kill(-child.pid, signal)
    } catch { /* It already ended. */ }
  }
})

function dependencies(root, main) {
  for (const dir of ['', 'server']) {
    if (!existsSync(join(root, dir, 'node_modules')) || !existsSync(join(main, dir, 'node_modules'))) {
      throw new Error(`Run npm ci in the main checkout${dir ? ' and its server folder' : ''}: ${main}.`)
    }
  }
}

async function lockAt(file) {
  const start = performance.now()
  const token = `${process.pid}-${Date.now()}`
  const candidate = `${file}.${token}`
  const name = `${token}.json`
  // Publishing the folder makes the owner file visible in one step.
  mkdirSync(candidate)
  writeFileSync(join(candidate, name), JSON.stringify({ pid: process.pid, token }))
  const empty = () => {
    try { rmdirSync(file) } catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error }
  }
  const release = (owner) => {
    // A stale waiter can remove only the old owner's file, never the next one's.
    try { unlinkSync(join(file, owner)) } catch (error) { if (error.code === 'ENOENT') return; throw error }
    empty()
  }
  let said = false
  try {
    while (!stopping) {
      if (performance.now() - start >= 600_000) throw new Error('The other check still holds the proof folder after 10 minutes.')
      try {
        renameSync(candidate, file)
        return () => release(name)
      } catch (error) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code)) throw error
      }
      let info
      try { info = lstatSync(file) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
      if (!info.isDirectory()) throw new Error(`The proof lock is not a lock folder: ${file}.`)
      let owners
      try { owners = readdirSync(file) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
      if (!owners.length) { empty(); continue }
      if (owners.length !== 1 || !/^\d+-\d+\.json$/.test(owners[0])) throw new Error('The proof lock has no readable owner.')
      const alive = (pid) => { try { process.kill(pid, 0); return true } catch (error) { return error.code !== 'ESRCH' } }
      const owner = json(join(file, owners[0]))
      if (deadLock(owner, alive)) {
        release(owners[0])
        continue
      }
      if (!said) { console.log('Waiting for the other check.'); said = true }
      await wait(250)
    }
    throw new Error('Check interrupted.')
  } finally { rmSync(candidate, { recursive: true, force: true }) }
}

function proofFolder(root, common, main, sha) {
  const folder = join(main, '.claude', 'worktrees', 'proof')
  if (present(folder)) {
    const entries = git(root, 'worktree', 'list', '--porcelain', '-z').split('\0')
    if (lstatSync(folder).isSymbolicLink() || !entries.some((entry) => entry.startsWith('worktree ') && resolve(entry.slice(9)) === resolve(folder)) ||
        realpathSync(git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir')) !== realpathSync(common) ||
        realpathSync(git(folder, 'rev-parse', '--show-toplevel')) !== realpathSync(folder)) {
      throw new Error(`The proof path is not a worktree of this repository: ${folder}.`)
    }
    git(folder, '-c', 'core.hooksPath=/dev/null', 'checkout', '-q', '--detach', '-f', sha)
    git(folder, 'clean', '-fdq')
  } else {
    mkdirSync(dirname(folder), { recursive: true })
    git(root, '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', folder, sha)
  }
  for (const dir of ['', 'server']) {
    const target = join(folder, dir, 'node_modules')
    const source = join(main, dir, 'node_modules')
    if (!present(target)) symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir')
    if (!lstatSync(target).isSymbolicLink() || realpathSync(target) !== realpathSync(source)) {
      throw new Error(`The proof dependencies must link to the main checkout: ${target}.`)
    }
  }
  return folder
}

function runPart(root, part, config) {
  const start = performance.now()
  const cwd = join(root, part.dir)
  let args
  if (part.tool === 'stream') args = [join(root, part.file)]
  else if (part.tool === 'tsc') args = [join(cwd, 'node_modules/typescript/bin/tsc'), ...part.args]
  else args = [join(cwd, 'node_modules/vitest/vitest.mjs'), 'run', ...part.args,
    '--configLoader=runner', '--no-cache', '--reporter=default', '--allowOnly=false',
    ...(part.name === 'tests, screens' && config ? ['--config', config] : [])]
  const command = process.platform === 'win32' ? process.execPath : 'nice'
  if (process.platform !== 'win32') args = ['-n', '10', process.execPath, ...args]
  const env = { ...(part.tool === 'vitest' ? testEnvironment(process.env) : process.env), NO_COLOR: '1' }
  delete env.FORCE_COLOR
  return new Promise((done) => {
    if (stopping) return done({ name: part.name, ok: false, seconds: 0, tests: 0, failed: [], text: 'Check interrupted.' })
    const child = spawn(command, args, { cwd, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env })
    children.add(child)
    let output = ''
    for (const stream of ['stdout', 'stderr']) child[stream].on('data', (data) => {
      output += data.toString()
    })
    child.on('error', (error) => { output += `\n${error.message}\n` })
    child.on('close', (code) => {
      children.delete(child)
      const result = vitestResult(output)
      const skipped = part.tool === 'stream' && code === 3
      const ok = !stopping && (code === 0 || skipped)
      const took = seconds(start)
      console.log(`${ok ? '✓' : '✗'} ${part.name}: ${part.tool === 'vitest' ? `${count(result.tests)} tests, ` : ''}${took} s${skipped ? ', not tried: it cannot be on this computer' : ''}.`)
      // What it measured is worth a line each.
      if (part.tool === 'stream') console.log(output.trim().split('\n').map((l) => `    ${l}`).join('\n'))
      done({ name: part.name, ok, seconds: took, ...result, skipped })
    })
  })
}

async function check(root, label) {
  const start = performance.now()
  const missing = uncovered(git(root, 'ls-files', '-z', '*.test.ts').split('\0'))
  if (missing.length) throw new Error(`Test files in no part: ${missing.join(', ')}.`)
  let config, scratch
  if (existsSync(join(root, 'vite.icons.test.ts'))) {
    mkdirSync(join(root, '.scratch'), { recursive: true })
    scratch = mkdtempSync(join(root, '.scratch/check-'))
    config = join(scratch, 'vitest.config.mjs')
    writeFileSync(config, `import config from ${JSON.stringify(pathToFileURL(join(root, 'vitest.config.ts')).href)}\nexport default { ...config, test: { ...config.test, include: [...config.test.include, 'vite.icons.test.ts'] } }\n`)
  }
  const results = []
  try {
    // As a type checker ends, its memory is available for another test pool.
    let next = 2
    const worker = async () => {
      while (next < parts.length && !stopping) {
        const part = parts[next++]
        results.push(await runPart(root, part, config))
      }
    }
    const types = async (part) => { results.push(await runPart(root, part)); await worker() }
    // Waiting is most of what the stream's check does, so it goes beside the others.
    const engine = existsSync(join(root, STREAM.file)) ? runPart(root, STREAM) : null
    await Promise.all([types(parts[0]), types(parts[1]), worker(), worker(), engine])
    for (let i = 0; i < results.length && !stopping; i++) {
      const first = results[i]
      if (first.ok) continue
      console.log(`Trying ${first.name} once more, alone.`)
      const retry = await runPart(root, parts.find((p) => p.name === first.name), config)
      if (retry.ok) console.log(`WARNING: passed only at the second try: ${first.name}. ${first.failed.join('; ') || failureLines(first.text).join(' ').slice(0, 500)}`)
      results[i] = { ...retry, seconds: first.seconds + retry.seconds }
    }
    if (engine && !stopping) {
      let result = await engine
      if (!result.ok) {
        console.log('Trying the stream once more, alone.')
        const retry = await runPart(root, STREAM)
        if (retry.ok && !retry.skipped) console.log('WARNING: passed only at the second try: the stream.')
        result = { ...retry, seconds: result.seconds + retry.seconds }
      }
      results.push(result)
    } else console.log(`The stream is not tried: ${stopping ? 'the check was interrupted' : `no ${STREAM.file} here`}.`)
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  }
  const failed = results.filter((r) => !r.ok)
  const tests = results.reduce((sum, r) => sum + r.tests, 0)
  const took = seconds(start)
  if (failed.length || stopping) {
    for (const part of failed) {
      console.log(`${part.name}: ${part.failed.join('; ') || 'failed'}`)
      console.log(failureLines(part.text).join('\n'))
    }
    console.log(`Not proven: ${failed.length || 1} parts failed.`)
    return null
  }
  const stream = results.find((p) => p.name === 'stream')
  console.log(`Proven: ${count(tests)} tests, the types${stream && !stream.skipped ? ' and the stream' : ', stream skipped'}, for ${label} (${took} s).`)
  return { seconds: took, tests, parts: results.map(({ name, ok, seconds, tests }) => ({ name, ok, seconds, tests })) }
}

async function commitCheck(root, common, main, ref, options) {
  const sha = git(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`)
  const tree = git(root, 'rev-parse', `${sha}^{tree}`)
  const proofs = join(common, 'mayorly-proof')
  const file = join(proofs, `${tree}.json`)
  const known = () => proofMatches(json(file), tree)
  if ((options.proven || !options.again) && known()) {
    if (!options['after-pull']) console.log(`Already proven: ${sha.slice(0, 8)} (tree ${tree.slice(0, 8)}).`)
    return true
  }
  if (options.proven) { console.log(`Not proven: ${sha.slice(0, 8)}.`); return false }
  if (options['after-pull']) console.log(`Checking what was pulled: ${sha.slice(0, 8)}.`)
  dependencies(root, main)
  mkdirSync(proofs, { recursive: true })
  const release = await lockAt(join(common, 'mayorly-proof.lock'))
  try {
    if (!options.again && known()) {
      if (!options['after-pull']) console.log(`Already proven: ${sha.slice(0, 8)}.`)
      return true
    }
    // A failed fresh check must not leave an earlier proof usable.
    if (present(file)) unlinkSync(file)
    const folder = proofFolder(root, common, main, sha)
    const result = await check(folder, sha.slice(0, 8))
    if (!result) return false
    const proof = { tree, commit: sha, at: new Date().toISOString(), ...result }
    const temp = `${file}.${process.pid}.tmp`
    writeFileSync(temp, `${JSON.stringify(proof, null, 2)}\n`)
    renameSync(temp, file)
    const saved = readdirSync(proofs).filter((name) => /^(?:[a-f0-9]{40}|[a-f0-9]{64})\.json$/.test(name))
      .map((name) => ({ ...json(join(proofs, name)), tree: name.slice(0, -5), file: name })).filter((p) => Number.isFinite(Date.parse(p.at)))
    for (const old of oldProofs(saved)) unlinkSync(join(proofs, old.file))
    return true
  } finally { release() }
}

let options = {}
try {
  ;({ values: options } = parseArgs({ options: {
    commit: { type: 'string' }, proven: { type: 'string' }, again: { type: 'boolean' },
    hooks: { type: 'boolean' }, 'pre-push': { type: 'boolean' }, 'after-pull': { type: 'boolean' },
  } }))
  if (options.hooks && process.env.CI !== undefined) process.exit(0)
  let root
  try { root = git(process.cwd(), 'rev-parse', '--show-toplevel') } catch (error) { if (options.hooks) process.exit(0); throw error }
  if (options.hooks) {
    let hooks = ''
    try { hooks = git(root, 'config', '--get', 'core.hooksPath') } catch { /* No path was set. */ }
    if (!hooks) { git(root, 'config', 'core.hooksPath', '.githooks'); console.log('Git hooks set to .githooks.') }
    else if (hooks !== '.githooks') console.log(`Git hooks already use ${hooks}; left unchanged.`)
  } else {
    const common = git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    const main = dirname(common)
    let ok = true
    if (options['pre-push']) {
      for (const sha of pushCommits(readFileSync(0, 'utf8'))) {
        if (!await commitCheck(root, common, main, sha, options)) { ok = false; break }
      }
    } else if (options.commit || options.proven) ok = await commitCheck(root, common, main, options.commit || options.proven, options)
    else {
      if (options.again || options['after-pull']) throw new Error('Use --commit with --again or --after-pull.')
      dependencies(root, main)
      ok = !!await check(root, 'the working files; no proof saved')
    }
    if (!ok) process.exitCode = 1
  }
} catch (error) {
  console.error(`Not proven: ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
}
if (process.exitCode && options['pre-push']) console.error('The check failed. Nothing was pushed.')
if (process.exitCode && options['after-pull']) console.error('The pull already happened and cannot be undone by this check. Nothing can be installed from this commit until it is proven.')
