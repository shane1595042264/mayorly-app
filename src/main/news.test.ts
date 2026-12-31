import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { buildInfo } from '../../build-info'
import { COMPUTERS, EVERYONE, newest, parseSections, PHONE_PAGE } from '../shared/notes'
import { releaseNews } from '../shared/updatenews'

const run = (args: string[], cwd = process.cwd()) => execFileSync(process.execPath, [resolve('scripts/news.mjs'), ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const args = ['--version', '0.6.1', '--commit', 'abc']

it('writes the release from the same notes the apps read', () => {
  const file = JSON.parse(run(args))
  const sections = newest(parseSections(readFileSync('NOTES.md', 'utf8')))
  expect(file).toEqual({ version: '0.6.1', commit: 'abc', sections })
  expect(releaseNews(file, '0.6.1')).toEqual(sections)
  expect(sections).toHaveLength(8)
  expect(run(['--text'])).not.toMatch(/<!--|-->/)
})

it('lists each wording once in the newest section only, including shared audiences and Vision Pro', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mayorly-release-news-'))
  const lines = EVERYONE.map((name) => `- Only ${name}. <!-- ${name} -->`)
  writeFileSync(join(dir, 'NOTES.md'), ['## 0.6 Title', ...lines, '- Common. <!-- all -->', '- Desktops.', '- Both. <!-- mac, windows -->', '- <!-- phones: Touch. --> <!-- web: Click. -->', '- Both. <!-- mac -->', '## Old', '- Long ago.'].join('\n'))
  const text = run([...args, '--text'], dir)
  const labels = ['On a Mac', 'On Windows', 'On Linux', 'On an iPhone', 'On an iPhone Duo', 'On Android', 'In a browser', 'On Apple Watch', 'On Vision Pro']
  EVERYONE.forEach((name, i) => expect(text).toContain(`### ${labels[i]}\n\n- Only ${name}.`))
  expect(text.startsWith('## Title\n\n### On ')).toBe(true)
  expect(text).toContain('### Everywhere\n\n- Common.')
  expect(text).toContain('### On a computer\n\n- Desktops.')
  expect(text).toContain('### On a Mac and on Windows\n\n- Both.')
  expect(text).toContain('### On an iPhone and on Android\n\n- Touch.')
  expect(text).toContain('- Click.')
  const bullets = text.split('\n').filter((line) => line.startsWith('- '))
  expect(new Set(bullets).size).toBe(bullets.length)
  expect(text).not.toMatch(/Long ago|<!--|-->/)
})

it('stamps the desktop and phone page with their own eight sections', () => {
  const all = parseSections(readFileSync('NOTES.md', 'utf8'))
  expect(buildInfo().sections).toEqual(newest(all, COMPUTERS))
  expect(buildInfo(true).sections).toEqual(newest(all, PHONE_PAGE))
})
