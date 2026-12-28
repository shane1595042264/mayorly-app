import { Component, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Bridge } from '../../../shared/bridge'
import { BUILD } from '../../../shared/build'
import { crashReport, crashText, sameCrash, type CrashReport, type CrashWord } from '../../../shared/crash'
import { bridge } from '../bridge'
import { onceMore, pageHere, systemHere } from './broke'
import '../styles/broke.css'

// One throw in a render must not leave an invisible window. The state lives in the main process, so nothing is lost
// with a page. It draws itself once more on its own; when that breaks as well, a card says what happened, in the
// tomato's place where nothing was open, with what there is to do about it. What can be copied or sent is where in the
// code it was and nothing else (shared/crash.ts): the error's own words may have a title in them.

/** The shell's side of a crash report (src/main/crashes.ts). A page in a browser has none. */
const crashed = (bridge as Bridge & { crashed?: (r: CrashReport, send?: boolean) => Promise<CrashWord> }).crashed

const page = pageHere(location.search)
const reported = (error: unknown, within?: string | null) => crashReport(error, BUILD, systemHere(bridge.kind !== 'electron', navigator.userAgent), within ?? '')

/** When this page broke, since it was loaded. */
const times: number[] = []

interface State { broke: boolean; report: CrashReport | null; word: CrashWord | null }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { broke: false, report: null, word: null }
  private timer = 0
  private readonly told: CrashReport[] = []

  static getDerivedStateFromError(): Partial<State> {
    return { broke: true }
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    const e = error instanceof Error ? (error.stack ?? error.message) : String(error)
    bridge.log('error', `${e}\n${info.componentStack ?? ''}`)
    const report = reported(error, info.componentStack)
    const again = onceMore(page, times, Date.now())
    times.push(Date.now())
    void this.tell(report).then((word) => this.setState({ word }))
    if (again === null) this.setState({ report })
    else this.timer = window.setTimeout(() => this.setState({ broke: false, report: null }), again)
  }

  /** An error outside of the drawing, as a button is pressed: the page goes on, and nothing else would say so. */
  private readonly missed = (e: ErrorEvent) => {
    if (!e.error) return
    const report = reported(e.error)
    if (this.told.some((r) => sameCrash(r, report))) return
    bridge.log('error', `nobody caught: ${e.error instanceof Error ? (e.error.stack ?? e.error.message) : String(e.error)}`)
    void this.tell(report)
  }

  private async tell(report: CrashReport): Promise<CrashWord | null> {
    // Of one that comes again and again, the first is enough.
    if (this.told.length < 20) this.told.push(report)
    return crashed ? crashed(report).catch(() => null) : null
  }

  componentDidMount() {
    window.addEventListener('error', this.missed)
  }

  componentWillUnmount() {
    window.removeEventListener('error', this.missed)
    clearTimeout(this.timer)
  }

  render() {
    if (!this.state.broke) return this.props.children
    return this.state.report && <Broke report={this.state.report} word={this.state.word} />
  }
}

const reload = () => {
  // The window is the size of what was open; the page begins with nothing open.
  if (!page) bridge.setMode('field')
  location.reload()
}

/** What Esc does on a window of its own. */
const CLOSE: Record<string, () => void> = {
  drawer: () => bridge.closeDrawer(),
  switchlog: () => bridge.switchLog?.close(),
  immersive: () => bridge.toggleImmersive(),
  answer: () => bridge.answers?.close(),
}

const SAID: Record<CrashWord, string> = {
  sent: 'A report of it was sent.',
  waits: 'A report of it goes out as soon as it can.',
  off: 'This copy of Mayorly has nowhere to send a report.',
}

export function Broke({ report, word }: { report: CrashReport; word: CrashWord | null }) {
  // With nothing open the window has no keyboard, and on a Mac it is no bigger than the tomato: the card is as small,
  // and grows when it is asked for more. A chore's window has no room for more.
  const small = page === 'chore'
  const [open, setOpen] = useState(() => !small && (!!page || document.hasFocus()))
  const [copied, setCopied] = useState(false)
  const [sent, setSent] = useState<CrashWord | null>(null)
  const [place, setPlace] = useState<CSSProperties>()
  /** The window is no bigger than the card: a chore's, or the pet's on a Mac. */
  const [own, setOwn] = useState(small)
  const first = useRef<HTMLButtonElement>(null)

  const grow = () => {
    bridge.setMode('deck')
    setOpen(true)
  }
  const leave = () => {
    if (!page) {
      bridge.setMode('field')
      return setOpen(false)
    }
    CLOSE[page]?.()
    // The drawer is kept between uses: the next time it is a page like any other again.
    location.reload()
  }
  const copy = () => void navigator.clipboard.writeText(crashText(report)).then(() => setCopied(true), () => {})
  const send = () => {
    if (!crashed || sent || word === 'sent') return
    setSent('waits')
    void crashed(report, true).then(setSent, () => setSent(null))
  }

  useEffect(() => {
    if (open) return first.current?.focus()
    // On Windows the overlay is the whole screen, and the card stands where the tomato was left in it.
    if (!page) void bridge.getLayout().then(({ compact, pet }) => {
      if (compact) return setOwn(true)
      if (!pet) return
      const left = Math.min(Math.max(8, pet.x - SMALL.width / 2), innerWidth - SMALL.width - 8)
      const bottom = Math.min(Math.max(8, innerHeight - pet.y), innerHeight - SMALL.height - 8)
      setPlace({ left, bottom, right: 'auto' })
    }).catch(() => {})
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (e.key === 'Escape') leave()
      else if (e.code === 'KeyC') copy()
      else if (e.code === 'KeyS') send()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    // Another app was clicked, or the deck's own key: whatever else is open closes then too.
    const off = page ? () => {} : bridge.onCommand((c) => (c === 'close' || c === 'deck') && leave())
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  })

  if (!open) return (
    // Off a Mac nothing of the overlay takes the pointer by itself, and what tells it to is gone with the page.
    <div className={`broke broke-small ${own ? 'is-own' : ''}`} style={place} role="alert" onPointerEnter={() => bridge.setHit(true)} onPointerLeave={() => bridge.setHit(false)}>
      <p className="broke-title">Mayorly stopped drawing</p>
      <div className="broke-ways">
        <button type="button" className="btn small primary" onClick={reload}>Try again</button>
        {!small && <button type="button" className="btn small" onClick={grow}>Details</button>}
      </div>
    </div>
  )
  const gone = sent ?? (word === 'sent' ? 'sent' : null)
  return (
    <div className="broke-over" onPointerDown={(e) => e.target === e.currentTarget && leave()}>
      <div className="broke broke-full" role="alertdialog" aria-labelledby="broke-title" aria-describedby="broke-said">
        <h1 className="broke-title" id="broke-title">{page ? 'This window stopped drawing' : 'Mayorly stopped drawing'}</h1>
        <p id="broke-said">Something on the screen broke, twice in a row. Your tasks are as you left them, and the timer goes on as it was.</p>
        <pre className="broke-details mono" aria-label="Details">{crashText(report)}</pre>
        <p className="broke-note">This says where in the code it broke. There is no title, name or folder in it.{gone && ` ${SAID[gone]}`}</p>
        <div className="broke-ways">
          <button ref={first} type="button" className="btn primary" onClick={reload}>Try again <span className="key">Enter</span></button>
          <button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy the details'} <span className="key">C</span></button>
          {crashed && !gone && <button type="button" className="btn" onClick={send}>Send a report <span className="key">S</span></button>}
        </div>
      </div>
    </div>
  )
}

/** The small card, as broke.css has it. */
const SMALL = { width: 214, height: 84 }
