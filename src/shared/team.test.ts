import { describe, expect, it } from 'vitest'
import { emptyState } from '../core/index'
import type { PlanStatus } from './ai/plans'
import { acpWork, claudeSession, claudeWork, claudeWorkArgs, codexSessions, codexWork, codexWorkArgs, folderWhy, jobWords, mates, roleOf, sessionLink, sortSessions, teamBrief, TEAM_TOOLS, whoNext, workMay, workPrompt, type TeamJob } from './team'
import type { PlanUsage, UsageView } from './usage'

const NOW = Date.UTC(2026, 11, 26, 20)
const H = 3_600_000
const settings = emptyState().settings
const team = { ...settings.team, on: true }
const plans = (over: Partial<Record<PlanStatus['id'], PlanStatus['is']>> = {}): PlanStatus[] => (['claude', 'chatgpt', 'gemini'] as const).map((id) => ({ id, is: over[id] ?? 'ready' }) as PlanStatus)
const used = (id: PlanUsage['id'], n: number): PlanUsage => ({ id, is: 'ready', plan: 'Pro', key: 'pro', at: NOW, limits: [{ id: 'week', name: 'Week', used: n, resetsAt: NOW + 50 * H, windowMs: 168 * H, main: true }] })
const usage = (...p: PlanUsage[]): UsageView => ({ plans: p, spells: null, reading: [] })

