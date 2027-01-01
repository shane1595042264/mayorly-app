import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// The gate itself (scripts/check.mjs, .githooks), tried with real pushes, merges and installs between small repositories that are
// thrown away. The test programs in them are stand-ins: what is tried here is what the gate makes of them, not what they find.

const base = realpathSync(mkdtempSync(join(tmpdir(), 'mayorly-gate-')))
afterAll(() => rmSync(base, { recursive: true, force: true }), 60_000)

/** Nothing of whoever runs this: not their git's settings, nor the checkout a hook was called from. */
const clean: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
for (const name of [...execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).trim().split('\n'), 'CI', 'EYE_SRC']) delete clean[name]
writeFileSync(join(base, 'gitconfig'), '[user]\nname = t\nemail = t@example.com\n[commit]\ngpgsign = false\n[init]\ndefaultBranch = main\n[advice]\ndetachedHead = false\n')

const TSC = 'process.exit(0)\n'
/** As src/main/release.test.ts does, the app's part makes a repository of its own in a folder of its own. It fails where a commit has a file
 *  named `broken`, and never ends with one named `hangs`; `many` is how many tests each part has, and `art` has it look for the drawings.
 *  A test file in these repositories holds that two files are alike ("// a.ts like b.ts") or that one is there. */
const VITEST = `import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const tests = process.argv.slice(3).filter((a) => !a.startsWith('--') && existsSync(a))
  .flatMap((a) => statSync(a).isDirectory() ? readdirSync(a, { recursive: true }).map((f) => join(a, f)) : [a]).filter((f) => f.endsWith('.test.ts'))
const text = (f) => existsSync(f) ? readFileSync(f, 'utf8') : null
const failed = tests.filter((f) => {
  const [, a, b] = /^\\/\\/ (\\S+) like (\\S+)/m.exec(text(f)) ?? []
  return a && (text(a) === null || text(a) !== text(b))
})
let ok = !existsSync('broken') && !failed.length && (!existsSync('art') || existsSync(process.env.MAYORLY_ASSETS ?? ''))
while (existsSync('hangs')) { /* Lets go of nothing, so no limit for a test stops it. */ }
const many = text('many') ?? '1'
if (process.argv.includes('src/main')) {
  const dir = mkdtempSync(join(tmpdir(), 'mayorly-gate-own-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  try { git('init', '-q', '-b', 'main'); writeFileSync(join(dir, 'work'), 'x'); git('add', '-A'); git('commit', '-qm', 'x') } catch { ok = false }
  rmSync(dir, { recursive: true, force: true })
}
if (process.env.SLOW) await new Promise((done) => setTimeout(done, Number(process.env.SLOW)))
const skips = existsSync('skips') ? ' | 3 skipped' : ''
console.log(ok ? '      Tests  ' + many + ' passed' + skips + ' (' + many + ')' : (failed.length ? failed : ['src/some.test.ts']).map((f) => ' FAIL  ' + f + ' > holds').join('\\n') + '\\n      Tests  1 failed (1)')
process.exit(ok ? 0 : 1)
`
const EYE = "console.log(`the code in ${process.env.EYE_SRC ?? 'this checkout'}`)\nprocess.exit(process.env.NO_ELECTRON ? 3 : 0)\n"

