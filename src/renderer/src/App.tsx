import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { Action, FoundTask, HudEvent } from '@core/index'
import type { ClerkNotice, Command, Layout, UiMode } from '../../shared/bridge'
import { planBars, type UsageView } from '../../shared/usage'
import type { KeyCost } from '../../shared/admin'
import { LOG, clampScale, drawerBox, homeAnchor, linesUnder, panelBox, petBox, sideOf, type Point } from '../../shared/pet'
import { SwitchLog } from './hud/SwitchLog'
import { ChoreCard } from './hud/Chore'
import { RingCard, useRings } from './hud/Ring'
import { bridge } from './bridge'
import { Capture } from './capture/Capture'
import { Find } from './capture/Find'
import { Palette } from './capture/Palette'
import { Switcher } from './hud/Switcher'
import { ClerkAsk } from './deck/ClerkAsk'
import { keysOf } from './deck/cardParts'
import { Drawer } from './hud/Drawer'
import { EyeCover } from './hud/EyeCover'
import { useEyeChimes } from './hud/eyeTells'
import { actionFor, keymapOpen, keyOf, recordUse, twinHeld } from './lib/keymap'
import { takeOrigin } from './lib/origin'
import { Callout } from './hud/Callout'
import { CashIn } from './hud/CashIn'
import { ImpactLayer } from './hud/Impact'
import { Tips } from './hud/Tips'
import { VoiceBoardLayer } from './hud/VoiceBoard'
import { KeyCast } from './hud/KeyCast'
import { Letters, lettersBy } from './hud/Letters'
import { lastImpact, withEffect } from '../../shared/impact'
import type { EyeShow, ImpactEffect, VoiceBoard } from '../../shared/bridge'
import { shownCoins } from './lib/coinView'
import { Feed } from './hud/Feed'
import { Objectives } from './hud/Objectives'
import { Pet } from './hud/Pet'
import { acceleratorHere } from '../../shared/accelerator'
import { IS_MAC, MODIFIER_KEYS, acceleratorOf, hotkeyLabel, matchesAcceleratorKey, physicalKey } from './lib/keys'
import { setSoundEnabled, sfx } from './lib/sound'
import { useHoverJuice } from './lib/hoverJuice'
import { onCalendarAsk } from './lib/calendarAsk'
import { requestFeedback } from './lib/feedback'
import { requestDeckTab, requestSettings } from './lib/deckTab'
import { run } from './lib/run'
import { openTask } from './lib/found'
import { keepGrabbed } from './lib/useDraft'
import { deckImport } from './lib/importSession'
import { coach, endWelcome, openHelp, openImport, openWelcome, putAside, toStep, useWelcome, welcomeDue, welcomeNow } from './lib/welcome'
import { allThings, firstNew } from '../../shared/welcome'
import { ARM_OF_ACTION, ARM_OF_COMMAND, isPick, onArm, pointArm, pointPick, takeArmHint, takePickHint } from './plus/arms'
import { AnswerInPage, Deck, Help, Immersive, PlusMenu, MoveIn, Welcome, WelcomeCoach } from './pages'
import { balance, scheduledNow, switcherAction, switcherRows } from '@core/index'
import { current, dispatch, useEyeRing, useHudEvents, useMayorly, useVoiceLight } from './store'

/** How long the swap hotkey must be held before releasing it closes the menu (hold to peek). */
const PEEK_MS = 400
/** How far the pointer has to travel over the task switcher before it moves the highlight. */
const SWITCHER_STEER_PX = 6
/** On a Mac the window is the pet. The pet fades out in that small window before the window grows. */
const PET_FADE_MS = 140
/** And a panel finishes its exit in the full window before the window shrinks back to the pet. */
const PANEL_EXIT_MS = 200
/** A tomato ripened: the entry's count stays above the pet this long. */
const POP_MS = 3000
/** How long the schedule's line stays under the tomato after a switch off the schedule. */
const NUDGE_MS = 9000
/** The tomato is pointed out this long, once the welcome is over and the deck has gone. */
const POINT_MS = 14_000
/** A first line written: what the start does to the screen is seen before the deck comes back with it. */
const WROTE_MS = 1400
/** The box went and nothing is written down: an AI may still be reading the line. */
const UNWRITTEN_MS = 8000

