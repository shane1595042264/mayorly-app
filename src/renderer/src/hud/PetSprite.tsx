import { useEffect, useRef } from 'react'
import { art, specOf, type ArtId } from '../lib/art'
import { frameAt, type After, type PetState } from './petMoves'

// The founder's drawings of the pet (mayorly-assets: pet.tomato.*; which one shows is petMoves.ts).
// Each frame is a 24x24 canvas with the 16x16 tomato in its middle at (4,4), shown at 3x and centred
// on the 48 px tomato, so the tomato never moves between states and anything drawn round it spreads
// evenly. One not drawn yet is null here, and the pet shows the plain tomato as before.

export const petArt = (state: PetState): ArtId => `pet.tomato.${state}`

/** Whether the founder has drawn this one. */
export const petDrawn = (state: PetState): boolean => !!art(petArt(state))

interface Props {
  state: PetState
  /** What it does after three rounds (petMoves.ts). */
  after?: After
  /** This frame alone, held. */
  frame?: number
  scale?: number
  /** A play that ends has ended. */
  onOver?: () => void
}

/**
 * The drawing for a state, centred on the tomato's 48 px box (`.pet-art`), or null while not drawn. A
 * timer turns its frames, set for the next turn alone and for none once it stands still: a CSS
 * animation, stepped or not, wakes the page at every refresh of the screen, all day.
 */
export function PetSprite({ state, after = 'loop', frame, scale = 3, onOver }: Props) {
  const el = useRef<HTMLSpanElement>(null)
  const over = useRef(onOver)
  over.current = onOver
  const id = petArt(state)
  const url = art(id)
  const s = specOf(id)
  const k = Math.max(1, Math.round(scale))
  const h = s.h * k
  const held = frame === undefined ? 0 : Math.min(frame, s.frames - 1)
  useEffect(() => {
    if (!url || frame !== undefined) return
    const ms = specOf(id).ms ?? [1000]
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still && after !== 'end') return
    const from = performance.now()
    let timer = 0
    const turn = () => {
      const now = frameAt(ms, after, performance.now() - from)
      if (now.frame === null) return over.current?.()
      if (el.current && !still) el.current.style.backgroundPositionY = `${-now.frame * h}px`
      if (now.left !== null) timer = window.setTimeout(turn, Math.max(16, Math.ceil(now.left)))
    }
    turn()
    return () => window.clearTimeout(timer)
  }, [id, url, after, frame, h])
  if (!url) return null
  // Whole art pixels from the tomato's corner, so the canvas lands on the same grid as the tomato it
  // replaces: (16 - 24) / 2 = 4 art pixels up and left, 12 px at 3x.
  return (
    <span
      ref={el}
      className="px px-anim pet-art"
      aria-hidden
      style={{
        left: Math.floor((16 - s.w) / 2) * k,
        top: Math.floor((16 - s.h) / 2) * k,
        width: s.w * k,
        height: h,
        backgroundImage: `url("${url}")`,
        backgroundSize: `${s.w * k}px ${h * s.frames}px`,
        backgroundPosition: `0 ${-held * h}px`,
      }}
    />
  )
}
