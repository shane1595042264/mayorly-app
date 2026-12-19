import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claudeHookStatus, connectClaudeHook, hasClaudeHook, withClaudeHook } from './claudehook'

const SCRIPT = '/Users/me/.mayorly/ai-hook.cjs'

describe("Claude Code's hook", () => {
  it('is added to the settings beside whatever is there, once', () => {
    const other = { hooks: [{ type: 'command', command: 'say hi' }] }
    const before = { tui: 'fullscreen', hooks: { Stop: [other], UserPromptSubmit: [other] } }
    const after = withClaudeHook(before, '/opt/homebrew/bin/node', SCRIPT)!
    expect(after).toMatchObject({ tui: 'fullscreen', hooks: { Stop: [other] } })
    expect((after.hooks as { UserPromptSubmit: unknown[] }).UserPromptSubmit).toEqual([other, { hooks: [{ type: 'command', command: '/opt/homebrew/bin/node', args: [SCRIPT, 'claude', 'prompt'], async: true, timeout: 10 }] }])
    expect(hasClaudeHook(before)).toBe(false)
    expect(hasClaudeHook(after)).toBe(true)
    expect(withClaudeHook(after, 'node', SCRIPT)).toBe(after)
  })

  it('is seen however it was written by hand, and never added to hooks of another shape', () => {
    expect(hasClaudeHook({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: `node "${SCRIPT}" claude prompt` }] }] } })).toBe(true)
    expect(hasClaudeHook({ disableAllHooks: true, hooks: { UserPromptSubmit: [{ hooks: [{ command: SCRIPT }] }] } })).toBe(false)
    expect(withClaudeHook({ hooks: [] }, 'node', SCRIPT)).toBeNull()
    expect(withClaudeHook({ hooks: { UserPromptSubmit: {} } }, 'node', SCRIPT)).toBeNull()
  })

  it('reads the file: none is not connected, and a broken one is said and left alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-claude-'))
    try {
      const file = join(dir, 'settings.json')
      expect(claudeHookStatus(file)).toEqual({ connected: false, error: null })
      writeFileSync(file, '{ "tui": ')
      expect(claudeHookStatus(file).error).toContain('not valid JSON')
      expect(readFileSync(file, 'utf8')).toBe('{ "tui": ')
      writeFileSync(file, JSON.stringify(withClaudeHook({}, 'node', SCRIPT)))
      expect(claudeHookStatus(file)).toEqual({ connected: true, error: null })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('leaves a computer where Claude Code has never run alone: no ~/.claude is made', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-claude-'))
    try {
      const file = join(dir, '.claude', 'settings.json')
      expect(claudeHookStatus(file)).toEqual({ connected: false, error: null, absent: true })
      expect(await connectClaudeHook(file)).toEqual({ connected: false, error: null, absent: true })
      expect(existsSync(join(dir, '.claude'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
