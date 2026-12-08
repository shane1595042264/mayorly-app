import { useEffect, useState, type CSSProperties } from 'react'
import { blockView, clock, dayStats, nextBlock, startOfDay, taskTomatoes, tomatoLabel, type MayorlyState } from '@core/index'
import { COUCH_COLOR, pulseColor } from '../../../shared/pulse'
import { REST_COLOR } from '../../../shared/impact'
import { bridge } from '../bridge'
import { actionFor, keyLabel, keysFor, recordUse } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'
import { dispatch, useMayorly, useNow } from '../store'
import '../styles/immersive.css'

// Immersive: the whole screen is the timer. One very large thing, the time; one large thing, what
// it is for; one small line, the rest. The block ripens as it runs: its colour rises from the foot
// of the screen as a flat field, and everything it covers is drawn again in the ink that reads on
// it, so the time and the task stay legible across the edge. Across the room, the height of the
// colour says how much is gone before the digits do.

/** The macOS and Windows window: `?immersive`, its own page. */
export function ImmersiveApp() {
  const s = useMayorly()
  if (!s) return null
  return <Immersive s={s} close={() => bridge.toggleImmersive()} />
}

/** Black or white, whichever reads on a field of this colour. */
function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#0b0d0e'
  const n = parseInt(m[1], 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  // Contrast against near-black and white; the larger wins.
  return (L + 0.05) / 0.0055 >= 1.05 / (L + 0.05) ? '#0b0d0e' : '#ffffff'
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
  const today = dayStats(s, startOfDay(now), now).tomatoes
  if (!v) {
    const next = nextBlock(s, now)
    const entry = next ? s.entries.find((e) => e.id === next.entryId) : null
    // The wall clock and the next block in one format, the clock's.
    const fmt = (t: number) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: s.settings.calendar.tz || undefined }).format(t)
    return {
      time: fmt(now),
      title: entry && next ? `Next: ${entry.title}` : 'Desk idle',
      code: null,
      state: entry && next ? `At ${fmt(Math.max(next.start, now))}. ${hotkeyLabel(s.settings.hotkeys.plus)} to deploy.` : `${hotkeyLabel(s.settings.hotkeys.plus)} to deploy.`,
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
  const state = held
    ? `Running on ${s.desk.device!.name}`
    : v.status === 'paused' ? `${kind}, on hold` : v.status === 'ready' ? `${kind}, ready to start` : kind
  const grown = taskTomatoes(s, now)
  const counts = [grown !== null ? `${tomatoLabel(grown)} on this` : null, `${today} today`].filter((x): x is string => x !== null)
  return {
    time,
    title,
    code: b.kind === 'focus' ? v.ledger?.code ?? 'FREE' : null,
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

function Layer({ f, keys, ink, code, tall }: { f: Face; keys: string; ink?: string; code?: string; tall: boolean }) {
  return (
    <div className="imm-face" style={ink ? ({ color: ink } as CSSProperties) : undefined}>
      <div className="imm-top">
        <p className="imm-state">
          {f.code && <span className="imm-code" style={{ color: code }}>{f.code}</span>}
          <span>{f.state}</span>
          {f.counts.map((c) => <span key={c} className="imm-count">{c}</span>)}
        </p>
        <p className="imm-keys">{keys}</p>
      </div>
      <h1 className="imm-title">{f.title}</h1>
      <Time time={f.time} tall={tall} />
    </div>
  )
}

export function Immersive({ s, close }: { s: MayorlyState; close: () => void }) {
  const now = useNow(250)
  const tall = useTall()
  const [here, setHere] = useState<string | null>(null)
  const [still, setStill] = useState(false)
  useEffect(() => {
    void bridge.getInfo().then((info) => setHere(info.device)).catch(() => {})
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
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s, close])

  const f = faceOf(s, now, here)
  const hold = keysFor('immersive.hold', s.settings)[0]
  const leave = keysFor('immersive.close', s.settings)[0]
  const hk = s.settings.hotkeys.immersive
  const keys = [s.desk.block && hold ? `${keyLabel(hold)} to ${s.desk.status === 'running' ? 'hold' : s.desk.status === 'ready' ? 'start' : 'resume'}` : null, leave ? `${keyLabel(leave)}${hk ? ` or ${hotkeyLabel(hk)}` : ''} to leave` : null].filter(Boolean).join('     ')
  // Held or waiting, the colour stands where it stopped, sunk toward the ground.
  const fill = f.quiet ? `color-mix(in srgb, ${f.fill} 42%, #0b0d0e)` : f.fill
  const ink = inkOn(f.fill)
  const top = f.gone === null ? 100 : (1 - f.gone) * 100

  return (
    <main className={`immersive${still ? ' is-still' : ''}${f.quiet ? ' is-quiet' : ''}`} aria-label="Immersive timer">
      <Layer f={f} keys={keys} code={f.fill} tall={tall} />
      <div className="imm-tide" aria-hidden style={{ background: fill, clipPath: `inset(${top}% 0 0 0)` }}>
        <Layer f={f} keys={keys} ink={f.quiet ? undefined : ink} code={f.quiet ? f.fill : ink} tall={tall} />
      </div>
    </main>
  )
}
