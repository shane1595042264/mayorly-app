import { describe, expect, it } from 'vitest'
import { AGENT_APPS, HOOK_OF } from './aiswitch'
import { EXTENSION_ALIVE_MS, MAC_APPS, MAC_BOXES, MAC_BROWSERS, MAC_MENU_APPS, MAC_PANELS, MAC_SITES, REST_MS, SCREEN_EVERY_MS, SENT_MS, STEADY_MS, TYPED_MS, browsersToRead, menuStep, menuWatch, panelStep, panelWatch, readingStep, screenLine, screenStep, screenWatch, type MenuReading, type PanelReading, type ScreenReading } from './screenwatch'

/** Reads every 800 ms: B busy, . idle, - not in front (not read). How many prompts fire. */
function prompts(reads: string, id = 7, w = screenWatch(), start = 1_000_000): number {
  let n = 0
  let t = start
  for (const ch of reads) {
    t += SCREEN_EVERY_MS
    if (ch === '-') continue
    if (screenStep(w, id, ch === 'B', t)) n++
  }
  return n
}

describe('the prompt rule on the screen', () => {
  // The same timelines ai-watch.ps1 -Test runs on Windows.
  it('is a prompt when the Stop button appears in an app that sat idle in front', () => {
    expect(prompts('.....BBBBB')).toBe(1)
  })
  it('is one prompt when an answer thinks in steps and hides its Stop button between them', () => {
    expect(prompts('.....BBB.BBB')).toBe(1)
  })
  it('is no prompt when you bring back an app that is still answering', () => {
    expect(prompts('...---BBBB')).toBe(0)
  })
  it('is a prompt when you bring an app back and then type', () => {
    expect(prompts('--....BBB')).toBe(1)
  })
  it('is a prompt when an app opened mid-answer finishes and you type again', () => {
    expect(prompts('BBBB....BB')).toBe(1)
  })

  it('wants the app idle in front for REST_MS before the button shows', () => {
    // Two idle reads (1.6 s) is too soon after coming to the front; four (3.2 s) is enough.
    expect(prompts('..B')).toBe(0)
    expect(prompts('....B')).toBe(1)
    expect(2 * SCREEN_EVERY_MS).toBeLessThan(REST_MS)
    expect(4 * SCREEN_EVERY_MS).toBeGreaterThanOrEqual(REST_MS)
  })

  it('takes a gap longer than STEADY_MS as the app having left the front', () => {
    const w = screenWatch()
    expect(screenStep(w, 1, false, 0)).toBe(false)
    expect(screenStep(w, 1, false, 3000)).toBe(false)
    // Read again after a gap: the Stop button already showing is where the app is, not news.
    expect(screenStep(w, 1, true, 3000 + STEADY_MS + 1)).toBe(false)
    // Within STEADY_MS it is the same stretch in front.
    const v = screenWatch()
    screenStep(v, 1, false, 0)
    screenStep(v, 1, false, STEADY_MS)
    expect(screenStep(v, 1, true, 2 * STEADY_MS)).toBe(true)
  })

  it('keeps each app apart', () => {
    const w = screenWatch()
    for (let t = 0; t <= 4000; t += 800) screenStep(w, 1, false, t)
    // Another app in front, answering when it came: not news for it, and nothing for the first.
    expect(screenStep(w, 2, true, 4800)).toBe(false)
    // The first comes back within STEADY_MS of its last read, idle all along, and its button shows.
    expect(screenStep(w, 1, true, 5600)).toBe(true)
  })
})

/**
 * Pages of one app, read every 800 ms: each read is its page's letter and B busy, . idle, or - not
 * in front (any page; not read). `_` reads a page that could not be named; n and p are pages for a
 * new chat (claude.ai/new, a project's page). `key`: milliseconds since a key was pressed at every
 * read, null as when macOS does not say. How many prompts fire.
 */
function onPages(reads: string, key: number | null = null): number {
  const w = screenWatch()
  let n = 0
  let t = 1_000_000
  for (const r of reads.split(' ')) {
    t += SCREEN_EVERY_MS
    if (r === '-') continue
    if (screenStep(w, 7, r[1] === 'B', t, r[0] === '_' ? null : r[0], 'np'.includes(r[0]), key)) n++
  }
  return n
}

