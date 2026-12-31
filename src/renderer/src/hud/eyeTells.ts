import { useEffect, useReducer, useRef } from 'react'
import { eyeTells, type EyeRing } from '../../../shared/eyes'
import { sfx } from '../lib/sound'

// An eye break that only tells (MAYOR-191, shared/eyes.ts): nothing goes black, so the pet has to be heard and seen.

type Tells = EyeRing['tells']

/** What the pet says of it, or Immersive while that hides the pet, the seconds counted down; null while none is on. */
export function useEyeTells(tells: Tells): string | null {
  const [, again] = useReducer((n: number) => n + 1, 0)
  const until = tells?.until ?? null
  useEffect(() => {
    if (until === null) return
    const id = setInterval(again, 250)
    return () => clearInterval(id)
  }, [until])
  return tells ? eyeTells(tells, Date.now()) : null
}

/** Its two chimes: it is time, and it is over, for somebody who looks out of the window as they should. One that was cut short ends without. */
export function useEyeChimes(tells: Tells, sound: boolean) {
  const was = useRef<Tells>(undefined)
  useEffect(() => {
    const before = was.current
    was.current = tells
    if (!sound || (tells ?? before)?.quiet) return
    if (tells && !before) sfx.eyes(true)
    else if (!tells && before?.until && Date.now() > before.until - 500) sfx.eyes()
  }, [tells])
}
