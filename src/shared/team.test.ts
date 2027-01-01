import { describe, expect, it } from 'vitest'
import { emptyState } from '../core/index'
import { agyModels, codexModels, geminiModels, planUnknown, type PlanStatus } from './ai/plans'
import {
  acpWork, claudeSession, claudeWork, claudeWorkArgs, codexSessions, codexWork, codexWorkArgs, folderWhy, goesRound, jobView, jobWords, teamModels, workChoice, teamSkill, mates, mateWords, roleOf, sessionLink, sortSessions, standing, standToolOf, standTools,
  modeSays, teamBrief, teamNews, teamNow, TEAM_TOOLS, whoNext, workMay, workPrompt, type Stand, type TeamJob,
} from './team'
import { wolfOf } from './vacation'
import type { PlanUsage, UsageView } from './usage'

const NOW = Date.UTC(2026, 11, 26, 20)
const H = 3_600_000
const settings = emptyState().settings
const team = { ...settings.team, on: true }
const plans = (over: Partial<Record<PlanStatus['id'], PlanStatus['is']>> = {}): PlanStatus[] => (['claude', 'chatgpt', 'gemini'] as const).map((id) => ({ id, is: over[id] ?? 'ready' }) as PlanStatus)
/** A week that is 70% over. */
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

describe('who is on vacation', () => {
  const askers = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]
  const all = (work: Partial<typeof team.work>, ...u: PlanUsage[]) => mates({ team: { ...team, work: { ...team.work, ...work } }, askers, plans: plans(), usage: usage(...u) }, NOW, 'America/Chicago')

  it('one past its mark gets nothing, and the next one does', () => {
    const [gemini, chatgpt] = all({}, used('gemini', 20), used('chatgpt', 81))
    expect(gemini).toMatchObject({ stand: 'works', can: true, until: null })
    expect(chatgpt).toMatchObject({ stand: 'vacation', can: false, is: 'on vacation until tomorrow 8:04 AM: 81% of its week is used, and its mark is at 70%', brief: 'on vacation until tomorrow 8:04 AM' })
    expect(whoNext([gemini, chatgpt], 'chatgpt')).toEqual(['gemini'])
  })

  it('put to work by hand it goes on past its mark, up to its limit; turned off it stays off', () => {
    expect(all({ chatgpt: 'on' }, used('chatgpt', 81))[1]).toMatchObject({ stand: 'works', can: true })
    expect(all({ chatgpt: 'on' }, used('chatgpt', 100))[1]).toMatchObject({ stand: 'limit', can: false })
    expect(all({}, used('chatgpt', 100))[1]).toMatchObject({ stand: 'limit' })
    for (const n of [1, 100]) expect(all({ chatgpt: 'off' }, used('chatgpt', n))[1]).toMatchObject({ stand: 'vacation', can: false, until: null, is: 'off until it is turned on again' })
  })

  it('a conversation hears once of who stopped or began, and at its start only of who does not work', () => {
    const before = all({}, used('gemini', 20), used('chatgpt', 20))
    const after = all({}, used('gemini', 20), used('chatgpt', 81))
    expect(teamNews('', before)).toBe('')
    expect(teamNews(standing(before), before)).toBe('')
    const says = 'ChatGPT is on vacation until tomorrow 8:04 AM: 81% of its week is used, and its mark is at 70%. Give it nothing until then. Gemini works.'
    expect(teamNews(standing(before), after)).toBe(says)
    expect(teamNews('', after)).toBe(says)
    // Its figures moved on, which is no news.
    expect(teamNews(standing(after), all({}, used('gemini', 24), used('chatgpt', 83)))).toBe('')
    expect(teamNews(standing(after), before)).toBe('ChatGPT is back to work. Gemini works.')
    expect(teamNews(standing(before), all({ gemini: 'off', chatgpt: 'off' }))).toMatch(/Nobody is left to hand work to, so do it yourself\.$/)
    expect(teamNews(standing([before[0]]), before)).toBe('ChatGPT is on the team now. Gemini works.')
    expect(teamNow(after)).toBe('Just now: gemini works; chatgpt is on vacation until tomorrow 8:04 AM: 81% of its week is used, and its mark is at 70%.')
    expect(teamNow([])).toBe('')
    expect(mateWords(after[1])).toMatch(/^chatgpt \(ChatGPT\): on vacation until .*Give it nothing meanwhile\. Builds/)
  })

  it('a tool each says it by its name, the same for as long as it stands so', () => {
    const names = (x: ReturnType<typeof all>) => standTools(x).map((t) => t.name)
    const after = all({}, used('gemini', 20), used('chatgpt', 81))
    expect(names(after)).toEqual(['gemini_works', 'chatgpt_is_on_vacation'])
    expect(standTools(after)).toEqual(standTools(all({}, used('gemini', 25), used('chatgpt', 84))))
    expect(names(all({}, used('chatgpt', 100)))).toEqual(['gemini_works', 'chatgpt_is_at_its_limit'])
    // With what Claude Code puts in front of it, a tool's name has 64 letters.
    for (const { name } of standTools(after)) expect(`mcp__mayorly-team__${name}`.length).toBeLessThanOrEqual(64)
    expect(['chatgpt_is_on_vacation', 'chatgpt_works', 'gemini_is_away', 'team', 'chatgpt_sleeps'].map(standToolOf)).toEqual(['chatgpt', 'chatgpt', 'gemini', null, null])
  })
})

