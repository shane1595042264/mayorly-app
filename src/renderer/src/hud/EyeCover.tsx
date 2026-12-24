import { useEffect, useMemo, useState } from 'react'
import { EYE, type EyeRing } from '../../../shared/eyes'
import { art } from '../lib/art'
import { Pixel } from '../lib/Pixel'
import { EyeMeter } from './EyeMeter'
import '../styles/eyes.css'

// The 20-20-20 eye break's black screen (shared/eyes.ts): each screen of a computer in a window of its
// own (Eyes.tsx), the page itself in the browser build, and the iPhone's whole screen. It is there to be
// looked away from, so everything on it is small and dim and little moves: the seconds, and the ring that
// was round the tomato on the desk, which fills up again as the eyes rest (EyeMeter). The sound at the end is
// what brings them back.

/** `onSkip`: the way out; without one there is none. */
export function EyeCover({ until, from = 0, onSkip, hint }: { until: number; from?: number; onSkip?: () => void; hint?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [])
  const left = Math.min(20, Math.max(0, Math.ceil((until - now) / 1000)))
  const ring = useMemo((): EyeRing => ({ at: until - EYE.restMs, full: from, rate: (1 - from) / EYE.restMs }), [until, from])
  return (
    <section className="eyes" role="dialog" aria-label="Eye break">
      <div className="eyes-mid">
        <div className="eyes-pet" aria-hidden>
          <EyeMeter ring={ring} r={46} bar={4} eye={22} />
          {art('pet.tomato.rest') ? <Pixel id="pet.tomato.rest" scale={3} /> : <Pixel id="icon.tomato" scale={3} />}
        </div>
        <p className="eyes-say">Look at something 20 feet away</p>
        <p className="eyes-left" aria-label={`${left} seconds left`}>{left}</p>
      </div>
      {onSkip && <button type="button" className="eyes-skip" onClick={onSkip}>Skip{hint && <kbd>{hint}</kbd>}</button>}
    </section>
  )
}
