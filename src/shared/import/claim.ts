import type { Online } from './apps'

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Prepare the claim secret and its public challenge before the click, so the browser can open a tab on that click. */
export async function ticket() {
  const verifier = base64(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  return { verifier, challenge }
}

export interface Connection {
  enabled(): Promise<Online[]>
  /** Native clients receive the callback code. The browser returns its cookie on its own. */
  start(app: Online, challenge: string): Promise<string> | void
  /** Stop the desktop listener when no callback is coming. */
  cancel?(): void
  claim(verifier: string, code?: string): Promise<string | null>
}

type Target = 'page' | 'app' | number

/** Only the public challenge leaves Mayorly in a browser address. */
export function signInUrl(api: string, app: Online, challenge: string, back: Target) {
  return `${api}/movein/${encodeURIComponent(app)}/start?c=${encodeURIComponent(challenge)}&back=${back}`
}

/** The same one-use claim on the server for each way back from the browser. */
export function connection(api: string, open: (url: string) => Promise<string> | void, back: Target): Connection {
  return {
    ...claims(api),
    start: (app, challenge) => open(signInUrl(api, app, challenge, back)),
  }
}

/** The desktop shell supplies its own start, once a port is listening. */
export function claims(api: string): Pick<Connection, 'enabled' | 'claim'> {
  return {
    async enabled() {
      if (!api) return []
      const r = await fetch(api + '/movein', { signal: AbortSignal.timeout(8000) })
      return r.ok ? (await r.json()).apps ?? [] : []
    },
    async claim(verifier, code) {
      const r = await fetch(api + '/movein/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ verifier, code }), signal: AbortSignal.timeout(30000),
      })
      if (r.status === 202) return null
      if (!r.ok) throw Error('Could not reach Mayorly. Try again or choose a file.')
      return r.text()
    },
  }
}