describe('leader lone wolf', () => {
  const askers = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]
  const wolf = { ...team, auto: 'wolf' as const }
  /** What Claude has used of a week that is 70% over, and the others. */
  const all = (claude: number, work: Partial<typeof team.work> = {}, chatgpt = 81, t: typeof team = wolf) =>
    mates({ team: { ...t, work: { ...t.work, ...work } }, askers, plans: plans(), usage: usage(used('claude', claude), used('gemini', 20), used('chatgpt', chatgpt)) }, NOW, 'America/Chicago')
  const ALONE = 'You work alone just now, since the person wants your own plan used first: 40% of your week is used, and its mark is at 70%. Do the work yourself, and hand out nothing until you are past your mark.'
  const OPEN = 'You are past your own mark (75% of your week is used, and its mark is at 70%), so your team is open until today 10 PM.'

  it('nobody else gets anything while the lead is under its mark, but for one put to work by hand', () => {
    expect(all(40).map((m) => [m.id, m.stand, m.can, m.until])).toEqual([['gemini', 'waits', false, null], ['chatgpt', 'waits', false, null]])
    expect(all(40)[0]).toMatchObject({ brief: 'waiting while Claude works alone', why: "40% of Claude's week is used, and its mark is at 70%" })
    expect(whoNext(all(40), 'gemini')).toEqual([])
    expect(whoNext(all(40, { chatgpt: 'on' }), 'gemini')).toEqual(['chatgpt'])
    // Past it, each goes by its own again.
    expect(all(75).map((m) => m.stand)).toEqual(['works', 'vacation'])
    expect(all(75, {}, 60).map((m) => m.stand)).toEqual(['works', 'works'])
    // What keeps one from working anyway is said rather than that it waits.
    expect(all(40, { gemini: 'off' }, 100).map((m) => m.stand)).toEqual(['vacation', 'limit'])
  })

  it('an open conversation hears that it works alone, and of the others only what is of use to it then', () => {
    expect(teamNews('', all(40))).toBe(ALONE)
    expect(teamNews('gemini:works chatgpt:vacation', all(40))).toBe(ALONE)
    expect(teamNow(all(40))).toBe(ALONE)
    // Once: its figures move on, and one that is at its limit now was not to be given anything before.
    expect(teamNews(standing(all(40)), all(55))).toBe('')
    expect(teamNews(standing(all(40)), all(40, {}, 100))).toBe('')
    expect(teamNews(standing(all(40)), all(40, { gemini: 'on' }))).toBe(`${ALONE} Only Gemini can be given work all the same.`)
  })

  it('and that its team is open once it is past its mark, with who works then', () => {
    const says = `${OPEN} ChatGPT is on vacation until tomorrow 8:04 AM: 81% of its week is used, and its mark is at 70%. Give it nothing until then. Gemini works.`
    expect(teamNews(standing(all(40)), all(75))).toBe(says)
    expect(teamNews('', all(75))).toBe(says)
    expect(teamNews(standing(all(40)), all(75, {}, 60))).toBe(`${OPEN} Gemini and ChatGPT work.`)
    expect(teamNews(standing(all(75)), all(76))).toBe('')
    expect(teamNow(all(75))).toMatch(/^You are past your own mark .* Just now: gemini works; chatgpt is on vacation until /)
    // Turned to the other way in the middle of it.
    expect(teamNews(standing(all(40)), all(40, {}, 60, team))).toBe('You no longer work alone: hand every piece another can do to it. Gemini and ChatGPT work.')
    expect(teamNews(standing(all(40, {}, 60, team)), all(40, {}, 60))).toBe(ALONE)
  })

  it("its tools' names say so, within the 64 letters there are", () => {
    const tools = standTools(all(40))
    expect(tools.map((t) => t.name)).toEqual(['gemini_waits_while_you_work_alone', 'chatgpt_waits_while_you_work_alone'])
    expect(standTools(all(55))).toEqual(tools)
    for (const { name } of tools) expect(`mcp__mayorly-team__${name}`.length).toBeLessThanOrEqual(64)
    expect(standToolOf('chatgpt_waits_while_you_work_alone')).toBe('chatgpt')
    expect(mateWords(all(40)[0])).toMatch(/^gemini \(Gemini\): waits while you work alone\. Give it nothing meanwhile\. Gathers/)
  })

  it('the lead is told whose plan comes first, in what Claude Code reads of it, and the skill says the same', () => {
    const b = teamBrief(wolf, askers)
    expect(b).toMatch(/lone wolf: the person wants your own plan used as much as it can be/)
    expect(b).not.toMatch(/want those used before yours/)
    expect(teamBrief(team, askers)).toMatch(/want those used before yours/)
    // How it stands goes in after the first paragraph, and both before the two kilobytes are over.
    expect(b.indexOf('\n\n') + teamNow(all(75)).length).toBeLessThan(1_000)
    expect(b.length).toBeLessThan(2_000)
    expect(teamSkill(wolf, askers, 'node', 'team.cjs')).toContain('you are its lone wolf')
  })
})

