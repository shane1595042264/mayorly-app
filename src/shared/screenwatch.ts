import { AGENT_APPS, type AgentApp } from './aiswitch'

// A prompt seen on the screen. Some AI desktop apps tell no hook of a prompt typed in them (Claude's
// chat, Gemini), and no more does an AI's page in a browser without the Mayorly extension, so a watcher
// looks at the app in front for its Stop button, which shows while it
// answers: its appearing is the prompt. On a Mac the watcher is src/main/ai-watch.swift, which only
// reports what it sees; this decides. Windows runs the same rule inside ai-watch.ps1 (Step-Prompt).
// Pure.

/**
 * The Mac apps the watcher reads, by bundle id: the name Mayorly gives each and the labels of the
 * button that stops its answer, matched whole and in any case against the button's label, title and
 * help. The button is on the app's web page, which the watcher searches whole whatever has
 * the focus, and it tells the app's pages apart. `fresh`: paths of its pages for a new chat, which a first message turns
 * into a page of its own (one ending in / is every page under it). Every other app is never read.
 */
export const MAC_APPS: Record<string, { name: AgentApp; stop: string[]; fresh?: string[] }> = {
  // Claude's app is claude.ai in a window. Its chat labels the button Stop response. Its Code tab's
  // says Stop, and is left to Claude Code's hook, which knows whether you typed the prompt: a Code
  // session you go back to while it works shows its Stop button with nothing typed. So a Mac's
  // claude-app prompt is always the chat's, and switches at once, with no wait for a hook. A new chat
  // is claude.ai/new, or a project's page, until its first message makes it /chat/<id>.
  'com.anthropic.claudefordesktop': { name: 'claude-app', stop: ['Stop response'], fresh: ['/new', '/project/'] },
}

/**
 * Apps with controls of their own, by bundle id: the Stop button stands with the box you type in, so only what is beside
 * that box is read, wherever the cursor is, also in a small chat over another app that is in front. One reading is a
 * PanelReading, its window the `tab`; their chats are not told apart. Searching the whole window instead never came to an
 * end where the sidebar was full of chats, so nothing ever said that Gemini was idle, and no prompt there was heard.
 */
export const MAC_BOXES: Record<string, { name: AgentApp; stop: string[] }> = {
  // Its message box says Stop response, its floating chat (help) and its image editor Stop generating, and Your Gemini Stop,
  // with the help Stops Gemini’s reply, its own apostrophe. Its other plain Stops are for its agent browser and background
  // tasks, which nobody typed.
  'com.google.GeminiMacOS': { name: 'gemini-app', stop: ['Stop response', 'Stop generating', 'Stops Gemini’s reply', "Stops Gemini's reply"] },
  // The ChatGPT app from before the one that runs on Codex, "ChatGPT (Classic)" since: native, and it tells no
  // hook. The new one (com.openai.codex) is in MAC_PANELS.
  'com.openai.chat': { name: 'chatgpt-app', stop: ['Stop generating'] },
}

/**
 * The browsers a Mac's watcher looks at, by bundle id, and what people call them. The Mayorly extension is for
 * Chrome's kin, and hears a prompt there by itself; Safari and Firefox have none. One that is not here is never read.
 */
export const MAC_BROWSERS: Record<string, string> = {
  'com.apple.Safari': 'Safari', 'com.apple.SafariTechnologyPreview': 'Safari', 'com.kagi.kagimacOS': 'Orion', 'com.duckduckgo.macos.browser': 'DuckDuckGo',
  'org.mozilla.firefox': 'Firefox', 'org.mozilla.firefoxdeveloperedition': 'Firefox', 'org.mozilla.nightly': 'Firefox', 'app.zen-browser.zen': 'Zen',
  'com.google.Chrome': 'Chrome', 'com.google.Chrome.beta': 'Chrome', 'com.google.Chrome.dev': 'Chrome', 'com.google.Chrome.canary': 'Chrome', 'org.chromium.Chromium': 'Chromium',
  'com.microsoft.edgemac': 'Edge', 'com.brave.Browser': 'Brave', 'company.thebrowser.Browser': 'Arc', 'company.thebrowser.dia': 'Dia', 'com.vivaldi.Vivaldi': 'Vivaldi', 'com.operasoftware.Opera': 'Opera', 'com.operasoftware.OperaGX': 'Opera',
  'at.studio.AsideBrowser': 'Aside', 'ai.perplexity.comet': 'Comet', 'com.openai.atlas': 'Atlas',
}

