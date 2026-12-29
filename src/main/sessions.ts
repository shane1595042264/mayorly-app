import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { claudeSession, codexSessions, sortSessions, type AiSession } from '../shared/team'

// The conversations of the person's AIs on this computer, for the AI tab (MAYOR-138): their titles, folders and whether
// they run, never a word of what was said in one. Claude's app keeps a small file for each session of its Code tab (and
// Claude Code its conversation, of which only the time it was written to is looked at), and
// the ChatGPT app's Codex gives its list when asked. Neither is written to; either may change its shape, and then its
// part of the list is empty.

const CLAUDE_APP = process.platform === 'linux' ? join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Claude')
  : process.platform === 'win32' ? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Claude') : join(homedir(), 'Library', 'Application Support', 'Claude')
/** So many of each, and none that nobody has touched for this long, but for pinned ones. */
const MOST = 15
const OLD_MS = 14 * 86_400_000

/** What is looked at of it, kept until the file changes: most never do. */
const KEEP = ['sessionId', 'cliSessionId', 'title', 'cwd', 'originCwd', 'isArchived', 'isStarred', 'createdAt', 'lastActivityAt', 'lastTurnEdgeAt', 'latestUserFrameAt', 'turnOpenAt'] as const
type Kept = Partial<Record<(typeof KEEP)[number], unknown>>
const known = new Map<string, { at: number; is: Kept }>()
/** Claude Code's own name for the folder it keeps a project's conversations in. */
const wroteAt = async (d: Kept, projects: string): Promise<number> =>
  typeof d.cwd === 'string' && typeof d.cliSessionId === 'string' && /^[\w-]+$/.test(d.cliSessionId)
    ? stat(join(projects, d.cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${d.cliSessionId}.jsonl`)).then((s) => s.mtimeMs, () => 0) : 0

export async function claudeSessions(now: number, dir = join(CLAUDE_APP, 'claude-code-sessions'), projects = join(homedir(), '.claude', 'projects')): Promise<AiSession[]> {
  // One folder for each account, in it one for each organization.
  const list = async (d: string) => (await readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => !e.name.startsWith('.'))
  const files: string[] = []
  for (const a of await list(dir)) {
    if (!a.isDirectory()) continue
    for (const b of await list(join(dir, a.name))) {
      if (!b.isDirectory()) continue
      for (const f of await list(join(dir, a.name, b.name))) if (/^local_.*\.json$/.test(f.name)) files.push(join(dir, a.name, b.name, f.name))
    }
  }
  const all = await Promise.all(files.map(async (f) => {
    try {
      const at = (await stat(f)).mtimeMs
      let had = known.get(f)
      if (had?.at !== at) {
        const d = JSON.parse(await readFile(f, 'utf8')) as Kept
        had = { at, is: Object.fromEntries(KEEP.map((k) => [k, d[k]])) }
        known.set(f, had)
      }
      return had.is.isArchived === true ? null : claudeSession(had.is, now, await wroteAt(had.is, projects))
    } catch {
      return null
    }
  }))
  return all.filter((x): x is AiSession => !!x)
}

export async function allSessions(o: { codex(): Promise<{ list: unknown; sections: unknown } | null>; now?: number }): Promise<AiSession[]> {
  const now = o.now ?? Date.now()
  const [claude, codex] = await Promise.all([claudeSessions(now).catch(() => []), o.codex().then((x) => (x ? codexSessions(x.list, x.sections) : [])).catch(() => [])])
  const some = (all: AiSession[]) => sortSessions(all.filter((s) => s.pinned || now - s.at < OLD_MS)).slice(0, MOST)
  return sortSessions([...some(claude), ...some(codex)])
}
