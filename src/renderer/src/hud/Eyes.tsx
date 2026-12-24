import { useEffect, useRef, useState } from 'react'
import type { EyeShow } from '../../../shared/bridge'
import { bridge } from '../bridge'
import { sfx } from '../lib/sound'
import { EyeCover } from './EyeCover'

// One of the shell's black windows for an eye break (`?eyes`, main/eyescreens.ts), its whole page.

export function EyesApp() {
  const [show, setShow] = useState<EyeShow | null>(null)
  const last = useRef<EyeShow | null>(null)
  useEffect(() => {
    const take = (e: EyeShow | null) => {
      if (e) setShow((last.current = e))
      // Over: the seconds stay at nothing while the window goes.
      else if (last.current?.sound) sfx.eyes()
    }
    const off = bridge.eyes?.onShow(take)
    // Asked for as well: a page still loading when the black came would have missed it.
    void bridge.eyes?.get().then((e) => e && take(e))
    return off
  }, [])
  return show && <EyeCover until={show.until} from={show.from} onSkip={show.skip ? () => bridge.eyes?.skip() : undefined} hint="Esc" />
}
