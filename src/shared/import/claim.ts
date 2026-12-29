import type { Online } from './apps'

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// Prepared before the click so opening a new tab stays within the browser's user gesture.
export async function ticket() {
  const verifier = base64(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  return { verifier, challenge }
}

export interface Connection {
  enabled(): Promise<Online[]>
  start(app: Online, challenge: string): void
  claim(verifier: string): Promise<string | null>
}

export function connection(api: string, open: (url: string) => void, back: 'page' | 'app'): Connection {
  return {
    async enabled() {
      if (!api) return []
      const r = await fetch(api + '/movein', { signal: AbortSignal.timeout(8000) })
      return r.ok ? (await r.json()).apps ?? [] : []
    },
    start(app, challenge) {
      open(`${api}/movein/${encodeURIComponent(app)}/start?c=${encodeURIComponent(challenge)}&back=${back}`)
    },
    async claim(verifier) {
      const r = await fetch(api + '/movein/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ verifier }), signal: AbortSignal.timeout(30000),
      })
      if (r.status === 202) return null
      if (!r.ok) throw Error('Could not reach Mayorly. Try again or choose a file.')
      return r.text()
    },
  }
}
