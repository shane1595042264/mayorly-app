import { onLinuxPath } from './linux'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ClaudeHookStatus } from '../shared/bridge'
import { AGENT_DIR, AGENT_HOOK } from './agents'

// Claude Code tells Mayorly about a prompt only through a hook in its own settings. Mayorly writes
// the hook's script at every launch, and adds the line in ~/.claude/settings.json that runs it by
// itself while the AI prompt rule is on (index.ts, autoConnect), keeping the file as it was beside
// the save; Connect in Settings is left for a try that failed. Until 0.1.152 the line was added by
// hand, and a computer where nobody had done that showed the rule on and never switched; through
// 0.1.165 it waited for Connect.

const SETTINGS = join(homedir(), '.claude', 'settings.json')

type Json = Record<string, unknown>
const isObject = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)

/** Whether these settings already run Mayorly's hook on a prompt, however it was written there. */
export function hasClaudeHook(settings: unknown): boolean {
  if (!isObject(settings) || settings.disableAllHooks === true || !isObject(settings.hooks)) return false
  const groups = settings.hooks.UserPromptSubmit
  if (!Array.isArray(groups)) return false
  return groups.some((g) => isObject(g) && Array.isArray(g.hooks) && g.hooks.some((h) => isObject(h) && [h.command, ...(Array.isArray(h.args) ? h.args : [])].join(' ').includes('ai-hook.cjs')))
}

/** The same settings with the hook added; everything already there stays. Null when their hooks are not in a shape to add to. */
export function withClaudeHook(settings: Json, node: string, script: string): Json | null {
  if (hasClaudeHook(settings)) return settings
  const hooks = settings.hooks ?? {}
  if (!isObject(hooks)) return null
  const groups = hooks.UserPromptSubmit ?? []
  if (!Array.isArray(groups)) return null
  const mine = { hooks: [{ type: 'command', command: node, args: [script, 'claude', 'prompt'], async: true, timeout: 10 }] }
  return { ...settings, hooks: { ...hooks, UserPromptSubmit: [...groups, mine] } }
}

/** The settings file: {} when there is none, null when it cannot be read as JSON (then it is never written). */
function read(file: string): Json | null {
  if (!existsSync(file)) return {}
  try {
    const text = readFileSync(file, 'utf8').replace(/^﻿/, '')
    const j = text.trim() ? (JSON.parse(text) as unknown) : {}
    return isObject(j) ? j : null
  } catch {
    return null
  }
}

export function claudeHookStatus(file = SETTINGS): ClaudeHookStatus {
  // No ~/.claude: Claude Code has never run here, and its folder is not Mayorly's to make.
  if (!existsSync(dirname(file))) return { connected: false, error: null, absent: true }
  const j = read(file)
  if (!j) return { connected: false, error: 'Claude Code\'s settings file (~/.claude/settings.json) is not valid JSON. Fix it, then try again.' }
  if (j.disableAllHooks === true) return { connected: false, error: 'Claude Code\'s hooks are turned off (disableAllHooks in ~/.claude/settings.json).' }
  return { connected: hasClaudeHook(j), error: null }
}

/**
 * Node, as Claude Code (or Codex) will start it, or null when this computer has none. On Windows its
 * PATH is enough, once where.exe finds it there; a Mac app opened from the Dock may not have the
 * shell's PATH, so there the hook names the file itself.
 */
export async function findNode(): Promise<string | null> {
  if (process.platform === 'linux') return onLinuxPath('node')
  // Windows: the hook runs `node` from the PATH, which Claude Code and Codex share with Mayorly
  // (all three started from Explorer), so Node.js is there for them if where.exe finds it here.
  if (process.platform === 'win32') {
    return new Promise((done) => {
      execFile('where.exe', ['node'], { timeout: 5000, windowsHide: true }, (err) => done(err ? null : 'node'))
    })
  }
  for (const p of ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']) if (existsSync(p)) return p
  return new Promise((done) => {
    execFile(process.env.SHELL || '/bin/zsh', ['-lic', 'command -v node'], { timeout: 5000 }, (_err, out) => {
      done(String(out ?? '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('/') && existsSync(l)).pop() ?? null)
    })
  })
}

/** Adds the hook to Claude Code's settings, keeping a copy of the file as it was. Sessions already open pick it up. */
export async function connectClaudeHook(file = SETTINGS): Promise<ClaudeHookStatus> {
  const now = claudeHookStatus(file)
  if (now.connected || now.error || now.absent) return now
  const node = await findNode()
  if (!node) return { connected: false, error: 'Claude Code runs the hook with Node.js, which is not on this computer. Install it, then try again.' }
  const before = read(file)
  const after = before && withClaudeHook(before, node, AGENT_HOOK)
  if (!after) return { connected: false, error: 'The hooks in ~/.claude/settings.json are not in a shape Mayorly can add to.' }
  try {
    if (existsSync(file)) writeFileSync(join(AGENT_DIR, 'claude-settings.before.json'), readFileSync(file), { mode: 0o600 })
    writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`)
  } catch (err) {
    return { connected: false, error: `Could not write ~/.claude/settings.json: ${err instanceof Error ? err.message : String(err)}` }
  }
  return claudeHookStatus(file)
}