describe('what the screen says beside the modes', () => {
  const askers = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]
  const said = (over: Partial<typeof team>, p: ReturnType<typeof plans>, ...u: PlanUsage[]) => {
    const t = { ...team, ...over }
    const view = usage(...u)
    return modeSays(t, mates({ team: t, askers, plans: p, usage: view }, NOW, 'America/Chicago'), wolfOf(t, view, NOW), NOW, 'America/Chicago')
  }
  const by = (gemini: 'auto' | 'on' | 'off', chatgpt: 'auto' | 'on' | 'off') => ({ work: { ...team.work, gemini, chatgpt } })

  it('with everybody set by hand that no mode counts, why, and how it does again', () => {
    for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
      expect(said({ auto, ...by('on', 'on') }, plans())).toEqual({ idle: true, says: 'You set Gemini and ChatGPT to Works yourself, so no mode counts just now. Pick one and they go by it.' })
      expect(said({ auto, ...by('on', 'off') }, plans())).toEqual({ idle: true, says: 'You set Gemini and ChatGPT yourself, so no mode counts just now. Pick one and Gemini goes by it.' })
      expect(said({ auto, ...by('off', 'off') }, plans())).toEqual({ idle: true, says: 'You turned Gemini and ChatGPT off yourself, so no mode counts just now.' })
      // One that cannot be asked here is no reason for the mode to count.
      expect(said({ auto, ...by('auto', 'on') }, plans({ gemini: 'missing' }))).toEqual({ idle: true, says: 'You set ChatGPT to Works yourself, so no mode counts just now. Pick one and it goes by it.' })
      for (const x of [by('auto', 'on'), by('off', 'auto'), by('auto', 'auto')]) expect(said({ auto, ...x }, plans()).idle).toBe(false)
      expect(said({ auto, ...by('on', 'on') }, plans({ gemini: 'out', chatgpt: 'missing' })).idle).toBe(false)
    }
  })

  it('in the sweatshop who works until when, alone who does and why, and of Balanced nothing, since each row says it', () => {
    expect(said({ auto: 'sweatshop' }, plans()).says).toBe('Gemini and ChatGPT work until their plans have run out.')
    expect(said({ auto: 'sweatshop', ...by('auto', 'off') }, plans()).says).toBe('Gemini works until its plan has run out.')
    expect(said({ auto: 'wolf' }, plans(), used('claude', 40)).says).toBe('Claude works alone just now: 40% of its week is used, and its mark is at 70%.')
    expect(said({ auto: 'wolf', ...by('auto', 'on') }, plans(), used('claude', 40)).says).toBe('Claude works alone just now but for ChatGPT, which you set to Works: 40% of its week is used, and its mark is at 70%.')
    expect(said({ auto: 'wolf' }, plans(), used('claude', 81)).says).toBe('Claude is past its mark, so the others work too until tomorrow 8:04 AM: 81% of its week is used, and its mark is at 70%.')
    expect(said({ auto: 'balanced' }, plans(), used('claude', 81), used('chatgpt', 81)).says).toBe('')
  })
})

