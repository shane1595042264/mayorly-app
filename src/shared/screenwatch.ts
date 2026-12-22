import { AGENT_APPS, type AgentApp } from './aiswitch'

// A prompt seen on the screen. Some AI desktop apps tell no hook of a prompt typed in them (Claude's
// chat, Gemini), so a watcher looks at the app in front for its Stop button, which shows while it
// answers: its appearing is the prompt. On a Mac the watcher is src/main/ai-watch.swift, which only
// reports what it sees; this decides. Windows runs the same rule inside ai-watch.ps1 (Step-Prompt).
// Pure.

/**
 * The Mac apps the watcher reads, by bundle id: the name Mayorly gives each and the labels of the
 * button that stops its answer, matched whole and in any case against the button's label, title and
 * help. `page`: the button is on the app's web page, which the watcher searches whole whatever has
 * the focus, and it tells the app's pages apart; else it is one of the app's own controls, looked for
 * near the box you type in. `fresh`: paths of its pages for a new chat, which a first message turns
 * into a page of its own (one ending in / is every page under it). Every other app is never read.
 */
export const MAC_APPS: Record<string, { name: AgentApp; stop: string[]; page?: boolean; fresh?: string[] }> = {
  // Claude's app is claude.ai in a window. Its chat labels the button Stop response. Its Code tab's
  // says Stop, and is left to Claude Code's hook, which knows whether you typed the prompt: a Code
  // session you go back to while it works shows its Stop button with nothing typed. So a Mac's
  // claude-app prompt is always the chat's, and switches at once, with no wait for a hook. A new chat
  // is claude.ai/new, or a project's page, until its first message makes it /chat/<id>.
  'com.anthropic.claudefordesktop': { name: 'claude-app', stop: ['Stop response'], page: true, fresh: ['/new', '/project/'] },
  // Gemini's app has controls of its own: its message box (Stop response), its floating chat (help:
  // Stop generating), its image editor (Stop generating) and Your Gemini (Stop, with the help Stops
  // Gemini’s reply, its own apostrophe). Its other plain Stops are for its agent browser and
  // background tasks, which nobody typed. Its chats are not told apart.
  'com.google.GeminiMacOS': { name: 'gemini-app', stop: ['Stop response', 'Stop generating', 'Stops Gemini’s reply', "Stops Gemini's reply"] },
}

/** One Stop item of an app's menu bar. */
export interface MenuStop {
  /** What it stops, as the watcher names it. */
  part: string
  /** The menu's title and the item's. */
  menu: string
  item: string
  /** It is about the page in front (a session), not the whole app. */
  page?: boolean
}

/**
 * The Mac apps that say in their own menu bar whether they are answering, by bundle id: each Stop item
 * is on only while there is something to stop. The watcher reads those items and the window's title (as
 * a hash), nothing on the page.
 *
 * Claude Duet (native, its bundle still named Aibo) is one long chat with Claude, with Claude Code
 * sessions beside it. Its chat has no Stop button to look for near the message box and takes a message
 * while Claude still works, so what counts is Claude starting: Chat > Stop Claude turning on. Session >
 * Stop is the session's on the page in front, so going to one that is working turns it on with nothing
 * sent; the title tells the sessions apart, and `fresh` is the title of a new one, which its first
 * message gives a name.
 */
export const MAC_MENU_APPS: Record<string, { name: AgentApp; items: MenuStop[]; fresh: string[] }> = {
  'com.anthropic.aibo.macOS': {
    name: 'claude-duet',
    items: [
      { part: 'chat', menu: 'Chat', item: 'Stop Claude' },
      { part: 'session', menu: 'Session', item: 'Stop', page: true },
    ],
    fresh: ['New Claude Code session'],
  },
}

/** How often the Mac watcher reads, in milliseconds. */
export const SCREEN_EVERY_MS = 800
/** Read this recently, the app was in front the whole time. */
export const STEADY_MS = 2500
/** Idle this long, in front, before a Stop button is a new prompt rather than the same answer going on. */
export const REST_MS = 2500
/**
 * A key pressed this recently before the first reading of a page come to from a new chat's page means
 * it is the chat your first message made (sent with Enter, or with a click on Send just after typing
 * it); with no key for longer, you went there some other way (a chat picked in the sidebar).
 */