describe('the prompt rule on the pages of an app', () => {
  it("is no prompt when you go back to a chat still answering, from Claude's Code tab or another chat", () => {
    // A prompt in chat a; the Code tab (c) for 3.2 s while it answers; back to a, still answering.
    expect(onPages('a. a. a. a. aB aB c. c. c. c. aB aB a.')).toBe(1)
    // The same through another chat, idle (b), and back to the Code tab and a again.
    expect(onPages('a. a. a. a. aB b. b. b. b. aB c. c. c. c. aB')).toBe(1)
    // Back on b while its page is still drawing: its Stop button shows a reading late.
    expect(onPages('b. b. b. b. bB bB a. a. a. a. b. bB bB')).toBe(1)
    // From the new chat page, left untouched for 3.2 s.
    expect(onPages('a. a. a. a. aB aB n. n. n. n. aB')).toBe(1)
  })
  it('is no prompt for a chat whose answer began before it was ever read', () => {
    // Mayorly restarted, or the rule was turned off and on, while chat b answered.
    expect(onPages('a. a. a. a. a. bB bB')).toBe(0)
    expect(onPages('c. c. c. c. c. bB')).toBe(0)
    expect(onPages('a. a. a. a. b. bB bB')).toBe(0)
  })
  it('is no prompt for a quick look at another page and back', () => {
    expect(onPages('a. a. a. a. aB c. c. aB aB')).toBe(1)
  })
  it('keeps the idle time of a page you glanced away from for a moment', () => {
    // A look at chat c, still answering an earlier prompt, then back to a and Enter on a draft.
    expect(onPages('cB cB - - - - a. a. a. a. cB a. aB')).toBe(1)
    // A look at chat a from the new chat page, and back to send the first message.
    expect(onPages('a. - - - - - n. n. n. n. a. n. xB')).toBe(1)
  })
  it('is a prompt when a first message turns the new chat page into its chat', () => {
    // The Stop button shows once the page has become the chat (n, then x)...
    expect(onPages('n. n. n. n. xB xB xB')).toBe(1)
    // ...or before, on the new chat page: one prompt, not one for each page.
    expect(onPages('n. n. n. n. nB xB xB')).toBe(1)
    // The page turns first and the button shows a read later.
    expect(onPages('n. n. n. n. x. xB xB')).toBe(1)
  })
  it('carries the time in front into a new chat, so a first message typed the moment it opens counts', () => {
    // Idle in a, the new chat page (read before, a while ago) opened, a message sent within 1.6 s.
    expect(onPages('n. n. n. n. - - - - - a. a. a. a. n. xB')).toBe(1)
    // A project's page is a new chat too.
    expect(onPages('a. a. a. a. p. xB xB')).toBe(1)
    // A second new chat in the same run, its message sent at once.
    expect(onPages('n. n. n. n. nB xB xB - - - - - - - - - - - - x. x. x. x. nB yB yB')).toBe(2)
    // But not from a page that was answering when you left it: leaving an answer starts the wait again.
    expect(onPages('a. a. a. a. aB aB n. xB')).toBe(1)
  })
  it('knows the chat a first message made from a chat picked from the new chat page, by a key pressed just before', () => {
    const typing = 400
    const sent = 3000
    const still = TYPED_MS + 5000
    // A chat still answering, never read (Mayorly restarted), picked in the sidebar with nothing typed.
    expect(onPages('n. n. n. n. bB bB', still)).toBe(0)
    expect(onPages('p. p. p. p. bB bB', still)).toBe(0)
    expect(onPages('n. n. n. n. b. bB bB', still)).toBe(0)
    // The first message, sent with Enter, or with a click on Send a few seconds after typing it.
    expect(onPages('n. n. n. n. xB xB', typing)).toBe(1)
    expect(onPages('n. n. n. n. x. xB', sent)).toBe(1)
    expect(onPages('p. p. p. p. xB xB', sent)).toBe(1)
    // Long after typing it, it counts only where its Stop button shows before the page turns.
    expect(onPages('n. n. n. n. nB xB', still)).toBe(1)
    expect(onPages('n. n. n. n. xB', still)).toBe(0)
    // Pages already read keep their own whatever the keys.
    expect(onPages('a. a. a. a. aB aB n. n. n. n. aB', typing)).toBe(1)
    expect(onPages('b. b. b. b. bB bB a. a. a. a. b. bB bB', typing)).toBe(1)
  })
  it('sees no message sent the moment an existing chat opens, the cost of reading a chat as brought to the front', () => {
    expect(onPages('a. a. a. a. b. bB')).toBe(0)
    // Sent after the wait, it is a prompt.
    expect(onPages('a. a. a. a. b. b. b. b. bB')).toBe(1)
  })
  it('reads a page it cannot name as the one read last', () => {
    expect(onPages('a. a. a. a. aB _B aB _B aB')).toBe(1)
    expect(onPages('a. a. a. a. _B aB aB')).toBe(1)
    // Its address unread for a few readings while it sat idle, then a prompt.
    expect(onPages('a. a. a. a. _. _. _. _. aB')).toBe(1)
  })
  it('keeps the rule of the whole app on one page', () => {
    expect(onPages('a. a. a. a. aB aB aB a. aB')).toBe(1)
    expect(onPages('aB aB aB aB a. a.')).toBe(0)
  })
})

describe('the Mac watcher lines', () => {
  it('reads a reading', () => {
    expect(screenLine('{"t":1797700000000,"trusted":true,"app":"claude-app","pid":812,"busy":true,"page":"ab01678d7c7d5cd3","fresh":true,"key":1250}')).toEqual({ t: 1797700000000, trusted: true, app: 'claude-app', pid: 812, busy: true, page: 'ab01678d7c7d5cd3', fresh: true, tab: null, key: 1250, hand: null })
    expect(screenLine('{"hand":90,"busy":false,"page":"ab","t":6,"trusted":true,"app":"claude-web","pid":31,"fresh":false,"tab":"63707a22","key":4000}')).toEqual({ t: 6, trusted: true, app: 'claude-web', pid: 31, busy: false, page: 'ab', fresh: false, tab: '63707a22', key: 4000, hand: 90 })
    expect(screenLine('{"busy":null,"app":"gemini-app","t":5,"trusted":true,"pid":9,"page":null,"fresh":true,"key":-3}')).toEqual({ t: 5, trusted: true, app: 'gemini-app', pid: 9, busy: null, page: null, fresh: false, tab: null, key: null, hand: null })
    // A page is a hash, never an address.
    expect(screenLine('{"t":5,"trusted":true,"app":"claude-app","pid":9,"busy":false,"page":"https://claude.ai/chat/1"}')).toMatchObject({ app: 'claude-app', page: null })
  })
  it('reads any other app in front as none', () => {
    expect(screenLine('{"t":5,"trusted":true,"app":null}')).toEqual({ t: 5, trusted: true, app: null, pid: 0, busy: null, page: null, fresh: false, tab: null, key: null, hand: null })
    expect(screenLine('{"t":5,"trusted":false,"app":"notepad","pid":3,"busy":true,"page":"ab","key":10}')).toEqual({ t: 5, trusted: false, app: null, pid: 3, busy: null, page: null, fresh: false, tab: null, key: null, hand: null })
    // An app with no process id cannot be told apart from another, so it is not read.
    expect(screenLine('{"t":5,"trusted":true,"app":"claude-app","busy":true}')).toEqual({ t: 5, trusted: true, app: null, pid: 0, busy: null, page: null, fresh: false, tab: null, key: null, hand: null })
  })
  it('reads the hello', () => {
    expect(screenLine('{"hello":1,"trusted":false,"installed":["claude-app","gemini-app","other"]}')).toEqual({ hello: true, trusted: false, installed: ['claude-app', 'gemini-app'], browsers: [] })
    expect(screenLine('{"hello":1,"trusted":true}')).toEqual({ hello: true, trusted: true, installed: [], browsers: [] })
    expect(screenLine('{"hello":1,"trusted":true,"browsers":["Firefox","Safari","Netscape",7]}')).toEqual({ hello: true, trusted: true, installed: [], browsers: ['Firefox', 'Safari'] })
  })
  it('refuses anything else', () => {
    for (const bad of ['', 'usage: ai-watch', '[]', 'null', '{"t":5}', '{"t":"5","trusted":true}', '{"trusted":true}', '{"t":1e999,"trusted":true}']) expect(screenLine(bad)).toBeNull()
  })
})

