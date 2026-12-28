import { useEffect } from 'react'

// Whether the app has really come up: drawn whole, and still standing a frame later. An update is kept only then
// (updater.ts), or a bundle whose screen breaks as it draws would be what every launch from now on starts with.

let yes: () => void = () => {}
const first = new Promise<void>((r) => { yes = r })
let broke = false

/** The screen is gone (ui/Boundary.tsx): this page never counts as drawn, unless it did before. */
export const screenBroke = (): void => void (broke = true)
/** Once the app is on the screen. A page whose screen broke never gets there. */
export const drawn = (): Promise<void> => first

/** Drawn beside the app, inside what catches its errors, so that it goes with it. */
export function Drawn() {
  useEffect(() => {
    let here = true
    const done = () => { if (here && !broke) yes() }
    // A page nobody sees is given no frames (Siri starting the app behind the lock); there, that it stands is all there is to know.
    if (document.visibilityState === 'visible') requestAnimationFrame(() => setTimeout(done))
    else setTimeout(done)
    return () => { here = false }
  }, [])
  return null
}
