import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRight, Check, Export, GoogleLogo, Plus, X } from '@phosphor-icons/react'
import { LEDGER_CAP, type HoursWindow, type MayorlyState } from '@core/index'
import { isEnter } from '../../../shared/ime'
import { THEME_COLORS } from '../../../shared/themes'
import { firstLine, HOURS, hoursNow, JOB_LEDGER, jobChoices, jobNow, nothingHere, OFFERS, withHours } from '../../../shared/welcome'
import { SLOGAN, WHAT, WHAT_TOMATO } from '../../../shared/words'
import { bridge } from '../bridge'
import { Glyph } from '../lib/glyphs'
import { lettered } from '../lib/letters'
import { Pixel } from '../lib/Pixel'
import { sfx } from '../lib/sound'
import { iconFor, makePicked, pick, signInHere, STEPS, toStep, useWelcome, welcomeNow, type Coach, type Step } from '../lib/welcome'
import { dispatch, useAccount, useSyncStatus } from '../store'
import { KeyCap, keyNow, letGo, onControl, useCardKeys } from './cardParts'
import { ui9Frame } from './ui9'
import '../styles/welcome.css'
import '../styles/job.css'

// Somebody's first minutes: what Mayorly is in a sentence, then four short steps, each of which may be skipped, all of
// them from the keys. The last one is done for real: the shortcut opens the box, and the deck comes back with what was
// written on the flow (WelcomeCoach, below, which stands beside both). Which step it is at and whether it was seen is
// lib/welcome.ts; what it offers is shared/welcome.ts, the same as on the phone.

/** What a step does with a digit, and as it is left for the next one. */
interface Acts { digit?: (n: number) => void; next?: () => void; label?: string }

type Say = (a: Acts) => void

interface Props {
  s: MayorlyState
  /** Through with it, or enough of it. */
  leave: () => void
  /** The box for a first line. */
  write: () => void
  /** Tasks out of another app. */
  bring: () => void
}