/** The labels the button that stops an answer has had on these sites, matched whole and in any case, as on Windows (ai-watch.ps1). */
const WEB_STOP = ['Stop', 'Stop response', 'Stop generating', 'Stop streaming', 'Stop answering', 'Stop responding', 'Stop writing']

/**
 * The AIs' sites looked for in them: the hosts; what a window's title says of the site, for a browser that does not
 * give the address (Firefox); the word its page is searched for, and the whole labels that count; and the paths of
 * its pages for a new chat, as patterns, which a first message turns into a page of its own. claude.ai/code is not
 * one of them: it is the way to the sessions there, which go on working for long, and a click on one must not count.
 */
export const MAC_SITES: { name: AgentApp; hosts: string[]; title: string; find: string[]; stop: string[]; fresh: string[] }[] = [
  { name: 'chatgpt-web', hosts: ['chatgpt.com', 'chat.openai.com'], title: 'ChatGPT', find: ['Stop'], stop: WEB_STOP, fresh: ['^/$', '^/g/[^/]+(/project)?/?$'] },
  { name: 'claude-web', hosts: ['claude.ai'], title: 'Claude', find: ['Stop'], stop: WEB_STOP, fresh: ['^/new/?$', '^/project/[^/]+/?$'] },
  { name: 'gemini-web', hosts: ['gemini.google.com'], title: 'Gemini', find: ['Stop'], stop: WEB_STOP, fresh: ['^/(u/[0-9]+/)?(app|gem/[^/]+)/?$'] },
]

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

/**
 * Apps whose chat is a page of their own, by bundle id, and which may have it in a small window over any other app. It is
 * read where the cursor is, also while another app is in front, since such a window only takes the keyboard. `scheme` and
 * `host`: whose page it is, by its address. `stop`: what the button beside its message box says it does; a button that has
 * the word written on it stops something else further up in the chat, and is none. `fresh`: its pages for a new chat, as
 * patterns of what its address has after the #, or, for an app whose every page has one address (`titled`), of the title
 * the page has, which is then what tells one chat from another.
 */
export const MAC_PANELS: Record<string, { name: AgentApp; scheme: string; host: string; stop: string[]; fresh: string[]; titled?: boolean }> = {
  // A browser with an AI of its own, on a page of the browser's own extension (`host`, the extension's id): no other
  // extension sees into it, the Mayorly one there included. It has it in a popup over any app (Option+Space), beside a
  // page and as its new tab; the popup and the panel keep one address whatever is in them.
  'at.studio.AsideBrowser': {
    name: 'aside', scheme: 'chrome-extension', host: 'fjdhphbdlfjogobdofoaagnlnkoibdge', stop: ['Stop'],
    fresh: ['^/?$', '^/new-tab/?$', '^/u/[^/]+/?$', '^/u/[^/]+/(tasks|tasks/new|agent/[^/]+|projects/[^/]+)/?$'],
  },
  // ChatGPT's app, which is also Codex. Only its Codex chats run Codex's hook, and that only once the person trusts it; an
  // ordinary chat never reaches Codex on this computer (MAYOR-121). So it is seen by its Stop button like the others, and
  // a prompt its hook tells of as well is one switch (PROMPT_ECHO_MS). Its windows and the small one over other apps are
  // all the same page; that has the chat's name for a title, and the app's while the chat has none (the window's own title
  // is the app's name whatever is in it).
  'com.openai.codex': { name: 'chatgpt-app', scheme: 'app', host: '-', stop: ['Stop'], titled: true, fresh: ['^(ChatGPT)?$'] },
}

/** A copy of the extension heard from this lately: Chrome is left to it, and nothing is asked of Chrome's pages. */
export const EXTENSION_ALIVE_MS = 24 * 3_600_000

/** The browsers to look at, given when the extension last spoke on this computer (null: never). It says nothing of which browser it is in; most likely Chrome. */
export function browsersToRead(heardAt: number | null, now: number): Record<string, string> {
  const alive = heardAt !== null && now - heardAt < EXTENSION_ALIVE_MS
  return Object.fromEntries(Object.entries(MAC_BROWSERS).filter(([id]) => !alive || !id.startsWith('com.google.Chrome')))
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
  /** Of a page in a browser, a number for the tab it is in, the same while its address turns; null elsewhere. */
  tab: string | null
  /** Milliseconds since a key was last pressed, in any app; null where macOS does not say. */
  key: number | null
  /** The same for a key or the mouse, said of a page in a browser only. */
  hand: number | null
}

