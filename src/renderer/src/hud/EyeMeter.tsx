import { useLayoutEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { ringAt, type EyeRing } from '../../../shared/eyes'
import { STAT } from '../../../shared/pet'
import { art, type ArtId } from '../lib/art'
import { Pixel } from '../lib/Pixel'
import { EYE_DUE, EYE_LOW, EYE_OPEN } from './eyeArt'
import { Stat } from './Stat'

// How rested the eyes are (shared/eyes.ts, MAYOR-84), as a stat of yours over the tomato (MAYOR-91): the bar runs out over
// 20 minutes at the screen, and any rest fills it in 20 seconds, the black one of an eye break among them. In its last
// two minutes the lid comes down; empty, the eye has an X for a pupil and breathes a few times: a break is due and
// waits for its moment. Never a number.

/** Looks again this often: while it fills, and while it drains, when half a pixel of it goes in three seconds. */
const FILL_MS = 250
const DRAIN_MS = 3000
/** The last two minutes. */
const LOW = 0.1

/** How full it is now, on steps the eye can tell apart, so nothing is drawn again for less. */
const levelOf = (r: EyeRing) => Math.round(ringAt(r, Date.now()) * 400) / 400

/** The founder's own eye, once there is one: the look it has now, where that one is drawn too. */
export function eyeDrawn(look: 'open' | 'low' | 'due' | 'rest'): ArtId | null {
  if (!art('icon.eye')) return null
  return look !== 'open' && art(`icon.eye.${look}`) ? `icon.eye.${look}` : 'icon.eye'
}

/** Looked at in its own time only: whatever else draws the page again meanwhile must not move it, or it would leap and creep. */
function useLevel(r: EyeRing): number {
  const [level, set] = useState(() => levelOf(r))
  useLayoutEffect(() => {
    const look = () => {
      const full = levelOf(r)
      set(full)
      if (r.rate > 0 ? full >= 1 : r.rate === 0 || full <= 0) clearInterval(id)
    }
    const id = setInterval(look, r.rate > 0 ? FILL_MS : DRAIN_MS)
    look()
    return () => clearInterval(id)
  }, [r])
  return level
}

/** `size`: across. `bare`: in the colour of the words it stands among, with no disc. */
export function EyeMeter({ ring, size = STAT.size, bare = false }: { ring: EyeRing; size?: number; bare?: boolean }) {
  const level = useLevel(ring)
  const fills = ring.rate > 0
  const due = level <= 0 && !fills
  const low = !due && !fills && level <= LOW
  const how = due ? 'is-due' : fills && level < 1 ? 'is-filling' : low ? 'is-low' : ring.rate === 0 ? 'is-still' : ''
  const shape = due ? EYE_DUE : low ? EYE_LOW : EYE_OPEN
  const drawn = eyeDrawn(due ? 'due' : low ? 'low' : fills ? 'rest' : 'open')

  // It shuts for a moment as its look changes, and as it is full again. Once, and by itself: nothing goes on moving.
  const eye = useRef<SVGSVGElement>(null)
  const still = useReducedMotion()
  const rested = fills && level >= 1
  const was = useRef({ shape, rested })
  useLayoutEffect(() => {
    const before = was.current
    was.current = { shape, rested }
    if (still || (before.shape === shape && (before.rested || !rested))) return
    eye.current?.animate([{ transform: 'scaleY(0.08)' }, { transform: 'scaleY(1.12)', offset: 0.6 }, { transform: 'scaleY(1)' }], { duration: 260, easing: 'ease-out' })
  }, [shape, rested, still])

  return (
    <Stat level={level} glides={fills ? FILL_MS : 0} size={size} bare={bare} how={how} says={due ? 'Eyes: a break is due' : fills ? 'Eyes: resting' : low ? 'Eyes: a break is near' : 'Eyes: rested'}>
      {/* His own at the largest whole scale the disc has room for, and at any size of the HUD, as the tomato under it. */}
      {drawn ? <Pixel id={drawn} scale={Math.max(1, Math.floor((size * 0.62) / 16))} /> : <svg ref={eye} viewBox="-52 -52 104 104" width={size} height={size}><path d={shape} /></svg>}
    </Stat>
  )
}