describe('the sweatshop', () => {
  const askers = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]
  const sweatshop = { ...team, auto: 'sweatshop' as const }
  const all = (t: typeof team = sweatshop, ...u: PlanUsage[]) => mates({ team: t, askers, plans: plans(), usage: usage(...u) }, NOW, 'America/Chicago')

  it('auto works nonstop past its mark even when the lead is under, and unavailable ones stay away', () => {
    const u = usage(used('claude', 1), used('gemini', 99), used('chatgpt', 99))
    const both = mates({ team: sweatshop, askers, plans: plans(), usage: u }, NOW)
    expect(both.map((m) => [m.id, m.mode, m.stand, m.can, m.until])).toEqual([['gemini', 'auto', 'nonstop', true, null], ['chatgpt', 'auto', 'nonstop', true, null]])
    for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
      const ready = mates({ team: { ...team, auto }, askers, plans: plans(), usage: usage(used('claude', 81), used('gemini', 20), used('chatgpt', 20)) }, NOW)
      expect(ready.map((m) => [m.stand, m.can])).toEqual(Array(2).fill([auto === 'sweatshop' ? 'nonstop' : 'works', true]))
    }
    const away = mates({ team: sweatshop, askers, plans: plans({ gemini: 'out', chatgpt: 'missing' }), usage: u }, NOW)
    expect(away.map((m) => [m.id, m.stand, m.can])).toEqual([['gemini', 'away', false], ['chatgpt', 'away', false]])
  })

  it('only a spent limit or being turned off stops one, and a limit stops it until its reset', () => {
    const week = used('chatgpt', 100)
    const five = used('chatgpt', 99)
    five.limits.push({ id: '5h', name: '5 hours', used: 100, resetsAt: NOW + 2 * H, windowMs: 5 * H, main: false })
    for (const p of [week, five]) {
      const until = p.limits.find((l) => l.used === 100)!.resetsAt!
      const s = { team: sweatshop, askers, plans: plans(), usage: usage(used('gemini', 99), p) }
      for (const now of [NOW, until - 1]) expect(mates(s, now)[1]).toMatchObject({ stand: 'limit', can: false, until })
      expect(mates(s, until)[1]).toMatchObject({ stand: 'nonstop', can: true, until: null })
      const off = { ...s, team: { ...sweatshop, work: { ...team.work, chatgpt: 'off' as const } } }
      for (const now of [NOW, until]) expect(mates(off, now)[1]).toMatchObject({ stand: 'vacation', can: false, until: null, is: 'off until it is turned on again' })
    }
    const before = all(sweatshop, used('gemini', 20), used('chatgpt', 99))
    const after = all(sweatshop, used('gemini', 20), week)
    expect(after[0]).toMatchObject({ stand: 'nonstop', can: true })
    expect(teamNews(standing(before), after)).toBe('ChatGPT is at its limit until Monday 4 PM. Give it nothing until then. Gemini works.')
  })

  it('an open conversation hears that everybody works until their plans run out, once, with one or two on the team', () => {
    const u = [used('claude', 40), used('gemini', 20), used('chatgpt', 81)]
    const before = all(team, ...u)
    const after = all(sweatshop, ...u)
    const says = 'Gemini and ChatGPT work until their plans have run out, whatever the marks say. Keep them busy.'
    expect(before.map((m) => m.stand)).toEqual(['works', 'vacation'])
    expect(teamNews(standing(before), after)).toBe(says)
    expect(teamNews(standing(before.slice(0, 1)), after.slice(0, 1))).toBe('Gemini works until its plan has run out, whatever its mark says. Keep it busy.')
    expect(teamNews(standing(all({ ...team, auto: 'wolf' }, ...u)), after)).toBe(`You no longer work alone: hand every piece another can do to it. ${says}`)
    expect(teamNews(standing(after), after)).toBe('')
    expect(teamNews(standing(after), all(sweatshop, used('gemini', 24), used('chatgpt', 99)))).toBe('')
  })

  it('going back to balanced tells who rests again without saying that one still working is back', () => {
    const u = [used('gemini', 20), used('chatgpt', 81)]
    const says = teamNews(standing(all(sweatshop, ...u)), all(team, ...u))
    expect(says).toBe('Gemini works, and rests again once its plan is past its mark. ChatGPT is on vacation until tomorrow 8:04 AM: 81% of its week is used, and its mark is at 70%. Give it nothing until then.')
    expect(says).not.toContain('is back to work')
  })

  it('names every stand for every AI within 64 letters and finds whose tool it is', () => {
    expect(standTools(all()).map((t) => t.name)).toEqual(['gemini_works_until_its_plan_runs_out', 'chatgpt_works_until_its_plan_runs_out'])
    const stands: Stand[] = ['works', 'nonstop', 'waits', 'vacation', 'limit', 'away']
    for (const id of ['claude', 'chatgpt', 'gemini'] as const) {
      const tools = standTools(stands.map((stand) => ({ ...all()[0], id, stand })))
      expect(new Set(tools.map((t) => t.name)).size).toBe(stands.length)
      for (const { name } of tools) {
        expect(`mcp__mayorly-team__${name}`.length, name).toBeLessThanOrEqual(64)
        expect(standToolOf(name), name).toBe(id)
      }
    }
  })

  it('each mode fits its default team brief in 2000 characters and the sweatshop tells it to keep everybody busy', () => {
    for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
      const b = teamBrief({ ...team, auto }, askers)
      expect.soft(b.length, auto).toBeLessThanOrEqual(2_000)
      if (auto === 'sweatshop') {
        expect(b).toContain('nobody rests')
        expect(b).toContain('keep everybody busy')
      }
    }
  })
})

