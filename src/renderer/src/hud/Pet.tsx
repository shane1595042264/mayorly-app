import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, MicrophoneSlash } from '@phosphor-icons/react'
import { AnimatePresence, motion, useReducedMotion, type TransformProperties } from 'motion/react'
import { afterRest, blockView, clock, clockText, dayStats, DEFAULT_HOTKEYS, nextBlock, todayFrom, switchTarget, taskTomatoes, thereNow, tomatoLabel, type MayorlyState } from '@core/index'
import type { UiMode, VoiceLight } from '../../../shared/bridge'
import type { EyeRing } from '../../../shared/eyes'
import { keyCostWords, type KeyCost } from '../../../shared/admin'
import { INSET, anchorInBox, captionBox, dragScale, linesUnder, lineBox, petBox, petFoot, type Point, type Rect } from '../../../shared/pet'
import { barWords, planBars, type UsageView } from '../../../shared/usage'
import { vacationIn, vacationSaid } from '../../../shared/vacation'
import { art } from '../lib/art'
import { PixelZoom } from '../lib/Pixel'
import { PixelNumber } from '../lib/PixelNumber'
import { bridge } from '../bridge'
import { IS_MAC, hotkeyLabel } from '../lib/keys'
import { ledgerVars } from '../lib/themes'
import { useAi, useHudEvents, useNow, useSecond } from '../store'
import { requestAiCard } from '../lib/deckTab'
import { EyeMeter } from './EyeMeter'
import { useEyeTells } from './eyeTells'
import { PlanBars, type BarAt } from './PlanBars'
import { Stats } from './Stat'
import { PetSprite, petDrawn } from './PetSprite'
import { drawnPlay, petPlays, type PetMoment, type PetTone } from './petMoves'
import { usePetWay } from './usePetWay'
import { tip } from '../lib/tips'
import { deskWords, say, useDeskSaid } from '../lib/a11y'
import { titleShown } from '../../../shared/links'

// The resting HUD is the founder's tomato holding one sign: the clock while a block
// runs, with the tomatoes finished on that task in a small number beside it, and today's
// tomatoes when the desk is idle. Hover it and it hops and the sign
// says in one line what the desk is on. A click on the tomato opens the deck, the sign opens
// the swap menu, and everything else is a hotkey. On macOS the window is exactly
// the pet, and the caption is the shell's own click-through window beside it. Nothing
// here changes the window's size: that would make the tomato jump for a frame.
//
// On Windows the overlay is the whole work area, so the pet draws itself in the same boxes
// the Mac turns into windows (src/shared/pet.ts): the pet where the tomato was left, the
// caption just above the tomato. The tomato is dragged by the page instead of the window server.

interface Props {
  s: MayorlyState
  /** A panel is open or opening: the pet fades where it stands and comes back when the panel is gone. */
  away: boolean
  /** The keyboard is moving the tomato: a dashed box around it and the keys in the caption. */
  moving: boolean
  open: (m: UiMode) => void
  side: 'left' | 'right'
  dragging: boolean
  /** The window is the pet alone (macOS): the caption goes to the shell. */
  compact: boolean
  /** Not compact: where the tomato's bottom centre is in this window, and how big the window is. */
  anchor: Point | null
  area: { width: number; height: number }
  /** A drag of the tomato in this window: each point on the way, then where it was let go. */
  onDrag: (a: Point) => void
  onPlace: (a: Point, onScreen: Point) => void
  /** The tomato is held (Windows): the overlay must keep the pointer until it is let go, wherever it goes. */
  onGrab: (held: boolean, carrying?: boolean) => void
  /** The resize handle was dragged to this HUD scale. */
  onScale: (scale: number) => void
  /** Something the shell needs to say (a hotkey that failed); shown in place of the caption. */
  notice: string | null
  /** It has to be read: over an open panel where no place is clear of it. */
  must?: boolean
  /** What it says is that something did not work. */
  oops?: boolean
  /** The schedule's quiet line after a switch off it: under the tomato when there is room, breathing. */
  nudge: string | null
  /** This computer's id, null until the shell says; the desk may be running on another one. */
  here: string | null
  /** Windows: the drawer or switch log open beside the pet, which a notice keeps clear of. */
  panel?: Rect | null
  /** That panel is the chore card, which stays for the whole rest: a notice goes on top of it rather than nowhere. */
  card?: boolean
  /** Voice: a hop and a ring for each thing it did, the ring breathing and the tomato bobbing while an AI reads what was said, a microphone with a slash while it does not hear. */
  voice?: VoiceLight | null
  /** The eye break: how rested the eyes are, a stat over the tomato; null while the break is off. */
  eye?: EyeRing | null
  /** An eye break that only tells is on: it says so, hops until your hands rest, and looks away with you for the 20 seconds. */
  tells?: EyeRing['tells']
  /** What is left of the AI plans, for the bars under it; null where they are off. */
  plans?: UsageView | null
  /** What Mayorly's own AI key has cost, right of those bars; null but for an admin. */
  cost?: KeyCost | null
}

