import { web } from '../platform'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { animate, motion, useDragControls, useIsPresent, useMotionValue, useMotionValueEvent, useTransform, type HTMLMotionProps, type PanInfo } from 'motion/react'
import { Couch, Flag, Minus, Plus, Tray } from '@phosphor-icons/react'
import { levelSaid, type Ledger, type Level } from '@core/index'
import { art } from '../../renderer/src/lib/art'
import { ArtIcon } from '../../renderer/src/lib/Pixel'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { useLeave } from '../../renderer/src/lib/useLeave'
import { isEnter } from '../../shared/ime'
import { refuse, tap, waiting } from '../feel'
import { comeUp } from '../focus'
import { holdToast } from '../toast'
import { isTopSheet } from '../sheets'
import { rowIn, spring } from './motion'
import { PremiumTag, usePremium } from './Premium'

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

/** What a task's row says to the eye, and the same in words to somebody who hears it. */
export const Said = ({ show, say, icon, className }: { show?: string; say: string; icon?: ReactNode; className?: string }) => (
  <span className={`mark ${className ?? ''}`}><span aria-hidden>{icon}{show}</span><span className="sr-only">{say}, </span></span>
)
/** How much a task matters, first on its row: a small flag with its number. A task with none has none. */
export const LevelFlag = ({ level }: { level: Level | null | undefined }) => (level ? <Said show={String(level)} say={levelSaid(level)} icon={<Flag size={13} weight="fill" />} className={`is-level is-p${level}`} /> : null)

/**
 * A panel from the bottom: the picker, a form, a menu. Done closes it; a form whose own button
 * saves calls it Cancel and gives it `onDone`, so Cancel throws its changes away while a swipe
 * down, a tap outside or Escape (`onClose`) may keep them.
 */
const RISE = { type: 'tween', duration: 0.42, ease: [0.2, 0.9, 0.3, 1] } as const

