import { useSyncExternalStore } from 'react'

// Room for two pages side by side, as a book lies open: an iPhone Duo unfolded, a computer's window, a tablet on its side.
// The desk stays on the left page and the other places turn on the right one (ui/App.tsx, spread.css), so the clock is in
// sight whatever else is looked at. Narrower, or as low as a phone on its side, it is one page with the desk as a place
// of its own.

export const SPREAD = '(min-width: 900px) and (min-height: 480px)'

const at = typeof matchMedia === 'function' ? matchMedia(SPREAD) : null

/** Whether two pages show, also as the phone is folded or the window made smaller. */
export const useSpread = (): boolean =>
  useSyncExternalStore(
    (f) => {
      at?.addEventListener('change', f)
      return () => at?.removeEventListener('change', f)
    },
    () => !!at?.matches,
  )
