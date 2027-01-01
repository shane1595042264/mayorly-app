// Nothing goes to main, and nothing is installed, that is not proven: all tests, the types, and in a real browser engine a
// stream's sound and the everyday things done by real keys (docs/promises.md says what they hold). A tree earns its proof in one
// clean worktree; loose files earn none.
//
//   node scripts/check.mjs                     the files as they lie here, before a commit
//   node scripts/check.mjs --commit <ref>      a commit, which is proven from then on (--again: once more)
//   node scripts/check.mjs --proven <ref>      only whether it is
//   node scripts/check.mjs --install           HEAD, and nothing beside it in the files: before anything is installed or deployed
//   node scripts/check.mjs --still <commit>    after the build: whether the files are still that commit's, or what was built is not
//   node scripts/check.mjs --hooks             have git ask it at every push to main and after every pull (npm install does)
//
// A push is asked one thing more: the tests it changes are tried as they were before, too. One that held and holds no more is
// either what the change is for, which a commit of it then says in a line for each file ("Changed on purpose: <file>: <why>"), or
// something it broke.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, basename } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { deadLock, failureLines, fewerTests, oldProofs, onPurpose, otherPackages, parts, proofMatches, pushes, sameButScripts, testEnvironment, testsBefore, uncovered, vitestResult } from './check-lib.mjs'

// Git tells a hook which checkout it was called from (GIT_DIR, out of a linked worktree), and whatever git is run after that acts on
// that one, wherever it is run: the proof folder's checkout, and the repositories the tests make for themselves.
for (const name of execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).trim().split('\n')) delete process.env[name]

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 }).trim()
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const present = (file) => { try { lstatSync(file); return true } catch (error) { if (error.code === 'ENOENT') return false; throw error } }
const seconds = (start) => Math.round((performance.now() - start) / 100) / 10
const count = (n) => n.toLocaleString('en-US')
// In a real browser engine, in windows nobody sees.
const ENGINES = [
  { name: 'the stream', dir: '', tool: 'engine', file: 'scripts/e2e-eye.mjs' },
  { name: 'the everyday keys', dir: '', tool: 'engine', file: 'scripts/e2e-desk.mjs' },
]
/** Ten times what the slowest part takes on a busy evening. One that is not through by then never will be: a loop that lets go of
 *  nothing is stopped by no limit of a test, and would hold everybody else's check as well. */
const MOST_MS = 20 * 60_000
const children = new Set()
let stopping = false
const end = (child, signal) => {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else process.kill(-child.pid, signal)
  } catch { /* It already ended. */ }
}

// Keep the lock until children have stopped, even when a terminal closes.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {
  stopping = true
  for (const child of children) end(child, signal)
})

/** Git asks this at every push to main and after every pull, in every worktree: by its whole path, since one that stands on a commit
 *  from before the gate has no hooks of its own, and git says nothing of that. */
