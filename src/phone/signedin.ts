import type { SignedIn } from '../shared/bridge'
import { sessionToken } from './account'
import { API_URL, native, web } from './platform'

// Who is signed in to the account, from the server's own list (server/src/sessions.ts), and signing out one of them: the
// phone that was lost, a computer sold on, an assistant no longer used.

const SYSTEM: Record<string, string> = { mac: 'Mac', windows: 'Windows PC', linux: 'Linux', ios: 'iPhone', android: 'Android' }

/** ?signedin in a browser shows a made-up account's. */
export const signedInDemo = !native && typeof location !== 'undefined' && new URLSearchParams(location.search).has('signedin')
let played: SignedIn | null = null
function sample(): SignedIn {
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
  return {
    devices: [
      { id: 'a', name: 'My iPhone', system: 'ios', since: ago(900), seen: ago(0), here: true },
      { id: 'b', name: 'MacBook Pro', system: 'mac', since: ago(2000), seen: ago(0.4), here: false },
      { id: 'c', name: null, system: 'windows', since: ago(700), seen: ago(75), here: false },
    ],
    assistants: [{ id: 'mcp:1', name: 'Claude', since: ago(400), seen: ago(3) }],
  }
}

async function ask(path: string, method: 'GET' | 'DELETE'): Promise<Response> {
  const token = sessionToken()
  if (!token) throw new Error(web ? 'This browser is signed out.' : 'This phone is signed out.')
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  } catch {
    throw new Error('Mayorly could not be reached. Try again with a connection.')
  }
  // Ended already, by another device or a tap before this one: it is gone, which is what was asked for.
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) throw new Error(`The server answered ${res.status}. Try again in a moment.`)
  return res
}

export async function readSignedIn(): Promise<SignedIn> {
  if (signedInDemo) return (played ??= sample())
  const x = (await (await ask('/auth/sessions', 'GET')).json()) as Partial<SignedIn>
  return { devices: x.devices ?? [], assistants: x.assistants ?? [] }
}

export async function endSession(id: string): Promise<void> {
  if (signedInDemo) return void (played = { devices: played!.devices.filter((d) => d.id !== id), assistants: played!.assistants.filter((a) => a.id !== id) })
  await ask(`/auth/sessions/${encodeURIComponent(id)}`, 'DELETE')
}

export interface SignedRow { id: string; name: string; what: string; here: boolean }

/** This phone first, then the devices and the assistants as the server has them, each with what it is and when it was last there. */
export function signedInRows(x: SignedIn, now: number): SignedRow[] {
  const seen = (at: string) => {
    const m = Math.round((now - Date.parse(at)) / 60_000)
    const d = Math.round(m / 1440)
    return m < 60 ? 'seen within the hour' : m < 1440 ? `seen ${Math.round(m / 60)} h ago` : `seen ${d} ${d === 1 ? 'day' : 'days'} ago`
  }
  const devices = x.devices.map((d) => {
    const system = SYSTEM[d.system ?? '']
    return { id: d.id, name: d.name ?? system ?? 'A device', what: [...(d.name && system ? [system] : []), d.here ? (web ? 'this browser' : 'this phone') : seen(d.seen)].join(', '), here: d.here }
  })
  return [...devices.filter((d) => d.here), ...devices.filter((d) => !d.here), ...x.assistants.map((a) => ({ id: a.id, name: a.name, what: `connected assistant, ${a.readOnly ? 'read only, ' : ''}${seen(a.seen)}`, here: false }))]
}
