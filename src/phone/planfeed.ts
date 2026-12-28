import { addAddress, addRequest } from '../shared/adding'
import { signedInDemo } from './signedin'
import { sessionToken } from './account'
import { API_URL, thisDevice, web } from './platform'

// The plan as an address another calendar reads (server/src/app.ts, /cal/feed): asked for, made, made anew so that the old
// one stops working, and taken away. It is the account's, one for all devices, so what is made here is what a computer shows.

export type FeedOp = 'get' | 'create' | 'rotate' | 'drop'
const WAY: Record<FeedOp, [method: string, path: string]> = { get: ['GET', '/cal/feed'], create: ['POST', '/cal/feed'], rotate: ['POST', '/cal/feed/rotate'], drop: ['DELETE', '/cal/feed'] }

/** The address of a feed by its token; the server's own, so a calendar reads the plan straight from it. */
export const feedAt = (token: string | null | undefined, api = API_URL): string | null => (token ? `${api}/cal/${token}.ics` : null)

/** ?signedin in a browser has a made-up one. */
let played: string | null = null
const play = (op: FeedOp): string | null => {
  if (op === 'drop') played = null
  else if (op !== 'get') played = op === 'rotate' ? 'made-up-address-anew' : 'made-up-address'
  return feedAt(played, API_URL || 'https://api.example.com')
}

/** One of the account's own addresses, asked for at the server. */
async function account<T>(method: string, path: string): Promise<T> {
  const token = sessionToken()
  if (!token) throw new Error(`${web ? 'This browser' : 'This phone'} is signed out.`)
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  } catch {
    throw new Error('Mayorly could not be reached. Try again with a connection.')
  }
  if (res.status === 401) throw new Error(`The sign-in on ${thisDevice} has ended. Sign in again, under Account.`)
  if (!res.ok) throw new Error(`The server answered ${res.status}. Try again in a moment.`)
  return (await res.json()) as T
}

export async function feed(op: FeedOp): Promise<string | null> {
  if (signedInDemo) return play(op)
  const { token } = await account<{ token?: string | null }>(...WAY[op])
  return op === 'drop' ? null : feedAt(token)
}

/** The address that adds a task (server/src/door.ts, shared/adding.ts), the same four ways. */
export async function door(op: FeedOp): Promise<string | null> {
  if (signedInDemo) return addAddress(API_URL || 'https://api.example.com', op === 'drop' ? null : 'a-made-up-address')
  const { method, path } = addRequest(op)
  const { token } = await account<{ token?: string | null }>(method, path)
  return op === 'drop' ? null : addAddress(API_URL, token ?? null)
}

/** How another calendar takes it, one line for each. */
export const TAKES_IT: readonly { name: string; how: string }[] = [
  { name: 'Apple Calendar', how: 'Calendars at the foot, Add Calendar, Add Subscription Calendar, then paste it.' },
  { name: 'Google Calendar', how: 'In a browser on a computer: Other calendars, plus, From URL. It is on your phone after that.' },
]