function repo(name: string) {
  const root = join(base, name)
  const [origin, main] = [join(root, 'origin.git'), join(root, 'Mayorly')]
  mkdirSync(main, { recursive: true })
  const at = (dir: string) => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, env: clean, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    const run = (program: string, args: string[], env: object = {}) => {
      const r = spawnSync(program, args, { cwd: dir, env: { ...clean, ...env }, encoding: 'utf8' })
      return { ok: r.status === 0, said: `${r.stdout}${r.stderr}` }
    }
    return {
      dir, git,
      check: (args: string[], env?: object) => run(process.execPath, ['scripts/check.mjs', ...args], env),
      /** The gate as it is but for a few words: what takes minutes there takes a second here. */
      quicker(words: [string, string][]) {
        const file = join(dir, 'scripts/check.mjs')
        let text = readFileSync(file, 'utf8')
        for (const [is, as] of words) {
          expect(text.split(is)).toHaveLength(2)
          text = text.replace(is, as)
        }
        writeFileSync(file, text)
        git('commit', '-qam', 'A quicker gate')
      },
      /** A git that may run a hook, and may fail. */
      tries: (args: string[], env?: object) => run('git', args, env),
      commit(files: Record<string, string>, says = 'A change') {
        for (const [file, text] of Object.entries(files)) {
          mkdirSync(join(dir, file, '..'), { recursive: true })
          writeFileSync(join(dir, file), text)
        }
        git('add', '-A')
        git('commit', '-qm', says)
        return git('rev-parse', 'HEAD')
      },
      /** What somebody finds who comes back to it: the branch, the commit, and what is not as in it. */
      stands: () => [git('branch', '--show-current'), git('log', '--format=%s', '-1'), git('status', '--short')],
    }
  }
  execFileSync('git', ['init', '-q', '--bare', origin], { env: clean })
  const m = at(main)
  m.git('init', '-q')
  m.git('remote', 'add', 'origin', origin)
  // As it was before the gate.
  cpSync('.gitignore', join(main, '.gitignore'))
  // The links of a worktree are no folders, so the real one shows them too.
  appendFileSync(join(main, '.gitignore'), '\nnode_modules\n')
  for (const dir of ['', 'server']) {
    for (const [file, text] of [['typescript/bin/tsc', TSC], ['vitest/vitest.mjs', VITEST]]) {
      mkdirSync(join(main, dir, 'node_modules', file, '..'), { recursive: true })
      writeFileSync(join(main, dir, 'node_modules', file), text)
    }
  }
  m.commit({ 'README.md': 'One\n', 'server/README.md': 'One\n', 'src/work.ts': 'export {}\n' }, 'Before the gate')
  cpSync('.githooks', join(main, '.githooks'), { recursive: true })
  for (const hook of readdirSync('.githooks')) chmodSync(join(main, '.githooks', hook), 0o755)
  mkdirSync(join(main, 'scripts'))
  for (const file of ['check.mjs', 'check-lib.mjs']) cpSync(join('scripts', file), join(main, 'scripts', file))
  m.commit({ 'scripts/e2e-eye.mjs': EYE, 'scripts/e2e-desk.mjs': EYE }, 'The gate')
  // What npm install does.
  m.check(['--hooks'])
  m.git('-c', 'core.hooksPath=/dev/null', 'push', '-q', '-u', 'origin', 'main')
  return {
    ...m, origin,
    onMain: () => execFileSync('git', ['log', '--format=%s', '-1', 'main'], { cwd: origin, env: clean, encoding: 'utf8' }).trim(),
    /** A linked worktree on a branch of its own, its packages linked to the main checkout's. */
    worktree(branch: string, from = 'main', packages = ['', 'server']) {
      const dir = join(main, '.claude/worktrees', branch)
      m.git('worktree', 'add', '-q', '-b', branch, dir, from)
      for (const d of packages) symlinkSync(join(main, d, 'node_modules'), join(dir, d, 'node_modules'), 'dir')
      return at(dir)
    },
  }
}