export const TYPED_MS = 10_000

/** One reading of the app in front: whether its Stop button shows, or null when its focus could not be read. */
export interface ScreenReading {
  t: number
  /** Mayorly may read other apps (System Settings, Privacy & Security, Accessibility). */
  trusted: boolean
  /** The watched app in front, or null for any other app. */
  app: AgentApp | null
  pid: number
  busy: boolean | null
  /**
   * The app's web page in front (a chat, Claude's Code tab), by a hash of its address, never the
   * address; null where there is none. Each page of an app is kept apart.
   */
  page: string | null
  /** The page is one of the app's pages for a new chat. */
  fresh: boolean
  /** Milliseconds since a key was last pressed, in any app; null where macOS does not say. */
  key: number | null
}

/** The watcher's first line: which of its apps are installed. */
export interface ScreenHello {
  hello: true
  trusted: boolean
  installed: AgentApp[]
}

/**
 * One look at a Stop item in an app's menu bar, taken while the app is in front or has the keyboard
 * and for ten seconds after, since you may leave the moment you press Enter.
 */
export interface MenuReading {
  menu: true
  t: number
  app: AgentApp
  pid: number
  part: string
  /** Something to stop: Claude is answering. null when it could not be read. */
  on: boolean | null
  /** The page in front, by a hash of the window's title; null for an item about the whole app. */
  page: string | null
  /** The page is one for a new session. */
  fresh: boolean
  /** Milliseconds since a key or the mouse was last pressed, in any app; null where macOS does not say. */
  hand: number | null
}

/** A line from the Mac watcher, checked; null when it is neither a reading nor its hello. */
export function screenLine(line: string): ScreenReading | ScreenHello | MenuReading | null {
  let j: Record<string, unknown>
  try {
    const x = JSON.parse(line) as unknown
    if (!x || typeof x !== 'object' || Array.isArray(x)) return null
    j = x as Record<string, unknown>
  } catch {
    return null
  }
  const known = (a: unknown): a is AgentApp => AGENT_APPS.includes(a as AgentApp)
  const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null)
  const hashed = (x: unknown) => (typeof x === 'string' && /^[0-9a-f]{1,32}$/.test(x) ? x : null)
  const process = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0)
  if (known(j.menu)) {
    const pid = process(j.pid)
    if (typeof j.t !== 'number' || !Number.isFinite(j.t) || !pid || typeof j.part !== 'string' || !j.part) return null
    const page = hashed(j.page)
    return { menu: true, t: j.t, app: j.menu, pid, part: j.part, on: typeof j.on === 'boolean' ? j.on : null, page, fresh: page !== null && j.fresh === true, hand: count(j.hand) }
  }
  if (typeof j.trusted !== 'boolean') return null
  if (j.hello === 1) return { hello: true, trusted: j.trusted, installed: Array.isArray(j.installed) ? j.installed.filter(known) : [] }
  if (typeof j.t !== 'number' || !Number.isFinite(j.t)) return null
  const app = known(j.app) ? j.app : null
  const pid = process(j.pid)
  const busy = typeof j.busy === 'boolean' ? j.busy : null
  const page = hashed(j.page)
  const key = count(j.key)
  const watched = !!app && !!pid
  return {
    t: j.t,
    trusted: j.trusted,
    app: watched ? app : null,
    pid,
    busy: watched ? busy : null,
    page: watched ? page : null,
    fresh: watched && page !== null && j.fresh === true,
    key: watched ? key : null,
  }
}

/**
 * Per page of an app (its process id and page): whether its Stop button showed, when it was last
 * read, since when it has sat idle while read, and the pages for a new chat; and the page each app was
 * last read on.
 */
export interface ScreenWatch {
  busy: Map<string, boolean>
  seen: Map<string, number>
  idle: Map<string, number | null>
  fresh: Set<string>
  last: Map<number, string>
}

export const screenWatch = (): ScreenWatch => ({ busy: new Map(), seen: new Map(), idle: new Map(), fresh: new Set(), last: new Map() })

/** Pages not read for this long are forgotten, once there are many. */
const FORGET_MS = 3_600_000

