import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { userFromHeader } from './auth.js'

// Feedback from any Mayorly (desktop, phone, signed in or not) becomes a ticket on the founder's
// Jira board, with the screenshot attached when one came. The Jira token lives only here, in
// the server's environment: JIRA_SITE (a1595042264.atlassian.net), JIRA_EMAIL, JIRA_TOKEN and
// JIRA_PROJECT (MAYOR). Without them the route answers 503 and the apps say feedback is off.

const SITE = process.env.JIRA_SITE ?? ''
const EMAIL = process.env.JIRA_EMAIL ?? ''
const TOKEN = process.env.JIRA_TOKEN ?? ''
const PROJECT = process.env.JIRA_PROJECT ?? 'MAYOR'
const ISSUE_TYPE = process.env.JIRA_ISSUE_TYPE ?? 'Bug'

/** A screenshot as a data URL is about 1.4 MB for a big Retina window; room for that and the text. */
const LIMIT = 12 * 1024 * 1024
const TEXT_MAX = 8000
const WINDOW_MS = 60 * 60_000
const PER_HOUR = 20
const sent = new Map<string, number[]>()

function tooMany(ip: string): boolean {
  const now = Date.now()
  const list = (sent.get(ip) ?? []).filter((t) => now - t < WINDOW_MS)
  list.push(now)
  sent.set(ip, list)
  if (sent.size > 5_000) for (const [k, v] of sent) if (!v.some((t) => now - t < WINDOW_MS)) sent.delete(k)
  return list.length > PER_HOUR
}

const auth = () => 'Basic ' + Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')

/** Plain text as Atlassian's document format: one paragraph per line. */
function adf(text: string) {
  return {
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => (line.trim() ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph', content: [] })),
  }
}

export interface FeedbackBody {
  text?: unknown
  platform?: unknown
  version?: unknown
  screenshot?: unknown
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

export function mountFeedback(app: Hono<any>) {
  app.post('/feedback', bodyLimit({ maxSize: LIMIT }), async (c) => {
    if (!SITE || !EMAIL || !TOKEN) return c.json({ error: 'Feedback is not set up on this server' }, 503)
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    if (tooMany(ip)) return c.json({ error: 'That is a lot of feedback for one hour. Try again later.' }, 429)
    const body = (await c.req.json().catch(() => null)) as FeedbackBody | null
    const text = str(body?.text, TEXT_MAX).trim()
    if (!text) return c.json({ error: 'Say something first' }, 400)
    const platform = str(body?.platform, 40) || 'unknown'
    const version = str(body?.version, 80) || 'unknown'
    const shot = str(body?.screenshot, LIMIT)
    const user = await userFromHeader(c.req.header('Authorization'))
    const first = text.split('\n')[0].trim()
    const summary = `[feedback] ${first.length > 120 ? first.slice(0, 117) + '...' : first}`
    const lines = [text, '', `From: ${user ? `${user.name ?? ''} <${user.email}>`.trim() : 'not signed in'}`, `Platform: ${platform}`, `Version: ${version}`]
    const base = `https://${SITE}/rest/api/3`
    const made = await fetch(`${base}/issue`, {
      method: 'POST',
      headers: { Authorization: auth(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ fields: { project: { key: PROJECT }, issuetype: { name: ISSUE_TYPE }, summary, description: adf(lines.join('\n')), labels: ['feedback', platform.replace(/\W+/g, '-')] } }),
    }).catch((err: unknown) => {
      console.error('[feedback] Jira unreachable:', err)
      return null
    })
    if (!made || !made.ok) {
      if (made) console.error('[feedback] Jira refused the issue:', made.status, (await made.text()).slice(0, 500))
      return c.json({ error: 'Could not file it just now. Try again shortly.' }, 502)
    }
    const { key } = (await made.json()) as { key: string }
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(shot)
    if (m) {
      const form = new FormData()
      form.append('file', new Blob([Buffer.from(m[2], 'base64')], { type: `image/${m[1]}` }), `screenshot.${m[1] === 'jpeg' ? 'jpg' : 'png'}`)
      const att = await fetch(`${base}/issue/${key}/attachments`, { method: 'POST', headers: { Authorization: auth(), 'X-Atlassian-Token': 'no-check' }, body: form }).catch(() => null)
      if (!att?.ok) console.error('[feedback] the screenshot did not attach to', key, att?.status)
    }
    console.log('[feedback]', key, platform, user ? 'signed in' : 'anonymous')
    return c.json({ ok: true, key })
  })
}
