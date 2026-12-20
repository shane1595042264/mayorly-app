import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion, useDragControls, useIsPresent, type PanInfo } from 'motion/react'
import { Couch, Minus, Plus, Tray } from '@phosphor-icons/react'
import type { Ledger } from '@core/index'
import { art } from '../../renderer/src/lib/art'
import { ArtIcon } from '../../renderer/src/lib/Pixel'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { tap } from '../feel'
import { dismissToast } from '../toast'
import { isTopSheet, sheetClosed, sheetOpened } from '../sheets'

/** The founder's 16px drawings, only ever at whole multiples. */
export function Tomato({ scale = 1 }: { scale?: number }) {
  return <img className="px" src={art('icon.tomato')} width={16 * scale} height={16 * scale} alt="" />
}
export function Coin({ scale = 1 }: { scale?: number }) {
  return <img className="px" src={art('icon.coin')} width={16 * scale} height={16 * scale} alt="" />
}

/** The couch wherever leisure shows: the founder's icon.couch at the whole scale nearest `size`, else Phosphor's. */
export function CouchArt({ size = 16 }: { size?: number }) {
  return <ArtIcon id="icon.couch" size={size} fallback={<Couch size={size} />} />
}

/** The tray of entries not filed yet: the founder's mail tray (prop1x1.mailtray), else Phosphor's. */
export function TrayArt({ size = 16 }: { size?: number }) {
  return <ArtIcon id="prop1x1.mailtray" size={size} fallback={<Tray size={size} />} />
}

export function LedgerDot({ ledger }: { ledger: Ledger | null | undefined }) {
  return <i className="dot" style={ledger ? { background: THEME_COLORS[ledger.theme ?? 'amber'] } : undefined} aria-hidden />
}

/**
 * A panel from the bottom: the picker, a form, a menu. Done closes it; a form whose own button
 * saves calls it Cancel and gives it `onDone`, so Cancel throws its changes away while a swipe
 * down, a tap outside or Escape (`onClose`) may keep them.
 */
export function Sheet({ title, onClose, onDone, short, action, className, done = 'Done', children }: { title: string; onClose: () => void; onDone?: () => void; short?: boolean; action?: ReactNode; className?: string; done?: string; children: ReactNode }) {
  // A sheet opening sends any toast away, so nothing ever sits over a sheet's buttons.
  useEffect(() => dismissToast(), [])
  // On the stack of open sheets until its exit begins: only the top one hears Escape.
  const present = useIsPresent()
  const me = useRef<symbol | null>(null)
  useEffect(() => {
    if (!present) return
    const id = sheetOpened()
    me.current = id
    return () => sheetClosed(id)
  }, [present])
  useEffect(() => {
    // A search field with something in it takes the first Escape to empty itself.
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLInputElement | null
      if (e.key !== 'Escape' || e.defaultPrevented || (t?.dataset?.escClears !== undefined && t.value)) return
      if (!me.current || !isTopSheet(me.current)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // Pulled down by its head far enough, or flicked, it goes; otherwise it springs back.
  const drag = useDragControls()
  // The body drags the sheet too when it has nothing to scroll, as an iOS sheet does; a body that
  // scrolls keeps its scrolling, and on the phone pulling it past its top (the rubber band) closes it.
  const body = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(true)
  useEffect(() => {
    const el = body.current
    if (!el) return
    const check = () => setFits(el.scrollHeight <= el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    for (const c of Array.from(el.children)) ro.observe(c)
    return () => ro.disconnect()
  }, [])
  const fromBody = (e: React.PointerEvent) => {
    if (!fits || (e.target as HTMLElement).closest('input, textarea, select')) return
    drag.start(e)
  }
  const release = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 650) onClose()
  }
  // Drawn at the root of the page, so a sheet opened inside a screen never moves with that
  // screen when the tab changes; it slides down where it is. Its backdrop and panel are one layer,
  // so a sheet opened over another (feedback over Settings) dims and covers all of the one below.
  return createPortal(
    // A sheet on its way out takes no more taps: they go to what it uncovers.
    <div className="sheet-layer" style={present ? undefined : { pointerEvents: 'none' }}>
      <motion.div className="sheet-back" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
      <motion.div
        className={`sheet ${short ? 'short' : ''} ${className ?? ''}`}
        role="dialog"
        aria-label={title}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 420, damping: 40 }}
        drag="y"
        dragControls={drag}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.05, bottom: 0.9 }}
        onDragEnd={release}
      >
        <div className="sheet-head" onPointerDown={(e) => drag.start(e)} style={{ touchAction: 'none' }}>
          <i className="sheet-grip" aria-hidden />
          <h2>{title}</h2>
          {action}
          <motion.button type="button" className="btn" onClick={onDone ?? onClose} whileTap={{ scale: 0.92 }}>{done}</motion.button>
        </div>
        <div
          ref={body}
          className="sheet-body"
          onPointerDown={fromBody}
          onScroll={(e) => { if (e.currentTarget.scrollTop < -80) onClose() }}
          style={{ touchAction: fits ? 'none' : undefined }}
        >
          {children}
        </div>
      </motion.div>
    </div>,
    document.body,
  )
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <motion.button type="button" role="switch" aria-checked={on} aria-label={label} className="toggle" onClick={() => { tap(); onChange(!on) }} whileTap={{ scale: 0.92 }}>
      <motion.i className="toggle-knob" layout transition={{ type: 'spring', stiffness: 700, damping: 32 }} />
    </motion.button>
  )
}

export function Stepper({ value, min, max, step = 1, unit, onChange, label }: { value: number; min: number; max: number; step?: number; unit?: string; onChange: (n: number) => void; label: string }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <motion.button type="button" aria-label={`Less ${label}`} disabled={value <= min} whileTap={{ scale: 0.82 }} onClick={() => { tap(); onChange(Math.max(min, value - step)) }}><Minus size={16} /></motion.button>
      <span><motion.span key={value} style={{ display: 'inline-block' }} initial={{ y: -6, opacity: 0.35 }} animate={{ y: 0, opacity: 1 }}>{value}</motion.span>{unit ? ` ${unit}` : ''}</span>
      <motion.button type="button" aria-label={`More ${label}`} disabled={value >= max} whileTap={{ scale: 0.82 }} onClick={() => { tap(); onChange(Math.min(max, value + step)) }}><Plus size={16} /></motion.button>
    </span>
  )
}

/** A row with a label on the left and a control on the right, for settings. */
export function SettingRow({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-main">
        <span className="row-title">{title}</span>
        {sub && <span className="row-sub wrap">{sub}</span>}
      </div>
      {children}
    </div>
  )
}
