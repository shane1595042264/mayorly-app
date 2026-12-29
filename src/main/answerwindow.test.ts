import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { ASK } from '../shared/askbox'

// The window of Ask AI for real (scripts/e2e-ask.cjs), after `npm run build`: on GitHub's Mac and Windows with E2E_ASK=<a
// folder>, or beside somebody at work with ASK_UNSEEN=1 too, when nobody sees it.
const { E2E_ASK } = process.env

it.runIf(!!E2E_ASK)('comes up as one line, grows with the answer from where it is, and is one line again', { timeout: 150_000 }, async () => {
  const out = resolve(E2E_ASK!, 'ask')
  // Where it looks for its page and its preload from.
  const shell = resolve('out/main/ask-check.mjs')
  await build({ entryPoints: ['src/main/answer.ts'], bundle: true, platform: 'node', format: 'esm', external: ['electron'], outfile: shell, logLevel: 'error' })
  const electron = execFileSync(process.execPath, ['-p', "require('electron')"], { encoding: 'utf8' }).trim().split(/\r?\n/).at(-1)!
  const run = spawnSync(electron, [resolve('scripts/e2e-ask.cjs'), shell, out], { encoding: 'utf8', timeout: 120_000 })
  const s = JSON.parse(readFileSync(join(out, 'ask.json'), 'utf8'))
  expect(s.ok, s.error ?? run.stderr.slice(-600)).toBe(true)
  const { line, short, long, again } = s.stages
  // As the screen is by then: a Dock that is only just up takes more or less of it.
  const most = Math.round(long.area.height * ASK.most)
  // A public repository's logs need a sign-in to read, its annotations do not.
  if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Ask AI's window::up after ${s.came} ms, ${line.box.width}x${line.box.height}; a short answer ${short.box.height}, a long one ${long.box.height} of ${most} at most; again after ${s.again} ms, ${again.box.height}`)

  // Its panel is all there is of the window, to its edges.
  for (const x of [line, short, long, again]) expect(x.panel).toEqual([0, 0, x.box.width, x.box.height])
  for (const x of [line, again]) {
    expect(x.box.width).toBe(Math.min(ASK.width, x.area.width - 2 * ASK.gap))
    expect(x.box.height).toBeGreaterThanOrEqual(ASK.least.height)
    expect(x.box.height).toBeLessThanOrEqual(ASK.bar + 12)
    // All of the line is in it, and the cursor.
    expect(x.page).toBeLessThanOrEqual(x.inner)
    expect(x.active).toBe('TEXTAREA')
  }
  // Its top stays where it is as it grows.
  for (const x of [line, short, long, again]) expect(Math.abs(x.box.y - (x.area.y + x.area.height * ASK.top))).toBeLessThanOrEqual(1)
  expect(short.text).toContain('150 million kilometres')
  expect(short.box.height).toBeGreaterThan(line.box.height + 60)
  expect(short.box.height).toBeLessThan(most)
  expect(short.scrolls).toBeLessThanOrEqual(1)
  expect(Math.abs(long.box.height - most)).toBeLessThanOrEqual(1)
  expect(long.scrolls).toBeGreaterThan(100)
  expect(s.hidden).toBe(true)
  // Never shorter on its way than it was, but for the last part of a line; and it glides, so there is more than a jump.
  const course = (s.course as [number, number, number][]).filter(([t]) => t > line.at && t < long.at).map(([, , h]) => h)
  let top = 0
  for (const h of course) {
    expect(h).toBeGreaterThanOrEqual(top - 36)
    top = Math.max(top, h)
  }
  expect(new Set(course).size).toBeGreaterThan(8)
})
