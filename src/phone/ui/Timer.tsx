import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowsLeftRight, CaretRight, ChatCircleText, GearSix, ListBullets, Check, NotePencil, Pause, Play, SkipForward, Stop } from '@phosphor-icons/react'
import {
  balance, blockView, hourCycle, switchSession, clock, dayStats, onDeskId, openFlow, span, todayFrom, switchTarget, taskTomatoes, thereNow, timersOf, tomatoLabel, type MayorlyState,
} from '@core/index'
import { AnimatePresence, motion } from 'motion/react'
import { useAccount } from '../account'
import { Pop, RollingText, spring, useFeelKey } from './motion'
import { phaseOf } from '../glance'
import { upcoming } from '../next'
import { act, current, deviceId, useMayorly, useNow } from '../store'
import { onFeel, tap } from '../feel'
import { showToast } from '../toast'
import { clearTask, openTask } from '../taskacts'
import { firstUp, isPutOff } from '../tasks'
import { visitPage } from '../pages'
import { openFeedback } from '../feedback'
import { useEyeRing } from '../eyes'
import { EyeMeter } from '../../renderer/src/hud/EyeMeter'
import { Coin, CouchArt, LedgerDot, Tomato } from './parts'
import { AiBars } from './Ais'
import { Chore } from './Chore'
import { GetApp } from './GetApp'
import { DayWays } from './DayWays'
import { SilentNote } from './Silent'
import { TaskMarks, TaskRow } from './Task'
import { titleShown } from '../../shared/links'

/** The hop moves the drawing in whole pixels only, so its pixels stay square on the way up and down. */
const wholePixels = ({ y }: { y?: string | number }) => `translateY(${Math.round(parseFloat(String(y ?? 0)) || 0)}px)`

// The desk. One question: what am I on, and how much of this block is left? One card answers it: the
// clock, the biggest thing on the phone, and under its bar the task (tap to pick another). Below it
// one white control for the next thing to do, and three quiet ones: skip, clear, stand down.

const at = (t: number) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(t)