describe('the Mac apps', () => {
  it('names each as an app Mayorly knows, with labels to look for', () => {
    for (const a of Object.values(MAC_APPS)) {
      expect(AGENT_APPS).toContain(a.name)
      expect(a.stop.length).toBeGreaterThan(0)
      for (const l of a.stop) expect(l).toMatch(/^Stops? /)
    }
  })
  it("leaves Claude's Code tab, whose Stop button says only Stop, to Claude Code's hook", () => {
    const claude = MAC_APPS['com.anthropic.claudefordesktop']
    expect(claude.name).toBe('claude-app')
    expect(claude.stop.map((l) => l.toLowerCase())).not.toContain('stop')
    // On Windows the watcher reads the Code tab too, so a claude-app prompt there waits for Claude
    // Code's hook; a Mac's is the chat's, and index.ts hears it without the wait.
    expect(HOOK_OF[claude.name]).toBe('claude')
  })
  it("searches Claude's page for its Stop button and knows its pages for a new chat; Gemini's stands beside its message box", () => {
    expect(MAC_APPS['com.anthropic.claudefordesktop']).toMatchObject({ fresh: ['/new', '/project/'] })
    expect(Object.keys(MAC_APPS)).toHaveLength(1)
    expect(MAC_BOXES['com.google.GeminiMacOS']).toMatchObject({ name: 'gemini-app' })
  })
  it("reads ChatGPT's older app here, and the one that is also Codex where the cursor is (MAC_PANELS)", () => {
    expect(Object.keys(MAC_APPS)).not.toContain('com.openai.codex')
    expect(MAC_PANELS['com.openai.codex']).toMatchObject({ name: 'chatgpt-app', titled: true })
    expect(MAC_BOXES['com.openai.chat']).toMatchObject({ name: 'chatgpt-app', stop: ['Stop generating'] })
  })
})

