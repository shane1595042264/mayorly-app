import { afterEach, describe, expect, it, vi } from 'vitest'
import { agoLabel } from './ago'
import { feedbackGroups, feedbackHistory, feedbackLine, feedbackRest, sampleHistory, sendFeedback, type FeedbackHistory, type FeedbackItem } from './feedback'

// The history as both apps list it (MAYOR-74), and what reading it can answer.

const NOW = Date.parse('2026-12-22T18:00:00Z')
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString()
const item = (n: number, o: Partial<FeedbackItem> = {}): FeedbackItem => ({ key: `MAYOR-${n}`, title: `t${n}`, state: 'todo', sentAt: ago(n), changedAt: null, ...o })
const history = (mine: FeedbackItem[], board: FeedbackItem[]): FeedbackHistory => ({ admin: false, mine, board, at: ago(0) })
const keys = (h: FeedbackHistory, only: 'all' | 'mine' = 'all') => feedbackGroups(h, only).map((g) => [g.title, ...g.rows.map((r) => Number(r.key.slice(6)))])

describe('the list', () => {
  it('puts what is being worked on first and what is done last, and leaves empty groups out', () => {
    const h = history([], [item(1, { state: 'done', changedAt: ago(1) }), item(2), item(3, { state: 'doing', changedAt: ago(2) })])
    expect(keys(h)).toEqual([['In progress', 3], ['To do', 2], ['Done', 1]])
    expect(keys(history([], []))).toEqual([])
  })

  it('puts yours first while it is open; what is done goes by when, whoever it is from', () => {
    const h = history(
      [item(9), item(8, { state: 'done', changedAt: ago(30) }), item(7, { state: null })],
      [item(1), item(2), item(3, { state: 'done', changedAt: ago(20) }), item(4, { state: 'done', changedAt: ago(40) })],
    )
    expect(keys(h)).toEqual([['To do', 9, 1, 2], ['Sent', 7], ['Done', 3, 8, 4]])
    expect(keys(h, 'mine')).toEqual([['To do', 9], ['Sent', 7], ['Done', 8]])
  })

  it('says what a row is in one line', () => {
    const line = (x: FeedbackItem, mine = false) => feedbackLine({ ...x, mine }, NOW)
    expect(line(item(5), true)).toBe('MAYOR-5, yours, sent 5 h ago')
    expect(line(item(5))).toBe('MAYOR-5, added 5 h ago')
    expect(line(item(5, { from: 'Pat' }))).toBe('MAYOR-5, from Pat, sent 5 h ago')
    expect(line(item(90, { state: 'doing', changedAt: ago(1) }))).toBe('MAYOR-90, started 1 h ago')
    expect(line(item(90, { state: 'done', changedAt: ago(26) }), true)).toBe('MAYOR-90, yours, done yesterday')
    // A clock behind the server's says just now, never a time to come.
    expect(line(item(-3))).toBe('MAYOR--3, added just now')
  })

  it('opens to what the title leaves out, and only when it leaves something out', () => {
    expect(feedbackRest(item(1, { title: 'It broke', text: 'It broke' }))).toBeNull()
    expect(feedbackRest(item(1, { title: 'It broke', text: 'It broke\n\nOn the second monitor' }))).toBe('On the second monitor')
    // A first line too long for a title is cut there: the whole of it shows.
    expect(feedbackRest(item(1, { title: 'A very long fir...', text: 'A very long first line' }))).toBe('A very long first line')
    expect(feedbackRest(item(1))).toBeNull()
  })

  it('has a sample of every kind for the previews', () => {
    expect(feedbackGroups(sampleHistory(NOW), 'all').map((g) => g.title)).toEqual(['In progress', 'To do', 'Done'])
  })

  it('says how long ago as every list does', () => {
    expect([0, 0.5, 5, 26, 24 * 6].map((h) => agoLabel(NOW - h * 3_600_000, NOW))).toEqual(['just now', '30 min ago', '5 h ago', 'yesterday', '6 days ago'])
  })
})

describe('reading it', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answers = (fn: () => Response | Promise<Response>) => {
    const f = vi.fn(fn)
    vi.stubGlobal('fetch', f)
    return f
  }

  it('asks nobody without a session, and says to sign in', async () => {
    const f = answers(() => Response.json({}))
    expect(await feedbackHistory('https://api.test', null)).toMatchObject({ ok: false, ended: true })
    expect(await feedbackHistory('', 'token')).toMatchObject({ ok: false })
    expect(f).not.toHaveBeenCalled()
  })

  it('hands over what the server said', async () => {
    const h = history([item(1)], [item(2)])
    const f = answers(() => Response.json(h))
    expect(await feedbackHistory('https://api.test', 'token')).toEqual({ ok: true, history: h })
    expect(f.mock.calls[0]).toMatchObject(['https://api.test/feedback', { headers: { Authorization: 'Bearer token' } }])
  })

  it('never throws: an ended session, no network, a server without the route, a page that is not JSON', async () => {
    answers(() => new Response('{}', { status: 401 }))
    expect(await feedbackHistory('https://api.test', 'token')).toMatchObject({ ok: false, ended: true })
    answers(() => Promise.reject(new TypeError('fetch failed')))
    expect(await feedbackHistory('https://api.test', 'token')).toEqual({ ok: false, error: 'Could not reach Mayorly.' })
    answers(() => new Response('404 Not Found', { status: 404 }))
    expect(await feedbackHistory('https://api.test', 'token')).toEqual({ ok: false, error: 'The server answered 404.' })
    answers(() => new Response('<html>', { status: 200 }))
    expect(await feedbackHistory('https://api.test', 'token')).toMatchObject({ ok: false })
  })
})

describe('sending', () => {
  afterEach(() => vi.unstubAllGlobals())
  const post = () => sendFeedback('https://api.test', null, 'iphone', '1', { id: 'original', text: 'Hello' })

  it.each([400, 404, 408, 413, 429, 500, 502, 503, 504])('knows whether to try again after %i', async (status) => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'Why' }, { status }))
    await expect(post()).rejects.toMatchObject({ message: 'Why', again: status === 408 || status === 429 || status >= 500 })
  })

  it('sends the same id, tells a server without Jira from one that is away and needs a ticket', async () => {
    const f = vi.fn().mockResolvedValueOnce(Response.json({ error: 'Feedback is not set up on this server' }, { status: 503 }))
      .mockRejectedValueOnce(new TypeError()).mockRejectedValueOnce({ name: 'TimeoutError' })
      .mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({ key: 'MAYOR-123' }))
    vi.stubGlobal('fetch', f)
    await expect(post()).rejects.toMatchObject({ again: false })
    await expect(post()).rejects.toMatchObject({ again: true, message: 'The server could not be reached' })
    await expect(post()).rejects.toMatchObject({ again: true, message: 'No answer in time' })
    await expect(post()).rejects.toMatchObject({ again: true })
    await expect(post()).resolves.toEqual({ key: 'MAYOR-123' })
    expect(f.mock.calls.every(([, init]) => JSON.parse(init.body).id === 'original')).toBe(true)
  })
})