export function Sheet({ title, label, onClose, onDone, short, action, className, done = 'Done', doneRef, children }: { title: string; label?: string; onClose: () => void; onDone?: () => void; short?: boolean; action?: ReactNode; className?: string; done?: string; doneRef?: Ref<HTMLButtonElement>; children: ReactNode }) {
  // A sheet holds any toast out of sight while it is up, so nothing sits over its buttons; the
  // toast comes back, Undo and all, once the sheets have gone.
  useEffect(() => holdToast(), [])
  // The second tap of a quick double tap that opened it lands on its backdrop: that is no tap outside.
  const born = useRef(0)
  useEffect(() => { born.current = performance.now() }, [])
  const outside = () => { if (performance.now() - born.current > 350) onClose() }
  // A name too long for the head's two lines is written whole at the top of the body, once: the
  // head then says what the sheet is (`label`), or, with none given, keeps the name cut short. It is
  // measured in a hidden copy of the head's title, so the label shown in its place never feeds back.
  const head = useRef<HTMLHeadingElement>(null)
  const measure = useRef<HTMLHeadingElement>(null)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const h = head.current
    const m = measure.current
    if (!h || !m) return
    m.style.width = `${h.clientWidth}px`
    setCut(m.scrollHeight > m.clientHeight + 1)
  }, [title])
  // On the stack of open sheets until its exit begins: only the top one hears Escape.
  const present = useIsPresent()
  const me = useRef<symbol | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!present) return
    const up = comeUp(panel.current!, head.current!)
    me.current = up.id
    return up.gone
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
  const y = useMotionValue<number | string>('100%')
  // A press stops the rise where it is. One that ends without a drag (a tap while it rises, the
  // second tap of a double tap) takes it the rest of the way up; Motion would leave it there, as
  // the rise is in percent until a drag measures it. A drag is told by the finger's travel, as
  // Motion tells it (3 px), not by onDragStart, which comes a frame late: a quick flick can end first.
  const press = (e: React.PointerEvent) => {
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    drag.start(e)
    const move = (m: PointerEvent) => { if (Math.hypot(m.clientX - x0, m.clientY - y0) >= 3) moved = true }
    const up = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (u.type === 'pointerup') move(u)
      const v = y.get()
      if (moved || v === 0 || v === '0%' || v === '0px') return
      void animate(y, typeof v === 'string' && v.endsWith('%') ? '0%' : 0, RISE)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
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
    // What comes in later (a list read from the server, a side turned to) counts as well.
    const mo = new MutationObserver((changes) => {
      for (const c of changes) {
        for (const n of Array.from(c.removedNodes)) if (n instanceof Element) ro.unobserve(n)
        for (const n of Array.from(c.addedNodes)) if (n instanceof Element) ro.observe(n)
      }
      check()
    })
    mo.observe(el, { childList: true })
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
  }, [])
  const fromBody = (e: React.PointerEvent) => {
    const at = e.target as HTMLElement
    if (at.closest('[data-pull]')) return pullFrom(e)
    if (!fits || at.closest('input, textarea, select')) return
    press(e)
  }
  // From a box to type in (`data-pull`, for as long as it has nothing of its own to scroll) only a quick pull down is one:
  // a finger that rests there is after the words.
  const pullFrom = (e: React.PointerEvent) => {
    if ((body.current?.scrollTop ?? 0) > 0) return
    const { clientX: x0, clientY: y0, timeStamp: t0, pointerId } = e
    const over = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', over)
      window.removeEventListener('pointercancel', over)
    }
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return
      const down = m.clientY - y0
      if (m.timeStamp - t0 > 300 || Math.abs(m.clientX - x0) > 10 || down < -6) return over()
      if (down < 8) return
      over()
      drag.start(m)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', over)
    window.addEventListener('pointercancel', over)
  }
  // Pulled past its top a scroll event comes with every frame of the pull: it asks to close once, and
  // again only after the body has been back at rest (a form that would not close stays up).
  const pulled = useRef(false)
  const pull = (top: number) => {
    if (top >= 0) pulled.current = false
    if (top >= -80 || pulled.current || !present) return
    pulled.current = true
    onClose()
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
      <motion.div className="sheet-back" onClick={outside} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
      <motion.div
        ref={panel}
        className={`sheet ${short ? 'short' : ''} ${className ?? ''}`}
        role="dialog"
        // What is behind it is not read out while it is up.
        aria-modal
        aria-label={title}
        style={{ y }}
        initial={{ y: '100%' }}
        // It rises on a curve that moves from its first frame, so the tap is answered at once (a
        // spring from rest barely stirs for its first frames); it leaves on the spring, which
        // carries a flick's speed.
        animate={{ y: 0, transition: RISE }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 420, damping: 40 }}
        drag="y"
        dragControls={drag}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.05, bottom: 0.9 }}
        onDragEnd={release}
      >
        <div className="sheet-head" onPointerDown={press} style={{ touchAction: 'none' }}>
          {web && <div className="key-marks" style={{ position: 'absolute' }} aria-hidden />}
          <i className="sheet-grip" aria-hidden />
          <h2 ref={head}>{cut && label ? label : title}</h2>
          <h2 ref={measure} className="sheet-measure" aria-hidden>{title}</h2>
          {action}
          <motion.button ref={doneRef} type="button" className="btn" data-field={!onDone ? 'close' : undefined} onClick={onDone ?? onClose} whileTap={{ scale: 0.92 }}>{done}</motion.button>
        </div>
        <div
          ref={body}
          className="sheet-body"
          onPointerDown={fromBody}
          onScroll={(e) => pull(e.currentTarget.scrollTop)}
          style={{ touchAction: fits ? 'none' : undefined }}
        >
          {web && <div className="key-marks" style={{ position: 'absolute' }} aria-hidden />}
          {cut && <p className="sheet-title-full">{title}</p>}
          {children}
        </div>
      </motion.div>
    </div>,
    document.body,
  )
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <motion.button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="toggle" onClick={() => { tap(); onChange(!on) }} whileTap={{ scale: 0.92 }}>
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

