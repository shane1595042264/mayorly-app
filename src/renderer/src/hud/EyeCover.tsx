import { useEffect, useState } from 'react'
import { art } from '../lib/art'
import { Pixel } from '../lib/Pixel'
import '../styles/eyes.css'

// The 20-20-20 eye break's black screen (shared/eyes.ts): each screen of a computer in a window of its
// own (Eyes.tsx), the page itself in the browser build, and the iPhone's whole screen. It is there to be
// looked away from, so everything on it is small and dim and nothing moves but the seconds; the sound at
// the end is what brings the eyes back.

export function EyeCover({ until, onSkip, hint }: { until: number; onSkip: () => void; hint?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [])
  const left = Math.min(20, Math.max(0, Math.ceil((until - now) / 1000)))
  return (
    <section className="eyes" role="dialog" aria-label="Eye break">
      <div className="eyes-mid">
        <div className="eyes-pet" aria-hidden>{art('pet.tomato.rest') ? <Pixel id="pet.tomato.rest" scale={3} /> : <Pixel id="icon.tomato" scale={3} />}</div>
        <p className="eyes-say">Look at something 20 feet away</p>
        <p className="eyes-left" aria-label={`${left} seconds left`}>{left}</p>
      </div>
      <button type="button" className="eyes-skip" onClick={onSkip}>Skip{hint && <kbd>{hint}</kbd>}</button>
    </section>
  )
}
