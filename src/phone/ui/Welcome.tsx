import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { AppleLogo, ArrowLeft, Check, GoogleLogo, Play, X } from '@phosphor-icons/react'
import { LEDGER_CAP, readLine, whenSaid } from '@core/index'
import { isEnter } from '../../shared/ime'
import { THEME_COLORS } from '../../shared/themes'
import { allThings, firstLine, firstNew, HOURS, hoursNow, JOB_LEDGER, jobChoices, jobNow, nothingHere, OFFERS, withHours } from '../../shared/welcome'
import { SLOGAN, WHAT } from '../../shared/words'
import { Glyph } from '../../renderer/src/lib/glyphs'
import { Pixel } from '../../renderer/src/lib/Pixel'
import { accountsAvailable, signInWithApple, signInWithGoogle, useAccount } from '../account'
import { captureLine } from '../ai'
import { appleAvailable } from '../apple'
import { captured, refuse, tap } from '../feel'
import { comeUp } from '../focus'
import { googleAvailable } from '../google'
import { isTopSheet } from '../sheets'
import { onThisDevice } from '../platform'
import { act, current, useMayorly } from '../store'
import { holdToast, showToast } from '../toast'
import { closeHelp, endWelcome, iconFor, pickJob, pickOffer, pickOwn, signedHere, STEPS, toStep, useWelcome, type Step } from '../welcome'
import { Sources } from './MoveIn'
import { Help } from './Help'
import '../welcome.css'

// Somebody's first minute on the phone, in three screens over the whole of it: what Mayorly is with the parts of a life
// to pick from, when things get done with signing in, and a first task that is really made. Each may be left at any time.
// Which screen it is at and whether it was seen is ../welcome.ts; what it offers is shared/welcome.ts, as on a computer.

/** Whichever of the welcome and Help is up. One line in App, over the sheets. */
export function WelcomeHost() {
  const v = useWelcome()
  return (
    <>
      <AnimatePresence>{v.card === 'welcome' && <Welcome key={`welcome-${v.n}`} />}</AnimatePresence>
      <AnimatePresence>{v.card === 'help' && <Help key={`help-${v.n}`} onClose={closeHelp} />}</AnimatePresence>
    </>
  )
}

/** Left before its end: where it is to be found again. */
function leave() {
  endWelcome()
  showToast('Settings has Help, and this welcome again', { ms: 5000 })
}

function Welcome() {
  const { step, way, signed } = useWelcome()
  const s = useMayorly()
  const { account } = useAccount()
  // As a sheet does (parts.tsx): a toast waits, Escape closes what is on top, and one on its way out takes no more taps.
  useEffect(() => holdToast(), [])
  const present = useIsPresent()
  const me = useRef<symbol | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!present) return
    const up = comeUp(panel.current!, panel.current!.querySelector('h1')!)
    me.current = up.id
    return up.gone
  }, [present])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && me.current && isTopSheet(me.current)) leave()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const at = STEPS.indexOf(step)
  // Signed in from here to an account that has something in it: they know their way about.
  const theirs = signed && !!account && !nothingHere(s)
  return createPortal(
    <motion.div
      ref={panel}
      className="sheet-layer welc"
      role="dialog"
      aria-modal
      aria-label="Welcome to Mayorly"
      style={present ? undefined : { pointerEvents: 'none' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.2 } }}
      exit={{ opacity: 0, y: 24, transition: { duration: 0.18 } }}
    >
      <header className="welc-top">
        {at > 0 && !theirs
          ? <button type="button" className="welc-back" aria-label="Back" onClick={() => { tap(); toStep(STEPS[at - 1]) }}><ArrowLeft size={22} /></button>
          : <span />}
        <ol className="welc-steps" aria-label={`Screen ${at + 1} of ${STEPS.length}`}>
          {STEPS.map((x, i) => <li key={x} className={i === at ? 'is-on' : i < at ? 'is-done' : ''} />)}
        </ol>
        {theirs ? <span /> : <button type="button" className="welc-leave" onClick={() => { tap(); leave() }}>Not now</button>}
      </header>
      <AnimatePresence mode="popLayout" initial={false} custom={way}>
        <motion.div
          key={theirs ? 'theirs' : step}
          className="welc-page"
          custom={way}
          variants={{
            from: (w: number) => ({ opacity: 0, x: w * 70 }),
            here: { opacity: 1, x: 0, transition: { type: 'spring', stiffness: 380, damping: 34 } },
            gone: (w: number) => ({ opacity: 0, x: w * -70, transition: { duration: 0.14 } }),
          }}
          initial="from"
          animate="here"
          exit="gone"
        >
          {theirs ? <Theirs name={account.name} /> : page(step)}
        </motion.div>
      </AnimatePresence>
    </motion.div>,
    document.body,
  )
}