describe('who does it', () => {
  const askers = [{ id: 'gemini', on: true }, { id: 'skydive', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]
  it('everybody but the lead, in the order they put them, and the apps that only talk are none', () => {
    expect(mates({ team, askers, plans: plans(), usage: usage(used('chatgpt', 24)) }, NOW).map((m) => [m.id, m.can, m.is]))
      .toEqual([['gemini', true, 'what is left of its plan is not known'], ['chatgpt', true, '76% of its week left, resets in 2 d 2 h']])
    expect(mates({ team: { ...team, lead: 'chatgpt' }, askers, plans: plans(), usage: null }, NOW).map((m) => m.id)).toEqual(['gemini', 'claude'])
    expect(mates({ team, askers: askers.map((a) => ({ ...a, on: a.id !== 'gemini' })), plans: plans(), usage: null }, NOW).map((m) => m.id)).toEqual(['chatgpt'])
  })

  it('one at its limit, signed out or not here gets nothing, and the next in line does', () => {
    const all = mates({ team, askers, plans: plans({ gemini: 'out' }), usage: usage(used('chatgpt', 100)) }, NOW)
    expect(all.map((m) => m.can)).toEqual([false, false])
    expect(all[0].is).toBe('not signed in')
    expect(all[1].is).toMatch(/^at its limit until /)
    expect(whoNext(all, 'gemini')).toEqual([])
    const both = mates({ team, askers, plans: plans(), usage: null }, NOW)
    expect(whoNext(both, null)).toEqual(['gemini', 'chatgpt'])
    expect(whoNext(both, 'chatgpt')).toEqual(['chatgpt', 'gemini'])
    expect(whoNext(both, 'claude')).toEqual(['gemini', 'chatgpt'])
  })

  it('the lead is told who there is and what each is for, in the words of whoever set it', () => {
    const t = { ...team, roles: { ...team.roles, gemini: 'Finds footage.' } }
    expect(roleOf(t, 'gemini')).toBe('Finds footage.')
    const b = teamBrief(t, askers)
    expect(b).toContain('- gemini (Gemini): Finds footage.')
    expect(b.indexOf('- gemini')).toBeLessThan(b.indexOf('- chatgpt'))
    expect(b).not.toContain('- claude')
    // Claude Code cuts what a server says of itself at 2 kB.
    expect(b.length).toBeLessThan(2_000)
    expect(TEAM_TOOLS.map((x) => x.name)).toEqual(['team', 'delegate', 'check', 'follow_up', 'stop'])
  })
})

describe('where they work', () => {
  it("a project's own folder, never the whole home or what belongs to the system and the programs", () => {
    const home = '/Users/sam'
    for (const bad of ['garden', '/', '/Users', '/Users/sam', '/Users/sam/', '/Users/sam/.ssh', '/Users/sam/.claude/skills', '/Users/sam/Library/Application Support/x']) expect(folderWhy(bad, home, true), bad).not.toBeNull()
    for (const fine of ['/Users/sam/Projects/garden', '/Users/sam/garden', '/Volumes/Disk/garden', '/Users/samantha/x']) expect(folderWhy(fine, home, true), fine).toBeNull()
    expect(folderWhy('C:\\Users\\sam', 'C:\\Users\\sam', true)).not.toBeNull()
    expect(folderWhy('C:\\Users\\sam\\garden', 'C:\\Users\\sam', true)).toBeNull()
    // To look, anywhere.
    expect(folderWhy('/Users/sam', home, false)).toBeNull()
  })

  it('each by its own rules: a sandbox, a judge, or nothing but looking', () => {
    const w = { folder: '/p', changes: true, internet: false, session: null }
    expect(codexWorkArgs(w).join(' ')).toContain('-C /p -s workspace-write')
    expect(codexWorkArgs(w).join(' ')).not.toContain('network_access')
    expect(codexWorkArgs({ ...w, internet: true }).join(' ')).toContain('sandbox_workspace_write.network_access=true')
    expect(codexWorkArgs({ ...w, changes: false, internet: true }).join(' ')).toMatch(/-s read-only -$/)
    expect(codexWorkArgs({ ...w, session: 'S' }).join(' ')).toMatch(/^exec resume .*sandbox_mode="workspace-write" S -$/)
    expect(claudeWorkArgs(w).join(' ')).toContain('--permission-mode auto')
    expect(claudeWorkArgs({ ...w, changes: false }).join(' ')).toContain('--permission-mode dontAsk --tools Read,Grep,Glob,WebSearch,WebFetch')
    expect([...claudeWorkArgs(w), ...codexWorkArgs(w)].join(' ')).not.toMatch(/bypass|danger/i)
    const ask = (kind: string, changes: boolean) => (workMay({ toolCall: { kind }, options: [{ optionId: 'y', kind: 'allow_once' }, { optionId: 'n', kind: 'reject_once' }] }, changes).outcome as { optionId: string }).optionId
    expect(['read', 'edit', 'execute', 'delete'].map((k) => ask(k, true))).toEqual(['y', 'y', 'y', 'n'])
    expect(['read', 'fetch', 'edit', 'execute'].map((k) => ask(k, false))).toEqual(['y', 'y', 'n', 'n'])
    expect(workMay({ toolCall: { kind: 'read' }, options: [] }, true)).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  it('who takes it over hears who had it, and goes on from what is there', () => {
    const j = { folder: '/p', changes: true }
    expect(workPrompt(j, 'Build it.', null)).toMatch(/write nowhere else: \/p[\s\S]*---\n\nBuild it\.$/)
    expect(workPrompt(j, 'Build it.', { by: 'gemini', does: 'writes a.ts' })).toMatch(/Gemini had this before you and ran out in the middle, at: writes a\.ts\. Look at what is in the folder/)
    expect(workPrompt({ ...j, changes: false }, 'Look.', { by: 'gemini', does: '' })).toMatch(/Only look: change no file[\s\S]*Start it anew/)
  })
})

it('reads how each program tells of its work', () => {
  const c = (x: object) => codexWork(JSON.stringify(x))
  expect(c({ type: 'thread.started', thread_id: 'T' })).toEqual({ session: 'T' })
  expect(c({ type: 'item.completed', item: { type: 'agent_message', text: 'I start.', phase: 'commentary' } })).toEqual({ does: 'I start.' })
  expect(c({ type: 'item.completed', item: { type: 'agent_message', text: 'All done.', phase: 'final_answer' } })).toEqual({ says: 'All done.' })
  expect(c({ type: 'item.started', item: { type: 'file_change', changes: [{ path: '/p/a.ts' }, { path: '/p/b.ts' }] } })).toEqual({ does: 'writes a.ts, b.ts' })
  expect(c({ type: 'turn.failed', error: { message: 'no' } })).toEqual({ failed: 'no' })
  expect(c({ type: 'turn.completed' })).toEqual({ over: 'done' })
  expect(codexWork('not json')).toEqual({})
  const l = (x: object) => claudeWork(JSON.stringify(x))
  expect(l({ type: 'system', subtype: 'init', session_id: 'S' })).toEqual({ session: 'S' })
  expect(l({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } })).toEqual({ does: 'runs Run the tests' })
  expect(l({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/p/x.md' } }] } })).toEqual({ does: 'writes x.md' })
  expect(l({ type: 'result', subtype: 'success', result: 'Done.' })).toEqual({ says: 'Done.', over: 'done' })
  expect(l({ type: 'result', subtype: 'success', is_error: true, result: 'limit' })).toEqual({ failed: 'limit' })
  const a = (update: object, sessionId = 'S') => acpWork(JSON.stringify({ method: 'session/update', params: { sessionId, update } }), 'S')
  expect(a({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } })).toEqual({ bit: 'hi' })
  expect(a({ sessionUpdate: 'tool_call', title: 'Search' })).toEqual({ does: 'Search' })
  expect(a({ sessionUpdate: 'tool_call', title: 'Search' }, 'other')).toEqual({})
})

it('tells the lead how a piece of work stands, and a report is never cut without a word', () => {
  const j: TeamJob = { id: 'w1', title: 'Look it up', by: 'chatgpt', before: [{ by: 'gemini', why: 'its limit' }], folder: '/p', changes: false, state: 'runs', at: NOW - 3 * 60_000, endedAt: null, does: 'looks up frost', result: '', session: null }
  expect(jobWords(j, NOW)).toBe('[w1] Look it up: ChatGPT (after Gemini: its limit) is on it, 3 min so far. Just now: looks up frost')
  const long = jobWords({ ...j, state: 'done', endedAt: NOW, result: 'x'.repeat(30_000) }, NOW)
  expect(long).toMatch(/\[cut here: 6000 characters more\]$/)
  expect(jobWords({ ...j, state: 'failed', endedAt: NOW, result: '' }, NOW)).toMatch(/not done.*\nWhy: nothing was said$/)
})

describe('the sessions', () => {
  it("Claude's app's, but for those put away, and none runs that was left open long ago", () => {
    const f = { sessionId: 'local_ab-1', title: 'Garden', cwd: '/Users/sam/garden/', lastActivityAt: NOW - H, isStarred: true, isArchived: false }
    expect(claudeSession(f, NOW)).toEqual({ id: 'local_ab-1', by: 'claude', title: 'Garden', folder: 'garden', at: NOW - H, pinned: true, running: false })
    expect(claudeSession({ ...f, turnOpenAt: NOW - H }, NOW)?.running).toBe(true)
    expect(claudeSession({ ...f, turnOpenAt: NOW - 20 * H }, NOW)?.running).toBe(false)
    // Its conversation grows after its last turn was over: something else set it to work.
    const done = { ...f, lastTurnEdgeAt: NOW - 60_000 }
    expect(claudeSession(done, NOW, NOW - 2_000)).toMatchObject({ running: true, at: NOW - 2_000 })
    expect(claudeSession(done, NOW, NOW - 59_000)?.running).toBe(false)
    expect(claudeSession({ ...done, lastTurnEdgeAt: NOW - 9 * H }, NOW, NOW - 5 * 60_000)?.running).toBe(false)
    expect(claudeSession({ ...f, isArchived: true }, NOW)).toBeNull()
    for (const odd of [null, 4, {}, { ...f, sessionId: 'x; y' }, { sessionId: 'local_1' }]) expect(claudeSession(odd, NOW)).toBeNull()
  })

  it("ChatGPT's, pinned ones by its own section, and nothing an agent of its own started", () => {
    const list = { data: [
      { id: 'a', name: 'Garden', preview: 'x', cwd: '/p/garden', recencyAt: NOW / 1000, section: 'pin', status: { type: 'active' }, parentThreadId: null },
      { id: 'b', name: null, preview: 'Tidy the\nphotos', cwd: '/p', updatedAt: NOW / 1000 - 60, section: null, status: { type: 'notLoaded' } },
      { id: 'c', name: 'helper', parentThreadId: 'a', cwd: '/p' }, { id: 'd', name: 'gone', ephemeral: true, cwd: '/p' },
    ] }
    expect(codexSessions(list, { data: [{ id: 'pin', name: 'Pinned' }] }).map((s) => [s.id, s.title, s.folder, s.pinned, s.running, NOW - s.at]))
      .toEqual([['a', 'Garden', 'garden', true, true, 0], ['b', 'Tidy the photos', 'p', false, false, 60_000]])
    expect(codexSessions(null, undefined)).toEqual([])
  })

  it('pinned first, then what runs, then the latest; and a link only for what is an id', () => {
    const s = (id: string, at: number, pinned = false, running = false) => ({ id, by: 'claude' as const, title: id, folder: '', at, pinned, running })
    expect(sortSessions([s('old', 1), s('new', 9), s('on', 2, false, true), s('pin', 0, true)]).map((x) => x.id)).toEqual(['pin', 'on', 'new', 'old'])
    expect(sessionLink('claude', 'local_ab-1')).toBe('claude://claude.ai/epitaxy/local_ab-1')
    expect(sessionLink('chatgpt', '01a2-b')).toBe('codex://threads/01a2-b')
    expect([sessionLink('claude', 'x'), sessionLink('chatgpt', 'a/b?c'), sessionLink('gemini', 'a')]).toEqual([null, null, null])
  })
})
