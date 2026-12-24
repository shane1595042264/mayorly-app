import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Eye } from '@phosphor-icons/react'
import { useReducedMotion } from 'motion/react'
import { ringAt, type EyeRing } from '../../../shared/eyes'
import { REST_COLOR } from '../../../shared/impact'
import { EYE_RING } from '../../../shared/pet'
import { ArtIcon } from '../lib/Pixel'
import '../styles/eyemeter.css'

// How rested the eyes are (shared/eyes.ts, MAYOR-84): a bar bent into a ring round the tomato, with an eye at
// its top. It drains over 20 minutes at the screen, and any rest fills it in 20 seconds, the black one of an
// eye break among them. Empty, the eye breathes a few times: a break is due and waits for its moment. Never a number.

/** Looks again this often: while it fills, and while it drains, when half a pixel of it goes in three seconds. */
const FILL_MS = 250
const DRAIN_MS = 3000
/** A step longer than this is no draining: three minutes away filled it, or a break. It sweeps there. */
const JUMP = 0.03
/** The last two minutes. */
const LOW = 0.1
/** What of its box an eye takes, top and bottom: where its level stands. */
const LID = 24

/** How full it is now, on steps the eye can tell apart, so nothing is drawn again for less. */
const levelOf = (r: EyeRing) => Math.round(ringAt(r, Date.now()) * 400) / 400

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

/**
 * Centred on the box it is in, which has a position of its own. `r`: the middle of the bar from there. `mini`: the eye in
 * the middle of a small ring, where there is no tomato.
 */
export function EyeMeter({ ring, r, bar = 3, eye = 14, mini = false }: { ring: EyeRing; r: number; bar?: number; eye?: number; mini?: boolean }) {
  const level = useLevel(ring)
  const still = useReducedMotion()
  const left = useRef<SVGGElement>(null)
  const was = useRef(level)
  useLayoutEffect(() => {
    const from = was.current
    was.current = level
    const jump = Math.abs(level - from) > JUMP
    if (still || from === level || !(jump || ring.rate > 0)) return
    left.current?.animate([{ strokeDashoffset: 1 - from }, { strokeDashoffset: 1 - level }], jump ? { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' } : { duration: FILL_MS, easing: 'linear' })
  }, [level, ring, still])

  // The bar leaves room for the eye at its top, and runs from its right side round to its left.
  const gap = mini ? 0 : Math.asin(Math.min(1, (eye / 2 + 3) / r))
  const x = Math.sin(gap) * r
  const y = -Math.cos(gap) * r
  const path = mini ? `M0 ${-r}A${r} ${r} 0 1 1 -0.01 ${-r}` : `M${x} ${y}A${r} ${r} 0 1 1 ${-x} ${y}`
  const half = r + bar / 2 + EYE_RING.band
  const how = level <= 0 && ring.rate <= 0 ? 'is-due' : ring.rate > 0 ? 'is-filling' : level <= LOW ? 'is-low' : ring.rate === 0 ? 'is-still' : ''
  return (
    <span className={`eye-meter ${how} ${mini ? 'is-mini' : ''}`} style={{ '--eye-rest': REST_COLOR } as CSSProperties} aria-hidden>
      <svg width={half * 2} height={half * 2} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`} style={{ left: -half, top: -half }}>
        <path d={path} className="eye-groove" strokeWidth={bar} />
        <g ref={left} strokeDasharray="1 1" strokeDashoffset={1 - level} style={level <= 0 ? { visibility: 'hidden' } : undefined}>
          <path d={path} className="eye-band" strokeWidth={bar + 2 * EYE_RING.band} pathLength={1} />
          <path d={path} className="eye-arc" strokeWidth={bar} pathLength={1} />
        </g>
      </svg>
      <span className="eye-mark" style={{ width: eye, height: eye, left: -eye / 2, top: (mini ? 0 : -r) - eye / 2 }}>
        <span className="eye-lids"><ArtIcon id="icon.eye" size={eye} fallback={<Eye size={eye} weight="bold" />} /></span>
        <span className="eye-level" style={{ clipPath: `inset(${LID + (100 - 2 * LID) * (1 - level)}% 0 0 0)` }}><ArtIcon id="icon.eye" size={eye} fallback={<Eye size={eye} weight="fill" />} /></span>
      </span>
    </span>
  )
}
