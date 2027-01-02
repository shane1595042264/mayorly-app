import { agoLabel } from './ago'

// Feedback from any Mayorly to the founder's Jira board, through mayorly-api's /feedback
// (server/src/feedback.ts holds the Jira token; no client ever does). The same call on the
// desktop's main process and on the phone. Signed in, the ticket names the account.
//
// And the way back (MAYOR-74): what this account sent and where it stands, and the board itself,
// so anyone signed in can see what is to do. The server decides what each person may see.

export interface FeedbackDraft {
  text: string
  /** A PNG or JPEG data URL, attached to the ticket. */
  screenshot?: string | null
}

export type FeedbackReply = FeedbackSent | { waits: 'connection' | 'sending' }

export interface FeedbackSent {
  /** The ticket, MAYOR-123. */
  key: string
}

/** The longest edge a screenshot is sent at: enough to read the app, small enough to upload. */
export const FEEDBACK_SHOT_PX = 1600

/** The server files it in a second or two; with a picture it has to get there first. */
const SEND_MS = 15_000
const SHOT_MS = 90_000

export class FeedbackError extends Error {
  constructor(message: string, readonly again: boolean) {
    super(message)
  }
}

export const onItsWay = 'Thanks. It is on its way, and you can close this.'
export const whenConnected = 'Thanks. There is no connection just now: it goes by itself as soon as there is one.'
export const filedAs = (key: string) => `Thanks. It is filed as ${key}.`

