import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { allSessions, claudeSessions } from './sessions'

it("reads Claude's sessions from its app's own files, and sees one at work by when its conversation grew", async () => {
  const at = mkdtempSync(join(tmpdir(), 'sessions-'))
  const [dir, projects] = [join(at, 'app'), join(at, 'projects')]
  mkdirSync(join(dir, 'account', 'org'), { recursive: true })
  mkdirSync(join(projects, '-Users-sam-garden-site'), { recursive: true })
  const now = Date.now()
  const put = (n: number, x: object) => writeFileSync(join(dir, 'account', 'org', `local_${n}.json`), JSON.stringify({ sessionId: `local_${n}`, cliSessionId: `c${n}`, title: `Session ${n}`, cwd: '/Users/sam/garden.site', lastActivityAt: now - 3_600_000, lastTurnEdgeAt: now - 3_600_000, ...x }))
  put(1, { isStarred: true })
  put(2, {})
  put(3, { isArchived: true })
  writeFileSync(join(dir, 'account', 'org', 'local_4.json'), 'half a fil')
  writeFileSync(join(dir, 'account', 'org', 'other.json'), '{}')
  writeFileSync(join(projects, '-Users-sam-garden-site', 'c2.jsonl'), '')
  const read = async () => (await claudeSessions(now, dir, projects)).sort((a, b) => a.id.localeCompare(b.id)).map((s) => [s.title, s.folder, s.pinned, s.running])
  expect(await read()).toEqual([['Session 1', 'garden.site', true, false], ['Session 2', 'garden.site', false, true]])
  // Through, and nothing in its file has changed.
  const old = new Date(now - 600_000)
  utimesSync(join(projects, '-Users-sam-garden-site', 'c2.jsonl'), old, old)
  expect((await read())[1][3]).toBe(false)
  expect(await claudeSessions(now, join(at, 'nowhere'))).toEqual([])
})

it("a program that does not answer leaves the other's sessions", async () => {
  expect(Array.isArray(await allSessions({ codex: () => Promise.reject(new Error('closed')) }))).toBe(true)
})