/**
 * A Mac's shell carrying the window by the tomato: how far the hand has gone since it took it, and whether it let go. The
 * page has to tell it, since a window's own drag region says nothing of a press that never moved, which is a click. A
 * shell from before it has none, and there the tomato is a drag region and no more.
 */
const carryPet = (bridge as { carryPet?: (dx: number, dy: number, done: boolean) => void }).carryPet
/**
 * On a Mac a move with no button down, in the middle of a press, is the shell's own, made up for the hover (overlay.ts), and
 * may be on its way as the press comes. There the release always reaches the window that had the press.
 */
const madeUp = (e: { buttons: number }) => IS_MAC && e.buttons === 0

const MOVE_HINT = 'Arrows move, + and - resize, 1 to 4 corners, Enter when done'
/** A press that moves less than this is not a drag. */
const DRAG_PX = 4
/** The hover hop, up 6 px and back, carrying whichever drawing the pet is showing. */
const HOP_S = 0.32
/** It is time for an eye break and your hands are still on something: it hops again this often. */
const CALL_MS = 2_400
/** While it thinks it bobs by one of the drawing's own pixels, in time with its ring. */
const THINK_PX = 3
/** The founder's digits in the sign: 12x16 a glyph, inside the 80 px plate's 66 px of text. A clock of
 * an hour or more (seven cells, 84 px) does not fit and shows the plain text. */
const SIGN_SCALE = 2
const SIGN_TEXT_PX = 66
/** The task's count beside it: 6x8 a glyph, the size of its 13 px text. */
const COUNT_SCALE = 1
const COUNT_TEXT_PX = 44

const whole = (v: string | number | undefined): number => Math.round(parseFloat(String(v ?? 0)) || 0)

/**
 * Motion's own transform with the translation on whole pixels, so a sprite never lands between two.
 * Without `scaled` the scale is left out: a drawing is only ever shown at its whole-number size.
 */
function wholePixels(t: TransformProperties, scaled = true): string {
  const x = whole(t.x)
  const y = whole(t.y)
  const s = scaled && t.scale !== undefined ? parseFloat(String(t.scale)) : 1
  const parts = [x || y ? `translate(${x}px, ${y}px)` : '', s !== 1 && Number.isFinite(s) ? `scale(${s})` : '']
  return parts.filter(Boolean).join(' ') || 'none'
}

