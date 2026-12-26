import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CodexHookStatus } from '../shared/bridge'
import { AGENT_DIR, AGENT_HOOK, AGENT_INBOX, eventOf } from './agents'
import { findNode } from './claudehook'

// Codex, in a terminal or in its chats in ChatGPT's desktop app (its bundle is com.openai.codex), tells
// another program of a prompt only through a hook in its own hooks.json, which it runs
// only once the person has trusted it there: Review hooks beside ChatGPT's message box, its
// Settings, Hooks, or /hooks in the Codex CLI. So, as for Claude Code, Mayorly adds the hook by
// itself while the AI prompt rule is on (autoConnect in index.ts; Connect in Settings only after a
// failed try), and the trust is theirs to give; Mayorly never writes it.
// An ordinary chat in ChatGPT's app is no Codex thread on this computer and runs no hook, trusted or not (MAYOR-121), so
// on a Mac the app is seen by its Stop button (MAC_PANELS in shared/screenwatch.ts), with nothing to trust.

const CODEX_HOME = process.env.CODEX_HOME || join(homedir(), '.codex')
const HOOKS = join(CODEX_HOME, 'hooks.json')
const BACKUP = join(AGENT_DIR, 'codex-hooks.before.json')

type Json = Record<string, unknown>
const isObject = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)
const runsHook = (h: unknown) => isObject(h) && [h.command, h.commandWindows, h.command_windows].some((c) => typeof c === 'string' && c.includes('ai-hook.cjs'))

/** Where these hooks run Mayorly's on a prompt: its group and its place in the group, or null. */
export function codexHookAt(hooks: unknown): [number, number] | null {
  if (!isObject(hooks) || !isObject(hooks.hooks)) return null
  const groups = hooks.hooks.UserPromptSubmit
  if (!Array.isArray(groups)) return null
  for (const [g, group] of groups.entries()) {
    const h = isObject(group) && Array.isArray(group.hooks) ? group.hooks.findIndex(runsHook) : -1
    if (h >= 0) return [g, h]
  }
  return null
}

/**
 * The line Codex runs on a prompt. On a Mac, node and the script by their full paths in single
 * quotes, which a shell and a split into words read alike, so the hook needs neither Codex's PATH
 * nor a path without spaces; on Windows, node from the PATH and the script in double quotes.
 */
export function codexCommand(node: string, script: string, windows = process.platform === 'win32'): string {
  if (windows) return `${node.includes(' ') ? `"${node}"` : node} "${script}" codex prompt`
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  return `${q(node)} ${q(script)} codex prompt`
}

/**
 * The same hooks with Mayorly's added at the end, async so Codex never waits for it; everything
 * already there stays where it was, so the trust of the others (kept by their place) holds. Null
 * when their hooks are not in a shape to add to.
 */
export function withCodexHook(hooks: Json, command: string): Json | null {
  if (codexHookAt(hooks)) return hooks
  const byEvent = hooks.hooks ?? {}
  if (!isObject(byEvent)) return null
  const groups = byEvent.UserPromptSubmit ?? []
  if (!Array.isArray(groups)) return null
  const mine = { hooks: [{ type: 'command', command, timeout: 10, async: true }] }
  return { ...hooks, hooks: { ...byEvent, UserPromptSubmit: [...groups, mine] } }
}

/** The name Codex keeps a hook's trust under: the file, the event, the group and its place in it. */
export const codexHookKey = (file: string, [group, place]: [number, number]) => `${file}:user_prompt_submit:${group}:${place}`

/**
 * The hash Codex gives a prompt hook as it is written, which the hash stored on Trust must equal
 * (else Codex calls the hook changed and skips it): sha256 of the event and the handler as JSON,
 * keys in order, with Codex's defaults (not async, 600 seconds). The place and the file are not in
 * it, which is why a trust left at the hook's place by another hook does not count. Measured against
 * what Codex 0.179 reports; null for a handler with fields it may hash otherwise.
 */