describe.skipIf(process.platform === 'win32')('the gate', { timeout: 60_000 }, () => {
  it('lets a good push from a linked worktree through, and leaves that worktree as it was', () => {
    const r = repo('push')
    const w = r.worktree('work')
    w.commit({ 'README.md': 'Two\n' }, 'A good change')
    const before = w.stands()
    const push = w.tries(['push', 'origin', 'HEAD:main'])
    expect({ pushed: push.ok, main: r.onMain(), stands: w.stands() }).toEqual({ pushed: true, main: 'A good change', stands: before })
  })

  it('leaves a linked worktree on its branch when what it pushes was proven before', () => {
    const r = repo('proven')
    const w = r.worktree('work')
    w.commit({ 'src/core/a.test.ts': '// As it was\n' }, 'A test')
    w.check(['--commit', 'HEAD'])
    w.tries(['push', 'origin', 'HEAD:main'])
    w.commit({ 'src/core/a.test.ts': '// A line more\n' }, 'A good change')
    w.check(['--commit', 'HEAD'])
    const before = w.stands()
    w.tries(['push', 'origin', 'HEAD:main'])
    expect({ main: r.onMain(), stands: w.stands() }).toEqual({ main: 'A good change', stands: before })
  })

  it('checks a merge and a rebase in a linked worktree, and leaves it as git did', () => {
    const r = repo('merge')
    const [a, b] = [r.worktree('merges'), r.worktree('rebases')]
    a.commit({ 'server/README.md': 'Two\n' }, 'Of a')
    b.commit({ 'server/README.md': 'Three\n' }, 'Of b')
    r.commit({ 'README.md': 'Two\n' }, 'Of main')
    const merge = a.tries(['merge', '--no-edit', 'main'])
    const rebase = b.tries(['rebase', 'main'])
    expect([/Proven/.test(merge.said), a.stands()]).toEqual([true, ['merges', "Merge branch 'main' into merges", '']])
    expect([/Proven/.test(rebase.said), b.stands()]).toEqual([true, ['rebases', 'Of b', '']])
  })

  it('lets nothing unproven through from a worktree that stands on a commit from before the gate', () => {
    const r = repo('older')
    const w = r.worktree('older', 'main~1')
    w.commit({ broken: '' }, 'Broken')
    const push = w.tries(['push', '--force', 'origin', 'HEAD:main'])
    expect({ pushed: push.ok, main: r.onMain() }).toEqual({ pushed: false, main: 'The gate' })
  })

  it('needs no packages of the worktree, since it uses the main checkout\'s', () => {
    const r = repo('packages')
    const w = r.worktree('codex', 'main', [''])
    w.commit({ 'README.md': 'Two\n' }, 'A good change')
    const push = w.tries(['push', 'origin', 'HEAD:main'])
    expect({ pushed: push.ok, said: /Run npm ci in the main checkout/.test(push.said) }).toEqual({ pushed: true, said: false })
  })

  it('makes its folder anew when somebody has deleted it, as docs/release.md says one can', () => {
    const r = repo('deleted')
    expect(r.check(['--commit', 'HEAD']).ok).toBe(true)
    renameSync(join(r.dir, '.claude/worktrees/proof'), join(base, 'deleted/gone'))
    r.commit({ 'README.md': 'Two\n' })
    expect(r.check(['--commit', 'HEAD']).said).toMatch(/^Proven/m)
  })

  it('goes on after a check that was cut off while git wrote its folder', () => {
    const r = repo('cut')
    expect(r.check(['--commit', 'HEAD']).ok).toBe(true)
    writeFileSync(join(r.dir, '.git/worktrees/proof/index.lock'), '')
    r.commit({ 'README.md': 'Two\n' })
    expect(r.check(['--commit', 'HEAD']).said).toMatch(/^Proven/m)
  })

  it('has no proof for good of a stream that was never tried', () => {
    const r = repo('stream')
    const first = r.check(['--commit', 'HEAD'], { NO_ELECTRON: '1' })
    // A Linux machine may have no screen to open a window on, seen or unseen: there it is said and let pass.
    if (process.platform === 'linux') return void expect([first.ok, first.said]).toEqual([true, expect.stringContaining('not tried here: the stream')])
    // Electron is back, and an install asks.
    expect(r.check(['--install']).said).toMatch(/^Proven.*the types(?:,| and) the stream/m)
  })

  it('does not take a commit for proven that has no check of the stream any more', () => {
    const r = repo('no-stream')
    r.git('rm', '-q', 'scripts/e2e-eye.mjs')
    r.git('commit', '-qm', 'Tidy the scripts')
    expect(r.tries(['push', 'origin', 'main']).ok).toBe(false)
  })

  it('tries the code of the commit, whatever is set in the terminal', () => {
    const r = repo('terminal')
    expect(r.check(['--commit', 'HEAD'], { EYE_SRC: '/somewhere/older' }).said).toContain('the code in this checkout')
  })

  it('installs nothing beside a new drawing that is in no commit, since a build takes in whatever lies in that folder', () => {
    const r = repo('new-drawing')
    mkdirSync(join(r.dir, 'src/renderer/src/assets/art'), { recursive: true })
    writeFileSync(join(r.dir, 'src/renderer/src/assets/art/icon.eye.png'), '')
    const install = r.check(['--install'])
    expect({ ok: install.ok, names: install.said.includes('icon.eye.png') }).toEqual({ ok: false, names: true })
  })

  it('installs nothing when the files or the commit went on while it checked', async () => {
    for (const goesOn of ['edit', 'merge'] as const) {
      const r = repo(`while-${goesOn}`)
      r.git('checkout', '-q', '-b', 'next')
      r.commit({ broken: '' }, 'Broken')
      r.git('checkout', '-q', 'main')
      const install = spawn(process.execPath, ['scripts/check.mjs', '--install'], { cwd: r.dir, env: { ...clean, SLOW: '1500' }, stdio: 'ignore' })
      const ended = new Promise<number | null>((done) => install.on('close', done))
      // It has looked at the files by the time it holds the folder.
      while (!existsSync(join(r.dir, '.git/mayorly-proof.lock')) && install.exitCode === null) await new Promise((done) => setTimeout(done, 20))
      if (goesOn === 'edit') writeFileSync(join(r.dir, 'src/work.ts'), 'half an edit')
      else r.git('-c', 'core.hooksPath=/dev/null', 'merge', '-q', 'next')
      expect([goesOn, await ended]).toEqual([goesOn, 1])
    }
  })

  it('checks a pull that had a conflict too', () => {
    const r = repo('conflict')
    r.git('checkout', '-q', '-b', 'theirs')
    r.commit({ 'README.md': 'Theirs\n', broken: '' }, 'Broken')
    r.git('checkout', '-q', 'main')
    r.commit({ 'README.md': 'Mine\n' }, 'Mine')
    r.tries(['merge', 'theirs'])
    writeFileSync(join(r.dir, 'README.md'), 'Both\n')
    r.git('add', '-A')
    expect(r.tries(['commit', '--no-edit']).said).toContain('Not proven')
  })

  it('asks for a pull at once when main has gone on elsewhere, since git will not take the push however good it is', () => {
    const r = repo('behind')
    const pc = join(base, 'behind/pc')
    r.git('clone', '-q', r.origin, pc)
    writeFileSync(join(pc, 'README.md'), 'Of the PC\n')
    for (const args of [['commit', '-qam', 'Of the PC'], ['push', '-q', 'origin', 'main']]) execFileSync('git', args, { cwd: pc, env: clean, stdio: 'ignore' })
    r.commit({ 'server/README.md': 'Mine\n' }, 'Mine')
    const push = r.tries(['push', 'origin', 'main'])
    expect({ pushed: push.ok, checked: /tests, core/.test(push.said), says: /pull/.test(push.said.replace(/^hint.*$/gm, '')) }).toEqual({ pushed: false, checked: false, says: true })
  })

  it('lets a bad release be taken back as docs/release.md says: git revert, and push', () => {
    const r = repo('revert')
    r.commit({ 'src/shared/soon.ts': 'a minute', 'src/shared/soon.test.ts': '// src/shared/soon.ts like src/shared/soon.ts\n' }, 'A bad change')
    expect(r.tries(['push', 'origin', 'main']).ok).toBe(true)
    r.git('revert', '--no-edit', 'HEAD')
    const push = r.tries(['push', 'origin', 'main'])
    expect({ pushed: push.ok, main: r.onMain() }).toEqual({ pushed: true, main: 'Revert "A bad change"' })
  })

  it('tries a test with what it stands on as it was, when that alone was made to fit', () => {
    const r = repo('fixture')
    const [code, fixture] = ['src/shared/quiet.ts', 'src/shared/quiet.fixture.ts']
    r.commit({ [code]: 'after a second', [fixture]: 'after a second', 'src/shared/quiet.test.ts': `// ${code} like ${fixture}\nimport './quiet.fixture'\n` }, 'Quiet after a second')
    expect(r.tries(['push', 'origin', 'main']).ok).toBe(true)
    r.commit({ [code]: 'after five', [fixture]: 'after five' }, 'Something else')
    expect({ pushed: r.tries(['push', 'origin', 'main']).ok, main: r.onMain() }).toEqual({ pushed: false, main: 'Quiet after a second' })
  })

  it('asks nothing of a test that is new, which was written for what it stands on now', () => {
    const r = repo('new-test')
    const [code, fixture] = ['src/shared/quiet.ts', 'src/shared/quiet.fixture.ts']
    const test = (name: string) => ({ [`src/shared/${name}.test.ts`]: `// ${code} like ${fixture}\nimport './quiet.fixture'\n` })
    r.commit({ [code]: 'after a second', [fixture]: 'after a second', ...test('quiet') }, 'Quiet after a second')
    expect(r.tries(['push', 'origin', 'main']).ok).toBe(true)
    r.commit({ [code]: 'after five', [fixture]: 'after five', ...test('later') }, 'Quiet after five\n\nChanged on purpose: src/shared/quiet.test.ts: after five seconds, as somebody asked for')
    const push = r.tries(['push', 'origin', 'main'])
    expect({ pushed: push.ok, names: push.said.includes('later.test.ts') }).toEqual({ pushed: true, names: false })
  })

  it('asks for a word where fewer tests run than main has now, whatever it is that switches them off', () => {
    const r = repo('fewer')
    r.commit({ many: '5' }, 'Five tests')
    expect(r.tries(['push', 'origin', 'main']).ok).toBe(true)
    r.commit({ many: '4' }, 'Tidy a config')
    const push = r.tries(['push', 'origin', 'main'])
    expect({ pushed: push.ok, main: r.onMain(), says: /tests, core: 4, and 5 before/.test(push.said) }).toEqual({ pushed: false, main: 'Five tests', says: true })
    r.git('commit', '-q', '--amend', '-m', 'One test less\n\nChanged on purpose: many: one of them held what nobody wants any more')
    expect({ pushed: r.tries(['push', 'origin', 'main']).ok, main: r.onMain() }).toEqual({ pushed: true, main: 'One test less' })
  })

  it('stops a test that never ends, and says which part it was in', () => {
    const r = repo('hangs')
    r.quicker([['20 * 60_000', '1_500']])
    r.commit({ hangs: '' }, 'A loop')
    const check = r.check(['--commit', 'HEAD'])
    expect({ ok: check.ok, says: /tests, core: failed[^]*was not through/.test(check.said), again: /once more/.test(check.said) }).toEqual({ ok: false, says: true, again: false })
  })

  it('waits for another check as long as that one is at it, and no longer', async () => {
    const r = repo('two-checks')
    r.quicker([['const SILENT = 480', 'const SILENT = 4'], ['}, 3000)', '}, 200)']])
    const w = r.worktree('second')
    w.commit({ 'README.md': 'Two\n' }, 'Of the second')
    const first = spawn(process.execPath, ['scripts/check.mjs', '--commit', 'HEAD'], { cwd: r.dir, env: { ...clean, SLOW: '2500' }, stdio: 'ignore' })
    const ended = new Promise<number | null>((done) => first.on('close', done))
    const lock = join(r.dir, '.git/mayorly-proof.lock')
    while (!existsSync(lock) && first.exitCode === null) await new Promise((done) => setTimeout(done, 20))
    const second = w.check(['--commit', 'HEAD'])
    expect([/^Waiting for the other check\.$/m.test(second.said), second.ok, await ended]).toEqual([true, true, 0])
    // And one that is no more, with a number some other program has by now.
    mkdirSync(lock)
    writeFileSync(join(lock, `${process.pid}-1.json`), JSON.stringify({ pid: process.pid, token: 'x', beats: true }))
    r.commit({ 'README.md': 'Three\n' })
    expect(r.check(['--commit', 'HEAD']).said).toMatch(/^Proven/m)
  })

  it('goes on after the repository was moved, with links to packages that lead nowhere', () => {
    const r = repo('moved')
    expect(r.check(['--commit', 'HEAD']).ok).toBe(true)
    for (const d of ['', 'server']) {
      const link = join(r.dir, '.claude/worktrees/proof', d, 'node_modules')
      unlinkSync(link)
      symlinkSync(join(base, 'moved/where-it-was', d, 'node_modules'), link, 'dir')
    }
    r.commit({ 'README.md': 'Two\n' })
    expect(r.check(['--commit', 'HEAD']).said).toMatch(/^Proven/m)
  })

  it('holds the drawings to the app\'s list of them, where their repository lies beside the main checkout', () => {
    const r = repo('drawings')
    mkdirSync(join(base, 'drawings/mayorly-assets'))
    r.commit({ art: '' }, 'A test of the drawings')
    expect(r.check(['--commit', 'HEAD']).ok).toBe(true)
  })

  it('has git ask from the first install on, where a pull brought the hooks and nobody ran npm install', () => {
    const r = repo('pulled')
    r.git('config', '--unset', 'core.hooksPath')
    r.check(['--install'])
    expect(r.git('config', '--get', 'core.hooksPath')).toBe(join(r.dir, '.githooks'))
  })

  it('tells after a build whether what was built is still what was proven', () => {
    const r = repo('still')
    const was = r.git('rev-parse', 'HEAD')
    expect(r.check(['--still', was]).ok).toBe(true)
    writeFileSync(join(r.dir, 'src/work.ts'), 'half an edit')
    expect(r.check(['--still', was]).ok).toBe(false)
    r.git('commit', '-qam', 'The whole of it')
    expect(r.check(['--still', was]).ok).toBe(false)
    expect(r.check(['--still', 'HEAD']).ok).toBe(true)
    for (const script of ['ship-mac.sh', 'ship-ios.sh', 'ship-testflight.sh']) expect(readFileSync(join('scripts', script), 'utf8'), script).toMatch(/check\.mjs --install[^]*check\.mjs --still/)
  })

  it('lets no check prove anything that is in no commit itself', () => {
    const r = repo('loose-check')
    r.commit({ broken: '' }, 'Broken')
    const check = join(r.dir, 'scripts/check.mjs')
    writeFileSync(check, readFileSync(check, 'utf8').replace('const ok = !stopping && (', 'const ok = true || ('))
    expect({ pushed: r.tries(['push', 'origin', 'main']).ok, main: r.onMain() }).toEqual({ pushed: false, main: 'The gate' })
  })

  it('installs nothing with other packages than it was proven with', () => {
    const r = repo('other-packages')
    const lock = (version: string) => JSON.stringify({ packages: { 'node_modules/electron': { version } } })
    const installed = (version: string) => ['', 'server'].forEach((d) => writeFileSync(join(r.dir, d, 'node_modules/.package-lock.json'), lock(version)))
    installed('1.0.0')
    r.commit({ 'package-lock.json': lock('1.0.0'), 'server/package-lock.json': lock('1.0.0') }, 'Packages')
    expect(r.check(['--install']).ok).toBe(true)
    installed('2.0.0')
    expect(r.check(['--install']).ok).toBe(false)
    // npm ci goes by the lock file that lies there, and that of a worktree's commit is another one.
    expect(r.check(['--install']).said).toContain('Run npm ci there')
    const w = r.worktree('newer')
    w.commit({ 'package-lock.json': lock('3.0.0'), 'server/package-lock.json': lock('3.0.0') }, 'A newer one')
    expect(w.check(['--commit', 'HEAD']).said).toContain('The package-lock.json there is another one')
  })

  it('says how many tests were passed by', () => {
    const r = repo('skips')
    r.commit({ skips: '' }, 'Some tests only on another day')
    expect(r.tries(['push', 'origin', 'main']).said).toMatch(/\b3 skipped|\bskipped 3/)
  })

  it('is asked on a PC as well, where npm run dist:win makes what is installed', () => {
    expect(JSON.parse(readFileSync('package.json', 'utf8')).scripts['dist:win']).toMatch(/check\.mjs --install/)
  })

  it('does not call an install well by the log of the one before it', () => {
    const home = join(base, 'home')
    const logs = join(home, 'Library/Application Support/Mayorly/logs')
    mkdirSync(logs, { recursive: true })
    const line = (at: number) => `${new Date(at).toISOString()} info  Mayorly 9.9.9 darwin arm64 electron 44.0.0 packaged=true\n`
    const script = join(base, 'installed.mjs')
    writeFileSync(script, readFileSync('scripts/installed.mjs', 'utf8').replace('< 20_000', '< 300').replace('await wait(2000)', 'await wait(1)'))
    const ask = (opened: number) => {
      const r = spawnSync(process.execPath, [script, '9.9.9', String(Math.floor(opened / 1000))], { env: { ...clean, HOME: home }, encoding: 'utf8' })
      return /does not say that 9\.9\.9 has started/.test(`${r.stdout}${r.stderr}`)
    }
    const now = Date.now()
    writeFileSync(join(logs, 'mayorly.log'), line(now - 3_600_000))
    expect(ask(now)).toBe(true)
    appendFileSync(join(logs, 'mayorly.log'), line(now + 1500))
    expect(ask(now)).toBe(false)
  })

  it('leaves nothing to commit in a fresh clone', () => {
    const r = repo('fresh')
    r.check(['--commit', 'HEAD'])
    expect([existsSync(join(r.dir, '.claude/worktrees/proof')), r.git('status', '--short')]).toEqual([true, ''])
    expect(readFileSync(join(r.dir, '.git/info/exclude'), 'utf8')).not.toContain('worktrees')
  })
})