export function Welcome({ s, leave, write, bring }: Props) {
  const v = useWelcome()
  const { step } = v
  const at = STEPS.indexOf(step)
  const acts = useRef<Acts>({})
  const [label, setLabel] = useState<string | undefined>(undefined)
  const reduce = useReducedMotion()
  // A page on its way out is still drawn for a moment, and has no more say in what a key does.
  const says = useMemo(() => Object.fromEntries(STEPS.map((id) => [id, (a: Acts) => {
    if (welcomeNow().step !== id) return
    acts.current = a
    setLabel(a.label)
  }])) as Record<Step, Say>, [])

  // The ledgers are made as the last step comes, and one signed in to a step ago says first what it has, or the same
  // ledger would be there twice.
  const account = useAccount()
  const sync = useSyncStatus()
  const answered = !account || sync.at !== null || sync.phase === 'error'
  useEffect(() => {
    if (step === 'keys' && answered) makePicked()
  }, [step, answered])

  const next = () => {
    acts.current.next?.()
    if (at === STEPS.length - 1) return leave()
    sfx.tick()
    toStep(STEPS[at + 1])
  }
  const back = () => {
    if (at === 0) return
    sfx.tick()
    toStep(STEPS[at - 1])
  }
  const card = useCardKeys((e, inField) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (inField) (e.target as HTMLElement).blur()
      else leave()
      return
    }
    if (inField || onControl(e)) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) next()
    } else if (e.key === 'Backspace' || e.key === 'ArrowLeft') {
      e.preventDefault()
      back()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      if (at < STEPS.length - 1) next()
    } else if (/^[1-9]$/.test(e.key)) {
      e.preventDefault()
      acts.current.digit?.(Number(e.key))
    }
  })

  const frame = ui9Frame('ui9.panel.wood', 2)
  const page = (id: Step): ReactNode => {
    const say = says[id]
    if (id === 'ledgers') return <Ledgers s={s} say={say} />
    if (id === 'hours') return <Hours s={s} say={say} />
    if (id === 'here') return <Here s={s} say={say} />
    if (id === 'keys') return <Keys s={s} say={say} write={write} bring={bring} />
    return <Hello s={s} say={say} next={next} leave={leave} bring={bring} />
  }

  return createPortal(
    <div className="keymap-wrap" role="dialog" aria-modal="true" aria-label="Welcome to Mayorly">
      <motion.section
        ref={card}
        {...lettered(true, `welcome-${step}`)}
        tabIndex={-1}
        className={`whatsnew welcome ${frame ? 'is-framed' : ''}`}
        style={frame}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 26, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={reduce ? { duration: 0.15 } : { type: 'spring', stiffness: 320, damping: 24 }}
      >
        <div className="wel-stage">
          <AnimatePresence mode="popLayout" initial={false} custom={v.way}>
            <motion.div
              key={step}
              className="wel-page"
              custom={v.way}
              variants={{
                from: (way: number) => (reduce ? { opacity: 0 } : { opacity: 0, x: way * 60 }),
                here: { opacity: 1, x: 0 },
                gone: (way: number) => (reduce ? { opacity: 0 } : { opacity: 0, x: way * -60, transition: { duration: 0.12 } }),
              }}
              initial="from"
              animate="here"
              exit="gone"
              transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 380, damping: 30 }}
            >
              {page(step)}
            </motion.div>
          </AnimatePresence>
        </div>
        {at > 0 && (
          <footer className="wel-foot">
            <ol className="wel-steps" aria-label={`Step ${at} of ${STEPS.length - 1}`}>
              {STEPS.slice(1).map((x, i) => <li key={x} className={i + 1 === at ? 'is-on' : i + 1 < at ? 'is-done' : ''} />)}
            </ol>
            <span className="wel-hint">Esc leaves it. Help brings it back.</span>
            <button type="button" className="btn ghost" onClick={(e) => (letGo(e), back())}>Back</button>
            <button type="button" className="btn primary" data-no-letters onClick={(e) => (letGo(e), next())}>{label ?? 'Next'} <KeyCap>Enter</KeyCap></button>
          </footer>
        )}
      </motion.section>
    </div>,
    document.body,
  )
}

const Head = ({ title, children }: { title: string; children: ReactNode }) => (
  <header className="wel-head">
    <h2>{title}</h2>
    <p>{children}</p>
  </header>
)

// ---- what it is ----