describe("an AI's page in a browser", () => {
  /** Whether a path is one of a site's pages for a new chat, as the watcher asks it (ai-watch.swift). */
  const fresh = (name: string, path: string) => MAC_SITES.find((s) => s.name === name)!.fresh.some((p) => new RegExp(p).test(path))

  it('names each site as an app Mayorly knows, and searches its page for a word every label has', () => {
    for (const s of MAC_SITES) {
      expect(AGENT_APPS).toContain(s.name)
      expect(s.hosts.length).toBeGreaterThan(0)
      expect(s.title).toMatch(/^[A-Z]/)
      for (const l of s.stop) expect(s.find.some((f) => l.toLowerCase().includes(f.toLowerCase())), l).toBe(true)
    }
    // Every AI the extension watches in Chrome is watched here.
    expect(MAC_SITES.map((s) => s.name).sort()).toEqual(['chatgpt-web', 'claude-web', 'gemini-web'])
  })

  it('knows a page for a new chat from a chat', () => {
    for (const [name, path] of [['chatgpt-web', '/'], ['chatgpt-web', '/g/g-abc123-writer'], ['chatgpt-web', '/g/g-p-0f/project'], ['claude-web', '/new'], ['claude-web', '/project/0f-1'], ['gemini-web', '/app'], ['gemini-web', '/u/1/app'], ['gemini-web', '/gem/coach'], ['gemini-web', '/app/']]) expect(fresh(name, path), path).toBe(true)
    // claude.ai/code is the way to the sessions at work there, so a click on one is no first message.
    for (const [name, path] of [['chatgpt-web', '/c/0f-1'], ['chatgpt-web', '/g/g-abc123-writer/c/0f-1'], ['chatgpt-web', '/library'], ['claude-web', '/chat/0f-1'], ['claude-web', '/recents'], ['claude-web', '/code'], ['claude-web', '/code/session_01'], ['gemini-web', '/app/0f1'], ['gemini-web', '/u/1/app/0f1'], ['gemini-web', '/gem/coach/0f1']]) expect(fresh(name, path), path).toBe(false)
  })

  /** A page in front for 3.2 s, then its Stop button: what comes of it, given how long ago anything was pressed. */
  const start = (app: ScreenReading['app'], hand: number | null) => {
    const w = screenWatch()
    const r = (t: number, busy: boolean): ScreenReading => ({ t, trusted: true, app, pid: 5, busy, page: 'ab', fresh: false, tab: null, key: null, hand })
    for (let t = 0; t <= 3200; t += SCREEN_EVERY_MS) expect(readingStep(w, r(t, false))).toBeNull()
    return readingStep(w, r(4000, true))
  }
  it('is a prompt when you had just pressed a key or the mouse, and not when the site started by itself', () => {
    expect(start('chatgpt-web', 300)).toBe('typed')
    expect(start('claude-web', SENT_MS - 1)).toBe('typed')
    // A scheduled task of the site's with nobody at the keys, or one that starts while you read, a click a while ago.
    expect(start('chatgpt-web', SENT_MS)).toBe('alone')
    expect(start('gemini-web', 60_000)).toBe('alone')
    // macOS that does not say how long ago: as an app.
    expect(start('claude-web', null)).toBe('typed')
  })
  it('asks that of a page only, never of a desktop app', () => {
    expect(start('claude-app', 60_000)).toBe('typed')
    expect(start('gemini-app', 60_000)).toBe('typed')
  })
  it('makes nothing of a reading that cannot tell, or of another app in front', () => {
    const w = screenWatch()
    const r = (t: number, busy: boolean | null, app: ScreenReading['app'] = 'claude-web'): ScreenReading => ({ t, trusted: true, app, pid: 5, busy, page: 'ab', fresh: false, tab: null, key: 100, hand: 100 })
    // Answering, a dialog open over it for 4 s, the dialog closed: the same answer.
    for (let t = 0; t <= 3200; t += SCREEN_EVERY_MS) readingStep(w, r(t, false))
    expect(readingStep(w, r(4000, true))).toBe('typed')
    for (let t = 4800; t <= 8800; t += SCREEN_EVERY_MS) expect(readingStep(w, r(t, null))).toBeNull()
    expect(readingStep(w, r(9600, true))).toBeNull()
    expect(readingStep(w, r(10400, null, null))).toBeNull()
  })

  /** Pages read one after another, 800 ms apart, with a key and the mouse pressed just before unless said otherwise. */
  const day = () => {
    const w = screenWatch()
    let t = 1_000_000
    const r = (page: string, busy: boolean | null, o: Partial<ScreenReading> = {}) => readingStep(w, { t: (t += SCREEN_EVERY_MS), trusted: true, app: 'claude-web', pid: 7, busy, page, fresh: false, tab: null, key: 300, hand: 300, ...o })
    const idle = (page: string, n: number, o?: Partial<ScreenReading>) => { for (let i = 0; i < n; i++) expect(r(page, false, o)).toBeNull() }
    return { r, idle }
  }
  it('takes a chat still answering, picked with a click from a new one, for no prompt', () => {
    const { r, idle } = day()
    idle('new', 4, { fresh: true, key: 60_000, hand: 60_000 })
    expect(r('b', true, { key: 63_000, hand: 300 })).toBeNull()
  })
  it('hears one prompt in a chat that keeps the address of a new one, however often you come back to it', () => {
    const { r, idle } = day()
    idle('new', 4, { fresh: true })
    expect(r('new', true, { fresh: true })).toBe('typed')
    for (let i = 0; i < 2; i++) {
      idle('a', 4)
      expect(r('new', true, { fresh: true })).toBeNull()
    }
  })
  it('keeps two tabs apart, also when both are at the address of a new chat', () => {
    const { r, idle } = day()
    idle('new', 4, { fresh: true, tab: '1' })
    expect(r('new', true, { fresh: true, tab: '2' })).toBeNull()
    expect(r('b', true, { tab: '3' })).toBeNull()
    idle('new', 4, { fresh: true, tab: '1' })
    // Its own first message turns the page it is in.
    expect(r('c', true, { tab: '1' })).toBe('typed')
    // The next new chat in that tab, while the last one's answer had moved on with its page.
    idle('new', 4, { fresh: true, tab: '1' })
    expect(r('d', true, { tab: '1' })).toBe('typed')
  })
  it('hears one prompt in a chat open in two tabs, whichever you look at while it answers', () => {
    const { r, idle } = day()
    idle('a', 4, { tab: '1' })
    expect(r('a', true, { tab: '1' })).toBe('typed')
    // The other tab does not show the answer, or shows it too; and the first one again.
    idle('a', 5, { tab: '2' })
    expect(r('a', true, { tab: '1' })).toBeNull()
    idle('new', 4, { fresh: true, tab: '3' })
    expect(r('a', true, { tab: '3' })).toBeNull()
    expect(r('a', true, { tab: '1' })).toBeNull()
    // A prompt sent from the second one is heard there.
    idle('a', 5, { tab: '2' })
    expect(r('a', true, { tab: '2' })).toBe('typed')
  })
  it('hears a prompt sent the moment a menu closes, and none in an answer that was going on under it', () => {
    const { r, idle } = day()
    idle('a', 5)
    for (let i = 0; i < 12; i++) expect(r('a', null)).toBeNull()
    expect(r('a', true)).toBe('typed')
    for (let i = 0; i < 12; i++) expect(r('a', null)).toBeNull()
    expect(r('a', true)).toBeNull()
    // One opened before the page had sat idle for long, over a chat you just went to: as it was.
    idle('b', 1)
    for (let i = 0; i < 12; i++) expect(r('b', null)).toBeNull()
    expect(r('b', true)).toBeNull()
  })

  it('knows the three sites by their addresses, and the labels of their Stop button', () => {
    // As the eye does: the host whole or as the end of one.
    const at = (address: string) => MAC_SITES.find((s) => s.hosts.some((h) => `.${new URL(address).host}`.endsWith(`.${h}`)))?.name ?? null
    expect(['https://chatgpt.com/c/1', 'https://chat.openai.com/', 'https://claude.ai/new', 'https://gemini.google.com/u/1/app'].map(at)).toEqual(['chatgpt-web', 'chatgpt-web', 'claude-web', 'gemini-web'])
    for (const other of ['https://google.com/', 'https://mail.google.com/', 'https://notchatgpt.com/', 'https://claude.ai.example.com/new', 'https://console.anthropic.com/']) expect(at(other)).toBeNull()
    // A browser that does not give the address says the site in its title.
    expect(MAC_SITES.map((s) => s.title)).toEqual(['ChatGPT', 'Claude', 'Gemini'])
    for (const s of MAC_SITES) {
      expect(s.find).toEqual(['Stop'])
      expect(s.stop).toEqual(expect.arrayContaining(['Stop', 'Stop response', 'Stop generating', 'Stop streaming', 'Stop answering']))
    }
    expect(Object.values({ ...MAC_APPS, ...MAC_BOXES }).map((a) => [a.name, a.stop[0]])).toEqual([['claude-app', 'Stop response'], ['gemini-app', 'Stop response'], ['chatgpt-app', 'Stop generating']])
  })

  it('leaves Chrome to the extension while it is heard from, and never the others', () => {
    const now = 1_800_000_000_000
    const all = Object.keys(MAC_BROWSERS)
    expect(Object.keys(browsersToRead(null, now))).toEqual(all)
    expect(Object.keys(browsersToRead(now - EXTENSION_ALIVE_MS, now))).toEqual(all)
    const rest = Object.keys(browsersToRead(now - 60_000, now))
    expect(all.filter((id) => !rest.includes(id))).toEqual(['com.google.Chrome', 'com.google.Chrome.beta', 'com.google.Chrome.dev', 'com.google.Chrome.canary'])
    for (const id of ['com.apple.Safari', 'org.mozilla.firefox', 'com.microsoft.edgemac']) expect(rest).toContain(id)
  })
})

/**
 * Claude Duet, looked at every 800 ms while in front and for ten seconds after: each look is its Stop
 * Claude (C on, . off), its session's Stop (S on, . off) and the page's letter, n being a new session's
 * page; - is no look (another app in front for long). `hand`: milliseconds since a key or the mouse was
 * pressed, at every look, or a look's own after a slash. How many prompts fire.
 */
