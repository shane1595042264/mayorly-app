// Feedback from any Mayorly to the founder's Jira board, through mayorly-api's /feedback
// (server/src/feedback.ts holds the Jira token; no client ever does). The same call on the
// desktop's main process and on the phone. Signed in, the ticket names the account.

export interface FeedbackDraft {
  text: string
  /** A PNG or JPEG data URL, attached to the ticket. */
  screenshot?: string | null
}

export interface FeedbackSent {
  /** The ticket, MAYOR-123. */
  key: string
}

/** The longest edge a screenshot is sent at: enough to read the app, small enough to upload. */
export const FEEDBACK_SHOT_PX = 1600

export async function sendFeedback(apiUrl: string, token: string | null, platform: string, version: string, d: FeedbackDraft): Promise<FeedbackSent> {
  if (!apiUrl) throw new Error('Feedback needs the internet build of Mayorly')
  const res = await fetch(`${apiUrl}/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ text: d.text, platform, version, screenshot: d.screenshot ?? undefined }),
  })
  const body = (await res.json().catch(() => ({}))) as { key?: string; error?: string }
  if (!res.ok || !body.key) throw new Error(body.error ?? `The server answered ${res.status}`)
  return { key: body.key }
}