export function Pet({ s, away, moving, open, side, dragging, compact, notice: noticed, must: mustRead, oops, nudge, here, anchor, area, onDrag, onPlace, onGrab, onScale, panel, card, voice, eye, tells, plans, cost }: Props) {
  const now = useSecond(s)
  const { locked } = useAi()
  const reduce = useReducedMotion()
  const [hover, setHover] = useState(false)
  /** The pointer is on the tomato itself, which a click opens the deck by. */
  const [onTomato, setOnTomato] = useState(false)
  const v = blockView(s, now)
  // The AI plans' bars, looked at once a minute; the one pointed at says itself in the caption.
  const minute = useNow(60_000)
  const bars = planBars(plans ?? null, minute)
  const [barAt, setBarAt] = useState<BarAt | null>(null)
  const bar = bars.find((b) => b.id === barAt)
  const costAt = barAt === 'house' ? cost : null
  const worn = { over: !!eye, under: linesUnder(bars.length, !!cost) }
  const asked = useEyeTells(tells)
  const notice = noticed ?? asked
  const must = noticed ? mustRead : !!asked
  /** Its own colours, or in the middle of a game nobody would see it. */
  const eyes = asked && !noticed ? (tells!.until === null ? 'eyes' : 'away') : null
  const right = side === 'right'

  // It heard you: one hop, seen from across the room, and a ring that spreads from under it.
  const heardAt = voice?.heardAt ?? 0
  const [hop, setHop] = useState(0)
  useEffect(() => {
    if (!hop) return
    const t = setTimeout(() => setHop(0), 900)
    return () => clearTimeout(t)
  }, [hop])
  useEffect(() => {
    if (heardAt && Date.now() - heardAt <= 1500) setHop(heardAt)
  }, [heardAt])
  // Time for an eye break that only tells: the same hop until your hands rest, and one more once the 20 seconds are over.
  const calls = tells ? tells.until === null : null
  const called = useRef<boolean | null>(null)
  useEffect(() => {
    const counted = called.current === false
    called.current = calls
    if (calls === null) return void (counted && setHop(Date.now()))
    say(calls ? asked! : 'Look far away for 20 seconds')
    if (!calls) return
    setHop(Date.now())
    const id = setInterval(() => setHop(Date.now()), CALL_MS)
    return () => clearInterval(id)
  }, [calls])

  // A drag ends hover: the pointer is wherever the window was dropped.
  useEffect(() => {
    if (dragging) setHover(false)
  }, [dragging])

  // Heard and not seen: what the desk is at as that changes, and each notice. Never the clock.
  useDeskSaid(s)
  const told = noticed ?? nudge
  useEffect(() => { if (told) say(told) }, [told])

  const { run, look, side: runs, carried } = usePetWay(dragging)
  // Something it does once, where the founder has drawn it doing that.
  const [moment, setMoment] = useState<PetMoment | null>(null)
  const act = (m: PetMoment) => petDrawn(m) && setMoment(m)
  // Hello, once a page: Mayorly has opened.
  useEffect(() => { act('wave') }, [])
  useHudEvents(useCallback((events) => { if (events.some((e) => e.type === 'cleared')) act('cheer') }, []))
  const failed = oops ? noticed : null
  useEffect(() => { if (failed) act('oops') }, [failed])

  let sign: string
  let tone: PetTone
  /** The line above the sign: what the desk is on, up to two lines of the column. */
  let task = ''
  // The current task's own count, beside the clock. Idle, the sign itself is today's.
  const grown = v ? taskTomatoes(s, now) : null
  const done = grown === null ? null : tomatoLabel(grown)
  // A rest counts for nothing: the sign says Rest, then what comes after it, and the number sits on
  // that name, since it is that task's and not the rest's.
  const then = v ? afterRest(s, now) : null
  if (!v) {
    sign = String(dayStats(s, todayFrom(s, now), now).tomatoes)
    tone = 'idle'
  } else {
    task = v.block.kind === 'leisure' ? v.block.label : v.block.kind === 'rest' ? v.block.label : v.entry ? `${v.ledger?.code ?? 'TRAY'}  ${titleShown(v.entry.title, 40)}` : v.block.label
    sign = v.remainingMs === null ? clock(v.elapsedMs, false) : v.overtimeMs > 0 ? `+${clock(v.overtimeMs, false)}` : clock(v.remainingMs)
    // A hold shows as a hold wherever the desk is, the couch included: the colour is the state.
    tone = v.status === 'paused' ? 'hold' : v.status === 'ready' ? 'ready' : v.block.kind === 'leisure' ? 'couch' : v.block.kind === 'focus' ? 'live' : 'rest'
  }
  const gaming = s.settings.gaming
  // A block has ended and the next one is yours to start.
  const waits = tone === 'ready'
  useEffect(() => { if (waits) act('wave') }, [waits])
  // The founder's drawing for what the pet is doing (petMoves), or null for the plain tomato.
  const drawn = drawnPlay(petPlays({ gaming, held: dragging, run, side: runs, moment, thinking: !!voice?.thinking, far: calls === false, look, tone }), petDrawn)
  // The plain tomato breathes through a focus block; a drawing is never scaled, and the frames of the
  // work loop are its breath.
  const breathing = tone === 'live' && !reduce && !dragging && !drawn
  // Thinking is a bob until the founder has drawn it doing that.
  const bobs = !!voice?.thinking && drawn?.state !== 'think'
  // Hover says only what the pet does not already show: how to start when idle, how to get back to the other session.
  const back = v ? switchTarget(s) : null
  // Idle with a block coming up within two hours: the plan's next step, not the deploy hint.
  const next = !v ? nextBlock(s, now) : null
  const nextEntry = next && next.start - now < 2 * 3_600_000 ? s.entries.find((e) => e.id === next.entryId) : null
  const nextAt = next ? clockText(Math.max(next.start, now), s.settings.calendar.tz) : ''
  // How gaming mode is left and whose desk this is come first; voice's not hearing has its mark as well.
  const key = (a: 'plus' | 'gaming' | 'switch') => hotkeyLabel(s.settings.hotkeys[a])
  // Gaming mode is never without its key, or nobody could leave it: the shell holds the usual one then.
  const leave = key('gaming') || hotkeyLabel(DEFAULT_HOTKEYS.gaming)
  const click = onTomato && (!compact || !!carryPet)
  // How one starts something: by its key, by a click on the tomato, or by the sign, which is always there.
  const starts = click ? `Click for the deck${key('plus') ? `, ${key('plus')} to start something` : ''}.` : key('plus') ? `${key('plus')} to start something.` : 'The sign starts something.'
  // In the team it may get no work just now, which is not for lack of any left.
  const off = bar && bar.id !== 'skydive' && !locked ? vacationIn(s.settings, bar.id, plans ?? null, minute) : null
  const hint = costAt
    ? keyCostWords(costAt)
    : bar
    ? `${barWords(bar, minute)}${off ? ` ${vacationSaid(off, minute)}.` : ''}`
    : gaming
    ? eye?.waits && !s.settings.eyes.force
      ? `Gaming mode: the eye break waits. ${leave} ends it.`
      : `Gaming mode: shortcuts off. ${leave} turns them on.`
    : v && s.desk.heldAt !== null && s.desk.device && s.desk.device.id !== here
    ? `${thereNow(s, now)?.over ? 'Ended on' : 'Running on'} ${s.desk.device.name}. Anything you do here takes it over.`
    : eye?.waits
    ? eye.waits
    : voice?.deaf
    ? `${voice.deaf}.`
    : !v
    ? nextEntry ? `Next: ${nextEntry.title}, ${nextAt}. ${starts}` : `Desk idle. ${starts}`
    : [back && key('switch') ? `${key('switch')}: back to ${back}${click ? '.' : ''}` : '', click ? 'Click for the deck.' : ''].filter(Boolean).join(' ')
  /** What a click does is said clear of the task's name, as a plan's bar is: it is there at every hover. */
  const clear = !!bar || !!costAt || (click && !!v)
  const quiet = !moving && !notice && !!nudge && !(hover && !dragging)
  const text = moving ? MOVE_HINT : (notice ?? (quiet ? nudge! : hint))
  const showCaption = moving || !!notice || quiet || (hover && !dragging && hint !== '')

  // macOS: the caption is the shell's window. Elsewhere it is drawn in the same box, in this window.
  useEffect(() => {
    if (compact) bridge.setCaption(showCaption ? text : null, moving ? undefined : notice ? (eyes ?? (must ? 'must' : 'notice')) : quiet ? 'scheduled' : clear ? 'bar' : undefined)
  }, [compact, showCaption, text, quiet, notice, must, eyes, moving, clear])

  // Windows: the pet's box and the caption's, from where the tomato is, as the Mac would hang its windows.
  const scale = s.settings.hudScale
  const whole = { x: 0, y: 0, ...area }
  const box = !compact && anchor ? petBox(anchor, whole, scale, s.settings.text.pet, worn) : null
  const tomatoAt = box ? anchorInBox(box, side, scale, worn) : null
  // A notice or the schedule's line: under the tomato, else over the whole pet, task lines and all,
  // and never over an open drawer or switch log (then not at all, unless it must be read; the panel
  // has your eyes), and so is what a plan's bar says, and a click. Any other hover hint hugs the tomato.
  const lineUp = !moving && (!!notice || quiet || clear)
  const cap = !tomatoAt
    ? null
    : lineUp
      ? lineBox(tomatoAt, whole, side, scale, s.settings.text.pet, panel ?? null, card, worn, must)
      : captionBox(tomatoAt, whole, side, scale, 'above', s.settings.text.pet, worn)
  // It stands on the tomato's foot, so what is under that does not move it.
  const foot = INSET.y + petFoot(scale, worn)
  const placed = box
    ? right
      ? { right: area.width - (box.x + box.width - INSET.x), bottom: area.height - (box.y + box.height - foot) }
      : { left: box.x + INSET.x, bottom: area.height - (box.y + box.height - foot) }
    : compact ? { bottom: foot } : {}

  // The page drags the tomato, in its own window on Windows and by having the shell carry the window on a Mac. The
  // drag is kept in desktop coordinates and followed on the window, not the element: the overlay moves
  // between displays under the pointer, and the mouse capture does not always survive the border.
  // A press that went nowhere is a click, and opens the deck. It carries no tip: force mode swallows a press on what
  // has one, and the tomato could not be dragged any more.
  const grab = useRef<{ stop: () => void } | null>(null)
  useEffect(() => () => grab.current?.stop(), [])
  const openDeck = () => { if (!moving) open('deck') }
  const from = compact ? (carryPet ? { x: 0, y: 0 } : null) : tomatoAt
  const drag = !from
    ? {}
    : {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button !== 0) return
          e.preventDefault()
          // One whose end never came is over now.
          grab.current?.stop()
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            /* the pointer is already gone: the drag still follows the moves that arrive */
          }
          const id = e.pointerId
          const down = { x: e.screenX, y: e.screenY }
          const start = { x: from.x + e.screenX - e.clientX, y: from.y + e.screenY - e.clientY }
          let moved = false
          let page: Point = from
          let desk: Point = start
          const track = (ev: PointerEvent) => {
            desk = { x: start.x + ev.screenX - down.x, y: start.y + ev.screenY - down.y }
            page = { x: desk.x - (ev.screenX - ev.clientX), y: desk.y - (ev.screenY - ev.clientY) }
          }
          const stop = () => {
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
            window.removeEventListener('pointercancel', finish)
            grab.current = null
            onGrab(false)
          }
          const tell = (done: boolean) => carryPet?.(desk.x - start.x, desk.y - start.y, done)
          function finish() {
            stop()
            if (!moved) return
            if (compact) tell(true)
            else onPlace(page, desk)
          }
          function onMove(ev: PointerEvent) {
            if (ev.pointerId !== id || madeUp(ev)) return
            // The button came up somewhere no event reached.
            if (ev.buttons === 0) return finish()
            if (!moved && Math.hypot(ev.screenX - down.x, ev.screenY - down.y) < DRAG_PX) return
            moved = true
            track(ev)
            // On a Mac the shell sees which way its window goes, and tells the tomato.
            if (compact) return tell(false)
            carried(desk)
            onDrag(page)
          }
          function onUp(ev: PointerEvent) {
            if (ev.pointerId !== id) return
            if (moved) track(ev)
            finish()
            if (!moved) openDeck()
          }
          window.addEventListener('pointermove', onMove)
          window.addEventListener('pointerup', onUp)
          window.addEventListener('pointercancel', finish)
          // The page may go in the middle of it, and the shell is not to hold the window for good.
          grab.current = { stop: () => { stop(); if (moved && compact) tell(true) } }
          onGrab(true, true)
        },
      }

  // The resize handle. Screen coordinates, because on a Mac the window resizes under the pointer.
  const sizing = useRef<{ id: number; x: number; y: number; from: number; last: number } | null>(null)
  const stopSizing = () => {
    if (!sizing.current) return
    sizing.current = null
    onGrab(false)
  }
  const handle = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* the pointer is already gone */
      }
      sizing.current = { id: e.pointerId, x: e.screenX, y: e.screenY, from: scale, last: scale }
      onGrab(true)
    },
    onPointerMove: (e: React.PointerEvent) => {
      e.stopPropagation()
      const r = sizing.current
      if (!r || r.id !== e.pointerId || madeUp(e)) return
      const next = dragScale(r.from, e.screenX - r.x, e.screenY - r.y, side)
      if (next === r.last) return
      r.last = next
      onScale(next)
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.stopPropagation()
      stopSizing()
    },
    onPointerCancel: stopSizing,
    onLostPointerCapture: stopSizing,
  }

  return (
    <>
      <AnimatePresence>
        {showCaption && !compact && cap && (
          <motion.div
            key="caption"
            className={`pet-caption-box side-${side} ${moving ? 'is-over' : ''} ${lineUp ? (cap.below ? 'is-below' : 'is-above') : ''} ${notice && must ? 'is-must' : ''}`}
            style={{ left: cap.x, top: cap.y, width: cap.width, height: cap.height }}
            initial={{ opacity: 0, y: cap.below ? -6 : 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: cap.below ? -4 : 4, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}
          >
            <p className={`pet-sign is-caption ${notice ? `is-${eyes ?? 'notice'}` : ''} ${quiet ? 'is-scheduled' : ''}`}>
              {text}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
      <motion.div
        className={`pet-wrap ${right ? 'pet-right' : 'pet-left'}`}
        style={{ scale, ...placed, ...ledgerVars(v?.ledger) }}
        transformTemplate={(t) => wholePixels(t)}
        animate={{ opacity: away ? 0 : 1, y: away ? 4 : 0 }}
        transition={away ? { duration: 0.14, ease: 'easeOut' } : { type: 'spring', stiffness: 220, damping: 26 }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onContextMenu={(e) => {
          // The tray's menu, Quit included, right on the pet.
          e.preventDefault()
          bridge.petMenu()
        }}
        data-hit
        // Faded under a panel it is nowhere to go for Tab, and nothing to be read.
        inert={away}
      >
        {/* The HUD scale is on everything in here: the digits fall back to text where it would make their pixels uneven. */}
        <PixelZoom.Provider value={scale}>
        <div className="pet" role="group" aria-label="Mayorly">
          <div className="pet-col">
            {then ? (
              <span className={`pet-task is-next tone-${tone}`} title={`${task}, then ${then.title}`} aria-label={`${task}, then ${then.title}${done === null ? '' : `, ${done} ${done === '1' ? 'tomato' : 'tomatoes'} so far`}`}>
                <span className="pet-next-name">
                  {task} <ArrowRight className="pet-next-arrow" weight="bold" aria-hidden /> {titleShown(then.title, 40)}
                </span>
                {done !== null && <b className="pet-next-n num">{done}</b>}
              </span>
            ) : task && <span className={`pet-task clamp tone-${tone}`} title={task}>{task}</span>}
            <div className="pet-sign-row">
              {done !== null && !then && (
                <span className="pet-count num" title="Tomatoes finished on this task" aria-label={`${done} ${done === '1' ? 'tomato' : 'tomatoes'} on this task`}>
                  <PixelNumber text={done} scale={COUNT_SCALE} maxWidth={COUNT_TEXT_PX} />
                </span>
              )}
              <button
                type="button"
                className={`pet-sign num tone-${tone} ${tone === 'hold' ? 'pulse' : ''}`}
                onClick={() => open('plus')}
                title={v ? 'Swap' : 'Start something'}
                // Whole minutes, or a reader standing on it would read every second out.
                aria-label={`${v ? 'Swap menu' : 'Start something'}. ${deskWords(s, now)}`}
                {...tip('hotkey:plus', v ? 'open the swap menu' : 'open the menu to start something')}
              >
                <PixelNumber text={sign} scale={SIGN_SCALE} maxWidth={SIGN_TEXT_PX} />
              </button>
            </div>
          </div>
          <motion.div
            className={`pet-body ${moving ? 'is-moving' : ''} ${dragging ? 'is-dragging' : ''} ${compact && carryPet ? 'is-carried' : ''}`}
            title={from ? 'Click for the deck, drag to move' : 'Drag to move'}
            {...drag}
            role="button"
            tabIndex={0}
            aria-label="Open the deck"
            onMouseEnter={() => setOnTomato(true)}
            onMouseLeave={() => setOnTomato(false)}
            // A press that came from no pointer: a screen reader's, or Enter and Space.
            onClick={(e) => { if (e.detail === 0) openDeck() }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              openDeck()
            }}
            // The hop lands on whole pixels; only the plain tomato is ever scaled (its breath).
            transformTemplate={(t) => wholePixels(t, !drawn)}
            animate={
              reduce || dragging ? { y: 0, scale: 1 }
                : hop ? { y: [0, -15, 0, -6, 0], scale: 1 }
                : bobs ? { y: [0, -THINK_PX, 0], scale: 1 }
                : hover ? { y: [0, -6, 0], scale: 1 }
                  : breathing ? { y: 0, scale: [1, 1.04, 1] }
                    : { y: 0, scale: 1 }
            }
            transition={
              hop ? { duration: HOP_S * 1.7, times: [0, 0.3, 0.62, 0.8, 1], ease: 'easeOut' }
                : bobs ? { duration: 0.84, repeat: Infinity, ease: 'easeInOut' }
                : hover ? { duration: HOP_S, ease: 'easeOut' }
                : breathing ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }
                  : { duration: 0.2 }
            }
          >
            {/* The plain tomato stays in place under a drawing, unseen, so the pet is the same 48x48 whatever
                it is wearing; what is drawn round it is taken hold of by the body's rim (hud.css). */}
            <img className={`pet-sprite ${drawn ? 'is-drawn' : ''}`} src={art('icon.tomato')} alt="" draggable={false} />
            {/* The founder's drawing for this state (gaming mode's headset among them), centred on the
                tomato at the same 3x on whole pixels. */}
            {drawn && <PetSprite key={drawn.state} {...drawn} onOver={() => setMoment(null)} />}
            {moving && <span className="pet-resize" title="Drag to resize" aria-hidden {...handle} />}
          </motion.div>
          {/* On its own over the tomato, which hops under it. */}
          {eye && <Stats side={side}><EyeMeter ring={eye} /></Stats>}
          {worn.under > 0 && (
            <PlanBars bars={bars} cost={cost ?? null} side={side} now={minute} point={setBarAt} open={(at) => {
              requestAiCard(at)
              open('deck')
            }} />
          )}
          {/* Beside the tomato, so neither moves with it. */}
          {hop > 0 ? <i key={hop} className="pet-ring" aria-hidden /> : voice?.thinking && <i className="pet-ring is-thinking" aria-hidden />}
          {voice?.deaf && (
            <span className="pet-deaf" style={{ '--hud': scale } as CSSProperties} title={voice.deaf} aria-label={voice.deaf}>
              <MicrophoneSlash weight="bold" aria-hidden />
            </span>
          )}
        </div>
        </PixelZoom.Provider>
      </motion.div>
    </>
  )
}