const page = (step: Step): ReactNode => (step === 'parts' ? <Hello /> : step === 'move' ? <Move /> : step === 'ledgers' ? <Parts /> : step === 'hours' ? <Hours /> : <FirstTask />)

/** What a screen has to say, scrolling where it is long, over the one button that goes on. */
function Screen({ title, lead, art, foot, children }: { title: string; lead: ReactNode; art?: ReactNode; foot: ReactNode; children?: ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null)
  // Whoever has it read out hears each new screen from its title.
  const first = useRef(true)
  useLayoutEffect(() => {
    if (!first.current) return
    first.current = false
    const h = head.current
    if (!h || !document.activeElement?.closest('.welc')) return
    h.dataset.led = ''
    h.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <div className="welc-body">
        {art}
        <h1 ref={head} tabIndex={-1}>{title}</h1>
        <p className="welc-lead">{lead}</p>
        {children}
      </div>
      <footer className="welc-foot">{foot}</footer>
    </>
  )
}

const Tomato = () => (
  <motion.span className="welc-tomato" aria-hidden initial={{ y: -70, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 13, delay: 0.12, opacity: { duration: 0.1, delay: 0.12 } }}>
    <Pixel id="icon.tomato" scale={4} />
  </motion.span>
)

// ---- what it is, and the parts of a life ----

function Hello() {
  const [signing, setSigning] = useState(false)
  if (signing) return <SignIn back={() => setSigning(false)} />
  return <Screen title={SLOGAN} art={<Tomato />} lead={WHAT} foot={<>
    <button className="primary" onClick={() => toStep('move')}>Bring your tasks with you</button>
    <button className="welc-else" onClick={() => toStep('ledgers')}>Start fresh</button>
    {accountsAvailable && (appleAvailable() || googleAvailable()) && <button className="welc-else" onClick={() => setSigning(true)}>I have Mayorly already. Sign in</button>}
  </>} />
}

function Move() {
  const next = () => toStep('ledgers')
  const [finished, finish] = useState(false)
  return <Screen title="Bring your tasks with you" lead="See what comes in before you decide." foot={
    <button className={finished ? 'primary' : 'welc-else'} onClick={next}>{finished ? 'Choose ledgers' : 'Start fresh'}</button>
  }>
    <Sources next={next} onFinished={finish} />
  </Screen>
}

function Parts() {
  const s = useMayorly()
  const { offers: on, own } = useWelcome()
  const [name, setName] = useState('')
  const [belongs, setBelongs] = useState('')
  const [signing, setSigning] = useState(false)
  const has = (n: string) => [...s.ledgers, ...own].some((l) => l.name.trim().toLowerCase() === n.trim().toLowerCase())
  const offers = OFFERS.filter((o) => !s.ledgers.some((l) => l.name.trim().toLowerCase() === o.name.toLowerCase()))
  const room = LEDGER_CAP - s.ledgers.length - on.length - own.length
  const canSign = accountsAvailable && (appleAvailable() || googleAvailable())

  const toggle = (n: string) => {
    if (on.includes(n)) return pickOffer(n, false)
    if (room <= 0) return refuse()
    tap()
    pickOffer(n, true)
  }
  /** What is in the two boxes, put with the rest. */
  const add = () => {
    const n = name.trim()
    if (!n) return
    const offer = offers.find((o) => o.name.toLowerCase() === n.toLowerCase())
    setName('')
    setBelongs('')
    if (offer) return pickOffer(offer.name, true)
    if (room <= 0 || has(n)) return refuse()
    tap()
    pickOwn({ name: n, belongs: belongs.trim() }, true)
  }
  const some = on.length + own.length > 0 || !!name.trim()
  if (signing) return <SignIn back={() => setSigning(false)} />
  return (
    <Screen
      title="Which parts does your life have?"
      lead="Each becomes a ledger, the place its tasks are filed under."
      foot={
        <>
          <button type="button" className="primary" onClick={() => { add(); tap(); toStep('hours') }}>{some ? 'Go on with these' : s.ledgers.length ? 'Go on' : 'Go on without'}</button>
          {canSign && <button type="button" className="welc-else" onClick={() => { tap(); setSigning(true) }}>I have Mayorly already: sign in</button>}
        </>
      }
    >
      <div className="welc-parts">
        {s.ledgers.map((l) => (
          <span key={l.id} className="welc-part is-there" style={{ '--c': THEME_COLORS[l.theme ?? 'amber'] } as CSSProperties}>
            <Glyph name={l.glyph} size={22} />
            <span className="welc-words"><b>{l.name}</b><span>{l.id.startsWith('import:ledger:') ? 'Made from your tasks.' : 'Yours already.'}</span></span>
            <Check size={16} weight="bold" aria-hidden />
          </span>
        ))}
        {offers.map((o) => (
          <button key={o.name} type="button" className={`welc-part ${on.includes(o.name) ? 'is-on' : ''}`} aria-pressed={on.includes(o.name)} style={{ '--c': THEME_COLORS[o.theme] } as CSSProperties} onClick={() => toggle(o.name)}>
            <Glyph name={o.glyph} size={22} />
            <span className="welc-words"><b>{o.name}</b><span>{o.belongs}</span></span>
            <span className="welc-tick" aria-hidden>{on.includes(o.name) && <Check size={14} weight="bold" />}</span>
          </button>
        ))}
        {own.map((o) => (
          <button key={o.name} type="button" className="welc-part is-on is-own" aria-label={`Take ${o.name} out`} onClick={() => pickOwn(o, false)}>
            <Glyph name={iconFor(o)} size={22} />
            <span className="welc-words"><b>{o.name}</b><span>{o.belongs || 'Filed here when you say so.'}</span></span>
            <X size={14} weight="bold" aria-hidden />
          </button>
        ))}
        {room > 0 && (
          <span className="welc-own">
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); add() } }} placeholder="One of your own" aria-label="A part of your own" maxLength={24} enterKeyHint="done" autoComplete="off" />
            {name.trim() && <input className="field" value={belongs} onChange={(e) => setBelongs(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); add() } }} placeholder="What belongs in it?" aria-label={`What belongs in ${name.trim()}`} enterKeyHint="done" autoComplete="off" />}
          </span>
        )}
      </div>
    </Screen>
  )
}