function Hello({ s, say, next, leave, bring }: { s: MayorlyState; say: Say; next: () => void; leave: () => void; bring: () => void }) {
  const { signing, error } = useWelcome()
  const account = useAccount()
  const sync = useSyncStatus()
  const [accounts, setAccounts] = useState(false)
  useEffect(() => void bridge.accountsAvailable().then(setAccounts), [])
  // Signed in here, and the account has something in it: they know their way about.
  const looking = !!account && sync.phase === 'syncing' && nothingHere(s)
  const theirs = !!account && !nothingHere(s)
  useEffect(() => say({}), [say])
  return (
    <div className="wel-hello">
      <Pixel id="icon.tomato" scale={5} className="wel-tomato" />
      <h2>{theirs ? `Welcome back${account?.name ? `, ${account.name.split(' ')[0]}` : ''}.` : SLOGAN}</h2>
      <p className="wel-what">{theirs ? 'Everything in your account is here now.' : WHAT}</p>
      <p>{WHAT_TOMATO}</p>
      <div className="wel-go" data-no-letters>
        {theirs
          ? <button type="button" className="btn primary" onClick={leave}>To my tasks</button>
          : <button type="button" className="btn primary" onClick={next}>Set it up, one minute <KeyCap>Enter</KeyCap></button>}
        {theirs
          ? <button type="button" className="btn ghost" onClick={next}>Show me round <KeyCap>Enter</KeyCap></button>
          : <button type="button" className="btn ghost" onClick={leave}>Not now <KeyCap>Esc</KeyCap></button>}
      </div>
      {!theirs && (
        <div className="wel-else">
          {accounts && !account && (
            <button type="button" className="wel-link" disabled={signing} onClick={() => void signInHere()}>
              <GoogleLogo size={16} weight="bold" aria-hidden /> {signing ? 'Finish in your browser' : 'I have Mayorly already: sign in'}
            </button>
          )}
          {looking && <span className="wel-link is-said">Looking at what is in your account.</span>}
          <button type="button" className="wel-link" onClick={bring}><Export size={16} aria-hidden /> Bring my tasks in from another app</button>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

// ---- the parts of a life ----

function Ledgers({ s, say }: { s: MayorlyState; say: Say }) {
  const has = (name: string) => s.ledgers.some((l) => l.name.trim().toLowerCase() === name.trim().toLowerCase())
  const { picked } = useWelcome()
  const [name, setName] = useState('')
  const [belongs, setBelongs] = useState('')
  const nameBox = useRef<HTMLInputElement>(null)
  const offers = OFFERS.filter((o) => !has(o.name))
  const own = picked.own.filter((o) => !has(o.name))
  const on = picked.offers.filter((n) => offers.some((o) => o.name === n))
  const count = on.length + own.length
  const room = LEDGER_CAP - s.ledgers.length - count

  const toggle = (n: string) => {
    const was = on.includes(n)
    if (!was && room <= 0) return sfx.nope()
    if (was) sfx.drop()
    else sfx.place()
    pick({ offers: was ? on.filter((x) => x !== n) : [...on, n], own })
  }
  const add = () => {
    const n = name.trim()
    if (!n) return false
    if (room <= 0 || has(n) || own.some((o) => o.name.toLowerCase() === n.toLowerCase())) {
      sfx.nope()
      return true
    }
    setName('')
    setBelongs('')
    // One of those offered, typed: it is that one.
    const offer = offers.find((o) => o.name.toLowerCase() === n.toLowerCase())
    sfx.place()
    pick(offer ? { offers: [...new Set([...on, offer.name])], own } : { offers: on, own: [...own, { name: n, belongs: belongs.trim() }] })
    nameBox.current?.focus()
    return true
  }
  // Every turn: what a digit or Next does goes by what is picked now.
  useEffect(() => say({ digit: (n) => offers[n - 1] && toggle(offers[n - 1].name), next: () => void add(), label: count || name.trim() ? 'Go on with these' : 'Skip' }))

  return (
    <>
      <Head title="What are the parts of your life?">
        Each one becomes a ledger, the place its tasks are filed under. Pick a few now; you can change them any day.
      </Head>
      <div className="wel-ledgers">
        {s.ledgers.map((l) => (
          <span key={l.id} className="wel-ledger is-there" style={{ '--c': THEME_COLORS[l.theme ?? 'amber'] } as CSSProperties}>
            <Check size={14} weight="bold" aria-hidden />
            <Glyph name={l.glyph} size={24} />
            <span className="wel-ledger-words"><b>{l.name}</b><span>{l.id.startsWith('import:ledger:') ? 'Made from your tasks.' : 'On your shelf already.'}</span></span>
          </span>
        ))}
        {offers.map((o, i) => (
          <button key={o.name} type="button" data-no-letters className={`wel-ledger ${on.includes(o.name) ? 'is-on' : ''}`} aria-pressed={on.includes(o.name)} style={{ '--c': THEME_COLORS[o.theme] } as CSSProperties} onClick={(e) => (letGo(e), toggle(o.name))}>
            <KeyCap>{i + 1}</KeyCap>
            <Glyph name={o.glyph} size={24} />
            <span className="wel-ledger-words"><b>{o.name}</b><span>{o.belongs}</span></span>
          </button>
        ))}
        {own.map((o) => (
          <button key={o.name} type="button" className="wel-ledger is-on is-own" aria-label={`Take ${o.name} out`} onClick={(e) => (letGo(e), sfx.drop(), pick({ offers: on, own: own.filter((x) => x !== o) }))}>
            <X size={14} weight="bold" aria-hidden />
            <Glyph name={iconFor(o)} size={24} />
            <span className="wel-ledger-words"><b>{o.name}</b><span>{o.belongs || 'Yours'}</span></span>
          </button>
        ))}
        <div className="wel-own">
          <input ref={nameBox} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); if (!add()) nameBox.current?.blur() } }} placeholder="One of your own" aria-label="One of your own" maxLength={24} spellCheck={false} />
          <input value={belongs} onChange={(e) => setBelongs(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); add() } }} placeholder="What belongs in it?" aria-label="What belongs in it" title="What you write down is filed by this sentence" maxLength={160} spellCheck={false} />
          <button type="button" className="icon-btn" aria-label="Add it" disabled={!name.trim()} onClick={(e) => (letGo(e), add())}><Plus size={16} weight="bold" /></button>
        </div>
      </div>
    </>
  )
}