/**
 * One read of an app in front at time `t`: whether its Stop button shows. True when that is a new
 * prompt: the button appeared where the app was in front and idle a moment before. Bringing back an
 * app that is still answering shows its Stop button already there, and an answer that thinks in
 * steps can hide and show it between them; neither is a prompt you typed.
 *
 * Each page of an app (`page`: a chat, Claude's Code tab) is kept apart, and going to one is as
 * bringing an app to the front: what it shows is where it is, so going back to a chat that is still
 * answering, or to one whose answer began before it was ever read, is no prompt. Except a page for a
 * new chat (`fresh`), which carries on from the page you came from, the app having sat in front all
 * along, and so does the page that a new chat's first message turns it into (a page never read, come
 * to from a new chat's page within TYPED_MS of a key: `key`, milliseconds since a key was last
 * pressed, null where that is not known); so that first message is a prompt, even typed the moment
 * the new chat opened, while a chat picked in the sidebar from there, nothing typed, is as any page
 * you go to. A message sent long after it was typed, with a click, whose page turns before its Stop
 * button shows, is missed. A page read a moment ago (a quick look elsewhere and back) keeps its own.
 * A reading that cannot name its page is on the page read last; an app with no web page has one page.
 */
export function screenStep(w: ScreenWatch, pid: number, now: boolean, t: number, page: string | null = null, fresh = false, key: number | null = null): boolean {
  const from = w.last.get(pid)
  const id = page === null && from !== undefined ? from : `${pid} ${page ?? ''}`
  w.last.set(pid, id)
  const fromSeen = from === undefined ? undefined : w.seen.get(from)
  const mine = w.seen.get(id)
  const moved = from !== undefined && from !== id && fromSeen !== undefined && t - fromSeen <= STEADY_MS
  const fromFresh = from !== undefined && w.fresh.has(from)
  const typed = key === null || key < TYPED_MS
  if (moved && !(mine !== undefined && t - mine <= STEADY_MS) && (fresh || (fromFresh && mine === undefined && typed))) {
    w.busy.set(id, w.busy.get(from) ?? false)
    w.idle.set(id, w.idle.get(from) ?? null)
    w.seen.set(id, fromSeen)
  }
  if (page !== null) {
    if (fresh) w.fresh.add(id)
    else w.fresh.delete(id)
  }
  if (w.seen.size > 256) {
    for (const [k, at] of w.seen) {
      if (t - at <= FORGET_MS) continue
      w.seen.delete(k)
      w.busy.delete(k)
      w.idle.delete(k)
      w.fresh.delete(k)
    }
    for (const [p, k] of w.last) if (!w.seen.has(k) && k !== id) w.last.delete(p)
  }
  const last = w.seen.get(id)
  const steady = last !== undefined && t - last <= STEADY_MS
  let was = w.busy.get(id) ?? false
  if (!steady) {
    // Just brought to the front: what it shows now is where it is, not news.
    was = now
    w.idle.set(id, now ? null : t)
  }
  const idleSince = w.idle.get(id) ?? null
  const fire = now && !was && idleSince !== null && t - idleSince >= REST_MS
  if (now) w.idle.set(id, null)
  else if (was || idleSince === null) w.idle.set(id, t)
  w.busy.set(id, now)
  w.seen.set(id, t)
  return fire
}

/** Each Stop item of an app's menu bar, kept apart. */
export type MenuWatch = Map<string, ScreenWatch>
export const menuWatch = (): MenuWatch => new Map()

/**
 * One look at an app's Stop item: null unless it just turned on where it had been off a moment before
 * (screenStep, each session apart). Then it is a prompt of yours (`typed`) when you had just pressed a
 * key or the mouse. Claude starts by itself too (`alone`: a check-in, a routine, a message you sent
 * from your phone), and nobody typed those here.
 */
export function menuStep(w: MenuWatch, r: MenuReading): 'typed' | 'alone' | null {
  if (r.on === null) return null
  let one = w.get(r.part)
  if (!one) w.set(r.part, (one = screenWatch()))
  if (!screenStep(one, r.pid, r.on, r.t, r.page, r.fresh, r.hand)) return null
  return r.hand === null || r.hand < TYPED_MS ? 'typed' : 'alone'
}
