import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { onSessionToken, sessionToken } from './account'
import { API_URL, native, platformName } from './platform'

interface Watch {
  status(): Promise<{ installed: boolean; needsSignIn: boolean }>
  deliver(value: { code: string }): Promise<void>
  forget(): Promise<void>
  addListener(event: 'needsSignIn', fn: () => void): Promise<PluginListenerHandle>
}
const watch = registerPlugin<Watch>('MayorlyWatch')

// The native plugin asks WatchConnectivity about the app on the paired watch.
export async function watchInstalled(port: Pick<Watch, 'status'> = watch): Promise<boolean> {
  try {
    return (await port.status()).installed === true
  } catch {
    return false
  }
}

/** A watch asks for its own session, never the phone's bearer token. */
export function watchLink(port: Pick<Watch, 'status' | 'deliver' | 'forget'>, token: () => string | null, make: (token: string) => Promise<string>) {
  let busy = false
  let generation = 0
  return {
    async ask() {
      const before = token()
      if (!before || busy) return
      busy = true
      const turn = generation
      try {
        const status = await port.status()
        if (!status.installed || !status.needsSignIn) return
        const code = await make(before)
        if (turn === generation && token() === before) await port.deliver({ code })
      } finally { busy = false }
    },
    async forget() { generation++; await port.forget() },
  }
}

export function startWatch(): void {
  if (!native || platformName !== 'ios') return
  const link = watchLink(watch, sessionToken, async (token) => {
    const response = await fetch(`${API_URL}/auth/link`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) throw new Error('Could not link the watch')
    const data = await response.json() as { code: string }
    return data.code
  })
  const ask = () => { void link.ask().catch(() => {}) }
  void watch.addListener('needsSignIn', ask).then(ask).catch(() => {})
  let previous: string | null = sessionToken()
  onSessionToken((token, renewed) => {
    const changed = !renewed && previous !== null && token !== previous
    previous = token
    if (!token || changed) void link.forget().then(ask).catch(() => {})
    else ask()
  })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ask() })
}