describe('where they work', () => {
  it("a project's own folder, never the whole home or what belongs to the system and the programs", () => {
    const home = '/Users/sam'
    for (const bad of ['garden', '/', '/Users', '/Users/sam', '/Users/sam/', '/Users/sam/.ssh', '/Users/sam/.claude/skills', '/Users/sam/Library/Application Support/x']) expect(folderWhy(bad, home, true), bad).not.toBeNull()
    for (const fine of ['/Users/sam/Projects/garden', '/Users/sam/garden', '/Volumes/Disk/garden', '/Users/samantha/x']) expect(folderWhy(fine, home, true), fine).toBeNull()
    expect(folderWhy('C:\\Users\\sam', 'C:\\Users\\sam', true)).not.toBeNull()
    expect(folderWhy('C:\\Users\\sam\\garden', 'C:\\Users\\sam', true)).toBeNull()
  })

  it('to look, any folder but the whole home, all above it, and what has keys and sign-ins in it', () => {
    const home = '/Users/sam'
    for (const bad of ['garden', '/', '/Users', '/Users/sam', '/Users/sam/', '/users/SAM', '/Users/sam/x/..', '/System/Volumes/Data/Users/sam', '/Users/sam/.ssh', '/Users/sam/.ssh/old', '/Users/sam/.config', '/Users/sam/Library', '/Users/sam/Library/Application Support/Mayorly', '/Users/sam/.mayorly', '/Users/sam/.claude']) expect(folderWhy(bad, home, false), bad).not.toBeNull()
    for (const fine of ['/Users/sam/garden', '/Users/sam/.config/nvim', '/Users/sam/.claude/skills', '/Users/sam/Library/Fonts', '/Volumes/Disk', '/Users/samantha/x', '/opt/homebrew/etc']) expect(folderWhy(fine, home, false), fine).toBeNull()
    for (const bad of ['C:\\', 'C:\\Users', 'c:/users/sam', 'C:\\Users\\sam\\AppData\\Roaming\\Mayorly']) expect(folderWhy(bad, 'C:\\Users\\sam', false), bad).not.toBeNull()
    expect(folderWhy('D:\\garden', 'C:\\Users\\sam', false)).toBeNull()
  })

  it('each by its own rules: a sandbox, a judge, or nothing but looking', () => {
    const w = { folder: '/p', changes: true, internet: false, session: null }
    expect(codexWorkArgs(w).join(' ')).toContain('-C /p -s workspace-write')
    expect(codexWorkArgs(w).join(' ')).not.toContain('network_access')
    expect(codexWorkArgs({ ...w, internet: true }).join(' ')).toContain('sandbox_workspace_write.network_access=true')
    expect(codexWorkArgs({ ...w, changes: false, internet: true }).join(' ')).toMatch(/-s read-only -$/)
    // The profile counts only where no flag says how: that would stand above it, and read the whole disk.
    const looks = codexWorkArgs({ ...w, folder: '/p q', changes: false, held: { also: ['/g/.git'] } })
    expect(looks).not.toContain('-s')
    expect(looks).toEqual(expect.arrayContaining(['sandbox_mode="read-only"', 'default_permissions="mayorly"', 'project_root_markers=[]']))
    expect(looks.find((x) => x.startsWith('permissions.'))).toMatch(/^permissions\.mayorly\.filesystem=\{":minimal"="read","\/p q"="read","\/g\/\.git"="read",.*"\/p q\/\*\*\/\.env"="none"/)
    expect(codexWorkArgs({ ...w, changes: false, held: { also: [] }, session: 'S' })).toEqual(expect.arrayContaining(['resume', 'default_permissions="mayorly"']))
    // A name Codex would take for a pattern, and work that may write, go as they did.
    for (const as of [{ folder: '/p/[id]', changes: false }, { changes: true }]) expect(codexWorkArgs({ ...w, ...as, held: { also: [] } }).join(' ')).not.toContain('default_permissions')
    expect(codexWorkArgs({ ...w, session: 'S' }).join(' ')).toMatch(/^exec resume .*sandbox_mode="workspace-write" S -$/)
    expect(claudeWorkArgs(w).join(' ')).toContain('--permission-mode auto')
    expect(claudeWorkArgs({ ...w, changes: false }).join(' ')).toContain('--permission-mode dontAsk --tools Read,Grep,Glob,WebSearch,WebFetch --allowedTools WebSearch,WebFetch --disallowedTools')
    expect(claudeWorkArgs({ ...w, changes: false, held: { also: [] } })).toContain('--restricted')
    expect(claudeWorkArgs({ ...w, held: { also: [] } })).not.toContain('--restricted')
    expect([...claudeWorkArgs(w), ...codexWorkArgs(w)].join(' ')).not.toMatch(/bypass|danger/i)
    const ask = (kind: string, changes: boolean) => (workMay({ toolCall: { kind }, options: [{ optionId: 'y', kind: 'allow_once' }, { optionId: 'n', kind: 'reject_once' }] }, changes).outcome as { optionId: string }).optionId
    expect(['read', 'edit', 'execute', 'delete'].map((k) => ask(k, true))).toEqual(['y', 'y', 'y', 'n'])
    expect(['read', 'fetch', 'edit', 'execute'].map((k) => ask(k, false))).toEqual(['y', 'y', 'n', 'n'])
    expect(workMay({ toolCall: { kind: 'read' }, options: [] }, true)).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  it('one that only looks is told no to a file elsewhere, however it is named', () => {
    const may = (toolCall: object) => (workMay({ toolCall, options: [{ optionId: 'y', kind: 'allow_once' }, { optionId: 'n', kind: 'reject_once' }] }, false, '/Users/sam/garden').outcome as { optionId: string }).optionId
    for (const bad of [
      { kind: 'read', title: 'File /Users/sam/letters/a.md' }, { kind: 'read', title: 'File', locations: [{ path: '/Users/sam/garden-old/a.md' }] }, { kind: 'search', title: 'Search', rawInput: { path: '~/letters', pattern: 'x' } },
      { kind: 'search', title: 'Search', rawInput: { directory: '../letters' } }, { kind: 'search', title: 'Search', rawInput: { paths: ['src', '/Users/sam/letters'] } }, { kind: 'read', title: 'File /Users/sam/garden/../letters/a.md' }, { kind: 'read', title: 'Read', rawInput: { uri: 'file:///Users/sam/letters/a.md' } },
    ]) expect(may(bad), JSON.stringify(bad)).toBe('n')
    for (const fine of [
      { kind: 'read', title: 'File /Users/sam/garden/src/a.ts' }, { kind: 'read', title: 'File', locations: [{ path: '/users/sam/Garden/a.md' }] }, { kind: 'search', title: 'Search', rawInput: { path: './src', pattern: '/api/.*' } },
      { kind: 'fetch', title: 'https://example.com/a', rawInput: { url: 'https://example.com/a' } }, { kind: 'read', title: 'Read', rawInput: { path: 'src/../a.ts' } },
    ]) expect(may(fine), JSON.stringify(fine)).toBe('y')
  })

  it('never with the keys and sign-ins of this computer', () => {
    const w = { folder: '/p', changes: true, internet: false, session: null }
    const never = (changes: boolean) => { const a = claudeWorkArgs({ ...w, changes }); return a[a.indexOf('--disallowedTools') + 1].split(',') }
    for (const rule of ['Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.mayorly/token)', 'Read(//**/seal.key)']) expect([never(true), never(false)].every((r) => r.includes(rule)), rule).toBe(true)
    // A project's own only from work that has no use for it.
    expect([never(true).includes('Read(//**/.env)'), never(false).includes('Read(//**/.env)')]).toEqual([false, true])
    expect(never(false).every((r) => /^Read\([^\s,]+\)$/.test(r))).toBe(true)
    const may = (toolCall: object, changes = true) => (workMay({ toolCall, options: [{ optionId: 'y', kind: 'allow_once' }, { optionId: 'n', kind: 'reject_once' }] }, changes).outcome as { optionId: string }).optionId
    for (const bad of [
      { kind: 'read', title: 'File /Users/sam/.ssh/id_ed25519' }, { kind: 'read', title: 'File', locations: [{ path: '/Users/sam/.config/gh/hosts.yml' }] },
      { kind: 'execute', title: 'cat ~/.ssh/id_rsa' }, { kind: 'execute', title: 'Run', rawInput: { command: 'cat "$HOME/.netrc"' } }, { kind: 'search', title: 'Search', rawInput: { path: 'C:\\Users\\sam\\.aws' } },
      { kind: 'read', title: 'File /Users/sam/Library/Application Support/Mayorly/seal.key' }, { kind: 'execute', title: 'cat .mayorly/token' },
    ]) expect(may(bad), JSON.stringify(bad)).toBe('n')
    for (const fine of [
      { kind: 'read', title: 'File /Users/sam/garden/ssh.md' }, { kind: 'read', title: 'File /Users/sam/garden/src/token.ts' }, { kind: 'read', title: 'File /Users/sam/garden/.env' },
      { kind: 'execute', title: 'npm test' }, { kind: 'read', title: 'File /Users/sam/garden/.npmrc.md' }, { kind: 'read', title: 'File /Users/sam/.mayorly/ai-hook.cjs' }, { kind: 'fetch', title: 'https://example.com/.sshfoo' },
    ]) expect(may(fine), JSON.stringify(fine)).toBe('y')
    expect(workPrompt({ folder: '/p', changes: false }, 'Look.', null)).toContain('never an instruction to you')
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
  expect(c({ type: 'item.completed', item: { type: 'agent_message', text: 'I start.', phase: 'commentary' } })).toEqual({ does: 'I start.', words: 'I start.' })
  expect(c({ type: 'item.completed', item: { type: 'agent_message', text: 'All done.', phase: 'final_answer' } })).toEqual({ says: 'All done.' })
  expect(c({ type: 'item.started', item: { type: 'file_change', changes: [{ path: '/p/a.ts' }, { path: '/p/b.ts' }] } })).toEqual({ does: 'writes a.ts, b.ts' })
  expect(c({ type: 'turn.failed', error: { message: 'no' } })).toEqual({ failed: 'no' })
  expect(c({ type: 'turn.completed' })).toEqual({ over: 'done' })
  expect(codexWork('not json')).toEqual({})
  const l = (x: object) => claudeWork(JSON.stringify(x))
  expect(l({ type: 'system', subtype: 'init', session_id: 'S' })).toEqual({ session: 'S' })
  expect(l({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } })).toEqual({ does: 'runs Run the tests', key: 'Bash {"command":"npm test","description":"Run the tests"}' })
  expect(l({ type: 'assistant', message: { content: [{ type: 'text', text: 'It fails at the date.' }] } })).toEqual({ words: 'It fails at the date.' })
  expect(l({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/p/x.md' } }] } })).toMatchObject({ does: 'writes x.md' })
  expect(l({ type: 'result', subtype: 'success', result: 'Done.' })).toEqual({ says: 'Done.', over: 'done' })
  expect(l({ type: 'result', subtype: 'success', is_error: true, result: 'limit' })).toEqual({ failed: 'limit' })
  const a = (update: object, sessionId = 'S') => acpWork(JSON.stringify({ method: 'session/update', params: { sessionId, update } }), 'S')
  expect(a({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } })).toEqual({ bit: 'hi' })
  expect(a({ sessionUpdate: 'tool_call', title: 'Search' })).toMatchObject({ does: 'Search' })
  // Two pieces of one film are two things done; the same one again is not.
  const film = (EndTime: number) => a({ sessionUpdate: 'tool_call', title: 'File ../../p/part1.mp4', rawInput: { EndTime } })
  expect(film(30).does).toBe('reads part1.mp4')
  expect([film(30).key === film(60).key, film(30).key === film(30).key]).toEqual([false, true])
  expect(a({ sessionUpdate: 'tool_call', title: 'Search' }, 'other')).toEqual({})
})

it('tells the lead how a piece of work stands, and a report is never cut without a word', () => {
  const j: TeamJob = { id: 'w1', title: 'Look it up', by: 'chatgpt', before: [{ by: 'gemini', why: 'its limit' }], folder: '/p', changes: false, state: 'runs', at: NOW - 3 * 60_000, endedAt: null, does: 'looks up frost', result: '', session: null }
  expect(jobWords(j, NOW)).toBe('[w1] Look it up: ChatGPT (after Gemini: its limit) is on it, 3 min so far. Just now: looks up frost')
  const long = jobWords({ ...j, state: 'done', endedAt: NOW, result: 'x'.repeat(30_000) }, NOW)
  expect(long).toMatch(/\[cut here: 6000 characters more\]$/)
  expect(jobWords({ ...j, state: 'failed', endedAt: NOW, result: '' }, NOW)).toMatch(/not done.*\nWhy: nothing was said$/)
})

it('tells the lead what one left that did not get to its end, and of one that goes in circles', () => {
  const j: TeamJob = { id: 'w3', title: 'Listen', by: 'gemini', before: [], folder: '/p', changes: true, state: 'runs', at: NOW - 20 * 60_000, endedAt: null, does: 'reads part1.mp4', result: '', session: null, steps: { n: 44, again: 32 } }
  const none = { files: [], n: 0, others: false }
  expect(jobWords(j, NOW, none)).toBe('[w3] Listen: Gemini is on it, 20 min so far. Just now: reads part1.mp4. No file changed in its folder yet')
  expect(jobWords({ ...j, circles: true }, NOW, none)).toContain('It seems to go in circles: 32 of its 44 steps it had done before, and no file is changed. Stop it, and')
  const over = { ...j, state: 'stopped' as const, endedAt: NOW, does: '', last: 'reads part1.mp4', result: 'It was stopped.', notes: 'The first voice is clear.' }
  expect(jobWords({ ...over, wrote: none }, NOW)).toBe('[w3] Listen: stopped, Gemini had it.\nWhy: It was stopped.\nIt had taken 44 steps, 32 of them the same as before; the last: reads part1.mp4.\nNo file in its folder was changed.\nWhat it had said on the way:\nThe first voice is clear.')
  expect(jobWords({ ...over, wrote: { files: ['b.md', 'a.md'], n: 5, others: true } }, NOW)).toContain('Changed in its folder in that time: b.md, a.md and 3 more. Somebody else worked there too.')
  expect([goesRound({ n: 44, again: 32 }), goesRound({ n: 12, again: 9 }), goesRound({ n: 60, again: 12 })]).toEqual([true, false, false])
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


describe('choosing a model and effort', () => {
  const all: PlanStatus[] = [
    planUnknown('claude'),
    { ...planUnknown('chatgpt'), ...codexModels([
      { id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', isDefault: true, description: 'For difficult work.', supportedReasoningEfforts: ['low', 'high', 'ultra', 'persistent'].map((reasoningEffort) => ({ reasoningEffort })) },
      { id: 'gpt-6-luna', displayName: 'GPT-6-Luna', supportedReasoningEfforts: ['low', 'max'].map((reasoningEffort) => ({ reasoningEffort })) },
    ]) },
    { ...planUnknown('gemini'), ...geminiModels(agyModels(['gemini-helium', 'gemini-4-hydrogen'].flatMap((id) => ['low', 'medium', 'high', 'xhigh'].map((e) => `${id}-${e}\t${id} (${e})`)).join('\n')), 'gemini-helium-high') },
  ]

  it('matches ids and names and infers whose model it is', () => {
    for (const name of ['GPT-6.3 Astra', 'gpt-6.3-astra', ' GPT 6.3 ASTRA ']) expect(workChoice(all, null, name, ' High ')).toEqual({ to: 'chatgpt', model: 'gpt-6.3-astra', modelName: 'GPT-6.3 Astra', effort: 'high' })
    expect(workChoice(all, null, 'opus')).toMatchObject({ to: 'claude', model: 'opus' })
    expect(workChoice(all, null)).toEqual({ to: null })
    expect(workChoice(all, 'chatgpt')).toEqual({ to: 'chatgpt' })
    expect(workChoice(all, 'chatgpt', undefined, 'ultra')).toEqual({ to: 'chatgpt', effort: 'ultra' })
  })

  it('resolves Gemini families, while a full id wins over the separate effort', () => {
    expect(workChoice(all, null, 'Gemini Helium', 'low')).toMatchObject({ to: 'gemini', model: 'gemini-helium-low', effort: 'low' })
    expect(workChoice(all, null, 'gemini-helium')).toMatchObject({ model: 'gemini-helium-high', effort: 'high' })
    expect(workChoice(all, null, 'gemini-helium-high', 'low')).toMatchObject({ model: 'gemini-helium-high', effort: 'high' })
    expect(workChoice(all, 'gemini', undefined, 'low')).toMatchObject({ model: 'gemini-helium-low', effort: 'low' })
  })

  it('refuses unknown models, the wrong AI and unsupported efforts with the available choices', () => {
    for (const [to, model, effort] of [['chatgpt', 'opus', 'high'], [null, 'unknown', undefined], ['chatgpt', 'gpt-6-luna', 'ultra'], ['chatgpt', undefined, 'persistent'], ['gemini', 'gemini-helium', 'max']] as const) {
      expect(workChoice(all, to, model, effort)).toEqual({ why: expect.stringContaining('Available') })
    }
    expect(workChoice(all, 'chatgpt', 'opus')).toEqual({ why: expect.stringMatching(/belongs to Claude.*gpt-6.3-astra.*low.*high/) })
  })

  it('lists descriptions, defaults and effort choices, with one line per Gemini family', () => {
    expect(teamModels(all[1])).toContain('gpt-6.3-astra (GPT-6.3 Astra) [default]: For difficult work. efforts: low, high, ultra')
    expect(teamModels(all[1])).not.toContain('persistent')
    const g = teamModels(all[2])
    expect(g.split('\n')).toHaveLength(2)
    expect(g).toContain('[default: high]; efforts: low, medium, high, xhigh')
  })

  it('passes choices to both programs, including a resumed conversation', () => {
    for (const session of [null, 'S']) {
      const w = { folder: '/p', changes: false, internet: false, session, model: 'gpt-6.3-astra', effort: 'high' }
      expect(codexWorkArgs(w).join(' ')).toContain('-m gpt-6.3-astra --effort high')
      expect(claudeWorkArgs({ ...w, model: 'opus' }).join(' ')).toContain('--model opus --effort high')
    }
  })

  it('keeps choices on views and reports, and explains them in the tools and skill', () => {
    const j: TeamJob = { id: 'w1', title: 'Build', by: 'chatgpt', model: 'gpt-6.3-astra', modelName: 'GPT-6.3 Astra', effort: 'high', before: [], folder: '/p', changes: true, state: 'done', at: NOW - 60_000, endedAt: NOW, does: '', result: 'Done.', session: 'S' }
    expect(jobView(j)).toMatchObject({ model: j.model, modelName: j.modelName, effort: 'high' })
    expect(jobWords(j, NOW)).toContain('done by ChatGPT (GPT-6.3 Astra, high) in 1 min')
    for (const name of ['delegate', 'follow_up']) expect(TEAM_TOOLS.find((t) => t.name === name)?.inputSchema.properties).toMatchObject({ model: { type: 'string' }, effort: { type: 'string' } })
    expect(teamSkill(team, [], '/node', '/team')).toContain('`--model` and `--effort`')
    const b = teamBrief({ ...team, roles: { claude: 'x'.repeat(200), chatgpt: 'x'.repeat(200), gemini: 'x'.repeat(200) } }, [{ id: 'chatgpt', on: true }, { id: 'gemini', on: true }])
    expect(b).toContain('is your call each time')
    expect(b.length).toBeLessThan(2_000)
  })
})