// ---- when ----

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** Monday first: the weekend stands together. */
const ORDER = [1, 2, 3, 4, 5, 6, 0]
/** A week at a glance: a column a day, from six in the morning to midnight. */
function Week({ hours, work }: { hours: HoursWindow[][]; work?: HoursWindow[][] }) {
  const bar = (w: HoursWindow, cls: string) => <i key={`${cls}${w.start}`} className={cls} style={{ top: `${((w.start - 360) / 1080) * 100}%`, height: `${((w.end - w.start) / 1080) * 100}%` }} />
  return (
    <span className="wel-week" aria-hidden>
      {ORDER.map((d) => <span key={d} title={DAYS[d]}>{hours[d].map((w) => bar(w, 'is-hours'))}{work?.[d].map((w) => bar(w, 'is-work'))}</span>)}
    </span>
  )
}

function Hours({ s, say }: { s: MayorlyState; say: Say }) {
  const { picked } = useWelcome()
  const now = hoursNow(s)
  const choose = (id: string) => {
    const calendar = withHours(s, id)
    if (!calendar) return
    sfx.place()
    dispatch({ type: 'settings/update', patch: { calendar } })
  }
  // A job by day, and nothing here says what of it all is the job: asked, or its hours would stand empty.
  const jobs = jobChoices(s, picked)
  const job = jobNow(jobs, picked.job)
  const file = (name: string) => {
    sfx.place()
    pick({ job: name })
  }
  useEffect(() => say({ digit: (n) => (n > HOURS.length ? jobs[n - HOURS.length - 1] && file(jobs[n - HOURS.length - 1]) : HOURS[n - 1] && choose(HOURS[n - 1].id)) }))
  return (
    <>
      <Head title="When do you get things done?">
        The calendar gives your tasks a place in these hours, and moves them when your day goes another way. {now === null ? 'You have hours of your own set, which stay until you pick here.' : 'Exact hours are in Settings, Calendar.'}
      </Head>
      <div className="wel-hours" data-no-letters role="radiogroup" aria-label="When do you get things done?">
        {HOURS.map((h, i) => (
          <button key={h.id} type="button" role="radio" aria-checked={now === h.id} className={`wel-choice ${now === h.id ? 'is-on' : ''}`} onClick={(e) => (letGo(e), choose(h.id))}>
            <KeyCap>{i + 1}</KeyCap>
            <span className="wel-choice-words"><b>{h.title}</b><span>{h.says}</span></span>
            <Week hours={h.hours} work={h.work} />
          </button>
        ))}
      </div>
      {jobs.length > 0 && (
        <div className="wel-job" data-no-letters role="radiogroup" aria-label="Where do the tasks of the job go?">
          <p>Where do the tasks of the job go? From 9 to 5 only those are planned, as you have it in Settings.</p>
          {jobs.map((x, i) => (
            <button key={x} type="button" role="radio" aria-checked={x === job} className={x === job ? 'is-on' : ''} onClick={(e) => (letGo(e), file(x))}>
              {i + HOURS.length < 9 && <KeyCap>{i + HOURS.length + 1}</KeyCap>}
              <b>{x}</b>{x === JOB_LEDGER && <span>a new ledger</span>}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

// ---- this computer ----

function Here({ s, say }: { s: MayorlyState; say: Say }) {
  const { signing, error } = useWelcome()
  const account = useAccount()
  const [accounts, setAccounts] = useState<boolean | null>(null)
  useEffect(() => void bridge.accountsAvailable().then(setAccounts), [])
  const login = s.settings.openAtLogin
  const turn = () => {
    if (login) sfx.drop()
    else sfx.place()
    dispatch({ type: 'settings/update', patch: { openAtLogin: !login } })
  }
  const sign = () => {
    if (accounts && !account && !signing) void signInHere()
  }
  useEffect(() => say({ digit: (n) => (n === 1 ? sign() : n === 2 ? turn() : undefined) }))
  return (
    <>
      <Head title="This computer, and your others">Both can wait. Everything works without an account, and stays on this computer.</Head>
      <div className="wel-hours">
        <button type="button" data-no-letters className={`wel-choice ${account ? 'is-on' : ''}`} disabled={!accounts || !!account || signing} onClick={(e) => (letGo(e), sign())}>
          <KeyCap>1</KeyCap>
          <span className="wel-choice-words">
            <b>{account ? `Signed in as ${account.name ?? account.email}` : signing ? 'Finish in your browser' : 'Sign in with Google'}</b>
            <span>{accounts === false ? 'This copy of Mayorly has no accounts.' : 'The same list on your phone and every computer you sign in on, and a copy of the last thirty days.'}</span>
          </span>
          {account ? <Check size={20} weight="bold" aria-hidden /> : <GoogleLogo size={20} weight="bold" aria-hidden />}
        </button>
        <button type="button" role="switch" data-no-letters aria-checked={login} className={`wel-choice ${login ? 'is-on' : ''}`} onClick={(e) => (letGo(e), turn())}>
          <KeyCap>2</KeyCap>
          <span className="wel-choice-words">
            <b>Open Mayorly when I log in</b>
            <span>The tomato is there when you sit down, and reminders ring.</span>
          </span>
          <span className="wel-switch" aria-hidden />
        </button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  )
}

// ---- the keys ----

function Keys({ s, say, write, bring }: { s: MayorlyState; say: Say; write: () => void; bring: () => void }) {
  useEffect(() => say({ digit: (n) => n === 1 && write(), label: 'Finish' }))
  const rows = [
    { id: 'capture', title: 'Write something down', says: 'A box to type a task in, over whatever you are doing.' },
    { id: 'find', title: 'Find a task and start it', says: 'A word of it is enough. What is not there yet is made.' },
    { id: 'deck', title: 'Open this window', says: 'Your list, the calendar, everything. The same key closes it.' },
  ]
  const first = keyNow('capture', s.settings)
  const anything = keyNow('palette', s.settings)
  return (
    <>
      <Head title="Three keys, from any app">{first ? <>Try the first one for real. Press <KeyCap>{first}</KeyCap> now.</> : 'Try the first one for real.'}</Head>
      <ul className="wel-keys">
        {rows.map((r, i) => (
          <li key={r.id} className={i === 0 ? 'is-hot' : ''}>
            <KeyCap wide>{keyNow(r.id, s.settings) ?? 'no key set'}</KeyCap>
            <span className="wel-choice-words"><b>{r.title}</b><span>{r.says}</span></span>
            {i === 0 && <button type="button" className="btn" onClick={(e) => (letGo(e), write())}>Open it for me</button>}
          </li>
        ))}
      </ul>
      <p className="wel-more">
        {anything && <span>Everything else there is: <KeyCap>{anything}</KeyCap> and a word of it.</span>}
        <button type="button" className="wel-link" onClick={bring}><Export size={16} aria-hidden /> Bring my tasks in from another app</button>
      </p>
    </>
  )
}

// ---- beside the real thing ----

interface CoachProps {
  s: MayorlyState
  coach: Coach
  /** The deck goes, and the tomato is pointed out. */
  leave: () => void
  help: () => void
}

/** Over the box for a first line, then under the deck that shows what became of it. */
export function WelcomeCoach({ s, coach, leave, help }: CoachProps) {
  const reduce = useReducedMotion()
  const first = coach.at === 'flow' ? coach.first : null
  const entry = first?.kind === 'entry' ? s.entries.find((e) => e.id === first.id && !e.doneAt) : undefined
  const runs = !!entry && s.desk.block?.entryId === entry.id && s.desk.status === 'running'
  const act = () => {
    if (entry && !runs) dispatch({ type: 'desk/deploy', mode: 'pomodoro', entryId: entry.id })
    else leave()
  }
  const now = useRef(act)
  now.current = act
  useEffect(() => {
    if (!first) return
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.('input, textarea, select') || onControl(e)) return
      if (e.key !== 'Enter') return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) now.current()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [first])

  // Where the row stands, once its page has come in.
  const [row, setRow] = useState<DOMRect | null>(null)
  useEffect(() => {
    if (!entry) return
    const t = setTimeout(() => setRow(document.querySelector(`.deck [data-row="${CSS.escape(entry.id)}"]`)?.getBoundingClientRect() ?? null), 700)
    return () => clearTimeout(t)
  }, [entry?.id])

  const title = entry?.title ?? first?.title ?? ''
  const clear = keyNow('clear', s.settings)
  const fileKey = keyNow('capture.file', s.settings)
  const said: { title: ReactNode; says: ReactNode } = !first
    ? {
        title: 'Type one thing you have to do, and press Enter.',
        says: <>For example <q>{firstLine(s.ledgers)}</q>{s.ledgers.length > 0 ? ': the ledger first, then the task, then its minutes.' : ', with its minutes at the end.'} Enter also starts the timer on it; {fileKey && <KeyCap>{fileKey}</KeyCap>} only writes it down.</>,
      }
    : first.kind === 'couch' ? { title: <>"{title}" is on the couch.</>, says: 'That is the list of what you do for fun. It is behind the sofa on the Shelf.' }
      : first.kind === 'chore' ? { title: <>"{title}" is one of your chores.</>, says: 'Rests ask for those. They have a page of their own here, Chores.' }
        : first.kind === 'event' ? { title: <>"{title}" is on your calendar.</>, says: 'Your tasks are planned around it.' }
          : runs ? { title: <>"{title}" is on your list, and the timer runs on it.</>, says: <>This list is the flow. Done with it? {clear && <KeyCap>{clear}</KeyCap>} clears it, and the next one is on.</> }
            : { title: <>"{title}" is on your list, the flow.</>, says: 'Start it, and the tomato counts down while you work on it.' }

  return createPortal(
    <>
      {row && <i className="wel-ring" style={{ left: row.left - 4, top: row.top - 4, width: row.width + 8, height: row.height + 8 }} aria-hidden />}
      <motion.aside
        className={`welcome-coach ${first ? 'is-under' : 'is-over'}`}
        role="status"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: first ? 30 : -30 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: 0.12 } }}
        transition={reduce ? { duration: 0.15 } : { type: 'spring', stiffness: 300, damping: 24, delay: first ? 0.35 : 0.1 }}
      >
        <Pixel id="icon.tomato" scale={3} />
        <div>
          <h2>{said.title}</h2>
          <p>{said.says}</p>
        </div>
        {first && (
          <div className="wel-coach-acts">
            <button type="button" className="btn primary" onClick={(e) => (letGo(e), act())}>{entry && !runs ? 'Start it' : 'Show me the tomato'} <KeyCap>Enter</KeyCap></button>
            <button type="button" className="btn ghost" onClick={(e) => (letGo(e), help())}>Help <ArrowRight size={14} aria-hidden /></button>
          </div>
        )}
      </motion.aside>
    </>,
    document.body,
  )
}