export function App() {
  const s = useMayorly()
  // `mode` is the logical mode, set at once for hotkeys and focus. `shown` is what the stage
  // renders; on a Mac it trails `mode` so each animation plays in a window of the right size.
  const [mode, setModeState] = useState<UiMode>('field')
  const [shown, setShown] = useState<UiMode>('field')
  // The browser build's immersive mode: the page itself is the screen. The desktops give it a window of its own.
  const [immersive, setImmersive] = useState(false)
  // The browser build's eye break, on the page; the desktops black out every screen in windows of their own.
  const [eyes, setEyes] = useState<EyeShow | null>(null)
  useEffect(() => (bridge.kind === 'web' ? bridge.eyes?.onShow(setEyes) : undefined), [])
  const [petAway, setPetAway] = useState(false)
  const rings = useRings(true)
  // What is left of the AI plans, for the bars under the tomato (hud/PlanBars.tsx).
  const [usage, setUsage] = useState<UsageView | null>(null)
  useEffect(() => {
    void bridge.usage?.get().then((v) => setUsage((had) => had ?? v))
    return bridge.usage?.onView(setUsage)
  }, [])
  const plans = s?.settings.planBars ? usage : null
  // And for an admin, right of those bars, what Mayorly's own AI key has cost.
  const [keyCost, setKeyCost] = useState<KeyCost | null>(null)
  useEffect(() => {
    void bridge.admin.key.get().then((k) => setKeyCost((had) => had ?? k))
    return bridge.admin.key.onView(setKeyCost)
  }, [])
  const cost = s?.settings.planBars ? keyCost : null
  const modeRef = useRef<UiMode>('field')
  // Browsing the Plus menu is temporary. Only its final choice reaches the engine on close.
  const plusChoice = useRef<Action | null>(null)
  const stagePlus = useCallback((action: Action | null) => {
    if (modeRef.current === 'plus') plusChoice.current = action
  }, [])
  /** The mode the shell was last told; its window size follows it. */
  const shellMode = useRef<UiMode>('field')
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  const layoutRef = useRef<Layout>({ compact: false, side: 'right', dragging: false })
  const held = useRef<{ since: number } | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [layout, setLayout] = useState<Layout>({ compact: false, side: 'right', dragging: false })
  const [clerk, setClerk] = useState<ClerkNotice | null>(null)
  // Keyboard move: the pet takes the keys until Enter, Escape, a blur, or a key it does not know.
  const [moving, setMoving] = useState(false)
  useEffect(() => {
    bridge.setMoving(moving)
    if (!moving) return
    const STEP = 16
    const FAR = 96
    const done = () => setMoving(false)
    let idle = setTimeout(done, 30_000)
    const DIRS: Record<string, [number, number]> = { 'move.left': [-1, 0], 'move.down': [0, 1], 'move.up': [0, -1], 'move.right': [1, 0] }
    const key = (e: KeyboardEvent) => {
      if (MODIFIER_KEYS.has(e.key)) return
      clearTimeout(idle)
      idle = setTimeout(done, 30_000)
      e.preventDefault()
      e.stopPropagation()
      const st = current()
      const a = st ? actionFor(e, 'move', st.settings, { ignoreShift: true }) : null
      if (a) recordUse(a)
      const k = physicalKey(e).toLowerCase()
      if (st && (a === 'move.bigger' || a === 'move.smaller')) {
        dispatch({ type: 'settings/update', patch: { hudScale: clampScale(st.settings.hudScale + (a === 'move.bigger' ? 0.1 : -0.1)) } })
        return
      }
      const d = a ? DIRS[a] : undefined
      if (d) {
        const step = e.shiftKey ? FAR : STEP
        bridge.nudge(d[0] * step, d[1] * step)
        return
      }
      if (k === '1' || k === '2' || k === '3' || k === '4') {
        bridge.snap(Number(k) as 1 | 2 | 3 | 4)
        return
      }
      done()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', done)
    return () => {
      clearTimeout(idle)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', done)
    }
  }, [moving])
  // The harvest inside this window: on Windows always; on macOS when a panel is open, since the pet
  // window is then the whole work area. The coins start at whatever cleared the entry, else the tomato.
  const [cashIn, setCashIn] = useState<{ seq: number; amount: number; balance: number; from: { x: number; y: number }; out?: boolean; anchor: { x: number; y: number } | null; ceiling: number; startAt: number | null } | null>(null)
  const cashSeq = useRef(0)
  // A moment on the desk hitting the screen (hud/Impact.tsx): on Windows the shell sends the overlay
  // the tomato's screen's share, and in the browser the bridge sends the page its own. A Mac's pet
  // window is too small, so there the shell plays it in effects windows and nothing comes here.
  const [impacts, setImpacts] = useState<(ImpactEffect & { seq: number })[]>([])
  // Voice's choices, its questions and its answers in a line, the same way.
  const [board, setBoard] = useState<VoiceBoard | null>(null)
  useEffect(() => {
    let seq = 0
    return bridge.onEffect((e) => {
      if (e.kind === 'impact') setImpacts((list) => withEffect(list, { ...e, seq: ++seq }))
      if (e.kind === 'voice') setBoard(e.board)
    })
  }, [])
  // What the pet shows of voice: a hop for what it did, a microphone with a slash while it does not hear.
  const voice = useVoiceLight()
  const ring = useEyeRing()
  useEyeChimes(ring?.tells, !!s?.settings.sound)
  // One asked for with Try is told of while the break itself is off, and has no eye then.
  const eye = s?.settings.eyes.on ? ring : null
  const speaks = lastImpact(impacts)

  // A card under the pointer glows where the pointer is and ticks as it comes on (lib/hoverJuice.ts).
  useHoverJuice()
  // Every keystroke in a box thumps the box it is in (.juice-type, hud.css): the search, the capture
  // line, a field in Settings. The class is taken off and put back so each key restarts it.
  useEffect(() => {
    const onInput = (e: Event) => {
      const field = e.target as HTMLInputElement | null
      if (!field || (field.tagName !== 'INPUT' && field.tagName !== 'TEXTAREA') || field.type === 'range' || field.type === 'checkbox') return
      const box = field.parentElement
      if (!box) return
      box.classList.remove('juice-type')
      void box.offsetWidth
      box.classList.add('juice-type')
    }
    document.addEventListener('input', onInput, true)
    return () => document.removeEventListener('input', onInput, true)
  }, [])
  useHudEvents(
    useCallback((events: HudEvent[]) => {
      for (const e of events) {
        // A harvest pays coins in, and so does an undone purchase; a couch block's coin or a
        // purchase, taken, goes out the same way backwards.
        if ((e.type !== 'harvest' && e.type !== 'spend' && e.type !== 'refund') || e.tokens <= 0) continue
        // The pet alone on a Mac screen: the shell plays it in the effects window.
        if (layoutRef.current.compact && shellMode.current === 'field') continue
        const sprite = document.querySelector('.pet-sprite')?.getBoundingClientRect()
        const from = takeOrigin() ?? (sprite ? { x: sprite.left + sprite.width / 2, y: sprite.top + sprite.height / 2 } : { x: window.innerWidth - 80, y: window.innerHeight - 60 })
        const st = current()
        // With the deck open, its own coin count is the counter: the coins fly to or from it and
        // the floating counter, which would sit over the deck's edge, stays away.
        const count = document.querySelector('.deck-balance .num')?.getBoundingClientRect()
        // Just left of the number, so the coins never sit on its digits while it counts.
        const anchor = count ? { x: count.left - 14, y: count.bottom + 4 } : null
        // The arc stays under the deck's header row, off the tab labels.
        const deck = document.querySelector('.deck-head')?.getBoundingClientRect()
        // Another flight still landing: this one starts from the number on screen, so no count jumps.
        setCashIn({ seq: ++cashSeq.current, amount: e.tokens, balance: st ? balance(st) : 0, from, out: e.type === 'spend', anchor, ceiling: deck ? deck.bottom + 6 : 8, startAt: anchor ? shownCoins() : null })
      }
    }, []),
  )

  // A tomato ripened: the entry's count, or the coin for ledger time, shows above the pet for a moment.
  const [pop, setPop] = useState<string | null>(null)
  const popTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useHudEvents(
    useCallback((events: HudEvent[]) => {
      for (const e of events) {
        if (e.type !== 'tomato') continue
        const st = current()
        if (!st) continue
        let text: string
        if (e.entryId) {
          const entry = st.entries.find((x) => x.id === e.entryId)
          if (!entry) continue
          const n = entry.tomatoes ?? 0
          const title = entry.title.length > 40 ? `${entry.title.slice(0, 39)}…` : entry.title
          text = `${title}: ${n} ${n === 1 ? 'tomato' : 'tomatoes'} grown`
        } else {
          text = `${st.desk.block?.label ?? 'Ledger time'}: ${e.tokens} ${e.tokens === 1 ? 'coin' : 'coins'}`
        }
        if (popTimer.current) clearTimeout(popTimer.current)
        setPop(text)
        popTimer.current = setTimeout(() => setPop(null), POP_MS)
      }
    }, []),
  )

  // The schedule, quietly: a switch to anything but what the calendar has now says so once,
  // under the tomato, breathing, then goes. A rest is not a switch; the launch is not either.
  const [nudge, setNudge] = useState<string | null>(null)
  const lastTask = useRef<string | null | undefined>(undefined)
  const block = s?.desk.block ?? null
  const deskTask = !s ? undefined : !block ? null : block.kind === 'rest' ? undefined : (block.entryId ?? block.leisureId ?? null)
  useEffect(() => {
    if (deskTask === undefined) return
    const was = lastTask.current
    lastTask.current = deskTask
    if (was === undefined || was === deskTask || deskTask === null) return
    const st = current()
    const at = st ? scheduledNow(st, Date.now()) : null
    const e = at && at.entryId !== deskTask ? st!.entries.find((x) => x.id === at.entryId) : null
    // Back on something, where it was left off is what one needs first.
    const back = st?.entries.find((x) => x.id === deskTask) ?? st?.leisure.find((x) => x.id === deskTask)
    if (!e && !back?.next) {
      setNudge(null)
      return
    }
    setNudge(back?.next ? `Next: ${back.next}` : `Scheduled: ${e!.title}`)
    const t = setTimeout(() => setNudge(null), NUDGE_MS)
    return () => clearTimeout(t)
  }, [deskTask])

  // The clerk narrates on the pet: a working line stays until the result, a result stays a few seconds.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = bridge.onClerk((n) => {
      if (timer) clearTimeout(timer)
      setClerk(n)
      if (n.ring) sfx.ring()
      if (n.phase === 'done') timer = setTimeout(() => setClerk(null), n.stay ?? 5000)
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [])

  const tellShell = (m: UiMode) => {
    shellMode.current = m
    bridge.setMode(m)
  }

  const setMode = useCallback((m: UiMode) => {
    if (modeRef.current === m) return
    const leavingPlus = modeRef.current === 'plus'
    // The switcher is a key held for a moment, not a panel opening.
    if (m !== 'switcher' && modeRef.current !== 'switcher') {
      if (m === 'field') sfx.close()
      else sfx.open()
    }
    modeRef.current = m
    setModeState(m)
    if (leavingPlus) {
      const action = plusChoice.current
      plusChoice.current = null
      takeArmHint()
      takePickHint()
      if (action) void dispatch(action)
    }
    if (pending.current) {
      clearTimeout(pending.current)
      pending.current = null
    }
    // The drawer and the switch log keep the pet in view (Windows and the browser: they are drawn beside the pet in this window).
    const away = m !== 'field' && m !== 'drawer' && m !== 'switcher' && m !== 'switchLog'
    const windowIsBig = shellMode.current !== 'field'
    if (!layoutRef.current.compact || (m !== 'field' && windowIsBig)) {
      // Windows, or moving between panels: the window does not change size, nothing to wait for.
      setPetAway(away)
      setShown(m)
      tellShell(m)
      return
    }
    if (m !== 'field') {
      // Opening: the pet fades out where it is, in the small window; then the window grows and the panel comes in.
      setPetAway(true)
      pending.current = setTimeout(() => {
        pending.current = null
        tellShell(m)
        setShown(m)
      }, PET_FADE_MS)
    } else {
      // Closing: the panel plays its exit in the full window; then the window shrinks and the pet fades back.
      setShown('field')
      pending.current = setTimeout(() => {
        pending.current = null
        tellShell('field')
        setPetAway(false)
      }, PANEL_EXIT_MS)
    }
  }, [])

  useEffect(() => {
    bridge.setMode('field')
    document.body.classList.toggle('web', bridge.kind === 'web')
  }, [])

  // A /cal request from the capture line: the deck opens, and turns to the Calendar tab. The
  // capture line closes itself right after the order, so the open waits a beat to come after.
  useEffect(() => onCalendarAsk(() => void setTimeout(() => setMode('deck'), 40)), [setMode])

  // Unread news opens the deck once nobody is in the middle of writing.
  const news = useRef(false)
  useEffect(() => {
    void bridge.whatsNew().then(async (fresh) => {
      news.current = fresh.length > 0
      if (news.current && (await bridge.newsTime()) && modeRef.current === 'field') setMode('deck')
    })
  }, [setMode])

  // Somebody's first minutes and Help, cards over the deck (lib/welcome.ts). On a first run the shell opens the deck, and
  // the welcome is over it; a browser has no shell to do that. The deck gone, so is the card: a welcome not ended is
  // there again with the next deck, after the card with what changed where that is up.
  const w = useWelcome()
  const transfer = useSyncExternalStore(deckImport.subscribe, deckImport.snapshot)
  useEffect(() => {
    if (transfer && !transfer.waiting) setMode('deck')
  }, [transfer, setMode])
  const loaded = !!s
  const [point, setPoint] = useState(false)
  const pointNext = useRef(false)
  useEffect(() => {
    const st = current()
    if (!st) return
    const v = welcomeNow()
    if (shown === 'deck') {
      if (v.coach?.at === 'write') coach(null)
      const session = deckImport.snapshot()
      if (session) {
        if (session.welcome) openWelcome('move')
        else openImport()
        return
      }
      const step = v.card || v.coach?.at === 'flow' || news.current ? null : welcomeDue(st)
      if (step) openWelcome(step)
      return
    }
    putAside()
    if (shown !== 'field') return
    news.current = false
    if (v.coach?.at === 'flow') endWelcome()
    if (v.coach?.at !== 'flow' && !pointNext.current) return
    pointNext.current = false
    setPoint(true)
    const t = setTimeout(() => setPoint(false), POINT_MS)
    return () => (clearTimeout(t), setPoint(false))
  }, [shown, loaded])
  useEffect(() => {
    const st = current()
    if (bridge.kind !== 'web' || !st || !welcomeDue(st)) return
    const t = setTimeout(() => modeRef.current === 'field' && setMode('deck'), 500)
    return () => clearTimeout(t)
  }, [loaded, setMode])
  // Signing in goes through the browser, and the deck closed as that took the focus.
  useEffect(() => {
    if (w.back && modeRef.current === 'field') setMode('deck')
  }, [w.back, setMode])
  const leaveWelcome = useCallback(() => {
    endWelcome()
    pointNext.current = true
    requestDeckTab('Flow')
  }, [])
  const bringTasks = useCallback(() => {
    toStep('move')
  }, [])
  const writeFirst = useCallback(() => {
    const st = current()
    if (!st) return
    coach({ at: 'write', had: allThings(st) })
    setMode('capture')
  }, [setMode])
  // The first line written: the deck comes back with it on the flow.
  const had = w.coach?.at === 'write' ? w.coach.had : null
  const wrote = had && s ? firstNew(s, had)?.id ?? null : null
  useEffect(() => {
    if (!had || mode !== 'field') return
    const t = setTimeout(() => {
      const st = current()
      const first = st && firstNew(st, had)
      coach(first ? { at: 'flow', first } : null)
      if (!first) return
      requestDeckTab('Flow')
      setMode('deck')
    }, wrote ? WROTE_MS : UNWRITTEN_MS)
    return () => clearTimeout(t)
  }, [had, wrote, mode, setMode])
  // Help has a key in the deck. A box being typed in keeps its letters; F1 is none.
  useEffect(() => {
    if (shown !== 'deck') return
    const key = (e: KeyboardEvent) => {
      const st = current()
      const k = keyOf(e)
      if (!st || !k || keymapOpen() || !keysOf('deck.help', st.settings).includes(k)) return
      if (k.length === 1 && (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      openHelp()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [shown])

  // The shell says whether the window is the pet alone (macOS) and which side it hangs on.
  // Asked for on mount as well as subscribed to: the first push can land before this effect runs.
  // A drag of the tomato in this window (Windows): its live place, until the shell answers with where it settled.
  const [dragAnchor, setDragAnchor] = useState<Point | null>(null)
  const dragClear = useRef<ReturnType<typeof setTimeout> | null>(null)
  // While the tomato is held the overlay keeps the pointer, even where the pet cannot follow (a clamped edge, a fast flick).
  const grabbing = useRef(false)
  useEffect(() => {
    const take = (l: Layout) => {
      setLayout(l)
      // Mid-carry the overlay may change displays; the tomato stays with the pointer.
      if (!grabbing.current) setDragAnchor(null)
    }
    void bridge.getLayout().then(take)
    return bridge.onLayout(take)
  }, [])
  // This computer's id: the pet says so when the desk is running on another one.
  const [here, setHere] = useState<string | null>(null)
  useEffect(() => void bridge.getInfo().then((info) => setHere(info.device)), [])
  const onDrag = useCallback((a: Point) => setDragAnchor(a), [])
  const onScale = useCallback((hudScale: number) => dispatch({ type: 'settings/update', patch: { hudScale } }), [])
  const onGrab = useCallback((held: boolean, carrying = false) => {
    grabbing.current = held
    if (held) bridge.setHit(true)
    // In a window of its own the shell only leaves the pointer alone; the overlay would follow it between displays.
    bridge.setPetHeld(held && (carrying || layoutRef.current.compact))
  }, [])
  const onPlace = useCallback((a: Point, onScreen: Point) => {
    setDragAnchor(a)
    bridge.placePet(a.x, a.y, onScreen.x, onScreen.y)
    // The shell's layout clears it; if no answer comes, the pet does not stay stuck on the drag.
    if (dragClear.current) clearTimeout(dragClear.current)
    dragClear.current = setTimeout(() => setDragAnchor(null), 1500)
  }, [])
  // The window's size: on Windows the overlay is the work area, the room the pet moves in.
  const [area, setArea] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useEffect(() => {
    const on = () => setArea({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  // Where the tomato is in this window. On a Mac the window is the pet, so there is no such place.
  const whole = { x: 0, y: 0, ...area }
  const anchor = layout.compact ? null : (dragAnchor ?? layout.pet ?? homeAnchor(whole, s?.settings.hudScale ?? 1, s?.settings.hudSide ?? 'right'))
  // The side the pet is on: the shell's answer when the window is the pet, else the tomato's half of
  // the screen. The drawer and the caption hang off the same side.
  const petSide = layout.compact || !anchor ? layout.side : sideOf(whole, anchor)
  useEffect(() => {
    layoutRef.current = layout
    document.body.classList.toggle('compact', layout.compact)
    document.body.classList.toggle('side-left', petSide === 'left')
    document.body.classList.toggle('side-right', petSide === 'right')
  }, [layout, petSide])

  // The task switcher, Alt+Tab for tasks. Its keys live here because a quick tap can be over
  // before the list has mounted: the list is only a picture of this.
  const [switcher, setSwitcherState] = useState<{ rows: FoundTask[]; start: number; at: number } | null>(null)
  const switcherRef = useRef<typeof switcher>(null)
  const switcherStep = useRef(0)
  const setSwitcher = (v: typeof switcher) => {
    switcherRef.current = v
    setSwitcherState(v)
  }
  const stepSwitcher = (by: number) => {
    const v = switcherRef.current
    if (v) setSwitcher({ ...v, at: (v.at + by + v.rows.length) % v.rows.length })
  }
  // The switch key pressed again while the list is up. A held key repeats: a step at a readable pace, as Alt+Tab does.
  const stepAgain = () => {
    const now = Date.now()
    if (now - switcherStep.current < 130) return
    switcherStep.current = now
    stepSwitcher(1)
  }
  // The list opens in the middle of the screen, often right under a resting pointer, and a twitch
  // there used to move the highlight to whatever row was under it; letting go then took that row.
  // The pointer only steers once it has really moved from where it was when the list appeared.
  const switcherPointer = useRef<{ x: number; y: number } | null>(null)
  const pointSwitcher = (at: number, x: number, y: number) => {
    const v = switcherRef.current
    if (!v) return
    const from = switcherPointer.current
    if (!from) {
      switcherPointer.current = { x, y }
      return
    }
    if (Math.hypot(x - from.x, y - from.y) < SWITCHER_STEER_PX) return
    if (v.at !== at) setSwitcher({ ...v, at })
  }
  const finishSwitcher = useCallback((go: boolean, at?: number) => {
    const v = switcherRef.current
    const st = current()
    if (!v) return
    switcherRef.current = null
    setMode('field')
    if (!go || !st) return
    // What is highlighted is what you get (switcherAction).
    const action = switcherAction(st, v.rows, v.start, at ?? v.at)
    if (action) void dispatch(action)
  }, [setMode])
  useEffect(() => {
    if (mode === 'switcher') return
    switcherRef.current = null
    setSwitcherState(null)
  }, [mode])
  // Always listening, and gated on the ref: a tap's release can arrive before React has drawn the list.
  useEffect(() => {
    const NAMES: Record<string, string> = { alt: 'Alt', option: 'Alt', ctrl: 'Control', control: 'Control', shift: 'Shift', cmd: 'Meta', command: 'Meta', super: 'Meta', meta: 'Meta', commandorcontrol: 'Control', cmdorctrl: 'Control' }
    const mods = () => acceleratorHere(current()?.settings.hotkeys.switch ?? 'Alt+Q', IS_MAC).split('+').slice(0, -1).map((m) => NAMES[m.toLowerCase()] ?? m)
    // The release. A mouse move catches one that happened before this window had the keyboard.
    const check = (e: KeyboardEvent | MouseEvent) => {
      if (!switcherRef.current) return
      const m = mods()
      if (m.length && !m.some((x) => e.getModifierState(x))) finishSwitcher(true)
    }
    const key = (e: KeyboardEvent) => {
      if (!switcherRef.current || MODIFIER_KEYS.has(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return finishSwitcher(false)
      const st = current()
      // In a browser's tab the shortcut itself comes here as well: the shell, which hears it elsewhere, is this page there.
      if (st && acceleratorOf(e) === acceleratorHere(st.settings.hotkeys.switch, IS_MAC)) return stepAgain()
      const a = st ? actionFor(e, 'switcher', st.settings, { ignoreAlt: true }) : null
      if (a === 'switcher.pick') finishSwitcher(true)
      else if (a === 'switcher.down') stepSwitcher(1)
      else if (a === 'switcher.up') stepSwitcher(-1)
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', check, true)
    window.addEventListener('mousemove', check, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', check, true)
      window.removeEventListener('mousemove', check, true)
    }
  }, [finishSwitcher])

  // Selected elsewhere (main/grab.ts): kept until it is used, so the box finds it as it opens, and again after a look at the app it is from.
  useEffect(() => bridge.onGrabbed(keepGrabbed), [])

  // Hotkeys from the shell. Holding the swap key auto-repeats, so ignore repeats until it is released.
  useEffect(
    () =>
      bridge.onCommand((cmd: Command) => {
        const cur = modeRef.current
        if (cmd === 'close') {
          held.current = null
          if (cur !== 'field') setMode('field')
          return
        }
        // Option+arrow with the menu open, taken by the shell: point at that arm.
        if (cmd === 'arm-up' || cmd === 'arm-down' || cmd === 'arm-left' || cmd === 'arm-right') {
          const arm = ARM_OF_COMMAND[cmd]
          if (arm && cur === 'plus') pointArm(arm)
          return
        }
        if (isPick(cmd)) {
          if (cur === 'plus') pointPick(Number(cmd.slice(5)))
          return
        }
        if (cmd === 'switcher') {
          recordUse('global.switch')
          if (cur === 'switcher') return stepAgain()
          const st = current()
          if (!st) return
          const { rows, start } = switcherRows(st)
          // Nowhere in the list to go: the plain switch still knows a parked place, or says there is none.
          if (start >= rows.length) {
            void dispatch({ type: 'desk/switch' })
            return
          }
          switcherStep.current = Date.now()
          switcherPointer.current = null
          setSwitcher({ rows, start, at: start })
          setMode('switcher')
          return
        }
        // Help and the welcome, from the tray: over the deck.
        if (cmd === 'run:help' || cmd === 'run:welcome') {
          if (cmd === 'run:help') openHelp()
          else openWelcome()
          if (cur !== 'deck') setMode('deck')
          return
        }
        // A shortcut of one's own on something this page does: a page of the deck, a number to choose.
        if (cmd.startsWith('run:')) {
          // A link to a task: its page of the deck, and the task open there.
          const of = /^run:open:([ec]):(.+)$/.exec(cmd)
          if (!of) return void run(cmd.slice(4), undefined, setMode)
          requestDeckTab(of[1] === 'e' ? 'Flow' : 'Leisure')
          if (cur !== 'deck') setMode('deck')
          return openTask(of[1] as 'e' | 'c', of[2])
        }
        recordUse(`global.${cmd}`)
        // The welcome asked for this very press: the box comes with a word beside it, and the deck comes back after.
        if (cmd === 'capture' && cur === 'deck' && welcomeNow().card === 'welcome' && welcomeNow().step === 'keys') return writeFirst()
        // Send feedback (the tray): the deck, with its feedback card open.
        if (cmd === 'feedback') {
          requestFeedback()
          if (cur !== 'deck') setMode('deck')
          return
        }
        // The schedule: the deck on the Calendar tab; again from there closes it.
        if (cmd === 'schedule') {
          if (cur === 'deck' && document.querySelector('.cal')) setMode('field')
          else {
            requestDeckTab('Calendar')
            if (cur !== 'deck') setMode('deck')
          }
          return
        }
        // The window with an AI's answer has nobody to ask: where it says who can answer.
        if (cmd === 'aiKeys') {
          requestSettings('voice')
          if (cur !== 'deck') setMode('deck')
          return
        }
        if (cmd === 'immersive') {
          setImmersive((on) => !on)
          return
        }
        if (cmd === 'move') {
          if (cur !== 'field') setMode('field')
          setMoving((m) => !m)
          return
        }
        if (cmd === 'plus') {
          if (cur === 'plus') {
            if (!held.current) setMode('field')
            return
          }
          held.current = { since: Date.now() }
          setMode('plus')
          return
        }
        setMode(cur === cmd ? 'field' : (cmd as UiMode))
      }),
    [setMode, writeFirst],
  )

  // Steering an arm while the swap key is held commits the open: releasing no longer closes it.
  // A plain hold with no steering is still a peek.
  useEffect(() => onArm(() => void (held.current = null)), [])
  // An arrow in the same breath as the swap key can land before the menu has mounted; keep it as the hint it takes on mount.
  useEffect(() => {
    const early = (e: KeyboardEvent) => {
      if (modeRef.current !== 'plus' || e.metaKey || (e.ctrlKey && !twinHeld(e)) || document.querySelector('.plus')) return
      const k = physicalKey(e)
      if (/^[0-9]$/.test(k)) {
        e.preventDefault()
        pointPick(Number(k))
        return
      }
      const st = current()
      const a = st ? actionFor(e, 'plus', st.settings, { ignoreShift: true, ignoreAlt: true }) : null
      const arm = a ? ARM_OF_ACTION[a] : undefined
      if (!arm) return
      e.preventDefault()
      pointArm(arm)
    }
    window.addEventListener('keydown', early, true)
    return () => window.removeEventListener('keydown', early, true)
  }, [])

  useEffect(() => {
    const up = (e: KeyboardEvent) => {
      if (!held.current) return
      // The swap key or one of its modifiers going up ends the hold. Matched by key
      // position: with Option held, macOS reports the letter as the character it composes.
      const plus = current()?.settings.hotkeys.plus ?? 'Alt+T'
      if (!matchesAcceleratorKey(e, plus) && !MODIFIER_KEYS.has(e.key)) return
      const long = Date.now() - held.current.since > PEEK_MS
      held.current = null
      if (long && modeRef.current === 'plus') setMode('field')
    }
    window.addEventListener('keyup', up)
    return () => window.removeEventListener('keyup', up)
  }, [setMode])

  // Field mode is click-through. Only the HUD's own controls catch the pointer.
  useEffect(() => {
    let last = false
    const move = (e: MouseEvent) => {
      if (grabbing.current) {
        last = true
        return
      }
      const hit = !!(e.target as Element | null)?.closest?.('[data-hit]')
      if (hit !== last) {
        last = hit
        bridge.setHit(hit)
      }
    }
    // Leaving the window altogether (relatedTarget null) lets a hovered control go.
    const leave = (e: MouseEvent) => {
      if (grabbing.current) return
      if (e.relatedTarget === null && last) {
        last = false
        bridge.setHit(false)
      }
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseout', leave)
    // Windows: the shell took the pointer over the pet, or let it go, without the page; the next
    // move off the pet then still lets go of it.
    const off = bridge.onHit((hit) => {
      last = hit
    })
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseout', leave)
      off()
    }
  }, [])

  useEffect(
    () =>
      bridge.onHotkeyFailures(({ keys, reason }) => {
        const names = keys.map(hotkeyLabel).join(', ')
        setWarning(
          reason === 'option-only'
            ? `macOS 15.0 and 15.1 refuse Option-only combos such as ${names}. ${current()?.settings.controlToo !== 'never' ? 'Hold Control with them.' : 'Turn Control on for them in Deck, Settings, Hotkeys.'}`
            : `${names} ${keys.length === 1 ? 'is' : 'are'} held by another app. Pick another in Deck, Settings.`,
        )
        setTimeout(() => setWarning(null), 9000)
      }),
    [],
  )

  useEffect(() => setSoundEnabled(s?.settings.sound ?? true), [s?.settings.sound])
  // Text size per area, as variables the stylesheets read.
  useEffect(() => {
    const t = s?.settings.text
    document.documentElement.style.setProperty('--text-pet', String(t?.pet ?? 1))
    document.documentElement.style.setProperty('--text-deck', String(t?.deck ?? 1))
  }, [s?.settings.text])
  // The page never scrolls. Its roots are overflow hidden, but a focus or scrollIntoView can still
  // move them (on a Mac, while the window is pet-sized and about to grow), and the deck then sits
  // partly above the window until a relaunch. Any such scroll is put back at once.
  useEffect(() => {
    const onScroll = (e: Event) => {
      const t = e.target === document ? document.scrollingElement : e.target
      if (!(t instanceof HTMLElement) || !(t.scrollTop || t.scrollLeft)) return
      if (t === document.documentElement || t === document.body || t.id === 'root' || t.classList.contains('deck-wrap') || t.querySelector('.deck-wrap')) {
        t.scrollTop = 0
        t.scrollLeft = 0
      }
    }
    document.addEventListener('scroll', onScroll, true)
    return () => document.removeEventListener('scroll', onScroll, true)
  }, [])

  if (!s) return null
  const close = () => setMode('field')
  // Windows: the drawer in the box the Mac gives its window, under the pet or over it.
  const worn = { over: !!eye, under: linesUnder(planBars(plans, Date.now()).length, !!cost) }
  const drawerRect = anchor ? drawerBox(petBox(anchor, whole, s.settings.hudScale, s.settings.text.pet, worn), whole, petSide) : null
  const drawerAt = drawerRect ? { left: drawerRect.x + 4, top: drawerRect.y + 4, right: 'auto', bottom: 'auto' } : undefined
  // The switch log: under the pet, over it or beside it, wherever it stays whole on this screen.
  const logRect = anchor ? panelBox(petBox(anchor, whole, s.settings.hudScale, s.settings.text.pet, worn), whole, petSide, LOG) : null
  const logAt = logRect ? { left: logRect.x + 4, top: logRect.y + 4, width: logRect.width - 8, height: logRect.height - 8 } : undefined
  // What a notice keeps clear of: the panel open beside the pet.
  // On a Mac the chore has a window of its own.
  const card = shown === 'field' && !layout.compact && !immersive && dragAnchor === null ? layout.chore ?? null : null
  const panel = shown === 'drawer' ? drawerRect : shown === 'switchLog' ? logRect : card

  // A click outside the open interface closes it, like clicking away from a menu.
  const onStageDown = (e: React.PointerEvent) => {
    if (modeRef.current === 'field') return
    // .keymap-wrap: the Keymap and the What changed card are portalled to the body, outside the
    // deck in the page, while React still bubbles their presses through here.
    const inside = (e.target as Element | null)?.closest?.('.plus, .deck-wrap, .keymap-wrap, .welcome-coach, .capture, .switcher, .clerk-ask, .drawer, .switch-log, .chore, .ring-bar-place, .pet, .pet-caption-box')
    if (!inside) close()
  }

  // The welcome's last word, under the tomato itself; before that, how to get back to it.
  const deckKey = s.settings.hotkeys.deck
  const guide = had && mode === 'field' && !wrote && deckKey ? `${hotkeyLabel(deckKey)} goes on with the welcome.`
    : point ? 'This is your timer. Click the time for its menu, drag the tomato anywhere, right-click it for Help.' : null

  return (
    <main className="stage" onPointerDownCapture={onStageDown}>
      {/* Immersive first of all, so the pet, the panels and every impact paint over it, as over its window on a desktop. */}
      {immersive && <Immersive s={s} close={() => setImmersive(false)} />}
      {/* First, so every panel and the pet paint over it. */}
      {impacts.map((e) => (
        <ImpactLayer key={e.seq} effect={e} words={e.words && e.seq === speaks} onDone={() => setImpacts((list) => list.filter((x) => x.seq !== e.seq))} />
      ))}
      <AnimatePresence>
        {/* The drawer is a small panel by the pet, as on a Mac where it is its own window: nothing dims. */}
        {shown !== 'field' && shown !== 'drawer' && shown !== 'switcher' && shown !== 'switchLog' && (
          <motion.div
            key="vignette"
            className={`vignette ${shown === 'capture' || shown === 'find' || shown === 'palette' ? 'light' : ''}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          />
        )}
      </AnimatePresence>

      <Objectives s={s} mode={mode} />
      {/* Immersive is up (its own window on the desktops, this page in the browser): the screen is the timer, so the pet hides. */}
      {!(immersive || layout.immersive) && <Pet
        s={s}
        here={here}
        away={petAway}
        moving={moving}
        open={setMode}
        side={petSide}
        dragging={layout.dragging || dragAnchor !== null}
        compact={layout.compact}
        notice={clerk?.text ?? pop ?? warning ?? guide}
        must={clerk?.must}
        oops={clerk ? clerk.oops : !pop && !!warning}
        nudge={nudge}
        anchor={anchor}
        area={area}
        onDrag={onDrag}
        onPlace={onPlace}
        onGrab={onGrab}
        onScale={onScale}
        panel={panel}
        card={!!card}
        voice={voice}
        eye={eye}
        tells={ring?.tells}
        plans={plans}
        cost={cost}
      />}
      <Feed />
      <Callout quiet={mode !== 'field'} />
      {/* Tips for the mouse, big in the middle; not while a Mac's window is the pet's, which has no middle. */}
      {s && <Tips enabled={!layout.compact || shown !== 'field'} tips={s.settings.tips} hotkeys={s.settings.hotkeys} rules={s.settings.autoSwitch} talk={s.settings.voice.talk} eyes={s.settings.eyes.on} />}
      {/* The keys pressed in a panel, echoed, with a combo; the field hears no keys. */}
      <KeyCast enabled={!!s?.settings.tips.echo && shown !== 'field'} />
      {/* After it, so that a letter that goes to a field is echoed as any key is. */}
      {s && <Letters on={shown === 'deck' || shown === 'drawer'} of=".deck, .drawer" by={lettersBy(s.settings)} />}

      <AnimatePresence>
        {shown === 'plus' && <PlusMenu key="plus" s={s} close={close} open={setMode} stage={stagePlus} />}
        {shown === 'deck' && <Deck key="deck" s={s} close={close} kind={bridge.kind} />}
        {shown === 'capture' && <Capture key="capture" s={s} close={close} />}
        {shown === 'find' && <Find key="find" s={s} close={close} />}
        {shown === 'palette' && <Palette key="palette" s={s} close={close} open={setMode} />}
        {shown === 'switcher' && switcher && <Switcher key="switcher" s={s} rows={switcher.rows} at={switcher.at} point={pointSwitcher} pick={(i) => finishSwitcher(true, i)} />}
        {shown === 'drawer' && <Drawer key="drawer" s={s} close={close} style={drawerAt} />}
        {card && rings.up.length > 0 && <RingCard key="ring" s={s} show={rings} where={card.where} style={{ left: card.x + 4, top: card.y + 4, width: card.width - 8, height: card.height - 8 }} />}
        {/* Over whatever is open, where the card beside the pet does not show. */}
        {!card && rings.up.length > 0 && shown !== 'field' && shown !== 'drawer' && shown !== 'switchLog' && !layout.compact && !s.settings.gaming && <RingCard key="ring-bar" s={s} show={rings} bar />}
        {card && !rings.up.length && <ChoreCard key="chore" s={s} where={card.where} style={{ left: card.x + 4, top: card.y + 4, width: card.width - 8, height: card.height - 8 }} />}
        {shown === 'switchLog' && <SwitchLog key="switchLog" close={close} hotkey={s.settings.hotkeys.switchLog} style={logAt} where={logRect?.where} />}
      </AnimatePresence>

      {shown === 'deck' && (w.card === 'import' || (w.card === 'welcome' && w.step === 'move')) && <MoveIn s={s} welcome={w.card === 'welcome'} />}
      {shown === 'deck' && w.card === 'welcome' && w.step !== 'move' && <Welcome s={s} leave={leaveWelcome} write={writeFirst} bring={bringTasks} />}
      {shown === 'deck' && w.card === 'help' && <Help s={s} close={putAside} />}
      <AnimatePresence>
        {w.coach && shown === (w.coach.at === 'write' ? 'capture' : 'deck') && !w.card && <WelcomeCoach key={w.coach.at} s={s} coach={w.coach} leave={close} help={openHelp} />}
      </AnimatePresence>
      {shown !== 'field' && shown !== 'switcher' && shown !== 'switchLog' && <ClerkAsk />}
      {cashIn && <CashIn key={cashIn.seq} amount={cashIn.amount} balance={cashIn.balance} from={cashIn.from} out={cashIn.out} anchor={cashIn.anchor} ceiling={cashIn.ceiling} startAt={cashIn.startAt} onDone={() => { const mine = cashIn.seq; setCashIn((c) => (c?.seq === mine ? null : c)) }} />}
      <VoiceBoardLayer board={board} over={() => setBoard(null)} />
      {bridge.kind === 'web' && bridge.answers && <AnswerInPage b={bridge.answers} />}
      {/* The browser build's eye break: over everything, as its windows are on a desktop. */}
      {eyes && <EyeCover until={eyes.until} from={eyes.from} onSkip={eyes.skip ? () => bridge.eyes?.skip() : undefined} hint="Esc" />}
    </main>
  )
}
