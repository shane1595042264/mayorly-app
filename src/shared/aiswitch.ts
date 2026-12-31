import type { PlanId } from './ai/plans'
import { inBrowser } from './weboff'
import { reduce, switchBack, switchSession, type Action, type Block, type Ctx, type MayorlyState } from '../core/index'

// An AI prompt is a switch. You type Claude, Gemini, Codex or ChatGPT a prompt, and the desk
// does what Alt+Q does: onto your recent task, so the wait goes to something else. Nothing is
// remembered and the answer does nothing; the next prompt switches again, as a second Alt+Q would,
// and so does Alt+Q itself. A restart has nothing to lose. Pure: the shell feeds it prompts and
// applies what it returns.

/**
 * Where a prompt came from. claude, gemini, codex: the command-line tools' hooks. *-app: the desktop
 * apps and *-web: their sites, both seen by the Windows watcher (ai-watch.ps1), which also names
 * `browser` for an AI in a browser's side panel; on a Mac the app watcher (ai-watch.swift) sees
 * claude-app (Claude's chat), gemini-app, claude-duet (Claude Duet, a Mac app of its own), chatgpt-app
 * (ChatGPT's, and ChatGPT Classic) and, in a browser, the three sites; the Chrome extension reports the same sites.
 * aside: the AI of the browser Aside itself, in its popup, its side panel or a new chat. skydive: a question that Mayorly
 * typed into it; what is said to it, or typed by hand, nobody tells.
 */
export type AgentApp = 'claude' | 'gemini' | 'codex' | 'claude-app' | 'claude-duet' | 'chatgpt-app' | 'gemini-app' | 'claude-web' | 'chatgpt-web' | 'gemini-web' | 'aside' | 'skydive' | 'browser'

export const AGENT_APPS: readonly AgentApp[] = ['claude', 'gemini', 'codex', 'claude-app', 'claude-duet', 'chatgpt-app', 'gemini-app', 'claude-web', 'chatgpt-web', 'gemini-web', 'aside', 'skydive', 'browser']

export const AGENT_NAME: Record<AgentApp, string> = {
  claude: 'Claude', gemini: 'Gemini', codex: 'Codex', 'claude-app': 'Claude', 'claude-duet': 'Claude Duet', 'chatgpt-app': 'ChatGPT', 'gemini-app': 'Gemini',
  'claude-web': 'Claude', 'chatgpt-web': 'ChatGPT', 'gemini-web': 'Gemini', aside: 'Aside', skydive: 'Skydive', browser: 'The AI',
}

/**
 * One prompt can be seen twice (a Claude Code prompt in the desktop app reaches its hook and shows
 * the app's Stop button); a second switch would undo the first, so prompts this close to the last
 * switch are the same one.
 */
export const PROMPT_ECHO_MS = 5000

/**
 * A question of yours that Mayorly itself typed into an AI's box ("ask AI" out loud, main/press.ts) has counted by then,
 * and that AI's Stop button showing within this is the same one, however long it took to begin.
 */
export const ASKED_FOR_YOU_MS = 20_000

/**
 * Whose box that is, by the app as it is named when Mayorly types there: the bundle id on a Mac, the program's name on
 * Windows. Null for any other app.
 */
export function aiOf(app: string): AgentApp | null {
  return ({
    'at.studio.asidebrowser': 'aside', aside: 'aside',
    'com.anthropic.claudefordesktop': 'claude-app', claude: 'claude-app',
    'com.openai.chat': 'chatgpt-app', 'com.openai.codex': 'chatgpt-app', chatgpt: 'chatgpt-app',
    'com.google.geminimacos': 'gemini-app', gemini: 'gemini-app',
    'com.openai.sky.dive': 'skydive',
  } as Record<string, AgentApp>)[app.toLowerCase()] ?? null
}

/** You sent an AI a prompt. */
export interface AgentPrompt {
  at: number
  app: AgentApp
  /** Typed by a person; a scheduled task or a background notice is not. */
  manual: boolean
  /** Seen in a Claude Code session by its Stop item (Claude Duet's Session menu), where the hook may have spoken too. */
  session?: boolean
  /** Mayorly typed it for you: you said "ask AI". */
  forYou?: boolean
}

/** The Stop button of a question Mayorly typed for them, which has counted already, or in ChatGPT's app its hook, Codex's. */
export const askedForYou = (asked: AgentPrompt | null, e: AgentPrompt): boolean =>
  !e.forYou && !!asked && (asked.app === e.app || (asked.app === 'chatgpt-app' && e.app === 'codex')) && e.at - asked.at < ASKED_FOR_YOU_MS

export interface PromptStep {
  /** What to do to the desk: the quick switch, or nothing. */
  act: Action | null
  /** Why, in a few words, for the log. */
  why: string
}

/**
 * The apps whose Stop button is read on the screen but whose prompts also come through a hook: the
 * Claude app runs Claude Code sessions, whose hook says whether you typed the prompt (a background
 * task finishing or a schedule restarts a session too). Its Stop button waits PAIR_WAIT_MS for the
 * hook; when the hook spoke within PAIR_MS of it, the hook decides, and the Stop button is the same
 * prompt. Plain Claude chat has no hook, so its Stop button decides alone. (A Mac reads only the
 * chat's button, Stop response, and never the Code tab's, Stop: shared/screenwatch.ts.)
 */
export const HOOK_OF: Partial<Record<AgentApp, AgentApp>> = { 'claude-app': 'claude' }
/** Whose plan a prompt there uses; null for a browser's own AI, and where nobody can tell. */
export const planOfApp = (app: AgentApp): PlanId | null => (/^claude/.test(app) ? 'claude' : /^(?:chatgpt|codex|skydive)/.test(app) ? 'chatgpt' : /^gemini/.test(app) ? 'gemini' : null)
export const PAIR_MS = 3000
export const PAIR_WAIT_MS = 2000