export function codexHash(handler: unknown): string | null {
  if (!isObject(handler) || handler.type !== 'command' || typeof handler.command !== 'string') return null
  if (Object.keys(handler).some((k) => !['type', 'command', 'timeout', 'async', 'statusMessage'].includes(k))) return null
  const timeout = handler.timeout ?? 600
  const async = handler.async ?? false
  if (!Number.isInteger(timeout) || typeof async !== 'boolean') return null
  if (handler.statusMessage !== undefined && typeof handler.statusMessage !== 'string') return null
  const body = { async, command: handler.command, ...(handler.statusMessage === undefined ? {} : { statusMessage: handler.statusMessage }), timeout, type: 'command' }
  return `sha256:${createHash('sha256').update(JSON.stringify({ event_name: 'user_prompt_submit', hooks: [body] })).digest('hex')}`
}

const tomlKey = (quoted: string): string => {
  if (quoted.startsWith("'")) return quoted.slice(1, -1)
  try {
    return JSON.parse(quoted) as string
  } catch {
    return ''
  }
}

/** What Codex's config says of a hook: trusted as it is now, trusted as another hook than it is now, never trusted, or turned off. */
export type CodexTrust = 'trusted' | 'changed' | 'untrusted' | 'off'

/**
 * Reads Codex's config.toml for the hook under one of these names, as ChatGPT and the CLI write it:
 * a `[hooks.state."<name>"]` table with the `trusted_hash` stored on Trust and `enabled = false`
 * when it was turned off; `hooks = false` under `[features]` turns every hook off. `hash` is the
 * hook's own (codexHash), null when unknown, and then any stored hash counts.
 */
export function codexTrust(toml: string, names: string[], hash: string | null): CodexTrust {
  let table = ''
  let stored: string | null = null
  let off = false
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      const head = /^\[\s*hooks\s*\.\s*state\s*\.\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*\]/.exec(line)
      table = head && names.includes(tomlKey(head[1])) ? 'mine' : /^\[\s*features\s*\]/.test(line) ? 'features' : 'other'
      continue
    }
    if (table === 'mine') {
      const h = /^trusted_hash\s*=\s*["'](sha256:[0-9a-f]+)["']/.exec(line)
      if (h) stored = h[1]
      if (/^enabled\s*=\s*false\b/.test(line)) off = true
    } else if ((table === 'features' && /^hooks\s*=\s*false\b/.test(line)) || (table === '' && /^features\s*\.\s*hooks\s*=\s*false\b/.test(line))) off = true
  }
  if (off) return 'off'
  if (!stored) return 'untrusted'
  return hash === null || stored === hash ? 'trusted' : 'changed'
}

/** When a prompt last came through Codex's hook, from the inbox, or null if it has none. */
export function lastHeard(inbox = AGENT_INBOX): number | null {
  let text = ''
  try {
    text = readFileSync(inbox, 'utf8')
  } catch {
    return null
  }
  let at: number | null = null
  for (const line of text.split('\n')) {
    const e = eventOf(line)
    if (e?.app === 'codex' && (at === null || e.at > at)) at = e.at
  }
  return at
}

/** A file's bytes: empty when it is not there, null when it is there and cannot be read. */
function bytesOf(file: string): Buffer | null {
  if (!existsSync(file)) return Buffer.alloc(0)
  try {
    return readFileSync(file)
  } catch {
    return null
  }
}

/** The hooks as JSON: {} for an empty file, null when it is not a JSON object (then it is never written). */
function hooksOf(bytes: Buffer): Json | null {
  try {
    const text = bytes.toString('utf8').replace(/^\uFEFF/, '')
    const j = text.trim() ? (JSON.parse(text) as unknown) : {}
    return isObject(j) ? j : null
  } catch {
    return null
  }
}

const mtimeOf = (file: string) => {
  try {
    return statSync(file).mtimeMs
  } catch {
    return 0
  }
}

