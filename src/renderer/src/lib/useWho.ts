import { useEffect, useState } from 'react'
import type { Asker } from '@core/index'
import type { AskWho } from '../../../shared/ask'
import type { Bridge } from '../../../shared/bridge'

/** Who may answer, as the shell has it, looked at anew as this opens and while macOS or a sign-in is waited for. `askers`: whom it goes round by now; how each stands is asked again when that changes. */
export function useWho(b: Bridge['answers'], askers: readonly Asker[]): AskWho | null {
  const [who, setWho] = useState<AskWho | null>(null)
  useEffect(() => {
    if (!b) return
    void b.who().then((w) => setWho((now) => now ?? w))
    b.check(false)
    return b.onWho(setWho)
  }, [b])
  const kept = JSON.stringify(askers)
  useEffect(() => void b?.who().then(setWho), [b, kept])
  const waits = !!who && who.screen !== 'off' && who.sees === false
  useEffect(() => {
    if (!waits || !b) return
    const t = setInterval(() => b.check(false), 2_000)
    return () => clearInterval(t)
  }, [b, waits])
  return who
}
