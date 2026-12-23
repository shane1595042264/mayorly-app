import { useEffect, useRef } from 'react'

/**
 * `fn` once more as the component goes. A box taken off the page with the cursor in it never hears a blur,
 * so one that keeps what was typed on blur loses it to a sheet swiped away or the deck's own key.
 */
export function useLeave(fn: () => void) {
  const last = useRef(fn)
  useEffect(() => {
    last.current = fn
  })
  useEffect(() => () => last.current(), [])
}