// ---- signing in ----

/** Apple's and Google's buttons, and why it came to nothing. */
function SignButtons() {
  const [via, setVia] = useState<'apple' | 'google' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const go = async (how: 'apple' | 'google') => {
    setVia(how)
    setError(null)
    try {
      await (how === 'apple' ? signInWithApple() : signInWithGoogle())
      signedHere()
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      if (m !== 'cancelled') setError(m)
    } finally {
      setVia(null)
    }
  }
  return (
    <div className="welc-sign">
      {appleAvailable() && <button type="button" className="primary apple-signin" disabled={!!via} onClick={() => void go('apple')}><AppleLogo size={20} weight="fill" aria-hidden />{via === 'apple' ? 'Signing in' : 'Sign in with Apple'}</button>}
      {googleAvailable() && <button type="button" className="primary" disabled={!!via} onClick={() => void go('google')}><GoogleLogo size={20} weight="bold" aria-hidden />{via === 'google' ? 'Signing in' : 'Sign in with Google'}</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

/** Somebody who has it on a computer: nothing to pick, their account brings it. */
function SignIn({ back }: { back: () => void }) {
  const { account, sync } = useAccount()
  return (
    <Screen
      title={account ? 'Signed in.' : 'Welcome back.'}
      lead={!account ? 'Sign in as you did there, and everything you have is here in a moment.' : sync.phase === 'error' ? sync.message ?? 'The account did not answer.' : sync.phase === 'syncing' ? 'Looking at what is in your account.' : 'Nothing is in this account yet, so set it up here.'}
      foot={<button type="button" className={account ? 'primary' : 'welc-else'} onClick={() => { tap(); back() }}>{account ? 'Set it up' : 'Back'}</button>}
    >
      {!account && <SignButtons />}
    </Screen>
  )
}

function Theirs({ name }: { name: string | null }) {
  const s = useMayorly()
  const open = s.entries.filter((e) => e.doneAt === null).length
  return (
    <Screen
      art={<Tomato />}
      title={`Welcome back${name ? `, ${name.split(' ')[0]}` : ''}.`}
      lead={open ? `Your ${open === 1 ? 'one open task is' : `${open} open tasks are`} here, with everything else.` : 'Everything in your account is here.'}
      foot={<button type="button" className="primary" onClick={() => { tap(); endWelcome() }}>To my tasks</button>}
    />
  )
}

// ---- when, and the account ----

function Hours() {
  const s = useMayorly()
  const { account } = useAccount()
  const { offers, own, job } = useWelcome()
  const now = hoursNow(s)
  // A job by day, and nothing here says what of it all is the job: asked, or its hours would stand empty.
  const jobs = jobChoices(s, { offers, own })
  const choose = (id: string) => {
    const calendar = withHours(s, id)
    if (!calendar || id === now) return
    tap()
    act({ type: 'settings/update', patch: { calendar } })
  }
  const canSign = accountsAvailable && (appleAvailable() || googleAvailable())
  return (
    <Screen
      title="When do you get things done?"
      lead={now === null ? 'The calendar gives your tasks a place in these hours. You have hours of your own set, which stay until you pick here.' : 'The calendar gives your tasks a place in these hours, and moves them when your day goes another way.'}
      foot={<button type="button" className="primary" onClick={() => { tap(); toStep('first') }}>{canSign && !account ? 'Go on without an account' : 'Go on'}</button>}
    >
      <div className="welc-parts" role="radiogroup" aria-label="When do you get things done?">
        {HOURS.map((h) => (
          <button key={h.id} type="button" role="radio" aria-checked={now === h.id} className={`welc-part ${now === h.id ? 'is-on' : ''}`} onClick={() => choose(h.id)}>
            <span className="welc-words"><b>{h.title}</b><span>{h.says}</span></span>
            <span className="welc-tick" aria-hidden>{now === h.id && <Check size={14} weight="bold" />}</span>
          </button>
        ))}
      </div>
      {jobs.length > 0 && (
        <>
          <p className="welc-note">Where do the tasks of the job go? From 9 to 5 only those are planned, as you have it in Settings.</p>
          <div className="welc-try" role="radiogroup" aria-label="Where do the tasks of the job go?">
            {jobs.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={x === jobNow(jobs, job)} className={`btn ${x === jobNow(jobs, job) ? 'white' : ''}`} onClick={() => { tap(); pickJob(x) }}>
                {x === JOB_LEDGER ? `${x}, a new ledger` : x}
              </button>
            ))}
          </div>
        </>
      )}
      {account
        ? <p className="welc-note">Signed in as {account.name ?? account.email}.</p>
        : canSign && (
          <>
            <h2 className="section-title">On your other devices too</h2>
            <p className="welc-note">Everything works without an account and stays {onThisDevice}. Signed in, the same list is on your computers, and a copy of the last thirty days is kept.</p>
            <SignButtons />
          </>
        )}
    </Screen>
  )
}

// ---- a first task ----

function FirstTask() {
  const s = useMayorly()
  const [text, setText] = useState('')
  const busy = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  const tz = s.settings.calendar.tz
  const line = text.trim()
  const read = line ? readLine(line, s.ledgers, Date.now(), tz, s.settings.reminders.morningMin) : null
  const when = read ? whenSaid(read, Date.now(), tz) : ''
  const known = OFFERS.filter((o) => s.ledgers.some((l) => l.name.toLowerCase() === o.name.toLowerCase())).slice(0, 3)
  const lines = known.length ? known.map((o) => `${o.name.toLowerCase()}: ${o.task}`) : [firstLine(s.ledgers)]
  const put = async (start: boolean) => {
    if (!line || busy.current) return
    busy.current = true
    const had = allThings(current())
    captured()
    endWelcome()
    await captureLine(line, start)
    if (start) return
    const made = firstNew(current(), had)
    const where = made?.kind === 'entry' ? current().ledgers.find((l) => l.id === current().entries.find((e) => e.id === made.id)?.ledgerId)?.name ?? 'the tray' : null
    if (made) showToast(where ? `${made.title} is in ${where}, under Ledgers` : `${made.title} is written down`, { ms: 5000, name: made.title })
  }
  return (
    <Screen
      title="Write down one thing you have to do."
      lead={<>From now on the white button at the foot of the screen takes the next one, typed or said.</>}
      foot={
        <>
          <button type="button" className="primary" disabled={!line} onClick={() => void put(true)}><Play size={18} weight="fill" aria-hidden />Add and start</button>
          {line
            ? <button type="button" className="welc-else" onClick={() => void put(false)}>Only add it</button>
            : <button type="button" className="welc-else" onClick={() => { tap(); leave() }}>I will do it later</button>}
        </>
      }
    >
      <input
        ref={field} className="field welc-line" value={text} onChange={(e) => setText(e.target.value)} placeholder={lines[0]} aria-label="A first task" enterKeyHint="go" autoComplete="off"
        onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void put(true) } }}
      />
      <p className="welc-note" role="status">{line && when ? `${when.replace(/^,\s*/, '').replace(/^./, (c) => c.toUpperCase())}.` : `${s.ledgers.length ? 'The word in front says which ledger. ' : ''}~30 is how many minutes it takes, and a day is written as you would say it: by friday.`}</p>
      {!line && (
        <div className="welc-try">
          {lines.map((x) => <button key={x} type="button" className="btn" onClick={() => { tap(); setText(x) }}>{x}</button>)}
        </div>
      )}
      <p className="welc-note">Started, it runs on the Desk for {Math.round(s.settings.focusMin)} minutes, and then you rest.</p>
    </Screen>
  )
}