function onDuet(looks: string, hand: number | null = 300): number {
  const w = menuWatch()
  let n = 0
  let t = 1_000_000
  for (const look of looks.split(' ')) {
    t += SCREEN_EVERY_MS
    if (look === '-') continue
    const [seen, own] = look.split('/')
    const base = { menu: true as const, t, app: 'claude-duet' as const, pid: 7, hand: own === undefined ? hand : Number(own) }
    const chat: MenuReading = { ...base, part: 'chat', on: seen[0] === 'C', page: null, fresh: false }
    const session: MenuReading = { ...base, part: 'session', on: seen[1] === 'S', page: `${seen.charCodeAt(2).toString(16)}`, fresh: seen[2] === 'n' }
    if (menuStep(w, chat) === 'typed') n++
    if (menuStep(w, session) === 'typed') n++
  }
  return n
}

describe('the prompt rule on the menus of Claude Duet', () => {
  it('is a prompt when Claude starts to answer in the chat', () => {
    expect(onDuet('..m ..m ..m ..m C.m C.m C.m ..m')).toBe(1)
    // And the next one, once it is done.
    expect(onDuet('..m ..m ..m ..m C.m C.m ..m ..m ..m ..m C.m')).toBe(2)
  })
  it('counts it when you leave the moment you press Enter, since Duet is looked at a little longer', () => {
    // The looks go on while another app is in front; the key was the Enter that sent it.
    expect(onDuet('..m/200 ..m/200 ..m/200 ..m/100 ..m/900 ..m/1700 C.m/2500')).toBe(1)
  })
  it('is one prompt when Claude pauses between steps, and none for a second message while it works', () => {
    expect(onDuet('..m ..m ..m ..m C.m ..m C.m ..m C.m')).toBe(1)
    expect(onDuet('..m ..m ..m ..m C.m C.m C.m C.m C.m C.m')).toBe(1)
  })
  it('is no prompt when you come to Duet with Claude already at work', () => {
    expect(onDuet('C.m C.m C.m')).toBe(0)
    expect(onDuet('..m ..m ..m ..m - - - - - C.m C.m')).toBe(0)
  })
  it('is no prompt when Claude starts by itself, with nothing pressed lately', () => {
    // A check-in, a routine, or a message sent from the phone, with Duet in front.
    expect(onDuet('..m ..m ..m ..m C.m C.m', TYPED_MS + 1)).toBe(0)
    // Where macOS does not say when a key was pressed, a start counts.
    expect(onDuet('..m ..m ..m ..m C.m C.m', null)).toBe(1)
  })
  it('is a prompt when the session in front starts, and none for going to one already at work', () => {
    expect(onDuet('..a ..a ..a ..a .Sa .Sa')).toBe(1)
    // From the chat, or from another session, by a click in the sidebar.
    expect(onDuet('..m ..m ..m ..m .Sa .Sa .Sa')).toBe(0)
    expect(onDuet('..a ..a ..a ..a .Sa .Sa ..b ..b ..b ..b .Sa .Sa')).toBe(1)
  })
  it('is a prompt when the first message of a new session gives it its name', () => {
    expect(onDuet('..n ..n ..n ..n .Sa .Sa')).toBe(1)
    expect(onDuet('..n ..n ..n ..n .Sn .Sa .Sa')).toBe(1)
    // Named again while it works (Claude titles it a moment later): still the one prompt.
    expect(onDuet('..n ..n ..n ..n .Sa .Sb .Sb')).toBe(1)
  })
  it('keeps the chat and the sessions apart', () => {
    // Claude at work in the chat while you prompt a session: one more prompt.
    expect(onDuet('..a ..a ..a ..a C.a C.a C.a C.a CSa CSa')).toBe(2)
  })
  it('makes nothing of an item it could not read', () => {
    const w = menuWatch()
    const at = (i: number, on: boolean | null): MenuReading => ({ menu: true, t: 1000 + i * 800, app: 'claude-duet', pid: 7, part: 'chat', on, page: null, fresh: false, hand: 100 })
    const fired = [false, false, false, false, null, true, true].map((on, i) => menuStep(w, at(i, on)))
    expect(fired).toEqual([null, null, null, null, null, 'typed', null])
  })
  it('says when Claude started by itself, so the log can', () => {
    const w = menuWatch()
    const at = (i: number, on: boolean, hand: number): MenuReading => ({ menu: true, t: 1000 + i * 800, app: 'claude-duet', pid: 7, part: 'chat', on, page: null, fresh: false, hand })
    const fired = [false, false, false, false, true, true].map((on, i) => menuStep(w, at(i, on, 60_000)))
    expect(fired).toEqual([null, null, null, null, 'alone', null])
  })
})

describe('the lines of an app read by its menus', () => {
  it('reads a look, and refuses a broken one', () => {
    expect(screenLine('{"t":5,"menu":"claude-duet","pid":9,"part":"session","on":true,"page":"ab12","fresh":true,"hand":40}')).toEqual({ menu: true, t: 5, app: 'claude-duet', pid: 9, part: 'session', on: true, page: 'ab12', fresh: true, hand: 40 })
    expect(screenLine('{"t":5,"menu":"claude-duet","pid":9,"part":"chat","on":null,"page":null,"fresh":true,"hand":null}')).toEqual({ menu: true, t: 5, app: 'claude-duet', pid: 9, part: 'chat', on: null, page: null, fresh: false, hand: null })
    // Never a title, only its hash.
    expect(screenLine('{"t":5,"menu":"claude-duet","pid":9,"part":"session","on":true,"page":"My session"}')).toMatchObject({ page: null })
    for (const bad of ['{"menu":"claude-duet","pid":9,"part":"chat","on":true}', '{"t":5,"menu":"claude-duet","part":"chat","on":true}', '{"t":5,"menu":"claude-duet","pid":9,"on":true}', '{"t":5,"menu":"notepad","pid":9,"part":"chat","on":true}']) expect(screenLine(bad)).toBeNull()
  })
  it('knows Claude Duet by its bundle, with a name for each item', () => {
    const duet = MAC_MENU_APPS['com.anthropic.aibo.macOS']
    expect(duet.name).toBe('claude-duet')
    expect(AGENT_APPS).toContain(duet.name)
    expect(new Set(duet.items.map((i) => i.part)).size).toBe(duet.items.length)
    for (const i of duet.items) expect(i.item).toMatch(/^Stop/)
    // It is read by its menus alone, and has no hook to wait for.
    expect(Object.keys(MAC_APPS)).not.toContain('com.anthropic.aibo.macOS')
    expect(HOOK_OF[duet.name]).toBeUndefined()
  })
})