/** A hook written by hand in config.toml, outside its comments. */
const tomlRunsHook = (toml: string) => toml.split(/\r?\n/).some((l) => !l.trim().startsWith('#') && l.includes('ai-hook.cjs'))

/**
 * Whether Codex runs Mayorly's hook on this computer: in hooks.json (or by hand in config.toml),
 * trusted there as it is now and not turned off, and when it was last heard from. A prompt heard
 * since both files last changed proves it runs, whatever they seem to say. Null when there is no
 * Codex folder at all, so neither ChatGPT's app nor Codex has run here and there is nothing to connect.
 */
export function codexHookStatus(file = HOOKS, inbox = AGENT_INBOX): CodexHookStatus | null {
  const home = dirname(file)
  if (!existsSync(home)) return null
  const heardAt = lastHeard(inbox)
  const bytes = bytesOf(file)
  const j = bytes && hooksOf(bytes)
  if (!bytes) return { connected: false, trusted: false, off: false, heardAt, error: "Codex's hooks file (~/.codex/hooks.json) cannot be read. Check it, then try again." }
  if (!j) return { connected: false, trusted: false, off: false, heardAt, error: "Codex's hooks file (~/.codex/hooks.json) is not valid JSON. Fix it, then try again." }
  const tomlFile = join(home, 'config.toml')
  const toml = bytesOf(tomlFile)?.toString('utf8') ?? ''
  const runs = heardAt !== null && heardAt > Math.max(mtimeOf(file), mtimeOf(tomlFile))
  const at = codexHookAt(j)
  if (!at) {
    const connected = tomlRunsHook(toml)
    return { connected, trusted: connected && runs, off: false, heardAt, error: null }
  }
  let real = file
  try {
    real = realpathSync(file)
  } catch {
    // Not there yet: the name as given.
  }
  const groups = (j.hooks as Json).UserPromptSubmit as Json[]
  const group = groups[at[0]]
  const handler = (group.hooks as unknown[])[at[1]]
  const hash = Object.keys(group).every((k) => k === 'hooks' || k === 'matcher') ? codexHash(handler) : null
  const trust = codexTrust(toml, [...new Set([file, real])].map((f) => codexHookKey(f, at)), hash)
  return { connected: true, trusted: runs || trust === 'trusted', off: !runs && trust === 'off', heardAt, error: null }
}

/**
 * Adds the hook to Codex's hooks.json, keeping a copy of the file as it was. ChatGPT then asks to
 * trust it, and chats already open run it from their next prompt. `node` finds Node.js (tests pass their own).
 */
export async function connectCodexHook(file = HOOKS, backup = BACKUP, inbox = AGENT_INBOX, node: () => Promise<string | null> = findNode): Promise<CodexHookStatus | null> {
  const now = codexHookStatus(file, inbox)
  if (!now || now.connected || now.error) return now
  const found = await node()
  if (!found) return { ...now, error: 'Codex runs the hook with Node.js, which is not on this computer. Install it, then try again.' }
  // Read once: what is written is built from these very bytes, and the copy kept is them.
  const bytes = bytesOf(file)
  const before = bytes && hooksOf(bytes)
  if (!bytes || !before) return { ...now, error: "Codex's hooks file (~/.codex/hooks.json) changed as Mayorly read it. Try again." }
  const after = withCodexHook(before, codexCommand(found, AGENT_HOOK))
  if (!after) return { ...now, error: 'The hooks in ~/.codex/hooks.json are not in a shape Mayorly can add to.' }
  try {
    if (bytes.length) {
      mkdirSync(dirname(backup), { recursive: true })
      writeFileSync(backup, bytes, { mode: 0o600 })
    }
    writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`)
  } catch (err) {
    return { ...now, error: `Could not write ~/.codex/hooks.json: ${err instanceof Error ? err.message : String(err)}` }
  }
  return codexHookStatus(file, inbox)
}
