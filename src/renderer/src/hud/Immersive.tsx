import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { MicrophoneSlash } from '@phosphor-icons/react'
import { afterRest, askedChore, blockView, clock, dayStats, dayTime, nextBlock, shownChore, todayFrom, taskTomatoes, thereNow, tomatoLabel, wallClock, type MayorlyState } from '@core/index'
import { COUCH_COLOR, pulseColor } from '../../../shared/pulse'
import type { EyeRing } from '../../../shared/eyes'
import { REST_COLOR } from '../../../shared/impact'
import { bridge } from '../bridge'
import { say, useDeskSaid } from '../lib/a11y'
import { actionFor, keyLabel, keysFor, recordUse } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'
import { dispatch, useEyeRing, useMayorly, useNow, useVoiceLight } from '../store'
import { EyeMeter } from './EyeMeter'
import { useEyeTells } from './eyeTells'
import { titleShown } from '../../../shared/links'
import '../styles/immersive.css'

// Immersive: the whole screen is the timer. One very large thing, the time; one large thing, what
// it is for; one small line, the rest. The ground is a dark veil over whatever is behind, as thick
// as the setting says (`settings.immersive.ground`). Everything is in the task's colour, its
// ledger's. The block fills as it runs: the face is drawn again in that colour made deeper and shown
// under a moving water line as high as the block is gone (`useWater`), so across the room the water
// in the digits says how much is gone.

/** The macOS and Windows window: `?immersive`, its own page. */
export function ImmersiveApp() {
  const s = useMayorly()
  if (!s) return null
  return <Immersive s={s} close={() => bridge.toggleImmersive()} />
}

/**
 * How wide a line of digits sets, in ems of Barlow Condensed at weight 500 with the time's -0.035em
 * tracking: a digit 0.447em, the colon 0.234em, the plus 0.44em (measured in the page), and a
 * little over so the last digit never touches the margin.
 */
const emsOf = (t: string) => [...t].reduce((n, c) => n + (c === ':' ? 0.234 : c === '+' ? 0.44 : 0.447) - 0.035, 0.03)

interface Face {
  time: string
  title: string
  code: string | null
  state: string
  counts: string[]
  /** 0..1 of the block gone, or null for a block with no end and an idle desk. */
  gone: number | null
  fill: string
  quiet: boolean
}

function faceOf(s: MayorlyState, now: number, here: string | null): Face {
  const v = blockView(s, now)
  const today = dayStats(s, todayFrom(s, now), now).tomatoes
  if (!v) {
    const next = nextBlock(s, now)
    const entry = next ? s.entries.find((e) => e.id === next.entryId) : null
    const plus = s.settings.hotkeys.plus
    const how = plus ? `${hotkeyLabel(plus)} to start something.` : 'Nothing runs.'
    const at = (t: number) => dayTime(wallClock(t, s.settings.calendar.tz).minutes, true)
    return {
      // A clock on the wall says no AM or PM.
      time: at(now).replace(/ [AP]M$/, ''),
      title: entry && next ? `Next: ${entry.title}` : 'Desk idle',
      code: null,
      state: entry && next ? `At ${at(Math.max(next.start, now))}. ${how}` : how,
      counts: [`${today} today`],
      gone: null,
      fill: REST_COLOR,
      quiet: true,
    }
  }
  const b = v.block
  const time = v.remainingMs === null ? clock(v.elapsedMs, false) : v.overtimeMs > 0 ? `+${clock(v.overtimeMs, false)}` : clock(v.remainingMs)
  const title = b.kind === 'focus' && v.entry ? v.entry.title : b.label
  const held = s.desk.heldAt !== null && s.desk.device && s.desk.device.id !== here
  const kind = b.kind === 'rest' ? 'Rest' : b.kind === 'leisure' ? 'On the couch' : 'Focus'
  // What the rest asks for is its title, and stays there struck off once you did it.
  const asked = shownChore(s, now) ?? askedChore(s)
  const state = held
    ? `${thereNow(s, now)?.over ? 'Ended on' : 'Running on'} ${s.desk.device!.name}`
    : v.status === 'paused' ? `${kind}, on hold` : v.status === 'ready' ? `${kind}, ready to start` : kind
  const grown = taskTomatoes(s, now)
  // On a rest the number is the next task's, so it is said with its name.
  const then = afterRest(s, now)
  const counts = [then ? `Next: ${then.title}${grown !== null ? `, ${tomatoLabel(grown)} so far` : ''}` : grown !== null ? `${tomatoLabel(grown)} on this` : null, `${today} today`].filter((x): x is string => x !== null)
  return {
    time,
    title: asked ? (asked.chore ? (asked.done ? `Done: ${asked.chore.title}` : asked.chore.title) : `Pick a chore: ${asked.others.slice(0, 3).map((c) => c.title).join(', ')}`) : title,
    code: b.kind === 'focus' ? v.ledger?.code ?? (v.entry ? 'TRAY' : 'FREE') : null,
    state,
    counts,
    gone: v.progress,
    fill: b.kind === 'rest' ? REST_COLOR : b.kind === 'leisure' ? COUCH_COLOR : pulseColor(s),
    quiet: v.status !== 'running',
  }
}

