import { useCallback, useEffect, useRef, useState } from 'react'
import { RUN, WAYS, carryStep, type Carry, type Point } from '../../../shared/pet'
import { bridge } from '../bridge'
import { petDrawn } from './PetSprite'

/**
 * Which way the tomato runs while it is carried, and which way it looks at a pointer near it. The shell
 * knows where the pointer is, and on a Mac where the window goes (it is the window that is dragged);
 * elsewhere the page drags the tomato itself and says each point of the way here (`carried`).
 */
export function usePetWay(dragging: boolean) {
  const [run, setRun] = useState<number | null>(null)
  const [look, setLook] = useState<number | null>(null)
  const side = useRef<'left' | 'right'>('right')
  const carry = useRef<Carry | null>(null)
  const timer = useRef(0)

  const went = useCallback((way: number) => {
    const name = WAYS[way]!
    if (name.includes('left')) side.current = 'left'
    if (name.includes('right')) side.current = 'right'
    setRun(way)
    window.clearTimeout(timer.current)
    // Not a step further: it is held where it is.
    timer.current = window.setTimeout(() => setRun(null), RUN.stillMs)
  }, [])

  const carried = useCallback((p: Point) => {
    const next = carryStep(carry.current, p)
    if (next !== carry.current && next.way !== null) went(next.way)
    carry.current = next
  }, [went])

  useEffect(() => {
    if (dragging) return
    carry.current = null
    window.clearTimeout(timer.current)
    setRun(null)
  }, [dragging])

  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => bridge.onPetWay((w) => {
    if (w.run !== undefined) went(w.run)
    // Nothing is drawn again for a look nobody has drawn.
    if (w.look !== undefined) setLook(petDrawn('look') ? w.look : null)
  }), [went])

  return { run, look, side: side.current, carried }
}
