import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The workflows may put something on every computer, so what they are made of is held to a few rules here: an action by
// its commit, no job that may do more than it has to, and a check from outside that fails only for a server that is down.

const at = new URL('../../.github/workflows/', import.meta.url)
const files = readdirSync(at).filter((f) => f.endsWith('.yml')).map((f) => ({ f, text: readFileSync(new URL(f, at), 'utf8').replace(/\r\n/g, '\n') }))
const of = (f: string) => files.find((x) => x.f === f)!.text

/** The keys of a workflow and what stands under each, by how far in they are: enough for what one asks of another. */
interface Keys { is: string; of: Record<string, Keys> }
function keysOf(text: string): Keys {
  const all: Keys = { is: '', of: {} }
  const open: [number, Keys][] = [[-1, all]]
  for (const [, space, name, is] of text.matchAll(/^( *)([\w-]+):(?: +([^#\n]*?))? *(?:#.*)?$/gm)) {
    while (open.at(-1)![0] >= space.length) open.pop()
    const here: Keys = { is: is ?? '', of: {} }
    open.at(-1)![1].of[name] = here
    open.push([space.length, here])
  }
  return all
}

describe('the workflows', () => {
  // GitHub looks at that only as the first of them starts, and then starts none: a push to main was no release for it.
  it('give each one they call all it asks for, and nothing it does not know', () => {
    const calls = files.flatMap(({ f, text }) => Object.entries(keysOf(text).of.jobs.of).flatMap(([job, { of: j }]) => {
      const to = j.uses?.is.match(/^\.\/\.github\/workflows\/(.+)$/)?.[1]
      return to ? [{ from: `${f}, ${job}`, asks: keysOf(of(to)).of.on.of.workflow_call.of, gives: { inputs: j.with?.of ?? {}, secrets: j.secrets?.of ?? {} } }] : []
    }))
    expect(calls.length).toBeGreaterThan(12)
    for (const { from, asks, gives } of calls) for (const kind of ['inputs', 'secrets'] as const) {
      const known = asks[kind]?.of ?? {}
      expect(Object.keys(gives[kind]).filter((x) => !known[x]), `${from}, ${kind} it does not know`).toEqual([])
      expect(Object.keys(known).filter((x) => known[x].of.required?.is === 'true' && !gives[kind][x]), `${from}, ${kind} it has to have`).toEqual([])
    }
  })

  it('name every action by its commit, with its version beside it', () => {
    const uses = files.flatMap(({ f, text }) => [...text.matchAll(/^ *- uses: (.*)$/gm)].map((m) => `${f}: ${m[1]}`))
    expect(uses.length).toBeGreaterThan(20)
    for (const u of uses) expect(u).toMatch(/: [\w.-]+\/[\w.-]+@[0-9a-f]{40}( # v\d+\.\d+\.\d+)?$/)
    for (const u of uses.filter((x) => x.includes(' actions/'))) expect(u).toMatch(/ # v\d/)
    // One commit an action, everywhere the same.
    const by = new Map<string, Set<string>>()
    for (const u of uses) { const [name, commit] = u.replace(/^.*?: /, '').split('@'); by.set(name, (by.get(name) ?? new Set()).add(commit)) }
    for (const [name, commits] of by) expect([...commits], name).toHaveLength(1)
  })

  it('say what they may do, and only what makes a release may write', () => {
    for (const { f, text } of files) {
      // voice-models.yml is one job, which makes a release, and runs again whenever it is changed: so it is left as it is.
      if (f !== 'voice-models.yml') expect(text.split('\njobs:\n')[0], f).toMatch(/^permissions:( \{\}|\n {2}contents: read)$/m)
      expect([...text.matchAll(/: write$/gm)].length, f).toBe(f === 'dist.yml' || f === 'voice-models.yml' ? 1 : 0)
    }
  })

  it('leave no sign-in of GitHub\'s behind in what was checked out', () => {
    for (const { f, text } of files) expect([...text.matchAll(/persist-credentials: false/g)].length, f).toBe([...text.matchAll(/uses: actions\/checkout@/g)].length)
  })

  it('never hold a release back for a hole somebody found in a package', () => {
    expect(of('ci.yml')).toMatch(/^ {2}audit:$/m)
    expect(/MAY_FAIL: (.*)/.exec(of('checks.yml'))![1].split(' ')).toContain('audit')
  })

  it('give each platform one of its own, which the release calls with what it is and nothing it need not know', () => {
    const PLATFORMS = ['mac', 'windows', 'linux', 'iphone', 'android', 'watch', 'vision', 'web', 'extension']
    const release = of('dist.yml')
    for (const p of PLATFORMS) {
      const text = of(`${p}.yml`)
      // By hand too, and on its own.
      expect(text, p).toMatch(/^ {2}workflow_call:$/m)
      expect(text, p).toMatch(/^ {2}workflow_dispatch:/m)
      const call = new RegExp(`^ {2}${p}:\\n((?: {4}.*\\n)+)`, 'm').exec(release)![1]
      expect(call, p).toContain(`uses: ./.github/workflows/${p}.yml`)
      expect(call, p).toContain('version: ${{ needs.version.outputs.is }}')
      expect(call, p).toContain('source: ${{ needs.version.outputs.source }}')
      // What it asks for it is given, and nobody is given everything.
      const asks = [...(/^ {4}secrets:\n((?: {6}.*\n)+)/m.exec(text)?.[1] ?? '').matchAll(/^ {6}(\w+):$/gm)].map((m) => m[1])
      const given = [...call.matchAll(/^ {6}(\w+): \$\{\{ secrets\.(\w+) \}\}$/gm)].map((m) => { expect(m[1]).toBe(m[2]); return m[1] })
      expect(given.sort(), p).toEqual(asks.sort())
    }
    for (const { f, text } of files) expect(text, f).not.toContain('secrets: inherit')
  })

  it('publish what a release has to have, whatever became of the newer platforms, and wait for none that gives it nothing', () => {
    const publish = of('dist.yml').split('\n  publish:\n')[1]
    expect(publish).toContain('pattern: release-*')
    for (const file of ['latest.yml', 'latest-mac.yml', 'mayorly-phone.json']) expect(publish.split('Publish the release')[0]).toContain(`release/${file}`)
    const waits = /needs: \[(.*)\]/.exec(publish)![1].split(', ')
    for (const p of ['checks', 'mac', 'windows', 'linux', 'iphone', 'android', 'extension', 'web']) expect(waits).toContain(p)
    for (const p of ['shell', 'watch', 'vision']) expect(waits).not.toContain(p)
    // What goes into it is named so, and nothing else is.
    for (const p of ['mac', 'windows', 'linux', 'iphone', 'android', 'extension']) expect(of(`${p}.yml`), p).toMatch(/release-/)
    for (const p of ['apple', 'web']) expect(of(`${p}.yml`), p).not.toMatch(/name: release-/)
  })

  it('say with each release what is new and for whom, and hold none back for it', () => {
    const before = of('dist.yml').split('\n  publish:\n')[1].split('- name: Publish the release')[0]
    const news = before.split('- name: The news')[1]
    expect(news).toContain('continue-on-error: true')
    expect(news).toContain('node scripts/news.mjs --version "$MAYORLY_VERSION" --commit "$SOURCE" > ../mayorly-news.json')
    // Under the name the apps ask for (src/main/updatenews.ts).
    expect(readFileSync(new URL('../../src/main/updatenews.ts', import.meta.url), 'utf8')).toContain('/mayorly-news.json`')
    for (const file of ['NOTES.md', 'scripts/news.mjs', 'src/shared/notes.ts']) expect(before).toContain(`            ${file}\n`)
    // Who opens a release came for the news. What the push was about is for whoever builds Mayorly, and comes last.
    expect(of('dist.yml')).toMatch(/\{ cat news\.md [^\n]*This build: [^\n]*PUSHED[^\n]*\} > release\.md/)
  })

  it('put the server up from main alone, once its commit has passed, one after the other', () => {
    const text = of('web.yml')
    expect(/^ {2}checks:\n((?: {4}.*\n)+)/m.exec(text)![1]).toMatch(/if: github\.ref == 'refs\/heads\/main'[\s\S]*uses: \.\/\.github\/workflows\/checks\.yml/)
    const live = text.split('\n  live:\n')[1]
    expect(live).toMatch(/needs: \[open, checks\][\s\S]*group: web-live\n\s+cancel-in-progress: false/)
    expect(text.split('\n  live:\n')[0]).not.toContain('secrets.RAILWAY_API_TOKEN')
    // Neither the folder nor the shell there knows what a Mac's does: which project it is, and that $_ is the CLI.
    const deploy = readFileSync(new URL('../scripts/deploy.mjs', import.meta.url), 'utf8')
    expect(deploy).toMatch(/delete env\._\n/)
    for (const call of deploy.matchAll(/railway\('(?:config|up)'[^\n]*/g)) expect(call[0]).toContain('...OF')
  })

  // On 2027-01-01 a commit that asked for no run of its own came while the one before it was being checked: that one stood back for it, and the server stayed as it was.
  it.skipIf(process.platform === 'win32' || spawnSync('jq', ['--version']).status !== 0)('put a commit up though something newer is on main, and never over something newer that is up', () => {
    const step = of('web.yml').split('- name: Whether there is anything to do\n')[1].split('run: |\n')[1].split(/\n {6}- /)[0].replace(/^ {10}/gm, '')
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-due-'))
    try {
      const { GIT_DIR: _, GIT_WORK_TREE: __, GIT_INDEX_FILE: ___, ...env } = process.env
      const git = (...args: string[]) => execFileSync('git', ['-C', join(dir, 'main'), '-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8', env }).trim()
      mkdirSync(join(dir, 'main'))
      git('init', '-q', '-b', 'main')
      const commit = (says: string) => (git('commit', '-q', '--allow-empty', '-m', says), git('rev-parse', 'HEAD'))
      const [before, mine, words] = [commit('Before'), commit('A mend'), commit('Words alone [skip ci]')]
      // GitHub and the server, as this step asks them.
      mkdirSync(join(dir, 'bin'))
      const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8', env }).trim()
      writeFileSync(join(dir, 'bin/git'), `#!/bin/bash\nexec ${real} "\${@/#https:\\/\\/github.com*/$MAIN}"\n`)
      writeFileSync(join(dir, 'bin/curl'), '#!/bin/bash\n[ -n "$LIVE" ] && echo "{\\"ok\\":true,\\"commit\\":\\"$LIVE\\"}"\n')
      for (const f of ['git', 'curl']) chmodSync(join(dir, 'bin', f), 0o755)
      const due = (live: string, token = 'x') => {
        const [out, temp] = [join(dir, 'out'), mkdtempSync(join(dir, 'temp-'))]
        writeFileSync(out, '')
        const r = spawnSync('bash', ['-e', '-c', step], { encoding: 'utf8', env: { ...env, PATH: `${join(dir, 'bin')}:${env.PATH}`, MAIN: join(dir, 'main'), LIVE: live, RAILWAY_API_TOKEN: token, API: 'https://api.example.com', GITHUB_SHA: mine, GITHUB_REPOSITORY: 'a/b', GITHUB_OUTPUT: out, RUNNER_TEMP: temp } })
        expect(r.status, r.stderr).toBe(0)
        return readFileSync(out, 'utf8').includes('go=yes')
      }
      expect({ older: due(before), itself: due(mine), newer: due(words), silent: due(''), unknown: due('0'.repeat(40)), 'no token': due(before, '') })
        .toEqual({ older: true, itself: false, newer: false, silent: true, unknown: true, 'no token': false })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('put the home page up without a release of every platform', () => {
    const ignored = /paths-ignore: \[(.*)\]/.exec(of('dist.yml'))![1], heard = /paths: \[(.*)\]/.exec(of('web.yml'))![1]
    for (const path of ["'src/site/**'", "'vite.site.config.ts'"]) for (const list of [ignored, heard]) expect(list).toContain(path)
    // The phone's page is in the app and on the server, so it is news to both.
    expect(ignored).not.toContain('src/phone')
  })

  it('ask from outside whether the server is up, with no secret, and make no release by that', () => {
    const text = of('uptime.yml')
    expect(text).toContain('/health')
    expect(text).not.toMatch(/secrets\.|github\.token/)
    expect(of('dist.yml')).toContain("'.github/workflows/uptime.yml'")
  })
  it('build the iPhone, the watch and Vision Pro for their simulators, signed by nobody, and say what a compiler said', () => {
    const text = of('apple.yml')
    expect(text).toContain('runs-on: xcode-27')
    expect(text).toContain('node ../../scripts/aloud.mjs swift test')
    // `-` is no one's name: what a simulator is content with, and all its keychain wants.
    expect(text).toMatch(/SIGNING: .*'CODE_SIGN_IDENTITY=- [^']*DEVELOPMENT_TEAM= [^']*' \|\| 'CODE_SIGNING_ALLOWED=NO'/)
    expect(text).toMatch(/node scripts\/aloud\.mjs xcodebuild [\s\S]*\$SIGNING /)
    expect(text).not.toMatch(/secrets\.|altool|notarytool|allowProvisioning/)
    for (const [f, scheme, sdk, system] of [['iphone.yml', 'App', 'iphonesimulator', 'iOS'], ['watch.yml', 'MayorlyWatch', 'watchsimulator', 'watchOS'], ['vision.yml', 'MayorlyVision', 'xrsimulator', 'visionOS']]) {
      expect(of(f), f).toMatch(new RegExp(`uses: \\./\\.github/workflows/apple\\.yml\\n[\\s\\S]*scheme: ${scheme}\\n\\s+sdk: ${sdk}\\n\\s+system: ${system}\\n`))
    }
    expect(of('watch.yml')).toContain('tests: true')
  })
})