/** A screen taller than it is wide (the portrait monitor): the time stacks, minutes over seconds. */
const TALL = '(max-aspect-ratio: 4/5)'
function useTall(): boolean {
  const [tall, setTall] = useState(() => matchMedia(TALL).matches)
  useEffect(() => {
    const q = matchMedia(TALL)
    const on = () => setTall(q.matches)
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return tall
}

function Time({ time, tall }: { time: string; tall: boolean }) {
  if (!tall) return <p className="imm-time" style={{ '--ems': emsOf(time) } as CSSProperties}>{time}</p>
  // Stacked, the colons go: the lines say the parts. Sized to the widest line.
  const lines = time.split(':')
  const ems = Math.max(...lines.map(emsOf))
  return (
    <p className="imm-time is-stacked" style={{ '--ems': ems } as CSSProperties} aria-label={time}>
      {lines.map((l, i) => <span key={i}>{l}</span>)}
    </p>
  )
}

/** `deaf`: why voice does not hear, which a microphone with a slash after the small line says. `eye`: how rested the eyes are, before it, the pet being hidden. */
function Layer({ f, keys, ink, code, tall, deaf, eye }: { f: Face; keys: string; ink?: string; code?: string; tall: boolean; deaf: string | null; eye: EyeRing | null }) {
  return (
    <div className="imm-face" style={ink ? ({ color: ink } as CSSProperties) : undefined}>
      <div className="imm-top">
        <p className="imm-state">
          {eye && <span className="imm-eye"><EyeMeter ring={eye} size={29} bare /></span>}
          {f.code && <span className="imm-code" style={{ color: code }}>{f.code}</span>}
          <span>{f.state}</span>
          {f.counts.map((c) => <span key={c} className="imm-count">{c}</span>)}
          {deaf && <span className="imm-deaf" role="img" aria-label={deaf}><MicrophoneSlash weight="bold" aria-hidden /></span>}
        </p>
        <p className="imm-keys">{keys}</p>
      </div>
      <h1 className="imm-title">{titleShown(f.title)}</h1>
      <Time time={f.time} tall={tall} />
    </div>
  )
}

/**
 * The block gone as water in the type: two surfaces, the back one paler, rolling across the screen
 * in opposite directions, drawn as a sine polygon (`clip-path`) about 30 times a second straight onto
 * the two layers, so React renders nothing per frame. The level eases toward the block's progress;
 * a jump (a switch, a new block) sloshes, the waves rising and settling over a few seconds. Held,
 * the water is calm; with reduced motion it is a flat line.
 */
function useWater(front: RefObject<HTMLDivElement | null>, back: RefObject<HTMLDivElement | null>, gone: number, calm: boolean) {
  const want = useRef({ gone, calm })
  want.current = { gone, calm }
  useEffect(() => {
    const flat = matchMedia('(prefers-reduced-motion: reduce)').matches
    const N = 48
    let level = want.current.gone
    let aim = level
    let slosh = 0
    let phase = 0
    let amp = 0
    let last = 0
    let raf = 0
    const surface = (el: HTMLDivElement | null, lift: number, shift: number, a: number) => {
      if (!el) return
      if (level <= 0.0005) {
        el.style.clipPath = 'inset(100% 0 0 0)'
        return
      }
      const top = (1 - level) * 100
      const pts: string[] = ['0% 100%']
      for (let i = 0; i <= N; i++) {
        const x = i / N
        // 1.6 waves across the screen, the two surfaces out of step.
        const y = a * Math.sin(x * Math.PI * 2 * 1.6 + shift) - lift
        pts.push(`${(x * 100).toFixed(2)}% calc(${top.toFixed(3)}% + ${y.toFixed(1)}px)`)
      }
      pts.push('100% 100%')
      el.style.clipPath = `polygon(${pts.join(',')})`
    }
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (last && now - last < 32) return
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      const w = want.current
      // A jump in the block (not the tick's creep) sloshes the water.
      if (Math.abs(w.gone - aim) > 0.02) slosh = Math.min(1.5, slosh + Math.abs(w.gone - aim) * 3)
      aim = w.gone
      level = flat ? aim : level + (aim - level) * Math.min(1, dt * 2.2)
      slosh *= Math.exp(-dt * 0.7)
      const vmin = Math.min(innerWidth, innerHeight) / 100
      const rest = w.calm ? 0.5 : 1.6
      amp += ((flat ? 0 : (rest + slosh * 2.5) * vmin) - amp) * Math.min(1, dt * 1.5)
      phase += dt * (w.calm ? 0.35 : 1.3 + slosh)
      surface(back.current, amp * 0.35, -phase * 0.8 + 2.1, amp * 0.85)
      surface(front.current, 0, phase, amp)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [front, back])
}

export function Immersive({ s, close }: { s: MayorlyState; close: () => void }) {
  const now = useNow(250)
  const tall = useTall()
  const [here, setHere] = useState<string | null>(null)
  const [still, setStill] = useState(false)
  const front = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void bridge.getInfo().then((info) => setHere(info.device)).catch(() => {})
  }, [])

  // The notices Immersive has a line for, the pet being hidden: what ended while nobody was here, and what voice did.
  const [line, setLine] = useState<string | null>(null)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const off = bridge.onClerk((n) => {
      if (!n.immersive) return
      clearTimeout(t)
      setLine(n.text)
      say(n.text)
      t = setTimeout(() => setLine(null), n.stay ?? 5000)
    })
    return () => {
      clearTimeout(t)
      off()
    }
  }, [])

  // A clock on the wall has no pointer: it hides after a moment of stillness and comes back on a move.
  useEffect(() => {
    let t = setTimeout(() => setStill(true), 2500)
    const moved = () => {
      setStill(false)
      clearTimeout(t)
      t = setTimeout(() => setStill(true), 2500)
    }
    window.addEventListener('pointermove', moved)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointermove', moved)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = actionFor(e, 'immersive', s.settings)
      if (a === 'immersive.close') {
        e.preventDefault()
        recordUse(a)
        close()
      } else if (a === 'immersive.hold') {
        e.preventDefault()
        if (e.repeat) return
        recordUse(a)
        const st = s.desk.status
        if (st === 'running') void dispatch({ type: 'desk/pause' })
        else if (st === 'paused' || st === 'ready') void dispatch({ type: 'desk/resume' })
      } else if (a === 'immersive.chore' || a === 'immersive.another') {
        const asked = shownChore(s, Date.now()) ?? askedChore(s)
        if (!asked || e.repeat) return
        e.preventDefault()
        recordUse(a)
        // With the list to pick from, Another brings the first one, and Enter waits for one to be there.
        if (a === 'immersive.another') void dispatch(asked.chore ? { type: 'chore/another' } : { type: 'chore/another', id: asked.others[0]?.id })
        else if (asked.chore) void dispatch({ type: 'chore/done', id: asked.chore.id, done: !asked.done })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s, close])

  // The pet, which says the desk's news, is hidden meanwhile.
  useDeskSaid(s)
  const deaf = useVoiceLight()?.deaf ?? null
  const eye = useEyeRing()
  const face = faceOf(s, now, here)
  const asks = useEyeTells(eye?.tells)
  const says = line ?? asks
  const f = says === null ? face : { ...face, code: null, state: says, counts: [] }
  const hold = keysFor('immersive.hold', s.settings)[0]
  const leave = keysFor('immersive.close', s.settings)[0]
  const hk = s.settings.hotkeys.immersive
  const asked = shownChore(s, now) ?? askedChore(s)
  const [did, other] = [keysFor('immersive.chore', s.settings)[0], keysFor('immersive.another', s.settings)[0]]
  const keys = [asked?.chore && did ? `${keyLabel(did)} ${asked.done ? 'if it is not done' : 'when it is done'}` : null, asked && !asked.done && asked.others.length && other ? `${keyLabel(other)} for ${asked.chore ? 'another' : 'the first'}` : null, s.desk.block && hold ? `${keyLabel(hold)} to ${s.desk.status === 'running' ? 'hold' : s.desk.status === 'ready' ? 'start' : 'resume'}` : null, leave ? `${keyLabel(leave)}${hk ? ` or ${hotkeyLabel(hk)}` : ''} to leave` : null].filter(Boolean).join('     ')
  // The face is in the task's colour (its ledger's); the part of the block gone is water in it, the
  // same colour deeper, with a paler wave behind.
  const ink = f.fill
  const deep = `color-mix(in srgb, ${f.fill} 52%, #000)`
  const mid = `color-mix(in srgb, ${f.fill} 74%, #000)`
  useWater(front, back, f.gone ?? 0, f.quiet)
  const ground = Math.min(1, Math.max(0, s.settings.immersive?.ground ?? 0.6))

  return (
    <main className={`immersive${still ? ' is-still' : ''}${f.quiet ? ' is-quiet' : ''}`} style={{ '--ground': ground } as CSSProperties} aria-label="Immersive timer">
      <Layer f={f} keys={keys} ink={ink} code={ink} tall={tall} deaf={deaf} eye={eye} />
      <div ref={back} className="imm-tide" aria-hidden>
        <Layer f={f} keys={keys} ink={mid} code={mid} tall={tall} deaf={deaf} eye={eye} />
      </div>
      <div ref={front} className="imm-tide" aria-hidden>
        <Layer f={f} keys={keys} ink={deep} code={deep} tall={tall} deaf={deaf} eye={eye} />
      </div>
    </main>
  )
}