function setHooks(root) {
  let hooks = ''
  try { hooks = git(root, 'config', '--get', 'core.hooksPath') } catch { /* No path was set. */ }
  const ours = join(dirname(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')), '.githooks')
  if (!hooks || hooks === '.githooks') { git(root, 'config', 'core.hooksPath', ours); console.log(`Git hooks set to ${ours}.`) }
  else if (hooks !== ours) console.log(`Git hooks already use ${hooks}; left unchanged, so nothing is checked as it is pushed or pulled.`)
}

function dependencies(root, main, sha) {
  for (const dir of ['', 'server']) {
    if (!existsSync(join(main, dir, 'node_modules')) || (!sha && !existsSync(join(root, dir, 'node_modules')))) {
      throw new Error(`Run npm ci in the main checkout${dir ? ' and its server folder' : ''}: ${main}.`)
    }
    if (!sha) continue
    // Tried with other packages than it asks for, it would be proven for a computer that nobody has.
    const installed = json(join(main, dir, 'node_modules/.package-lock.json'))
    if (!installed) continue
    const asked = JSON.parse(git(root, 'show', `${sha}:${dir ? `${dir}/` : ''}package-lock.json`))
    const other = otherPackages(asked, installed)
    if (other.length) {
      // npm ci goes by the files that lie there, which are another commit's where this one comes from a worktree.
      const there = JSON.stringify(json(join(main, dir, 'package-lock.json'))) === JSON.stringify(asked)
      const how = there ? 'Run npm ci there, and then this again.' : `The package-lock.json there is another one: put the package.json and the package-lock.json of ${sha.slice(0, 8)} in its place, run npm ci there and then this again, and put back what was there.`
      throw new Error(`It asks for other packages than are installed in ${join(main, dir)}: ${other.slice(0, 5).join('; ')}${other.length > 5 ? `; and ${other.length - 5} more` : ''}. ${how}`)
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
  writeFileSync(join(candidate, name), JSON.stringify({ pid: process.pid, token, beats: true }))
  // Every few seconds the owner touches its file. One that has not for two minutes is no more, whatever has its number by now:
  // counted in looks, since a computer that was asleep has looked at nothing.
  const SILENT = 480
  const empty = () => {
    try { rmdirSync(file) } catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error }
  }
  const release = (owner) => {
    // A stale waiter can remove only the old owner's file, never the next one's.
    try { unlinkSync(join(file, owner)) } catch (error) { if (error.code === 'ENOENT') return; throw error }
    empty()
  }
  let said = -1
  let heard = 0
  let silent = 0
  try {
    while (!stopping) {
      try {
        renameSync(candidate, file)
        const beat = setInterval(() => { try { utimesSync(join(file, name), new Date(), new Date()) } catch { /* It is over. */ } }, 3000)
        beat.unref()
        return () => { clearInterval(beat); release(name) }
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
      let word = 0
      try { word = statSync(join(file, owners[0])).mtimeMs } catch { /* It has just gone. */ }
      silent = word === heard ? silent + 1 : 0
      heard = word
      if (deadLock(owner, alive) || (owner?.beats && silent > SILENT)) {
        release(owners[0])
        silent = 0
        continue
      }
      const minutes = Math.floor((performance.now() - start) / 60_000)
      if (minutes > said) { console.log(`Waiting for the other check${minutes ? `, for ${minutes} min now` : ''}.`); said = minutes }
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
    // Nobody else is at it while the lock is ours, so this was left by a check that was cut off.
    rmSync(git(folder, 'rev-parse', '--path-format=absolute', '--git-path', 'index.lock'), { force: true })
    git(folder, '-c', 'core.hooksPath=/dev/null', 'checkout', '-q', '--detach', '-f', sha)
    git(folder, 'clean', '-fdq')
  } else {
    mkdirSync(dirname(folder), { recursive: true })
    // -f: somebody has deleted the folder, and git still has it on its list.
    git(root, '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '-f', '--detach', folder, sha)
  }
  for (const dir of ['', 'server']) {
    const target = join(folder, dir, 'node_modules')
    const source = join(main, dir, 'node_modules')
    // One that leads nowhere is from before somebody moved the repository.
    if (present(target) && lstatSync(target).isSymbolicLink() && !existsSync(target)) unlinkSync(target)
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
  // The drawings' own repository, which one test holds the app's list to, lies beside the main checkout and not beside the proof folder.
  const art = join(dirname(dirname(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'))), 'mayorly-assets')
  let args
  if (part.tool === 'engine') args = [join(root, part.file)]
  else if (part.tool === 'tsc') args = [join(cwd, 'node_modules/typescript/bin/tsc'), ...part.args]
  // A limit for a test is there for one that hangs, and a busy evening makes a good one slow.
  else args = [join(cwd, 'node_modules/vitest/vitest.mjs'), 'run', ...part.args,
    '--configLoader=runner', '--no-cache', '--reporter=default', '--allowOnly=false', '--testTimeout=300000', '--hookTimeout=300000',
    ...(part.name === 'tests, screens' && config ? ['--config', config] : [])]
  const command = process.platform === 'win32' ? process.execPath : 'nice'
  if (process.platform !== 'win32') args = ['-n', '10', process.execPath, ...args]
  const env = { ...testEnvironment(process.env), NO_COLOR: '1' }
  delete env.FORCE_COLOR
  if (!env.MAYORLY_ASSETS && existsSync(art)) env.MAYORLY_ASSETS = art
  return new Promise((done) => {
    if (stopping) return done({ name: part.name, ok: false, seconds: 0, tests: 0, failed: [], text: 'Check interrupted.' })
    const child = spawn(command, args, { cwd, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env })
    children.add(child)
    let output = ''
    let hung = false
    const most = setTimeout(() => {
      hung = true
      output += `\nError: it was not through after ${Math.round(MOST_MS / 60_000)} minutes and was stopped. Something in it never ends.\n`
      end(child, 'SIGKILL')
    }, MOST_MS)
    for (const stream of ['stdout', 'stderr']) child[stream].on('data', (data) => {
      output += data.toString()
    })
    child.on('error', (error) => { output += `\n${error.message}\n` })
    child.on('close', (code) => {
      clearTimeout(most)
      children.delete(child)
      const result = vitestResult(output)
      const untried = part.tool === 'engine' && code === 3 && process.platform === 'linux'
      const ok = !stopping && (code === 0 || untried)
      const took = seconds(start)
      console.log(`${ok ? '✓' : '✗'} ${part.name}: ${part.tool === 'vitest' ? `${count(result.tests)} tests, ${result.skipped ? `${count(result.skipped)} skipped, ` : ''}` : ''}${took} s${untried ? ', not tried: it cannot be on this computer' : ''}.`)
      // What it measured is worth a line each.
      if (part.tool === 'engine') console.log(output.trim().split('\n').map((l) => `    ${l}`).join('\n'))
      done({ name: part.name, ok, seconds: took, ...result, untried, hung })
    })
  })
}

async function check(root, label) {
  const start = performance.now()
  const gone = ENGINES.filter((e) => !existsSync(join(root, e.file)))
  if (gone.length) throw new Error(`${gone.map((e) => e.file).join(' and ')} is not in it, which tries ${gone.map((e) => e.name).join(' and ')}.`)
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
    // Waiting is most of what those in the engine do, so they go beside the others, one after another. Not at once: while the type
    // checkers begin with everything else the computer stands still for seconds, and the stream's is a check of moments, so it is last.
    const engines = []
    const inEngine = async () => {
      for (const part of [...ENGINES].reverse()) {
        if (stopping) return
        engines.push({ part, result: await runPart(root, part) })
      }
    }
    const typed = [parts[0], parts[1]].map(async (part) => { results.push(await runPart(root, part)) })
    await Promise.all([...typed.map((t) => t.then(worker)), worker(), worker(), Promise.all(typed).then(inEngine)])
    for (let i = 0; i < results.length && !stopping; i++) {
      const first = results[i]
      if (first.ok || first.hung) continue
      console.log(`Trying ${first.name} once more, alone.`)
      const retry = await runPart(root, parts.find((p) => p.name === first.name), config)
      if (retry.ok) console.log(`WARNING: passed only at the second try: ${first.name}. ${first.failed.join('; ') || failureLines(first.text).join(' ').slice(0, 500)}`)
      results[i] = { ...retry, seconds: first.seconds + retry.seconds }
    }
    for (const { part, result: first } of engines) {
      let result = first
      if (!result.ok && !result.hung && !stopping) {
        console.log(`Trying ${part.name} once more, alone.`)
        const retry = await runPart(root, part)
        if (retry.ok && !retry.untried) console.log(`WARNING: passed only at the second try: ${part.name}.`)
        result = { ...retry, seconds: first.seconds + retry.seconds }
      }
      results.push(result)
    }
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
  const tried = ENGINES.map((e) => e.name).filter((name) => results.some((r) => r.name === name && !r.untried))
  console.log(`Proven: ${[`${count(tests)} tests`, 'the types', ...tried].join(', ')}, for ${label} (${took} s)${tried.length < ENGINES.length ? `; not tried here: ${ENGINES.filter((e) => !tried.includes(e.name)).map((e) => e.name).join(', ')}` : ''}.`)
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
  // A check somebody is still working on proves nothing for good.
  const own = git(dirname(dirname(fileURLToPath(import.meta.url))), 'status', '--porcelain', '--', '.githooks', 'scripts/check.mjs', 'scripts/check-lib.mjs')
  if (own) throw new Error(`The check itself is not as in its commit. Commit it first, or put it back:\n${own}`)
  if (options['after-pull']) console.log(`Checking what was pulled: ${sha.slice(0, 8)}.`)
  dependencies(root, main, sha)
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

/** What main held before this push, tried on what is pushed: the tests it changes, as they were. A test made to fit the code it was
 *  there to hold is how something goes that nobody meant to lose. */
async function heldBefore(root, common, main, sha, before) {
  // Not known here: main has gone on meanwhile, and the push is refused for that.
  try { git(root, 'cat-file', '-e', `${before}^{commit}`) } catch { return true }
  const then = testsBefore(git(root, 'diff', '--name-status', '--no-renames', before, sha))
  const blob = (commit, f) => { try { return git(root, 'rev-parse', '--verify', '-q', `${commit}:${f}`) } catch { return '' } }
  // What was changed is not a test but what one stands on: then those that name it are tried, with it as it was. Not one that is
  // new itself, which was written for what is there now.
  const names = then.filter((t) => !t.test).map((t) => `/${basename(t.path).replace(/\.ts$/, '').replaceAll('.', '\\.')}['"]`)
  let standing = []
  try { if (names.length) standing = git(root, 'grep', '-l', '-E', names.join('|'), sha, '--', '*.test.ts').split('\n').map((l) => l.slice(sha.length + 1)).filter((f) => blob(before, f)) } catch { /* None does. */ }
  const tests = [...new Set([...then.filter((t) => t.test).map((t) => t.path), ...standing])]
  if (!tests.length) return true
  const file = join(common, 'mayorly-proof', `${git(root, 'rev-parse', `${sha}^{tree}`)}.json`)
  // Kept with the proof, so that a push that only had to say something is not tried all over again.
  let lost = json(file)?.before?.[before]
  if (!lost) {
    const release = await lockAt(join(common, 'mayorly-proof.lock'))
    try {
      const folder = proofFolder(root, common, main, sha)
      console.log(`The tests this changes, as they were before: ${tests.length} files.`)
      try {
        git(folder, 'checkout', '-q', before, '--', ...then.map((t) => t.path))
        lost = []
        for (const [dir, files] of [['', tests.filter((t) => !t.startsWith('server/'))], ['server', tests.filter((t) => t.startsWith('server/')).map((t) => t.slice(7))]]) {
          if (!files.length || stopping) continue
          const part = { name: dir ? "the server's" : 'the tests', dir, tool: 'vitest', args: [...files, '--maxWorkers=3'] }
          let r = await runPart(folder, part)
          // Once more those alone that failed: a busy computer is no answer.
          const again = [...new Set(r.failed.map((f) => f.split(' ')[0]))]
          if (!r.ok && again.length) r = await runPart(folder, { ...part, args: [...again, '--maxWorkers=1'] })
          if (!r.ok && !r.failed.length) throw new Error(`The tests as they were could not be run: ${failureLines(r.text).slice(-5).join(' ')}`)
          lost.push(...r.failed.map((f) => (dir ? `${dir}/${f}` : f)))
        }
      } finally { git(folder, '-c', 'core.hooksPath=/dev/null', 'checkout', '-q', '--detach', '-f', sha) }
      if (stopping) throw new Error('Check interrupted.')
      const proof = json(file)
      if (proof) writeFileSync(file, `${JSON.stringify({ ...proof, before: { [before]: lost } }, null, 2)}\n`)
    } finally { release() }
  }
  const says = git(root, 'log', '--format=%B', `${before}..${sha}`)
  const said = onPurpose(says)
  // "This reverts commit <sha>.", in git's own words: a test goes back to what it was before that one.
  for (const [, bad] of says.matchAll(/^This reverts commit ([a-f0-9]{40})/gm)) {
    for (const f of git(root, 'diff-tree', '--no-commit-id', '--name-only', '-r', bad).split('\n')) if (blob(sha, f) === blob(`${bad}^`, f)) said.set(f, said.get(f) ?? `${bad.slice(0, 8)} is taken back`)
  }
  const files = [...new Set([...lost.map((f) => f.split(' ')[0]), ...then.filter((t) => t.test && t.gone).map((t) => t.path)])]
  const unsaid = files.filter((f) => !said.has(f))
  for (const f of files) if (said.has(f)) console.log(`Changed on purpose, as a commit says: ${f}: ${said.get(f)}`)
  if (!unsaid.length) return true
  console.log('Held before, and not any more:')
  for (const f of unsaid) {
    const names = lost.filter((l) => l.split(' ')[0] === f)
    console.log(names.length ? names.map((l) => `    ${l}`).join('\n') : `    ${f}, all of it: the file is gone`)
  }
  console.log(`If that is what this change is for, say so in a commit of it, a line for each file:\n${unsaid.map((f) => `    Changed on purpose: ${f}: <what is otherwise now, and who asked for it>`).join('\n')}\nIf not, this is what the change broke.`)
  return false
}

/** Whether as many tests ran for it as for what main has now. A condition round a few of them, or a line in a config, switches some
 *  off without a word, and the next commit breaks what those held. */
function asManyTests(root, common, sha, before) {
  const proof = (c) => json(join(common, 'mayorly-proof', `${git(root, 'rev-parse', `${c}^{tree}`)}.json`))
  const fewer = fewerTests(proof(before), proof(sha))
  if (!fewer.length) return true
  const what = fewer.map((f) => `${f.name}: ${count(f.now)}, and ${count(f.then)} before`).join('; ')
  const says = git(root, 'log', '--format=%B', `${before}..${sha}`)
  if (onPurpose(says).size || /^This reverts commit [a-f0-9]{40}/m.test(says)) { console.log(`Fewer tests, as a commit says: ${what}.`); return true }
  console.log(`Fewer tests ran for it than for what main has now: ${what}.\nIf that is meant, say so in a commit of it:\n    Changed on purpose: <the file they were in>: <what no longer has to hold, and why>\nIf not, something switches them off.`)
  return false
}

let options = {}
try {
  ;({ values: options } = parseArgs({ options: {
    commit: { type: 'string' }, proven: { type: 'string' }, again: { type: 'boolean' },
    hooks: { type: 'boolean' }, 'pre-push': { type: 'boolean' }, 'after-pull': { type: 'boolean' }, install: { type: 'boolean' }, still: { type: 'string' },
  } }))
  if (options.hooks && process.env.CI !== undefined) process.exit(0)
  let root
  try { root = git(process.cwd(), 'rev-parse', '--show-toplevel') } catch (error) { if (options.hooks) process.exit(0); throw error }
  // What is in no commit is in no proof either, and a build takes in whatever drawing lies in that folder (lib/art.ts).
  const beside = () => {
    const list = (...args) => git(root, 'status', '--porcelain', ...args).split('\n').map((l) => l.trim().replace(/^\S+\s+/, '')).filter(Boolean)
    const loose = [...list('--untracked-files=no'), ...list('--untracked-files=all', '--', 'src/renderer/src/assets')]
      .filter((f) => f !== 'package.json' || !sameButScripts(git(root, 'show', 'HEAD:package.json'), readFileSync(join(root, 'package.json'), 'utf8')))
    if (loose.length) throw new Error(`These changes are in no commit, so nothing proves them. Commit them first: ${[...new Set(loose)].join(', ')}.`)
  }
  const still = (sha) => {
    if (git(root, 'rev-parse', 'HEAD') !== sha) throw new Error(`${sha.slice(0, 8)} is proven, and the folder is at another commit by now. Ask again.`)
    beside()
  }
  if (options.hooks) setHooks(root)
  else if (options.still) still(git(root, 'rev-parse', '--verify', '--end-of-options', `${options.still}^{commit}`))
  else {
    const common = git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    const main = dirname(common)
    let ok = true
    if (options['pre-push']) {
      for (const { sha, before } of pushes(readFileSync(0, 'utf8'))) {
        if (before) {
          // Git runs this before it looks at that, and two minutes later takes none of it.
          try { git(root, 'cat-file', '-e', `${before}^{commit}`) } catch { throw new Error('Main has gone on elsewhere, and git will not take this push. git pull first.') }
        }
        if (!await commitCheck(root, common, main, sha, options) || (before && (!await heldBefore(root, common, main, sha, before) || !asManyTests(root, common, sha, before)))) { ok = false; break }
      }
    } else if (options.install) {
      // A pull brings the hooks and sets nothing, and not everybody runs npm install after it.
      setHooks(root)
      beside()
      const head = git(root, 'rev-parse', 'HEAD')
      // Proven a while ago, perhaps, and built with what is there now.
      dependencies(root, main, head)
      ok = await commitCheck(root, common, main, head, options)
      // It took minutes, and the folder may have gone on.
      if (ok) still(head)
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