describe("the chat of a browser's own AI, Aside's", () => {
  /** Looks 200 ms apart: B answering, . nothing to stop, ? cannot tell, - the cursor is elsewhere. A key is pressed at each k below it. */
  const looks = (line: string, keys = '', more: (i: number) => Partial<PanelReading> = () => ({})) => {
    const w = panelWatch()
    const got: string[] = []
    let key: number | null = null
    ;[...line].forEach((c, i) => {
      const t = 1_000_000 + i * 200
      if (keys[i] === 'k') key = t
      if (c === '-') return
      const ago = key === null ? 60_000 : t - key
      const is = panelStep(w, { panel: true, t, app: 'aside', pid: 7, busy: c === '?' ? null : c === 'B', page: 'a1', fresh: false, tab: 'f0', key: ago, hand: ago, letters: null, hidden: false, gone: null, ...more(i) })
      if (is) got.push(`${is} ${i}`)
    })
    return got
  }
  it('is a prompt when you open it, ask and send within a second or two', () => {
    expect(looks('......BBBBB', 'k..kkk')).toEqual(['typed 6'])
    expect(looks('..BBBBB....', 'kk')).toEqual(['typed 2'])
  })
  it('is no prompt when it comes up on a chat that is still answering, nor when that shows its button a moment late', () => {
    // Never seen before, so the log says that it was let go.
    expect(looks('BBBBBBB', 'k')).toEqual(['came 0'])
    // The key was the shortcut that opened it, before it was there.
    expect(looks('-..BBBB', 'k')).toEqual(['alone 3'])
  })
  it('is one prompt for an answer that hides its button between two steps, whatever you type meanwhile', () => {
    expect(looks('.....BBB..BBB....BBBB', '..kkkkkkkkkkkkkkkkkkk')).toEqual(['typed 5'])
  })
  it('is a prompt again when you go on in the chat', () => {
    expect(looks(`....BBBB${'.'.repeat(15)}BBB`, `.kk${'.'.repeat(17)}kkk`)).toEqual(['typed 4', 'typed 23'])
  })
  it('stays where it is under a menu, and starts over once it was away', () => {
    expect(looks('..???????????????.BB', '.................k')).toEqual(['typed 18'])
    expect(looks(`...${'-'.repeat(14)}BBB`, '.k')).toEqual([])
  })
  it('is no prompt when a task starts by itself, with nothing typed', () => {
    expect(looks('...............BBB')).toEqual(['alone 15'])
  })
  it('goes on into the chat a first message makes, and not into one you go to', () => {
    // Its new tab: a new chat's address turns into the chat's own as you send.
    const sent = (known: boolean) => {
      const w = panelWatch()
      const at = (i: number, page: string, busy: boolean, fresh: boolean, key: number) => panelStep(w, { panel: true, t: 1_000_000 + i * 200, app: 'aside', pid: 7, busy, page, fresh, tab: 'f0', key, hand: key, letters: null, hidden: false, gone: null })
      if (known) for (let i = -30; i < -28; i++) at(i, 'c2', true, false, 60_000)
      return [at(0, 'a0', false, true, 60_000), at(1, 'a0', false, true, 60_000), at(2, 'a0', false, true, 0), at(3, 'c2', true, false, 200)]
    }
    expect(sent(false)).toEqual([null, null, null, 'typed'])
    expect(sent(true)).toEqual([null, null, null, null])
    expect(looks('....BBBB', '..k', (i) => ({ page: i < 4 ? 'a1' : 'b2' }))).toEqual(['came 4'])
  })
  it('keeps the popup and a tab apart', () => {
    expect(looks('........BBBB', '..kkkkkkkkkk', (i) => ({ tab: i < 8 ? 'f0' : 'e1', letters: i * 3 }))).toEqual([])
  })
  describe('asked on its new tab, a page that goes as the question is sent', () => {
    /** Looks 200 ms apart, with a page that takes `loads` of them to come: its new tab N, its box holding what `letters` says, then the chat's page: B answering, . not yet. `hand`: the last click, where that is no key. */
    const sends = (line: string, o: { keys?: string; letters?: (i: number) => number | null; loads?: number; click?: number; known?: boolean; stays?: boolean; chat?: Partial<PanelReading> } = {}) => {
      const w = panelWatch()
      const got: string[] = []
      let key: number | null = null
      let t = 1_000_000
      const base = { panel: true, app: 'aside', pid: 7, hidden: false } as const
      if (o.known) panelStep(w, { ...base, t: t - 60_000, busy: true, page: 'c2', fresh: false, tab: 'e9', key: null, hand: null, letters: null, gone: null })
      ;[...line].forEach((c, i) => {
        t += 200
        if (c !== 'N' && line[i - 1] === 'N') t += (o.loads ?? 3) * 200
        if (o.keys?.[i] === 'k') key = t
        if (c === '-') return
        const ago = key === null ? 60_000 : t - key
        const hand = o.click !== undefined && i >= o.click ? Math.min(ago, 200 * (i - o.click)) : ago
        const is = panelStep(w, { ...base, t, busy: c === 'B', key: ago, hand, ...(c === 'N' ? { page: 'a0', fresh: true, tab: 'f0', letters: o.letters ? o.letters(i) : 48, gone: null } : { page: 'c2', fresh: false, tab: 'e1', letters: null, gone: o.stays ? null : 'f0', ...o.chat }) })
        if (is) got.push(`${is} ${i}`)
      })
      return got
    }
    const typing = (i: number) => (i < 4 ? 48 : i * 3)
    it('is a prompt, whether its page comes up answering or a moment before', () => {
      expect(sends('NNNNNNNNBBBB', { keys: '....kkkk', letters: typing })).toEqual(['typed 8'])
      expect(sends('NNNNNNNN..BBBB', { keys: '....kkkk', letters: typing })).toEqual(['typed 10'])
      // A slow page, and the question written the instant the tab was there.
      expect(sends('NNNBBBB', { keys: '.kk', letters: (i) => 48 - i, loads: 30 })).toEqual(['typed 3'])
      // So quick that the box was never seen with anything in it, or only once it was full, after a while elsewhere.
      expect(sends('NNNNBBBB', { keys: '...k' })).toEqual(['typed 4'])
      expect(sends(`NNN${'-'.repeat(16)}NBBB`, { keys: `${'.'.repeat(18)}k`, letters: (i) => (i < 5 ? 48 : 90) })).toEqual(['typed 20'])
    })
    it('is one when it was dictated and sent with a click', () => {
      expect(sends('NNNNNNNNNNBBBB', { letters: (i) => (i < 8 ? 48 : 130), click: 9 })).toEqual(['typed 10'])
    })
    it('is none when you go from it to a chat that was going, clicked in its list or by a key', () => {
      expect(sends('NNNNNNNNNNBBBB', { click: 9 })).toEqual(['alone 10'])
      // The new tab is still there, in a tab of its own, with a draft in it or none.
      expect(sends('NNNNNNNNNNBBBB', { keys: '.........k', stays: true })).toEqual(['came 10'])
      expect(sends('NNNNNNNNNNBBBB', { keys: '....kk...k', letters: typing, stays: true })).toEqual(['came 10'])
      expect(sends('NNNNNNNNBBBB', { keys: '....kkkk', letters: typing, known: true })).toEqual([])
    })
    it('takes no hint that changes as the tab comes up for somebody writing', () => {
      expect(sends('NNNNNNNNNNBBBB', { letters: (i) => (i < 2 ? 20 : 48), click: 9 })).toEqual(['alone 10'])
    })
    it('is forgotten once you went elsewhere, or a while later', () => {
      expect(sends('NNNNNNNNBBBB', { letters: typing, keys: '....kkkk', loads: 60 })).toEqual([])
    })
    it('goes by way of the page for a new chat as well', () => {
      expect(sends('NNNNNNNNBBBB', { keys: '....kkkk', letters: typing, chat: { page: 'a5', fresh: true } })).toEqual(['typed 8'])
    })
  })
  describe("in ChatGPT's app, whose every page has one address and is titled as the chat is", () => {
    const N = 'c0' // The title of a page with a new chat on it, the app's own name.
    /** Looks 200 ms apart, each `<title><what>`: B answering, . not, ~ not and its box hidden. The box holds what `letters` says; a key is pressed at each k below, and the mouse at each m. */
    const chats = (line: string, hands = '', letters: (i: number) => number = () => 1) => {
      const w = panelWatch()
      const got: string[] = []
      let [key, hand] = [-60_000, -60_000]
      line.trim().split(' ').forEach((c, i) => {
        const t = 1_000_000 + i * 200
        if (hands[i] === 'k') key = hand = t
        if (hands[i] === 'm') hand = t
        const page = c[0] === 'N' ? N : c[0]
        const is = panelStep(w, { panel: true, t, app: 'chatgpt-app', pid: 7, busy: c[1] === '~' ? null : c[1] === 'B', page, fresh: page === N, tab: 'f0', key: t - Math.max(key, 0), hand: t - Math.max(hand, 0), letters: '.' === c[1] ? letters(i) : null, hidden: c[1] === '~', gone: null })
        if (is) got.push(`${is} ${i}`)
      })
      return got
    }
    const written = (from: number, to: number) => (i: number) => (i >= from && i < to ? 1 + i : 1)
    it('is a prompt in a chat you are in, sent with Enter or with a click', () => {
      expect(chats('a. a. a. a. a. aB aB aB', '..kkk')).toEqual(['typed 5'])
      expect(chats('a. a. a. a. a. a. a. a. aB aB', '.......m', written(5, 8))).toEqual(['typed 8'])
    })
    it('is one in a new chat, whether that has its name at once or a while into the answer', () => {
      expect(chats('N. N. N. N. aB aB aB a. a.', '..kk')).toEqual(['typed 4'])
      expect(chats('N. N. N. N. NB NB aB aB a. a.', '..kk')).toEqual(['typed 4'])
      // Written so fast that no look saw the box with a word in it.
      expect(chats('N. N. aB aB', '.k')).toEqual(['typed 2'])
    })
    it('is one when it was dictated and sent from there, its words never in the box', () => {
      // Its box is hidden while one talks; the click on Finish dictation and submit, then a while until the words are made out.
      const talk = (page: string, ticks: number) => `${page}~ `.repeat(ticks)
      expect(chats(`N. N. N. N. ${talk('N', 40)}NB NB aB`, `...m${'.'.repeat(30)}m`)).toEqual(['typed 44'])
      expect(chats(`a. a. a. a. ${talk('a', 60)}aB aB`, `...m${'.'.repeat(30)}m`)).toEqual(['typed 64'])
      // The chat has its name at once, or the box is back a moment before the answer begins.
      expect(chats(`N. N. N. N. ${talk('N', 40)}aB aB`, `...m${'.'.repeat(30)}m`)).toEqual(['typed 44'])
      expect(chats(`N. N. N. N. ${talk('N', 40)}N. N. N. NB aB`, `...m${'.'.repeat(30)}m`)).toEqual(['typed 47'])
    })
    it('is one however long the answer takes to begin once it was sent', () => {
      expect(chats(`N. N. N. N. ${'N. '.repeat(35)}NB aB`, '..kk')).toEqual(['typed 39'])
      expect(chats(`a. a. a. a. a. a. a. a. ${'a. '.repeat(90)}aB`, '.....kkk', written(5, 8))).toEqual(['typed 98'])
    })
    it('is one for a suggestion clicked in a new chat, and for Try again', () => {
      expect(chats(`${'N. '.repeat(10)}NB NB`, '.........m')).toEqual(['typed 10'])
      expect(chats(`${'a. '.repeat(20)}aB aB`, '..................m')).toEqual(['typed 20'])
    })
    it('is none when a chat starts by itself while nobody is at it', () => {
      expect(chats(`${'a. '.repeat(80)}aB aB`, 'm')).toEqual(['alone 80'])
      // A page that takes a moment to show its box is nobody talking.
      expect(chats(`${'a. '.repeat(20)}a~ a~ a~ ${'a. '.repeat(80)}aB aB`, 'm')).toEqual(['alone 103'])
    })
    it('is none for a chat you go to that is still answering, from another or from a new one', () => {
      expect(chats('a. a. a. a. bB bB bB', '...m')).toEqual([])
      expect(chats('a. a. a. a. b. bB bB bB', '...m')).toEqual(['alone 5'])
      expect(chats('N. N. N. N. bB bB bB', '...m')).toEqual(['alone 4'])
      // And back to the first, whose answer goes on.
      expect(chats('a. a. a. aB aB b. b. b. aB aB', '..k..m..m')).toEqual(['typed 3'])
    })
    it('is a prompt again for what you write while it answers, once that has gone on for a moment', () => {
      // The Stop button makes way for Send while there is something in the box.
      expect(chats(`a. a. a. aB aB ${'a. '.repeat(14)}aB aB`, `..k..${'k'.repeat(14)}`, written(5, 19))).toEqual(['typed 3', 'typed 19'])
      expect(chats('a. a. a. aB aB a. a. a. aB aB', '..k..kkk')).toEqual(['typed 3'])
    })
  })
  it("knows the pages of ChatGPT's app by their address, and a new chat by a page titled as the app is", () => {
    const it = MAC_PANELS['com.openai.codex']
    expect([it.name, it.scheme, it.host, it.stop, it.titled]).toEqual(['chatgpt-app', 'app', '-', ['Stop'], true])
    const fresh = (x: string) => it.fresh.some((p) => new RegExp(p).test(x))
    expect(['ChatGPT', '', 'ChatGPT for the garden', 'Plan a trip'].map(fresh)).toEqual([true, true, false, false])
    // Only the one that is a browser is read as one.
    expect(Object.keys(MAC_PANELS).filter((id) => MAC_BROWSERS[id])).toEqual(['at.studio.AsideBrowser'])
  })
  it('knows Aside by its bundle and by the id of its own extension, and its pages for a new chat', () => {
    const aside = MAC_PANELS['at.studio.AsideBrowser']
    expect([aside.name, aside.stop, aside.host.length]).toEqual(['aside', ['Stop'], 32])
    expect(MAC_BROWSERS['at.studio.AsideBrowser']).toBe('Aside')
    const fresh = (x: string) => aside.fresh.some((p) => new RegExp(p).test(x))
    expect(['', '/', '/new-tab', '/u/0/', '/u/0/tasks/new', '/u/0/tasks', '/u/0/projects/x1'].map(fresh)).toEqual(Array(7).fill(true))
    expect(['/u/0/tasks/abc', '/u/0/tasks/abc/', '/u/0/settings/general', '/u/0/minipopup'].map(fresh)).toEqual([false, false, false, false])
  })
  it('reads its line, and refuses a broken one', () => {
    const line = { t: 5, panel: 'aside', pid: 81, busy: false, page: 'dd4a', fresh: false, tab: '6b70', key: 12, hand: 12, letters: 48, gone: '6b71' }
    expect(screenLine(JSON.stringify(line))).toEqual({ panel: true, t: 5, app: 'aside', pid: 81, busy: false, page: 'dd4a', fresh: false, tab: '6b70', key: 12, hand: 12, letters: 48, hidden: false, gone: '6b71' })
    expect(screenLine(JSON.stringify({ ...line, busy: null, page: null, key: null, hand: null }))).toMatchObject({ busy: null, page: null, key: null })
    expect([{ ...line, tab: null }, { ...line, pid: 0 }, { ...line, t: 'x' }, { ...line, panel: 'other' }].map((x) => screenLine(JSON.stringify(x)))).toEqual([null, null, null, null])
  })
})

