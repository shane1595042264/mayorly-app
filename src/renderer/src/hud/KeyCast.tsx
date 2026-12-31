import { useEffect, useRef } from 'react'
import { listen } from './keycastLayer'

// The layer is empty between combos. The browser plays the hits without asking
// React to render on every key, or the deck to lay itself out to find a card.
export function KeyCast({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (enabled && ref.current) return listen(ref.current)
  }, [enabled])
  return enabled ? <div className="keycast" aria-hidden ref={ref} /> : null
}
