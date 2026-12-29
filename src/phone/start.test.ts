import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'

// The first start on an iPhone, and the one after it: the page as it is built, in what it takes for its app
// (scripts/e2e-phone-start.cjs). E2E_PHONE=<a folder> runs it, on GitHub's Mac or beside somebody at work: nobody sees it.
const { E2E_PHONE } = process.env

interface Start { after: number | null; up: number | null; wrong: string[]; platform: string; welcome: boolean; words: string }

it.runIf(!!E2E_PHONE)('comes up whole on an iPhone, welcomes whoever is new, and only once', { timeout: 180_000 }, () => {
  const [page, out] = [mkdtempSync(join(tmpdir(), 'phone-page-')), resolve(E2E_PHONE!, 'phone')]
  // An address there is none at, so that nothing of this reaches anybody.
  execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.phone.config.ts', '--outDir', page, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, MAIN_VITE_API_URL: 'https://api.mayorly.invalid' } })
  const electron = execFileSync(process.execPath, ['-p', "require('electron')"], { encoding: 'utf8' }).trim().split(/\r?\n/).at(-1)!
  const run = spawnSync(electron, [resolve('scripts/e2e-phone-start.cjs'), page, out], { encoding: 'utf8', timeout: 120_000 })
  expect(run.status, run.stderr.slice(-800)).toBe(0)
  const came = JSON.parse(readFileSync(join(out, 'phone.json'), 'utf8')) as Record<'signed' | 'unsigned', Record<'first' | 'second', Start>>
  if (process.env.GITHUB_ACTIONS) console.log(`::notice title=The iPhone's page::the welcome after ${came.signed.first.after} ms, all of it up after ${came.signed.first.up}; without a keychain ${came.unsigned.first.after} and ${came.unsigned.first.up}`)
  for (const { first, second } of Object.values(came)) {
    for (const x of [first, second]) {
      expect(x.platform).toBe('ios')
      expect(x.wrong).toEqual([])
      expect(x.up).toBeGreaterThan(0)
    }
    expect(first.welcome).toBe(true)
    // What somebody with another app wants first.
    expect(first.words).toContain('Bring your tasks with you')
    // The save it wrote opens, and nobody is welcomed twice.
    expect(second.welcome).toBe(false)
    expect(second.words).toContain('Your desk is clear')
  }
  // Where the keychain works nobody waits for it; one that refuses is asked four times for each of its two secrets.
  expect(came.signed.first.up).toBeLessThan(5_000)
  expect(came.unsigned.first.up).toBeLessThan(20_000)
})
