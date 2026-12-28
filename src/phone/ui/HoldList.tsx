import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { AnimatePresence } from 'motion/react'
import { clack, lift, tap, waiting } from '../feel'
import { movedTo, overAt, pace, restsAt, wayOf, type Stood } from '../hold'
import { reduced } from './parts'

/** Held this long without going anywhere, a row is lifted; a scroll, a swipe or a tap is over or under way before. */
const HOLD_MS = 360
/** A finger that went this far was not holding. */
const SLIP_PX = 8
const SETTLE_MS = 180

/**
 * A list whose rows are held and carried to another place, as iOS has it: the row held comes up, the others make way as
 * it passes them, the page goes along at its edges, and it is put down where it was let go. Where it stands is changed
 * once, as it lands. The rows are moved by hand meanwhile, never by React: a list of a hundred is drawn no more than it was.
 *
 * It is for a finger alone. What it does is on each task's sheet too (First, Earlier, Later, Last), for whoever has none.
 * `fixed`: a row that is passed like any other and is never lifted itself, a heading. `onMove` has the rows as they stand
 * then, for a list where the place says more than which one it was put down over.
 */
export function HoldList({ ids, fixed, className = '', onMove, row }: { ids: string[]; fixed?: (id: string) => boolean; className?: string; onMove: (id: string, over: string, rows: string[]) => void; row: (id: string, i: number, still: boolean) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<string | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const dropped = useRef(-Infinity)
  const live = useRef({ ids, fixed, onMove })
  live.current = { ids, fixed, onMove }

  // The page must not scroll under a row that is carried, and only a listener that says it is not passive may say so.
  const carrying = useRef(false)
  useEffect(() => {
    const el = box.current!
    const keep = (e: TouchEvent) => { if (carrying.current && e.cancelable) e.preventDefault() }
    el.addEventListener('touchmove', keep, { passive: false })
    return () => {
      el.removeEventListener('touchmove', keep)
      stop.current?.()
    }
  }, [])
  // Another list under the finger (a sync, a task put back): the places it was measured by are no more.
  const list = ids.join()
  useEffect(() => () => stop.current?.(), [list])

  const down = useCallback((e: ReactPointerEvent) => {
    const from = (e.target as HTMLElement).closest<HTMLElement>('[data-hold]')
    if (!from || stop.current || !e.isPrimary || e.button !== 0 || (e.target as HTMLElement).closest('.swipe-acts')) return
    if (live.current.ids.length < 2 || live.current.fixed?.(from.dataset.hold!)) return
    const { clientX: x0, clientY: y0 } = e
    const waits = window.setTimeout(() => begin(), HOLD_MS)
    let end = () => {}
    const slipped = (m: PointerEvent) => { if (Math.hypot(m.clientX - x0, m.clientY - y0) > SLIP_PX) stop.current?.() }
    const off = () => {
      window.clearTimeout(waits)
      for (const t of ['pointerup', 'pointercancel'] as const) window.removeEventListener(t, off)
      window.removeEventListener('pointermove', slipped)
      stop.current = null
      end()
    }
    stop.current = off
    window.addEventListener('pointermove', slipped)
    window.addEventListener('pointerup', off)
    window.addEventListener('pointercancel', off)

    const begin = () => {
      window.removeEventListener('pointermove', slipped)
      window.removeEventListener('pointerup', off)
      const el = box.current
      const id = from.dataset.hold!
      const { ids } = live.current
      const rows = ids.map((x) => el?.querySelector<HTMLElement>(`[data-hold="${CSS.escape(x)}"]`))
      const at = ids.indexOf(id)
      if (!el || at < 0 || rows.some((r) => !r)) return off()
      const stood: Stood[] = rows.map((r) => ({ top: r!.offsetTop, height: r!.offsetHeight }))
      const last = stood[stood.length - 1]
      const [least, most] = [stood[0].top - stood[at].top, last.top + last.height - stood[at].top - stood[at].height]
      const screen = el.closest<HTMLElement>('.screen, .sheet-body')
      const scrolled = screen?.scrollTop ?? 0
      let y = y0
      let to = at
      let frame = 0
      carrying.current = true
      setHeld(id)
      from.classList.add('is-lifted')
      el.classList.add('is-carrying')
      lift()

      const place = () => {
        // As far as the list goes and no farther, the way the page has moved under the finger with it.
        const dy = Math.max(least, Math.min(most, y - y0 + (screen?.scrollTop ?? 0) - scrolled))
        from.style.translate = `0 ${dy}px`
        const over = overAt(stood, at, dy)
        if (over === to) return
        to = over
        clack()
        rows.forEach((r, i) => { if (i !== at) r!.style.translate = `0 ${wayOf(stood, at, to, i)}px` })
      }
      const go = () => {
        if (screen) {
          const r = screen.getBoundingClientRect()
          const by = pace(y, r.top, r.bottom)
          const was = screen.scrollTop
          if (by) screen.scrollTop = was + by
          if (screen.scrollTop !== was) place()
        }
        frame = requestAnimationFrame(go)
      }
      frame = requestAnimationFrame(go)
      const move = (m: PointerEvent) => {
        y = m.clientY
        place()
      }
      const clean = () => {
        for (const r of rows) r!.style.translate = ''
        from.classList.remove('is-lifted')
        el.classList.remove('is-carrying')
      }
      const letGo = () => {
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', back)
        carrying.current = false
        dropped.current = performance.now()
      }
      // Whatever takes it away before it is down leaves the list as it was.
      end = () => {
        letGo()
        clean()
        setHeld(null)
      }
      const back = () => stop.current?.()
      const up = () => {
        letGo()
        tap()
        // Held and put back is no tap on the row: nothing is thrown for it (juice.ts).
        waiting()
        const settle = from.animate([{ translate: from.style.translate || '0 0' }, { translate: `0 ${restsAt(stood, at, to)}px` }], { duration: reduced() ? 1 : SETTLE_MS, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)', fill: 'forwards' })
        end = () => {
          settle.cancel()
          clean()
          setHeld(null)
        }
        settle.onfinish = () => {
          const { ids, onMove } = live.current
          // The new order and the rows' own places in one frame, or they would be seen going back first. What a sync has
          // changed meanwhile has stopped this already.
          if (to !== at) flushSync(() => onMove(id, ids[to], movedTo(ids, at, to)))
          stop.current?.()
        }
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', back)
    }
  }, [])

  return (
    <div
      ref={box}
      className={`list hold-list ${className}`}
      onPointerDown={down}
      onContextMenu={(e) => { if (stop.current) e.preventDefault() }}
      onClickCapture={(e) => {
        // The click that ends a hold is no tap on what was held.
        if (performance.now() - dropped.current > 400) return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <AnimatePresence initial={false}>
        {ids.map((id, i) => <div key={id} className={`hold-row ${fixed?.(id) ? 'is-fixed' : ''}`} data-hold={id}>{row(id, i, held === id)}</div>)}
      </AnimatePresence>
    </div>
  )
}