/** A choice of a few, side by side. */
export function Seg<T extends string | number>({ label, options, value, onChange, 'data-field': field }: { 'data-field'?: string; label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" data-field={field} role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A form's way of saying no: a shake by whole pixels, the refusal's sound and buzz. */
export function nudge(el: HTMLElement | null) {
  refuse()
  if (!el || reduced()) return
  el.animate([{ translate: '0 0' }, { translate: '-8px 0' }, { translate: '7px 0' }, { translate: '-5px 0' }, { translate: '3px 0' }, { translate: '0 0' }], { duration: 320, easing: 'ease-out' })
}

/** Points at a way out: the control swells twice and settles at its size. */
export function pulse(el: HTMLElement | null) {
  if (!el || reduced()) return
  el.animate([{ scale: '1' }, { scale: '1.14' }, { scale: '1' }, { scale: '1.08' }, { scale: '1' }], { duration: 560, easing: 'ease-out' })
}

/** A row with a label on the left and a control on the right, for settings. */
export function SettingRow({ title, sub, knob, words, children }: { title: string; sub?: string; /** Its place, where it may be part of Premium. */ knob?: string; /** What somebody may search Settings for, beside its own name. */ words?: string; children: ReactNode }) {
  const { part, locked } = usePremium(knob)
  return (
    <div className="row" data-setting={words && `${title}, ${words}`}>
      <div className="row-main">
        <span className="row-title">{title}{part && !locked && <PremiumTag />}</span>
        {sub && <span className="row-sub wrap">{sub}</span>}
      </div>
      {locked && part ? <PremiumTag /> : children}
    </div>
  )
}

/**
 * What a sheet is open on. Each opening has its own number, for the sheet's key: one opened while the
 * last still slides away is a new sheet, never the last one back with what was typed in it, or with
 * the first of two taps already given.
 */
export function useOpen<T>(first: T | null = null): [open: { it: T; n: number } | null, show: (it: T) => void, close: () => void] {
  const [open, setOpen] = useState<{ it: T; n: number } | null>(first === null ? null : { it: first, n: 0 })
  const count = useRef(0)
  const show = useCallback((it: T) => setOpen({ it, n: ++count.current }), [])
  const close = useCallback(() => setOpen(null), [])
  return [open, show, close]
}

/** A second tap sooner than this after the first is the same double tap, not the yes. */
export const ARM_MS = 350

/**
 * A button that asks for a second tap before it acts (Delete, then Tap again to delete): whether the
 * first tap came, the question each tap asks (is this the yes?), and a way to start over. A tap less
 * than ARM_MS after the first belongs to the same double tap and does nothing yet; it is answered as
 * the first was, never cheered.
 */
export function useArm(): [armed: boolean, yes: () => boolean, disarm: () => void] {
  const [armed, setArmed] = useState(false)
  const at = useRef<number | null>(null)
  const yes = () => {
    const t = performance.now()
    if (at.current === null) {
      at.current = t
      setArmed(true)
      return false
    }
    if (t - at.current < ARM_MS) {
      waiting()
      return false
    }
    return true
  }
  const disarm = () => {
    at.current = null
    setArmed(false)
  }
  return [armed, yes, disarm]
}

/**
 * What a sheet shows as it leaves: how it looked while it was up, not what its own act just did
 * (an event deleted, a block pinned), which would flash a wrong note as it slides away.
 */
export function useWhileUp<T>(value: T): T {
  const present = useIsPresent()
  const last = useRef(value)
  if (present) last.current = value
  return last.current
}

/** The latest of a thing a sheet shows: a replan or a sync can move or drop it under the open sheet, which keeps showing it. */
export function useLast<T>(live: T | null): T | null {
  const last = useRef(live)
  if (live) last.current = live
  return last.current
}

// ------------------------------------------------------------------ boxes that keep what is typed

type Box = HTMLInputElement | HTMLTextAreaElement
/** A box as tall as what is in it: the words wrap instead of running out of sight. */
function useTall(box: { current: Box | null }, text: string) {
  useLayoutEffect(() => {
    const el = box.current
    if (!(el instanceof HTMLTextAreaElement)) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [box, text])
}

/**
 * A box with something of the account's in it, kept as it is left: on a blur, on Return where one line is
 * all it holds, and as it goes off the page with the cursor still in it. `onKeep` answers false to words it
 * will not take (a title of nothing), and the box shows what it had.
 */
export function Kept({ 'data-field': field, value, onKeep, label, id, className = 'field', placeholder, lines = false, numeric = false, max }: {
  'data-field'?: string; value: string; onKeep: (text: string) => boolean | void; label?: string; id?: string; className?: string; placeholder?: string; lines?: boolean; numeric?: boolean; max?: number
}) {
  const [typed, setTyped] = useState<string | null>(null)
  // What is still to be kept, apart from what shows: a blur and the leaving that follows it keep it once.
  const owed = useRef<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const shown = typed ?? value
  useTall(box, shown)
  // The box goes on showing what was typed until the account has it, so a sheet that slides away with it never flashes the old words.
  useEffect(() => { if (owed.current === null) setTyped(null) }, [value])
  const keep = () => {
    const v = owed.current
    owed.current = null
    if (v !== null && v !== value && onKeep(v) === false) setTyped(null)
  }
  useLeave(keep)
  const props = {
    'data-field': field, id, className, placeholder, maxLength: max, 'aria-label': label, value: shown, autoComplete: 'off', onBlur: keep,
    onChange: (e: { target: { value: string } }) => {
      const v = numeric ? e.target.value.replace(/[^0-9]/g, '').slice(0, 4) : e.target.value
      owed.current = v
      setTyped(v)
    },
    onKeyDown: (e: ReactKeyboardEvent<Box>) => {
      if (lines || !isEnter(e)) return
      e.preventDefault()
      e.currentTarget.blur()
    },
  }
  return numeric
    ? <input {...props} inputMode="numeric" enterKeyHint="done" />
    : <textarea {...props} ref={box} rows={1} enterKeyHint={lines ? undefined : 'done'} />
}

/** The empty line at the foot of a list: Return adds what is in it and stays for the next one, and so does leaving it. */
export function AddLine({ label, placeholder, onAdd, onPaste, 'data-field': field }: { 'data-field'?: string; label: string; placeholder: string; onAdd: (text: string) => void; onPaste?: (text: string) => boolean }) {
  const [text, setText] = useState('')
  const owed = useRef('')
  const add = () => {
    const v = owed.current.trim()
    owed.current = ''
    setText('')
    if (v) onAdd(v)
  }
  useLeave(add)
  return (
    <label className="row add-line" data-field={field}>
      <Plus size={16} aria-hidden />
      <input
        value={text} aria-label={label} placeholder={placeholder} maxLength={160} enterKeyHint="next" autoComplete="off" onBlur={add}
        onChange={(e) => { owed.current = e.target.value; setText(e.target.value) }}
        onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); add() } }}
        onPaste={(e) => { if (onPaste?.(e.clipboardData.getData('text'))) e.preventDefault() }}
      />
    </label>
  )
}

