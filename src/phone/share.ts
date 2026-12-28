import { addedIn, playedShares, shareBook, shareRequest, shareSaid, tellAdded, type ShareAsk, type ShareSaid } from '../shared/share'
import { sessionToken } from './account'
import type { PhoneEngine } from './engine'
import { API_URL, native, web } from './platform'
import { current } from './store'
import { showToast } from './toast'

// A ledger shared by a link, on the phone and in a browser: asking the server for the links, and saying what a guest
// added. What a link shows and does is src/shared/share.ts; the screens are ui/ShareLedger.tsx.

/** ?demo in a browser has a ledger shared by a link that opens nothing. */
export const shareDemo = !native && typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo')
const played = playedShares(() => current().ledgers[0]?.id)

export async function askShares(a: ShareAsk): Promise<ShareSaid> {
  if (shareDemo) return played(a)
  const token = sessionToken()
  if (!token) return { error: web ? 'This browser is signed out.' : 'This phone is signed out.' }
  const { path, ...how } = shareRequest(a)
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { ...how, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000) })
  } catch {
    return { error: 'Mayorly could not be reached. Try again with a connection.' }
  }
  if (res.status === 401) return { error: 'The sign-in has ended. Sign in again.' }
  return shareSaid(res.status, await res.json().catch(() => null))
}

/** The links there are, one copy for the marks and the sheet. */
export const shares = shareBook(askShares)

/** From the start on: what a guest added is said as a sync brings it, one line a minute at most. */
export function startGuests(engine: Pick<PhoneEngine, 'on' | 'state'>) {
  const there = (id: string) => engine.state.entries.some((e) => e.id === id && e.doneAt === null)
  const tell = tellAdded((text) => showToast(text, { ms: 6000 }), there)
  // Only a sync brings one: whatever is added here is the owner's own, and has no name on it.
  let known = engine.state
  engine.on((s) => {
    if (s.entries !== known.entries) tell(addedIn(known, s, Date.now()))
    known = s
  })
}

/** iOS's share sheet, or a browser's. False where there is none, and the link is copied instead. */
export const canSend = (): boolean => typeof navigator !== 'undefined' && typeof navigator.share === 'function'
/** Hands the link on. Closing the sheet without picking anybody is no failure. */
export async function send(name: string, url: string): Promise<boolean> {
  try {
    await navigator.share({ title: name, url })
    return true
  } catch (err) {
    return (err as Error)?.name === 'AbortError'
  }
}