/** The watcher's first line: which of its apps are installed, and which browsers it looks at. */
export interface ScreenHello {
  hello: true
  trusted: boolean
  installed: AgentApp[]
  browsers: string[]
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

/** One look at a chat on a page of its app's own (MAC_PANELS), or beside its message box (MAC_BOXES), taken while the cursor is in it, whatever is in front. */
export interface PanelReading {
  panel: true
  t: number
  app: AgentApp
  pid: number
  busy: boolean | null
  /** What it shows, by a hash of its address, or of its title too. */
  page: string | null
  fresh: boolean
  /** Which of its pages it is, the popup or a tab, the same for as long as that is there. */
  tab: string
  key: number | null
  hand: number | null
  /** How many letters the box holds, its hint counted as some; null while it answers, or where nothing says. */
  letters: number | null
  /** Its box is not there, and no menu or dialog of the page's lies over it: ChatGPT's app hides it for as long as one dictates. */
  hidden: boolean
  /** The `tab` of the page for a new chat the cursor was in last, once that page is no more. */
  gone: string | null
}

/** A line from the Mac watcher, checked; null when it is neither a reading nor its hello. */
export function screenLine(line: string): ScreenReading | ScreenHello | MenuReading | PanelReading | null {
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
  if (known(j.panel)) {
    const [pid, tab, page] = [process(j.pid), hashed(j.tab), hashed(j.page)]
    if (typeof j.t !== 'number' || !Number.isFinite(j.t) || !pid || !tab) return null
    return { panel: true, t: j.t, app: j.panel, pid, busy: typeof j.busy === 'boolean' ? j.busy : null, page, fresh: page !== null && j.fresh === true, tab, key: count(j.key), hand: count(j.hand), letters: count(j.letters), hidden: j.hidden === true, gone: hashed(j.gone) }
  }
  if (typeof j.trusted !== 'boolean') return null
  if (j.hello === 1) {
    const names = Object.values(MAC_BROWSERS)
    return { hello: true, trusted: j.trusted, installed: Array.isArray(j.installed) ? j.installed.filter(known) : [], browsers: Array.isArray(j.browsers) ? j.browsers.filter((b): b is string => names.includes(b as string)) : [] }
  }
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
    tab: watched ? hashed(j.tab) : null,
    key: watched ? key : null,
    hand: watched ? count(j.hand) : null,
  }
}

/** A page in a browser, as the watcher names it. */
const isPage = (app: AgentApp) => MAC_SITES.some((s) => s.name === app)

/**
 * On an AI's page in a browser the Stop button shows this soon after the key or the click that sent the message, a
 * dictation being put into words first. Later, somebody only pressed something while it started by itself (a task of the
 * site's own, a session that goes on).
 */
export const SENT_MS = 10_000

/**
 * A reading that cannot tell, of the page read last: a menu or a dialog is open over it. Had it sat idle until then,
 * it still does, in front all along, so what you send the moment that closes is a prompt.
 */
function stillThere(w: ScreenWatch, r: ScreenReading): void {
  const id = pageId(r.pid, r.page, r.tab)
  const seen = w.seen.get(id)
  const idle = w.idle.get(id) ?? null
  if (r.page === null || w.last.get(r.pid) !== id || seen === undefined || idle === null) return
  if (r.t - seen <= STEADY_MS && seen - idle >= REST_MS) w.seen.set(id, r.t)
}

/**
 * One reading of an app or an AI's page in front: null unless it is a prompt (screenStep). On a page in a browser
 * it is yours (`typed`) only when you had just pressed a key or the mouse (SENT_MS): an answer may start by itself
 * there, a task the site runs on its own time (`alone`).
 */
export function readingStep(w: ScreenWatch, r: ScreenReading): 'typed' | 'alone' | null {
  if (!r.app) return null
  if (r.busy === null) return (stillThere(w, r), null)
  if (!screenStep(w, r.pid, r.busy, r.t, r.page, r.fresh, r.key, r.tab)) return null
  return !isPage(r.app) || r.hand === null || r.hand < SENT_MS ? 'typed' : 'alone'
}

/**
 * Per page of an app (its process id, the browser's tab and the page): whether its Stop button showed, when it was
 * last read, since when it has sat idle while read, and the pages for a new chat; the page each app was last read on;
 * and when each page was last read, in whatever tab.
 */
