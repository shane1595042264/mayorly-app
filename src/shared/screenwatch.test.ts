import { describe, expect, it } from 'vitest'
import { AGENT_APPS, HOOK_OF } from './aiswitch'
import { MAC_APPS, REST_MS, SCREEN_EVERY_MS, STEADY_MS, TYPED_MS, screenLine, screenStep, screenWatch } from './screenwatch'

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
    expect(screenLine('{"t":1797700000000,"trusted":true,"app":"claude-app","pid":812,"busy":true,"page":"ab01678d7c7d5cd3","fresh":true,"key":1250}')).toEqual({ t: 1797700000000, trusted: true, app: 'claude-app', pid: 812, busy: true, page: 'ab01678d7c7d5cd3', fresh: true, key: 1250 })
    expect(screenLine('{"busy":null,"app":"gemini-app","t":5,"trusted":true,"pid":9,"page":null,"fresh":true,"key":-3}')).toEqual({ t: 5, trusted: true, app: 'gemini-app', pid: 9, busy: null, page: null, fresh: false, key: null })
    // A page is a hash, never an address.
    expect(screenLine('{"t":5,"trusted":true,"app":"claude-app","pid":9,"busy":false,"page":"https://claude.ai/chat/1"}')).toMatchObject({ app: 'claude-app', page: null })
  })
  it('reads any other app in front as none', () => {
    expect(screenLine('{"t":5,"trusted":true,"app":null}')).toEqual({ t: 5, trusted: true, app: null, pid: 0, busy: null, page: null, fresh: false, key: null })
    expect(screenLine('{"t":5,"trusted":false,"app":"notepad","pid":3,"busy":true,"page":"ab","key":10}')).toEqual({ t: 5, trusted: false, app: null, pid: 3, busy: null, page: null, fresh: false, key: null })
    // An app with no process id cannot be told apart from another, so it is not read.
    expect(screenLine('{"t":5,"trusted":true,"app":"claude-app","busy":true}')).toEqual({ t: 5, trusted: true, app: null, pid: 0, busy: null, page: null, fresh: false, key: null })
  })
  it('reads the hello', () => {
    expect(screenLine('{"hello":1,"trusted":false,"installed":["claude-app","gemini-app","other"]}')).toEqual({ hello: true, trusted: false, installed: ['claude-app', 'gemini-app'] })
    expect(screenLine('{"hello":1,"trusted":true}')).toEqual({ hello: true, trusted: true, installed: [] })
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
  it("searches Claude's page for its Stop button and knows its pages for a new chat; Gemini's is its own control", () => {
    expect(MAC_APPS['com.anthropic.claudefordesktop']).toMatchObject({ page: true, fresh: ['/new', '/project/'] })
    expect(MAC_APPS['com.google.GeminiMacOS'].page).toBeFalsy()
  })
  it("never reads ChatGPT's desktop app, which tells Mayorly through Codex's hook", () => {
    expect(Object.keys(MAC_APPS)).not.toContain('com.openai.codex')
  })
})
