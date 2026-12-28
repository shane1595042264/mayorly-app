import { appendFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { madeUp } from './pace.fixture'

vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))
const { newLines } = await import('./agents')
const { makePace } = await import('./pace')

// The hooks of Claude Code, Codex and Gemini CLI each write a line here as a prompt is sent.
let dir = ''
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'mayorly-inbox-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const until = async (ok: () => boolean, ms = 4000) => {
  const end = Date.now() + ms
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5))
}

describe('the inbox of prompts', () => {
  it('is heard line by line as each is written, and none of what was there before', async () => {
    const file = join(dir, 'ai.jsonl')
    writeFileSync(file, 'old\n')
    const lines: string[] = []
    const stop = newLines(file, (l) => lines.push(l), makePace(() => madeUp().system))
    appendFileSync(file, 'one\n')
    await until(() => lines.length === 1)
    appendFileSync(file, 'two\nthree\n')
    await until(() => lines.length === 3)
    expect(lines).toEqual(['one', 'two', 'three'])
    stop()
    appendFileSync(file, 'four\n')
    await new Promise((r) => setTimeout(r, 150))
    expect(lines).toHaveLength(3)
  })

  it('is heard where the file only comes with its first line, and is emptied once it has grown', async () => {
    const file = join(dir, 'ai.jsonl')
    const lines: string[] = []
    const stop = newLines(file, (l) => lines.push(l), makePace(() => madeUp().system))
    appendFileSync(file, 'first\n')
    await until(() => lines.length === 1)
    appendFileSync(file, `${'x'.repeat(256 * 1024)}\n`)
    await until(() => lines.length === 2)
    expect(statSync(file).size).toBe(0)
    appendFileSync(file, 'after\n')
    await until(() => lines.length === 3)
    expect([lines[0], lines[2]]).toEqual(['first', 'after'])
    stop()
  })
})