// ------------------------------------------------------------------ a row that is swiped

/** What a row pulled to the left has under it. */
export interface RowAct { label: string; icon: ReactNode; act: () => void; tone?: 'go' | 'danger' }
/** Each of them is this wide. */
const ACT_W = 78
/** Pulled right this far, or flicked, it does what is written there. */
const PULL_PX = 84
/** A tap this soon after a swipe ended is the swipe's own release, not a tap. */
const AFTER_SWIPE_MS = 400
/** The one row that stands open: another one pulled, a scroll or a tap elsewhere shuts it. */
let shutOpen: (() => void) | null = null

/**
 * A row of a list that can be swiped, as a phone's lists are: to the right it does one thing as it is let go,
 * to the left it opens on a few. What it does is on its sheet too, for whoever has no finger for a swipe, so
 * what lies under it is out of VoiceOver's way until it is open. A finger that goes up or down scrolls: Motion's
 * direction lock decides, once, by the first few points.
 */
export function SwipeRow({ i = 0, right, acts, className = '', style, still = false, children }: { i?: number; right?: RowAct; acts: RowAct[]; className?: string; style?: CSSProperties; /** Carried up or down just now (HoldList.tsx): it does not go sideways as well. */ still?: boolean; children: ReactNode }) {
  const x = useMotionValue(0)
  const room = acts.length * ACT_W
  const [open, setOpen] = useState(false)
  // Far enough to do it as it is let go: said by the colour behind it and a tick in the hand.
  const [ripe, setRipe] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // Which way this touch went: the click that ends a swipe comes before Motion says that the drag is over.
  const axis = useRef<'x' | 'y' | null>(null)
  const swiped = useRef(-Infinity)
  const underRight = useTransform(x, (v) => (v > 0 ? 1 : 0))
  const underLeft = useTransform(x, (v) => (v < 0 ? 1 : 0))
  useMotionValueEvent(x, 'change', (v) => {
    const now = !!right && v >= PULL_PX
    if (now === ripe) return
    if (now) tap()
    setRipe(now)
  })
  const settle = (to: number) => void animate(x, to, spring)
  const shut = useRef(() => {})
  shut.current = () => {
    setOpen(false)
    settle(0)
  }
  useEffect(() => {
    if (!open) return
    const me = () => shut.current()
    shutOpen?.()
    shutOpen = me
    const away = (e: Event) => { if (e.type === 'scroll' || !box.current?.contains(e.target as Node)) me() }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('scroll', away, true)
    return () => {
      if (shutOpen === me) shutOpen = null
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('scroll', away, true)
    }
  }, [open])
  // Brought back by Undo while it was still folding shut, it is the same row and stands where it was let go.
  const present = useIsPresent()
  useEffect(() => { if (present) x.set(0) }, [present, x])
  // The swipe this same touch might have become ends as the row is lifted, before the finger moves it: Motion goes on with
  // one it has begun, and would take the way the row is carried for a jump of its own to make good.
  const hands = useDragControls()
  useLayoutEffect(() => {
    if (!still) return
    hands.cancel()
    x.set(0)
  }, [still, x, hands])
  const pulled = (a: RowAct) => {
    setOpen(false)
    a.act()
    // One that stays on the list after all (the act was refused) slides back.
    setTimeout(() => { if (box.current?.isConnected) settle(0) }, 450)
  }
  const release = (_: unknown, info: PanInfo) => {
    if (axis.current === 'x') swiped.current = performance.now()
    const v = info.velocity.x
    const at = x.get()
    if (right && (at >= PULL_PX || (v > 700 && at > 36))) {
      void animate(x, box.current?.clientWidth ?? 400, { duration: 0.16, ease: 'easeOut' })
      return pulled(right)
    }
    const stay = room > 0 && v < 420 && (at < -room / 2 || (v < -420 && at < -20))
    setOpen(stay)
    settle(stay ? -room : 0)
  }
  return (
    <motion.div ref={box} className={`swipe ${className}`} style={style} {...(rowIn(i) as HTMLMotionProps<'div'>)} whileTap={undefined}>
      {right && <motion.span className={`swipe-right ${ripe ? 'is-ripe' : ''}`} style={{ opacity: underRight }} aria-hidden>{right.icon}{right.label}</motion.span>}
      {acts.length > 0 && (
        <motion.span className="swipe-acts" style={{ opacity: underLeft, width: room }} inert={!open}>
          {acts.map((a) => <button key={a.label} type="button" className={a.tone ? `is-${a.tone}` : undefined} onClick={() => { shut.current(); a.act() }}>{a.icon}{a.label}</button>)}
        </motion.span>
      )}
      <motion.div
        className="swipe-face"
        style={{ x }}
        drag={still ? false : 'x'}
        dragControls={hands}
        dragDirectionLock
        dragMomentum={false}
        dragConstraints={{ left: -room, right: 0 }}
        dragElastic={{ left: 0.12, right: right ? 0.92 : 0.06 }}
        onPointerDownCapture={() => { axis.current = null }}
        onDirectionLock={(a) => { axis.current = a }}
        onDragEnd={release}
        // A tap on an open row shuts it, and the click that ends a swipe is no tap at all.
        onClickCapture={(e) => {
          const swipe = axis.current === 'x' || performance.now() - swiped.current < AFTER_SWIPE_MS
          if (!open && !swipe) return
          e.preventDefault()
          e.stopPropagation()
          if (open && !swipe) shut.current()
        }}
      >
        {children}
      </motion.div>
    </motion.div>
  )
}
