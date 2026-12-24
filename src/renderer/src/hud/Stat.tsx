import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { REST_COLOR } from '../../../shared/impact'
import { STAT, TOMATO, type Side } from '../../../shared/pet'
import { BAND, DISC } from './eyeArt'
import '../styles/stat.css'

// Stats of yours, as a game shows a character's (MAYOR-91): each a black disc with what it is in its middle and a thick
// bar bent round it, which runs out against the clock. The eye break's is the first (EyeMeter.tsx); another one is a
// Stat with a core of its own, beside it in the same row. Never a number.

/** A step longer than this is no running down: it sweeps there. */
const JUMP = 0.03
/** The middle of the bar, and more than its width: its uneven edges are cut out of this. */
const R = 41
const WIDTH = 15

/** The row of them over the tomato, on its own and not part of it: the first one over its middle, the next toward the sign. */
export function Stats({ side, children }: { side: Side; children: ReactNode }) {
  return (
    <div className="hud-stats" style={{ [side]: (TOMATO - STAT.size) / 2, bottom: TOMATO + STAT.over, gap: STAT.gap, flexDirection: side === 'right' ? 'row-reverse' : 'row' }}>
      {children}
    </div>
  )
}

/**
 * `level`: how full, 0 to 1. `glides`: it is looked at again every so many ms while it fills, so it moves on in that
 * time. `bare`: no disc, in the colour of the words round it. `says`: what it says to somebody who cannot see it.
 * Its core, the children, stands in the middle in the bar's colour.
 */
export function Stat({ level, glides = 0, size = STAT.size, bare = false, how, says, children }: { level: number; glides?: number; size?: number; bare?: boolean; how: string; says: string; children: ReactNode }) {
  const id = `bar${useId().replace(/\W/g, '')}`
  const still = useReducedMotion()
  const bar = useRef<SVGCircleElement>(null)
  const was = useRef(level)
  useLayoutEffect(() => {
    const from = was.current
    was.current = level
    const jump = Math.abs(level - from) > JUMP
    if (still || from === level || !(jump || glides)) return
    bar.current?.animate([{ strokeDashoffset: 1 - from }, { strokeDashoffset: 1 - level }], jump ? { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' } : { duration: glides, easing: 'linear' })
  }, [level, glides, still])
  return (
    <span className={`hud-stat ${how} ${bare ? 'is-bare' : ''}`} style={{ width: size, height: size, '--rest': REST_COLOR } as CSSProperties} role="img" aria-label={says}>
      <svg viewBox="-52 -52 104 104" width={size} height={size} aria-hidden>
        <mask id={id} maskUnits="userSpaceOnUse" x={-52} y={-52} width={104} height={104}>
          <circle ref={bar} r={R} fill="none" stroke="#fff" strokeWidth={WIDTH} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - level} transform="rotate(-90)" />
        </mask>
        {!bare && <path d={DISC} className="hud-stat-disc" />}
        <path d={BAND} className="hud-stat-track" />
        {/* All of it without a mask, or its two ends would show as a hair where they meet. */}
        {level > 0 && <path d={BAND} className="hud-stat-bar" mask={level < 1 || glides ? `url(#${id})` : undefined} />}
      </svg>
      <span className="hud-stat-core" aria-hidden>{children}</span>
    </span>
  )
}