describe("Gemini's app, read beside its message box wherever the cursor is", () => {
  // Five looks a second: `idle`, `busy` or null, in the window `tab`; `pressed` is how long ago a key was.
  const at = (w: ReturnType<typeof panelWatch>, t: number, busy: boolean | null, pressed: number, tab = 'a1', letters: number | null = 0) =>
    panelStep(w, { panel: true, t, app: 'gemini-app', pid: 9, busy, page: null, fresh: false, tab, key: pressed, hand: pressed, letters, hidden: false, gone: null })
  /** Looks from `from` to `to`; what they said, but nothing. */
  const run = (w: ReturnType<typeof panelWatch>, from: number, to: number, busy: boolean, keyAt: number, tab = 'a1') => {
    const said: string[] = []
    for (let t = from; t < to; t += 200) {
      const is = at(w, t, busy, t - keyAt, tab)
      if (is) said.push(is)
    }
    return said
  }

  it('hears a question asked in the small chat a second after it came up over another app', () => {
    const w = panelWatch()
    // The shortcut at 0; it is up at 300, and Enter comes at 1400.
    expect(run(w, 300, 1400, false, 0)).toEqual([])
    expect(run(w, 1500, 6000, true, 1400)).toEqual(['typed'])
  })
  it('hears each question in a chat, once each, however long the answer takes', () => {
    const w = panelWatch()
    expect(run(w, 0, 3000, false, -20_000)).toEqual([])
    expect(run(w, 3000, 30_000, true, 2900)).toEqual(['typed'])
    expect(run(w, 30_000, 40_000, false, 39_900)).toEqual([])
    expect(run(w, 40_000, 45_000, true, 39_900)).toEqual(['typed'])
  })
  it('lets go of a chat gone to while it answers, and of the same answer in the big window', () => {
    const w = panelWatch()
    run(w, 0, 3000, false, -20_000)
    // Clicked in the sidebar, with nothing typed.
    expect(run(w, 3000, 6000, true, -20_000)).toEqual(['alone'])
    // Opened up into another window while it answers.
    expect(run(w, 6000, 9000, true, 5900, 'b2').filter((x) => x === 'typed')).toEqual([])
  })
})