export interface ScreenWatch {
  busy: Map<string, boolean>
  seen: Map<string, number>
  idle: Map<string, number | null>
  fresh: Set<string>
  last: Map<number, string>
  known: Map<string, number>
}

export const screenWatch = (): ScreenWatch => ({ busy: new Map(), seen: new Map(), idle: new Map(), fresh: new Set(), last: new Map(), known: new Map() })

/** Two tabs may be at one address: both at a new chat's, or one chat open twice, answering in the tab you sent it from. */
const pageId = (pid: number, page: string | null, tab: string | null) => `${pid} ${tab ?? ''} ${page ?? ''}`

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
 * Another tab of a browser (`tab`) carries nothing on: only a page that turns into the next in its own tab does, and
 * only into one never read in any tab.
 * A reading that cannot name its page is on the page read last; an app with no web page has one page.
 */
export function screenStep(w: ScreenWatch, pid: number, now: boolean, t: number, page: string | null = null, fresh = false, key: number | null = null, tab: string | null = null): boolean {
  const from = w.last.get(pid)
  const id = page === null && from !== undefined ? from : pageId(pid, page, tab)
  w.last.set(pid, id)
  const sameTab = from !== undefined && from.startsWith(pageId(pid, null, tab))
  const known = w.known.has(`${pid} ${page}`)
  if (page !== null) w.known.set(`${pid} ${page}`, t)
  const fromSeen = from === undefined ? undefined : w.seen.get(from)
  const mine = w.seen.get(id)
  const moved = sameTab && from !== undefined && from !== id && fromSeen !== undefined && t - fromSeen <= STEADY_MS
  const fromFresh = from !== undefined && w.fresh.has(from)
  const typed = key === null || key < TYPED_MS
  // A chat may keep the address of a new one: answering when it was last read and now, that answer goes on.
  const goesOn = now && (w.busy.get(id) ?? false)
  if (moved && !(mine !== undefined && t - mine <= STEADY_MS) && ((fresh && !goesOn) || (fromFresh && !known && typed))) {
    w.busy.set(id, w.busy.get(from) ?? false)
    w.idle.set(id, w.idle.get(from) ?? null)
    w.seen.set(id, fromSeen)
    // The answer went along to the page's own address: the next new chat starts with none.
    if (!fresh && now) w.busy.set(from, false)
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
    for (const [k, at] of w.known) if (t - at > FORGET_MS) w.known.delete(k)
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

/** The chats on such pages (MAC_PANELS), each as it was last read. */
export interface PanelWatch {
  at: Map<string, PanelSeen>
  known: Map<string, number>
  /** For each app the page for a new chat the cursor was in last, as it was last read. */
  left: Map<number, PanelSeen>
}
interface PanelSeen {
  tab: string
  page: string | null
  fresh: boolean
  busy: boolean
  seen: number
  since: number | null
  came: boolean
  letters: number | null
  /** What its box holds changed while nothing was being answered. */
  wrote: boolean
  /** Its box went away while nothing was being answered: since when, null while it is there. */
  hid: number | null
  /** And stayed away for as long as it takes to say something. */
  spoke: boolean
  /** It took the place of the new tab the question was written in. */
  turned: boolean
}
export const panelWatch = (): PanelWatch => ({ at: new Map(), known: new Map(), left: new Map() })
/** A box may show another hint, or a draft kept from before, in the first moment of its page. */
const SETTLES_MS = 1000
/** What was written or said shows the Stop button this soon after the last key or click: a long dictation is put into words first. */
const HANDED_MS = 60_000

/**
 * One look at such a chat: `typed` when it is a prompt of yours. As screenStep, it is one when the Stop button shows
 * where none was, and none for a chat that comes up answering. But a popup is opened, asked and left within seconds,
 * so one that came up with nothing being answered needs no rest before it: what tells a question from a chat that was
 * a moment in showing its button is a key pressed since it came up, the shortcut that opened it being before that.
 * After an answer it has to have rested (REST_MS), as everywhere, or one that works in steps would be a prompt a step.
 * `alone`: it began by itself, with nothing typed.
 *
 * Aside's new tab is a page of its own, and gives way to the chat's as the question is sent (MAYOR-116): another page, that
 * comes up answering, as one does that was going before you went to it. What tells them apart is that the new tab's page is
 * no more, which one left in another tab still is (`gone`), and that the chat has never been seen; then the chat's page goes
 * on where the new tab was. A chat picked from the list on the new tab has it go too, but nothing was typed there. A
 * question dictated and sent with a click presses no key either, but it was written: that counts as well. ChatGPT's app
 * hides its box for as long as one dictates, and Finish dictation and submit sends the words without their ever standing in
 * it: a box that went away over an idle chat for a second is somebody talking (`spoke`), and the answer may begin well
 * after the click, once the words are made out. On 2026-12-27 such a question was taken for a chat that began by itself.
 * A click alone counts too, on a page that had stood there before it (a suggestion, Try again). `came`: a chat never seen
 * came up answering right after a key, and was taken for one that was going: for the log.
 */
export function panelStep(w: PanelWatch, r: PanelReading): 'typed' | 'alone' | 'came' | null {
  const id = `${r.pid} ${r.tab}`
  let was = w.at.get(id)
  const steady = !!was && r.t - was.seen <= STEADY_MS
  if (r.busy === null) {
    // A menu is open over it, or a question of its own stands where the box was: it is still there.
    if (was && steady && r.page === was.page) {
      was.seen = r.t
      was.hid = r.hidden ? (was.hid ?? r.t) : null
      if (was.hid !== null && !was.busy && r.t - was.hid >= SETTLES_MS) was.spoke = true
    }
    return null
  }
  const name = `${r.pid} ${r.page}`
  const known = w.known.has(name)
  if (r.page !== null) w.known.set(name, r.t)
  if (w.at.size > 64) for (const [k, x] of w.at) if (r.t - x.seen > FORGET_MS) w.at.delete(k)
  if (w.known.size > 256) for (const [k, at] of w.known) if (r.t - at > FORGET_MS) w.known.delete(k)
  // The first message of a new chat gives it an address of its own; any other page was gone to.
  const left = w.left.get(r.pid)
  if (!was || !steady || (r.page !== was.page && !(was.fresh && !known))) {
    if (left && r.tab !== left.tab && r.gone === left.tab && (r.fresh || !known) && r.t - left.seen <= TYPED_MS) was = { ...left, turned: true }
    else {
      // Back on a new tab: what is in its box now was written meanwhile, however quick that was.
      const back = !!was && was.fresh && !was.busy && !r.busy && was.page === r.page
      const wrote = back && (was!.wrote || (r.letters !== null && was!.letters !== null && r.letters !== was!.letters))
      const now: PanelSeen = { tab: r.tab, page: r.page, fresh: r.fresh, busy: r.busy, seen: r.t, since: r.busy ? null : r.t, came: true, letters: r.letters, wrote, hid: null, spoke: back && was!.spoke, turned: false }
      w.at.set(id, now)
      if (now.fresh && !now.busy) w.left.set(r.pid, now)
      else w.left.delete(r.pid)
      return r.busy && !known && r.key !== null && r.key < TYPED_MS ? 'came' : null
    }
  }
  const starts = r.busy && !was.busy && was.since !== null && (was.came || r.t - was.since >= REST_MS)
  const pressed = r.key === null || (r.key < TYPED_MS && r.t - r.key >= was.since!)
  // A suggestion, Try again: on the page as it stood there, never the click that went to it.
  const clicked = r.page !== null && r.page === was.page && r.hand !== null && r.hand < TYPED_MS && r.t - r.hand >= was.since! + (was.fresh ? SETTLES_MS : REST_MS)
  const typed = was.wrote || was.spoke ? r.hand === null || r.hand < HANDED_MS : pressed || clicked
  const since = r.busy ? null : was.busy ? r.t : was.since
  const changed = !r.busy && !was.busy && was.page === r.page && r.letters !== null && was.letters !== null && r.letters !== was.letters
  const now: PanelSeen = {
    tab: r.tab, page: r.page, fresh: r.fresh, busy: r.busy, seen: r.t, since,
    came: was.came && !r.busy,
    letters: r.letters,
    wrote: !r.busy && !was.busy && (was.wrote || (changed && (r.t - since! >= SETTLES_MS || (r.key !== null && r.t - r.key >= since!)))),
    hid: null,
    spoke: !r.busy && !was.busy && was.spoke,
    turned: was.turned && !r.busy,
  }
  w.at.set(id, now)
  if (now.fresh && !now.busy) w.left.set(r.pid, now)
  else w.left.delete(r.pid)
  return starts ? (typed ? 'typed' : 'alone') : null
}