export function Timer({ openPicker, openSettings, openAis }: { openPicker: () => void; openSettings: () => void; openAis: () => void }) {
  const s = useMayorly()
  // What stands round the clock is worked out as the account or the minute changes. The clock itself has four looks a
  // second and is drawn alone (`Dial`), or each of them would count the day, the coins and the whole flow anew.
  const now = useMinute(s)
  const { account, sync } = useAccount()
  const d = s.desk
  const me = deviceId()
  const v = blockView(s, now)
  // Running on another device: this phone holds it and shows that device's clock, carried on from the hold.
  const elsewhere = d.device && d.device.id !== me && d.heldAt !== null ? d.device.name : null
  const idle = !v || d.status === 'idle'

  const deskId = onDeskId(s)
  const flow = openFlow(s)
  // Passing over what is put off until a later day, which would wait under Start all of today.
  const nextUp = idle ? firstUp(s, now) : null
  const entry = idle ? nextUp : s.entries.find((e) => e.id === deskId) ?? null
  const leisure = !idle && v?.block.kind === 'leisure' ? s.leisure.find((x) => x.id === v.block.leisureId) ?? null : null
  const ledger = s.ledgers.find((l) => l.id === (entry?.ledgerId ?? v?.block.ledgerId)) ?? null
  const crop = idle ? null : taskTomatoes(s, now)
  // The way back can be a ledger itself (its entry was cleared): then it says ledger time.
  const backName = idle ? null : switchTarget(s)
  // A way back that is only a ledger (its entry was cleared) is not offered: it reads as nothing.
  const back = backName && (backName === entry?.title || backName === leisure?.title) ? null : backName && s.ledgers.some((l) => l.name === backName) && !s.entries.some((e) => e.title === backName && e.doneAt === null) && !s.leisure.some((x) => x.title === backName) ? null : backName
  // Up next is what the desk will really do: the superset's next slots while one runs, else the
  // flow. The swap-back target already has its own row (Switch to), so it is left out here.
  const backId = d.previous?.entryId ?? switchSession(s)?.block.entryId ?? null
  // Working out the plan runs the reducer forward, so it is done once per state, not per second.
  const peek = useMemo(() => (d.status !== 'idle' && d.block ? upcoming(s, Date.now(), 4) : []), [s]) // eslint-disable-line react-hooks/exhaustive-deps
  const planned = !idle && d.plan?.mode === 'superset'
    ? peek.map((u) => s.entries.find((e) => e.id === u.entryId)).filter((e): e is NonNullable<typeof e> => !!e)
    // The flow goes down the whole of it, put off or not, so that is what is shown while one runs.
    : !idle && d.plan?.mode === 'blitz' ? flow : flow.filter((e) => !isPutOff(e, now))
  const today = dayStats(s, todayFrom(s, now), now)
  const eye = useEyeRing()

  const primary = () => {
    if (elsewhere) act({ type: 'desk/tick' })
    else if (idle) {
      if (nextUp) act({ type: 'desk/select', entryId: nextUp.id, ledgerId: nextUp.ledgerId })
      else openPicker()
    } else if (d.status === 'running') act({ type: 'desk/pause' })
    else act({ type: 'desk/resume' })
  }
  const primaryLabel = elsewhere ? 'Take over' : idle ? (nextUp ? 'Start' : 'Pick a task') : d.status === 'running' ? 'Pause' : d.status === 'ready' ? 'Start' : 'Resume'
  const PrimaryIcon = !elsewhere && !idle && d.status === 'running' ? Pause : idle && !nextUp ? ListBullets : Play

  // One-shot animations, keyed by what the desk just did.
  const hop = useFeelKey(['tomato', 'harvest'])
  const cleared = useFeelKey(['clear', 'harvest'])
  const resting = !idle && v?.block.kind === 'rest'
  // During a rest the card says what comes back after it, not the rest itself.
  // During a rest the card names what the plan will put on after it: the next superset slot, or
  // the same task in a pomodoro.
  const next = resting ? peek[0] : undefined
  const after = next ? s.entries.find((e) => e.id === next.entryId) ?? s.leisure.find((x) => x.id === next.leisureId) ?? null : null
  const afterLedger = next && !after ? s.ledgers.find((l) => l.id === next.ledgerId) ?? null : null
  const upNext = planned.filter((e, i, all) => e.id !== entry?.id && e.id !== backId && e.id !== next?.entryId && all.findIndex((x) => x.id === e.id) === i).slice(0, 3)
  // Clear acts on what the card shows. Until the card shows the next task, a second tap does nothing.
  const clearedAt = useRef(0)
  const clear = () => {
    const it = leisure ?? entry
    if (!it || Date.now() - clearedAt.current < 900) return
    clearedAt.current = Date.now()
    clearTask(it.id)
  }
  /** What the card is about, for the line under it that opens its sheet. */
  const about = resting ? after : leisure ?? entry
  const taskKey = resting ? `rest-${deskId ?? ''}` : leisure?.id ?? entry?.id ?? (idle ? 'idle' : `ledger-${v?.block.ledgerId ?? ''}`)

  let syncLine = ''
  if (account && sync.phase === 'error') syncLine = navigator.onLine === false ? 'Offline' : 'Sync failed'
  else if (account && sync.phase === 'syncing') syncLine = 'Syncing'
  else if (!account && sync.endedAt) syncLine = 'Signed out'

  return (
    <>
      <header className="top">
        <span className="top-tomato"><Tomato scale={2} />{eye && <EyeMeter ring={eye} size={32} />}</span>
        <span className="word">Mayorly</span>
        <span className="spacer" />
        <GetApp />
        {syncLine && <button type="button" className={`sync ${sync.phase === 'error' || (!account && sync.endedAt) ? 'err' : ''}`} onClick={openSettings}>{syncLine}</button>}
        <motion.button type="button" className="feedback-btn" aria-label="Send feedback" onClick={() => openFeedback()} whileTap={{ scale: 0.88 }}><ChatCircleText size={20} /></motion.button>
        <motion.button type="button" className="feedback-btn" aria-label="Settings" onClick={openSettings} whileTap={{ scale: 0.88 }}><GearSix size={20} /></motion.button>
        <span className="coins num"><Coin scale={1} /><Pop value={balance(s)} /><span className="sr-only">{balance(s) === 1 ? ' coin' : ' coins'}</span></span>
      </header>

      <section className="now" aria-label="On the desk">
      <Dial s={s} elsewhere={elsewhere} />

      <button type="button" className={`task ${about ? 'has-more' : ''}`} onClick={openPicker}>
        <span className="sr-only">{idle && !nextUp ? 'Pick a task. ' : 'Pick another task. '}</span>
        {/* The new task replaces the old at once and slides in from a little way off: never empty, never two at once. */}
        <motion.span key={taskKey} className={`task-body ${idle && !nextUp ? 'blank' : ''}`} initial={{ opacity: 0.3, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 36 }}>
        {resting ? (
          <>
            <span className="ledger-line"><i className="dot rest-dot" aria-hidden />Rest, then</span>
            <span className={`task-title ${after ? '' : 'placeholder'}`}>{after ? titleShown(after.title) : afterLedger ? `${afterLedger.name}, ledger time` : 'Back to the desk'}</span>
            <span className="crop num">{timersOf(s).autoStartFocus ? 'Starts on its own when the rest ends' : 'Starts when you tap Start'}</span>
          </>
        ) : (<>
        {!(idle && !nextUp) && <span className="ledger-line">
          {leisure ? <><i className="dot" aria-hidden />Couch</> : ledger ? <><LedgerDot ledger={ledger} /><span className="code">{ledger.code}</span>{idle && nextUp ? `${ledger.name}, next up` : ledger.name}</> : entry ? <><i className="dot" aria-hidden />{idle && nextUp ? 'Tray, next up' : 'Tray'}</> : <><i className="dot" aria-hidden />Free focus</>}
        </span>}
        <span className={`task-title ${(idle && !entry) || (!idle && !entry && !leisure && !ledger) ? 'placeholder' : ''}`}>
          {leisure ? titleShown(leisure.title) : entry ? titleShown(entry.title) : idle ? 'Your desk is clear' : ledger ? 'Ledger time' : 'Nothing picked'}
        </span>
        {!idle && (entry?.next ?? leisure?.next) && <span className="task-next">Next: {entry?.next ?? leisure?.next}</span>}
        {crop === null ? <span className="crop num">{idle ? (nextUp ? 'Tap Start, or tap here for another' : 'Tap here to choose one') : ledger ? 'Time on this ledger counts' : 'The time counts; tap here to pick a task'}</span> : (
          <span className="crop num">
            {/* A new tomato hops; it never turns, which would smear the founder's pixels. */}
            <motion.span key={hop} style={{ display: 'inline-flex' }} transformTemplate={wholePixels} initial={hop ? { y: 0 } : false} animate={hop ? { y: [0, -14, 0, -5, 0] } : {}} transition={{ duration: 0.7, ease: 'easeOut' }}>
              {leisure ? <CouchArt size={16} /> : <Tomato />}
            </motion.span>
            <b><Pop value={tomatoLabel(crop)} /></b>
            {!leisure && <span className="sr-only">{tomatoLabel(crop) === '1' ? 'tomato' : 'tomatoes'} </span>}
            {leisure ? 'blocks on this' : 'on this task'}
          </span>
        )}
        </>)}
        </motion.span>
        <CaretRight className="caret" size={18} weight="bold" aria-hidden />
      </button>
      {about && (
        <button type="button" className="task-more" onClick={() => { tap(); openTask(about.id) }}>
          <NotePencil size={18} aria-hidden />
          <span className="row-main"><span>Details<span className="sr-only"> of {about.title}</span></span></span>
          <TaskMarks t={about} now={now} tz={s.settings.calendar.tz} />
        </button>
      )}
      </section>

      <div className="controls">
        <motion.button type="button" className="primary" onClick={primary} whileTap={{ scale: 0.95 }} transition={spring}>
          {/* The new label takes the old one's place at once and rises in: one label, never two. */}
          <motion.span key={primaryLabel} className="primary-face" initial={{ opacity: 0.3, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 620, damping: 40 }}>
            <PrimaryIcon size={20} weight="fill" aria-hidden />
            {primaryLabel}
          </motion.span>
        </motion.button>
        <motion.button type="button" className="round" aria-label="Skip to the next block" disabled={idle || !!elsewhere} onClick={() => act({ type: 'desk/skip' })} whileTap={{ scale: 0.88, rotate: 8 }} transition={spring}>
          <SkipForward size={22} />
        </motion.button>
        <motion.button type="button" className="round clear-btn" aria-label="Clear this task" disabled={idle || !!elsewhere || !(entry || leisure) || resting} onClick={clear} whileTap={{ scale: 0.88 }} transition={spring}>
          <Check size={22} />
          <AnimatePresence>
            {cleared > 0 && <motion.i key={cleared} className="burst" initial={{ scale: 0.4, opacity: 0.9 }} animate={{ scale: 2.4, opacity: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.55, ease: 'easeOut' }} />}
          </AnimatePresence>
        </motion.button>
        <motion.button type="button" className="round" aria-label="Stand down" disabled={idle || !!elsewhere} onClick={() => {
          const was = entry?.title ?? leisure?.title ?? null
          act({ type: 'desk/standDown' })
          // Said in words like a clear; the time stays counted, so there is nothing to undo.
          if (was && current().desk.status === 'idle') showToast(`Stood down from ${was}. Its time is kept.`)
        }} whileTap={{ scale: 0.88 }} transition={spring}>
          <Stop size={22} />
        </motion.button>
      </div>

      <SilentNote sitting={d.status === 'running' && !elsewhere ? d.sittingId : null} />
      <ChoreNow s={s} />

      <AnimatePresence initial={false}>
        {back && !elsewhere && (
          <motion.button key="switch" type="button" className="switch" onClick={() => act({ type: 'desk/switch' })} initial={{ opacity: 0, height: 0, marginTop: 0 }} animate={{ opacity: 1, height: 'auto', marginTop: 10 }} exit={{ opacity: 0, height: 0, marginTop: 0 }} whileTap={{ scale: 0.98 }} transition={spring}>
            <ArrowsLeftRight size={18} aria-hidden />
            Switch to <b>{back}</b>
          </motion.button>
        )}
      </AnimatePresence>

      {upNext.length > 0 && (
        <>
          <div className="head-row">
            <h2 className="section-title">Up next</h2>
            <button type="button" className="head-more" onClick={() => { tap(); visitPage({ kind: 'flow', side: 'all' }) }}>All {flow.length}<span className="sr-only"> in the flow</span><CaretRight size={14} weight="bold" /></button>
          </div>
          <div className="list">
            <AnimatePresence initial={false} mode="popLayout">
              {upNext.map((e, i) => {
                const l = s.ledgers.find((x) => x.id === e.ledgerId)
                return (
                  <TaskRow key={e.id} e={e} i={i} now={now} onTap={() => act({ type: 'desk/select', entryId: e.id, ledgerId: e.ledgerId })}>
                    <span className="sr-only">Tap to start it</span>
                    <span className="row-end">{l?.code ?? 'Tray'}<Play size={13} weight="fill" aria-hidden /></span>
                  </TaskRow>
                )
              })}
            </AnimatePresence>
          </div>
        </>
      )}

      <AiBars open={openAis} now={now} />

      <div className="head-row">
        <h2 className="section-title">Today</h2>
        <button type="button" className="head-more" onClick={() => { tap(); visitPage({ kind: 'record' }) }}>Record<CaretRight size={14} weight="bold" /></button>
      </div>
      <button type="button" className="stats" aria-label={`Today: ${today.tomatoes} harvested, ${span(today.focusMs)} at the desk, ${today.cleared} cleared. Open the record`} onClick={() => { tap(); visitPage({ kind: 'record' }) }}>
        <span className="stat lead"><b><Pop value={today.tomatoes} /></b><span>harvested</span></span>
        <span className="stat"><b><Pop value={span(today.focusMs)} /></b><span>at the desk</span></span>
        <span className="stat"><b><Pop value={today.cleared} /></b><span>cleared</span></span>
      </button>
      <DayWays one />
    </>
  )
}