export async function sendFeedback(apiUrl: string, token: string | null, platform: string, version: string, d: FeedbackDraft & { id: string }): Promise<FeedbackSent> {
  if (!apiUrl) throw new FeedbackError('Feedback needs the internet build of Mayorly', false)
  const res = await fetch(`${apiUrl}/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ id: d.id, text: d.text, platform, version, screenshot: d.screenshot ?? undefined }),
    signal: AbortSignal.timeout(d.screenshot ? SHOT_MS : SEND_MS),
  }).catch((err: unknown) => {
    throw new FeedbackError((err as { name?: string } | null)?.name === 'TimeoutError' ? 'No answer in time' : 'The server could not be reached', true)
  })
  const body = (await res.json().catch(() => ({}))) as { key?: string; error?: string }
  if (!res.ok || typeof body?.key !== 'string' || !body.key.trim()) {
    const why = typeof body?.error === 'string' && body.error || `The server answered ${res.status}`
    const off = res.status === 503 && why === 'Feedback is not set up on this server'
    throw new FeedbackError(why, !off && (res.ok || res.status === 408 || res.status === 429 || res.status >= 500))
  }
  return { key: body.key }
}

export type FeedbackState = 'todo' | 'doing' | 'done'

export interface FeedbackItem {
  /** The ticket, MAYOR-123. */
  key: string
  title: string
  /** All of what you wrote, on your own. */
  text?: string
  /** Where it stands; null when the board does not say. */
  state: FeedbackState | null
  sentAt: string
  /** When it came to stand there. */
  changedAt: string | null
  /** Who sent it, for an admin. */
  from?: string
}

export interface FeedbackHistory {
  /** Sees every ticket, and who sent it. */
  admin: boolean
  /** What this account sent, newest first. */
  mine: FeedbackItem[]
  /** Everything else this person may see. */
  board: FeedbackItem[]
  /** When the board was read; null when it could not be. */
  at: string | null
}

/** `ended`: the session is over (or there is none), so signing in is what helps. */
export type FeedbackAnswer = { ok: true; history: FeedbackHistory } | { ok: false; error: string; ended?: boolean }

/** What was sent and where it stands. It never throws: a history that cannot be read is something to say. */
export async function feedbackHistory(apiUrl: string, token: string | null): Promise<FeedbackAnswer> {
  if (!apiUrl) return { ok: false, error: 'The history needs the internet build of Mayorly.' }
  if (!token) return { ok: false, ended: true, error: 'Sign in to see what you sent and where it stands.' }
  let res: Response
  try {
    res = await fetch(`${apiUrl}/feedback`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  } catch {
    return { ok: false, error: 'Could not reach Mayorly.' }
  }
  if (res.status === 401) return { ok: false, ended: true, error: 'The session has ended. Sign in again.' }
  const body = (await res.json().catch(() => null)) as (FeedbackHistory & { error?: string }) | null
  if (!res.ok || !Array.isArray(body?.mine) || !Array.isArray(body.board)) return { ok: false, error: body?.error ?? `The server answered ${res.status}.` }
  return { ok: true, history: body }
}

export interface FeedbackRow extends FeedbackItem {
  mine: boolean
}

export interface FeedbackGroup {
  state: FeedbackState | null
  title: string
  rows: FeedbackRow[]
}

const GROUPS: [FeedbackState | null, string][] = [['doing', 'In progress'], ['todo', 'To do'], [null, 'Sent'], ['done', 'Done']]

/** The history as it is listed: what is being worked on, what waits, what is done; yours first while it is open, then the newest. */
export function feedbackGroups(h: FeedbackHistory, only: 'all' | 'mine'): FeedbackGroup[] {
  const rows: FeedbackRow[] = [...h.mine.map((x) => ({ ...x, mine: true })), ...(only === 'mine' ? [] : h.board.map((x) => ({ ...x, mine: false })))]
  const at = (x: FeedbackRow) => Date.parse(x.state === 'doing' || x.state === 'done' ? x.changedAt ?? x.sentAt : x.sentAt) || 0
  return GROUPS.map(([state, title]) => ({
    state,
    title,
    rows: rows.filter((x) => x.state === state).sort((a, b) => (state === 'done' ? 0 : Number(b.mine) - Number(a.mine)) || at(b) - at(a)),
  })).filter((g) => g.rows.length > 0)
}

/** What you wrote past what the title shows, or null when it shows all of it. */
export function feedbackRest(x: FeedbackItem): string | null {
  if (!x.text) return null
  const rest = x.text.startsWith(x.title) ? x.text.slice(x.title.length) : x.text
  return rest.trim() || null
}

/** A row's second line: the ticket, whose it is and since when. */
export function feedbackLine(x: FeedbackRow, now: number): string {
  const since = (t: string | null) => agoLabel(Date.parse(t ?? x.sentAt) || now, now)
  const whose = x.mine ? 'yours' : x.from ? `from ${x.from}` : null
  const when = x.state === 'done' ? `done ${since(x.changedAt)}` : x.state === 'doing' ? `started ${since(x.changedAt)}` : `${x.mine || x.from ? 'sent' : 'added'} ${since(x.sentAt)}`
  return [x.key, whose, when].filter(Boolean).join(', ')
}

/** For the previews: a few of each kind, as the server answers them. */
export function sampleHistory(now: number, admin = false): FeedbackHistory {
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString()
  const board: FeedbackItem[] = [
    { key: 'MAYOR-75', title: 'Chore list in settings, prompted during the rest timer', state: 'doing', sentAt: ago(4), changedAt: ago(0.1) },
    { key: 'MAYOR-79', title: 'Per-setting toggle: sync a setting across devices or keep it per device', state: 'todo', sentAt: ago(1), changedAt: ago(1) },
    { key: 'MAYOR-78', title: '20-20-20 eye break on the phone', state: 'todo', sentAt: ago(2), changedAt: ago(2) },
    { key: 'MAYOR-77', title: 'Continue counting down even when the laptop is closed', state: 'todo', sentAt: ago(3), changedAt: ago(3), ...(admin ? { from: 'Pat Example' } : {}) },
    { key: 'MAYOR-72', title: 'Publish the Chrome extension', state: 'done', sentAt: ago(6), changedAt: ago(0.3) },
    { key: 'MAYOR-68', title: 'The market on the iPhone', state: 'done', sentAt: ago(9), changedAt: ago(1.2) },
  ]
  const mine: FeedbackItem[] = [
    { key: 'MAYOR-81', title: 'The timer jumps when I switch', text: 'The timer jumps when I switch\nIt goes from 12:40 to 12:38, only on the second monitor.', state: 'todo', sentAt: ago(0.2), changedAt: ago(0.2) },
    { key: 'MAYOR-66', title: 'Birthdays on the calendar', text: 'Birthdays on the calendar', state: 'done', sentAt: ago(12), changedAt: ago(5) },
  ]
  return { admin, mine, board, at: new Date(now - 20_000).toISOString() }
}
