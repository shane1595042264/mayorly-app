import { android } from './android'
import { BUILD } from '../shared/build'
import { crashReport, type CrashReport } from '../shared/crash'
import { API_URL, web } from './platform'

// A report of what broke here, sent by the button on the screen that says so (ui/Stopped.tsx) and by nothing else: this
// device keeps none and asks about none. What is in one is shared/crash.ts's to say, code alone.

const SEND_MS = 10_000

/** `within`: the parts of the screen it was in, as React writes them. Null where there is no server, or it was no error and says nothing of where. */
export function reportOf(error: unknown, within = ''): CrashReport | null {
  const r = crashReport(error, BUILD, web ? 'web' : android ? 'android' : 'ios', within)
  return API_URL && r.stack ? r : null
}

/** 'enough': this network has sent what the server takes in an hour. */
export type SentWord = 'sent' | 'enough' | 'failed'

/** With no account in it, as from a computer: a report does not say whose it is. */
export async function sendReport(r: CrashReport): Promise<SentWord> {
  try {
    const res = await fetch(`${API_URL}/crash`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r), signal: AbortSignal.timeout(SEND_MS) })
    return res.ok ? 'sent' : res.status === 429 ? 'enough' : 'failed'
  } catch {
    return 'failed'
  }
}

export const SENT_WORDS: Record<SentWord, string> = {
  sent: 'Sent. Thank you.',
  enough: 'Enough of these came in just now. This one was not sent.',
  failed: 'It did not go out. Try again once you are online.',
}