/** The hook's word on the same prompt as this Stop button, if it spoke; null when there is none. */
export function pairedHook(e: AgentPrompt, heard: AgentPrompt[]): AgentPrompt | null {
  const hook = HOOK_OF[e.app]
  if (!hook) return null
  return heard.find((h) => h.app === hook && Math.abs(h.at - e.at) <= PAIR_MS) ?? null
}

/**
 * A session in Claude Duet that started right after Claude Code's hook said nobody typed its prompt (a
 * background task finishing, a schedule): the same start, though you were typing something at the time.
 * Not waited for, as the Claude app's button is: the hook speaks before the session shows it is
 * working, and one you typed makes one switch whichever comes first (PROMPT_ECHO_MS). Only a session:
 * Duet's chat has nothing to do with the Claude Code sessions running beside it.
 */
export function hookSaidUntyped(e: AgentPrompt, heard: AgentPrompt[]): boolean {
  return !!e.session && heard.some((h) => h.app === 'claude' && !h.manual && Math.abs(h.at - e.at) <= PAIR_MS)
}

/**
 * `sinceSwitchMs`: how long ago a prompt last switched the desk, Infinity if never. `leagueHeld`: the
 * desk is on the League task while a match of yours runs (shared/leagueplay.ts), so a prompt typed
 * while you are dead in game, or in its loading screen, leaves the game where it is.
 */
export function promptStep(s: MayorlyState, e: AgentPrompt, sinceSwitchMs = Infinity, leagueHeld = false): PromptStep {
  if (!s.settings.autoSwitch.aiPrompt) return { act: null, why: 'the rule is off' }
  if (s.settings.webOff.ai && inBrowser(e.app)) return { act: null, why: "the browser's triggers are off for now" }
  if (!e.manual) return { act: null, why: 'not typed by you' }
  if (sinceSwitchMs < PROMPT_ECHO_MS) return { act: null, why: 'the same prompt, seen twice' }
  if (leagueHeld) return { act: null, why: 'your League match is running' }
  if (s.desk.status === 'idle' || !s.desk.block) return { act: null, why: 'the desk is idle' }
  if (s.desk.block.kind === 'rest') return { act: null, why: 'resting' }
  if (!switchBack(s) && !switchSession(s)) return { act: null, why: 'no recent task to switch to' }
  return { act: { type: 'desk/switch', prompt: e.app }, why: 'switched' }
}

/** An agent asked to act on the desk does so within this of the prompt; a slow model takes most of a minute to its first call. */
export const PROMPT_BACK_MS = 2 * 60_000

/** Whose AI that is, by one of our app names or by the name an agent signed in with ("ChatGPT", "Claude Code"); null when it does not say. */
function maker(name: string | null | undefined): string | null {
  if (!name) return null
  return /claude/i.test(name) ? 'claude' : /chatgpt|openai|codex/i.test(name) ? 'openai' : /gemini|google/i.test(name) ? 'google' : null
}

type Place = Pick<Block, 'entryId' | 'ledgerId' | 'leisureId'>
/** The task a block is on, or ledger time as its ledger, so two can be compared. */
const placeOf = (x: Place) => x.leisureId ?? x.entryId ?? `ledger ${x.ledgerId}`

/** The prompts an agent may be answering, oldest first: the late ones that went to that AI (`agent`, by its name), while the desk is where the last prompt of all left it. */
function sentTo(s: MayorlyState, now: number, agent?: string | null) {
  const p = s.desk.prompted
  if (!p || s.desk.status !== 'running' || !s.segments.some((x) => x.id === p.segmentId && x.end === null)) return []
  const by = maker(agent)
  return p.sent.filter((x) => Math.abs(now - x.at) <= PROMPT_BACK_MS && (!by || (maker(x.app) ?? by) === by))
}

/**
 * The desk as it was when you sent the prompt an AI agent is answering, or null when it is there already or no
 * prompt moved it. Enter itself switched you to the other task, and "pause my timer", "clear this" or "switch to
 * Hades" was said of the one you were on: the agent's act starts from there, or it would stop, clear or remember
 * as your last task one you were not working on. By the latest of its prompts, since an agent turns to the desk
 * seconds after it was asked: two in a row were typed on two tasks, and leaving the desk where the second put it
 * would be to take it for the first (alsoPrompted says there was another).
 */
export function beforePrompt(s: MayorlyState, ctx: Ctx, agent?: string | null): MayorlyState | null {
  const last = sentTo(s, ctx.now, agent).at(-1)
  if (!last) return null
  const there = (x: MayorlyState) => !!x.desk.block && placeOf(x.desk.block) === placeOf(last.on)
  const back = reduce(s, { type: 'desk/switch' }, ctx).state
  // A later prompt, to another AI, brought it back already; or it was cleared or deleted since, and is no place to go back to.
  if (!there(back)) return null
  return last.running ? back : reduce(back, { type: 'desk/pause' }, ctx).state
}

/** The other tasks its late prompts were typed on, when the desk is taken for the latest one's: which of them an agent answers is a guess. */
export function alsoPrompted(s: MayorlyState, ctx: Ctx, agent?: string | null): Place[] {
  const its = sentTo(s, ctx.now, agent)
  const last = its.at(-1)
  const others = last ? its.filter((x, i) => placeOf(x.on) !== placeOf(last.on) && its.findIndex((y) => placeOf(y.on) === placeOf(x.on)) === i) : []
  if (!last || !others.length) return []
  const block = (beforePrompt(s, ctx, agent) ?? s).desk.block
  return block && placeOf(block) === placeOf(last.on) ? others.map((x) => x.on) : []
}