/** The minute it is, brought up to this moment whenever the account changes: what goes by it is never behind an act. */
function useMinute(s: MayorlyState): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const id = setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 1000)
    return () => clearInterval(id)
  }, [])
  return useMemo(() => Date.now(), [s, minute]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** A chore that is done goes from the screen after a few seconds, so it has a clock of its own. */
function ChoreNow({ s }: { s: MayorlyState }) {
  return <Chore s={s} now={useNow(500)} />
}

/** The clock, its bar and its two lines: all of the Desk that moves by the second. `elsewhere`: the device the desk runs on, when that is another one. */
function Dial({ s, elsewhere }: { s: MayorlyState; elsewhere: string | null }) {
  // A quarter-second tick, so a new block's clock turns over a second after it starts, not two.
  const now = useNow(250)
  const d = s.desk
  const v = blockView(s, now)
  const there = v && elsewhere ? thereNow(s, now) : null
  const elapsed = there?.elapsedMs ?? v?.elapsedMs ?? 0
  const dur = v?.block.durationMs ?? null
  const remaining = dur === null ? null : Math.max(0, dur - elapsed)
  const progress = dur ? Math.min(1, elapsed / dur) : 0
  const idle = !v || d.status === 'idle'
  // A new block draws a new bar, which starts at its own width: never the last block's, draining.
  const blockKey = v ? `${v.block.kind}-${v.block.round}-${v.block.slotIndex}-${v.block.entryId}-${v.block.leisureId}-${v.block.durationMs}` : 'idle'
  // A new block starts its bar empty at once, rather than draining the old width over a second.
  const lastProgress = useRef(0)
  const drop = progress < lastProgress.current - 0.02
  lastProgress.current = progress
  const running = d.status === 'running' || !!elsewhere
  const launch = useFeelKey(['start', 'resume'])
  // A stand down that brings a parked session back says so for a moment, in place of the phase.
  const [said, setSaid] = useState<string | null>(null)
  useEffect(() => onFeel((f) => {
    if (f !== 'restore') return
    setSaid('Back to your parked session, paused')
    setTimeout(() => setSaid(null), 2600)
  }), [])
  // The word lasts only while the desk is still the paused session that came back.
  const shownPhase = said && d.status === 'paused' ? said : phaseOf(s)

  const shown = idle ? clock(s.settings.focusMin * 60_000) : remaining === null ? clock(elapsed, false) : clock(remaining)
  let sub = `${s.settings.focusMin} min focus, ${s.settings.shortRestMin} min rest`
  // Past the end of its block there is nothing to count: it is over there, and what is next waits or has not been heard of yet.
  if (elsewhere) sub = `${there?.over ? 'Ended on' : 'Running on'} ${elsewhere}`
  else if (!idle && d.status === 'running' && remaining !== null) sub = `Ends at ${at(now + remaining)}`
  else if (!idle && remaining === null) sub = 'Counting up'
  else if (!idle && dur) sub = `${clock(elapsed, false)} of ${Math.round(dur / 60_000)} min`

  return (
    <div className="dial" aria-live="off">
      {/* The phase line changes in place: the new words drop in, never a blank line. */}
      <motion.p key={shownPhase} className="phase" initial={{ opacity: 0.2, y: -5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        {shownPhase}
      </motion.p>
      <motion.h1
        key={launch}
        className={`clock ${!running || idle ? 'dim' : ''} ${shown.length > 5 ? 'is-long' : ''}`}
        aria-label={idle ? `${shown}, the focus length` : `${shown} ${remaining === null ? 'elapsed' : 'left'}`}
        initial={launch ? { scale: 0.9, opacity: 0.4 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 18 }}
      >
        <RollingText text={shown} />
      </motion.h1>
      <p className="sub num">{sub}</p>
      <div className={`track ${v?.block.kind === 'rest' ? 'rest' : ''} ${!running ? 'still' : ''}`} role="progressbar" aria-label="This block" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-valuetext={idle ? 'Not started' : remaining === null ? `${span(elapsed)} so far` : `${span(remaining)} left`}>
        <motion.i key={`${launch}-${blockKey}`} initial={launch ? { scaleX: 0 } : false} animate={{ scaleX: 1 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} style={{ width: `${idle ? 0 : progress * 100}%`, transformOrigin: 'left', transition: drop ? 'none' : undefined }} />
      </div>
    </div>
  )
}
