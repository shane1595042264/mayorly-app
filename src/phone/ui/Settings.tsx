import { android } from '../android'
import { useRef, useState, type ReactNode } from 'react'
import { SettingsSearch } from '../../renderer/src/lib/settingsSearch'
import { AppleLogo, ArrowCounterClockwise, ArrowsClockwise, ArrowSquareOut, Broom, ChatCircleText, GoogleLogo, Question, SignOut, Sparkle, X } from '@phosphor-icons/react'
import { appleAvailable } from '../apple'
import { openFeedback } from '../feedback'
import { addKey, removeKey, unlockKeys, useClerk } from '../ai'
import { allowContacts, openContactsSettings, setBirthdaysOn, useBirthdays } from '../birthdays'
import { setEyesOn } from '../eyes'
import { nextForced, pickForced, setForce, useForce } from '../force'
import { birthdayCount, choresNow, dayTime, hourCycle, type Settings as S } from '@core/index'
import { BUILD } from '../../shared/build'
import { privacyAt } from '../../shared/words'
import { accountsAvailable, deleteAccount, linkWithCode, signInWithApple, signInWithGoogle, signOut, useAccount } from '../account'
import { googleAvailable } from '../google'
import { apkOf, checkForUpdate, restartIntoUpdate, useUpdates } from '../updater'
import { openNews, useHasNews } from '../news'
import { openHelp } from '../welcome'
import { tap } from '../feel'
import { API_URL, native, onThisDevice, thisDevice, web } from '../platform'
import { ThisBrowser } from './Browser'
import { openShortcuts, siriAvailable } from '../sirihere'
import { act, deviceId, useMayorly, useNow } from '../store'
import { LOOKS, setLook, useLook } from '../look'
import { setTextSize, TEXT_MAX, TEXT_MIN, TEXT_STEP, useOwnTextSize, useTextSize } from '../textsize'
import { Seg, SettingRow, Stepper, Toggle, useArm } from './parts'
import { againsWith, leadsWith, leadWord } from '../../shared/ringer'
import { ScopedRow, useScopes } from './ScopedRow'
import { SetUp } from './Setup'
import { useAllowed } from '../allowed'
import { signedInDemo } from '../signedin'
import { OutsideApp } from './OutsideApp'
import { ClockRow } from './ClockRow'
import { OwnCalendars } from './OwnCalendars'
import { SignedIn } from './SignedIn'
import { SilentRow } from './Silent'
import { Premium, PremiumOnly, PremiumTag } from './Premium'

// The account (a code from a computer), the cadence, and what build this is.

const when = (t: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(t)

/** Settings, in its sheet (the gear on the Desk): the sheet's head says Settings, so no title of its own. */
export function Settings({ inSheet = false, openChores }: { inSheet?: boolean; openChores?: () => void }) {
  const s = useMayorly()
  const set = (patch: Partial<S>) => act({ type: 'settings/update', patch })
  const scopes = useScopes()
  const silent = useAllowed() === 'no'
  const page = useRef<HTMLDivElement>(null)
  return (
    <div ref={page}>
      {!inSheet && <header className="top"><h1 className="title" style={{ flex: 1, padding: 0 }}>Settings</h1></header>}
      <SettingsSearch root={page} rowKeys={web} />
      <Account />
      <Premium />
      <Clerk />
      <SetUp />
      <section>
      <h2 className="section-title" data-setting="Timer, focus, rest, pomodoro, cadence, auto start, sound, mute, universal, this device, sync">Timer</h2>
      <div className="list">
        <ScopedRow k="focusMin" title="Focus" words="pomodoro, tomato, work block, how long, length, duration, session"><Stepper label="focus minutes" value={s.settings.focusMin} min={5} max={120} step={5} unit="min" onChange={(n) => set({ focusMin: n })} /></ScopedRow>
        <ScopedRow k="shortRestMin" title="Short rest" words="break, pause, how long"><Stepper label="short rest minutes" value={s.settings.shortRestMin} min={1} max={30} unit="min" onChange={(n) => set({ shortRestMin: n })} /></ScopedRow>
        <ScopedRow k="longRestMin" title="Long rest" words="long break, how long"><Stepper label="long rest minutes" value={s.settings.longRestMin} min={5} max={60} step={5} unit="min" onChange={(n) => set({ longRestMin: n })} /></ScopedRow>
        <ScopedRow k="longRestEvery" title="Long rest every"><Stepper label="focus blocks between long rests" value={s.settings.longRestEvery} min={2} max={8} unit="blocks" onChange={(n) => set({ longRestEvery: n })} /></ScopedRow>
        <ScopedRow k="autoStartFocus" title="Start focus on its own" sub="After a rest ends"><Toggle label="Start focus on its own" on={s.settings.autoStartFocus} onChange={(on) => set({ autoStartFocus: on })} /></ScopedRow>
        <ScopedRow k="autoStartRest" title="Start rests on its own" sub="After a focus block ends"><Toggle label="Start rests on its own" on={s.settings.autoStartRest} onChange={(on) => set({ autoStartRest: on })} /></ScopedRow>
        <ScopedRow k="sound" title="Sound cues" words="sounds, chime, bell, beep, ding, noise, mute, silent, quiet, volume" sub="Start, pause, clear and ripe tomatoes" also="On a computer it is every sound, its alarms too."><Toggle label="Sound cues" on={s.settings.sound} onChange={(on) => set({ sound: on })} /></ScopedRow>
      </div>
      <p className="help">{scopes && 'Universal is the same on all your devices. Tap a setting to keep it ' + (web ? 'in this browser only. ' : `on ${thisDevice} only. `)}{!web && !silent && 'The phone rings at the end of each block, also when locked.'}</p>
      <SilentRow what="Nothing rings at the end of a block while the phone is locked." />
      </section>
      <TextSize />
      <ThisBrowser />
      <Siri />
      <OutsideApp />
      <Reminders />
      <Chores open={openChores} />
      <EyeBreaks />
      <OwnCalendars />
      <Birthdays />
      <About />
    </div>
  )
}

/** This phone's own, and never another's: whose eyes they are is who holds it. */
function TextSize() {
  const size = useTextSize()
  const own = useOwnTextSize() !== null
  const look = useLook()
  return (
    <section>
      <h2 className="section-title" data-setting="Look and text, light mode, dark mode, night mode, theme, bright, white, black, colors, colours, appearance, accessibility">Look and text</h2>
      <div className="seg" role="radiogroup" aria-label="Look">
        {LOOKS.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={look === v} onClick={() => { tap(); setLook(v) }}>{text}</button>)}
      </div>
      <div className="list" style={{ marginTop: 10 }}>
        <SettingRow title="Text size" words="bigger letters, larger words, font size, dynamic type, zoom, hard to read, small print, eyesight" sub={own ? 'Set here' : `As ${thisDevice} has it`}><Stepper label="text size" value={size} min={TEXT_MIN} max={TEXT_MAX} step={TEXT_STEP} unit="%" onChange={setTextSize} /></SettingRow>
        {own && <button type="button" className="row" data-setting="automatic text size, dynamic type" onClick={() => { tap(); setTextSize(null) }}><span className="row-main"><span className="row-title">Go with {thisDevice}'s own size</span></span><ArrowCounterClockwise size={18} /></button>}
        <ClockRow />
      </div>
      <p className="help">For {thisDevice} only. The calendar's hours grow with the words.</p>
    </section>
  )
}

function Account() {
  const { account, sync } = useAccount()
  const now = useNow(15_000)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const google = googleAvailable()
  const apple = appleAvailable()
  const [withCode, setWithCode] = useState(!google && !apple)
  const [via, setVia] = useState<'apple' | 'google' | null>(null)
  if (!accountsAvailable && !signedInDemo) return null
  const signIn = async (how: 'apple' | 'google') => {
    setBusy(true)
    setVia(how)
    setError(null)
    try {
      await (how === 'apple' ? signInWithApple() : signInWithGoogle())
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      if (m !== 'cancelled') setError(m)
    } finally {
      setBusy(false)
      setVia(null)
    }
  }
  const link = async () => {
    setBusy(true)
    setError(null)
    try {
      await linkWithCode(code)
      setCode('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  let line = 'Not synced yet'
  if (sync.phase === 'syncing') line = 'Syncing'
  else if (sync.phase === 'error') line = sync.message ?? 'Sync failed'
  else if (sync.at) {
    const m = Math.round((now - sync.at) / 60_000)
    line = m < 1 ? 'Synced just now' : `Synced ${m} min ago`
  }
  const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} kB` : `${Math.round((n / 1024 / 1024) * 10) / 10} MB`)
  if (sync.bytes && sync.limit) line += `, ${mb(sync.bytes)} of ${mb(sync.limit)}`
  return (
    <section>
      <h2 className="section-title" data-setting="Account, Apple, Google, sign in, sign out, log in, log out, login, logout, password, email, devices, sync, code">Account</h2>
      {signedInDemo && !account && <div className="list" style={{ marginBottom: 12 }}><SignedIn /></div>}
      {account ? (
        <div className="list">
          <div className="row">
            <span className="row-main">
              <span className="row-title">{account.name ?? account.email}</span>
              <span className="row-sub" style={sync.phase === 'error' ? { color: 'var(--danger)' } : undefined}>{line}</span>
            </span>
            <button type="button" className="btn" style={{ height: 36 }} onClick={() => void signOut()}><SignOut size={16} />Sign out</button>
          </div>
          <SignedIn />
          <DeleteAccountRow />
        </div>
      ) : (
        <>
          {sync.endedAt && <p className="error">{sync.message}</p>}
          <p className="help" style={{ paddingTop: 0, paddingBottom: 10 }}>{google || apple ? 'Sign in to sync with your other devices; with the same email, Apple and Google are one account.' : 'Link this phone to your computers with a code.'} Your ledgers, entries and the desk then sync, and what is {onThisDevice} now is kept.</p>
          {apple && (
            <button type="button" className="primary apple-signin" style={{ width: '100%' }} disabled={busy} onClick={() => void signIn('apple')}>
              <AppleLogo size={20} weight="fill" aria-hidden />
              {via === 'apple' ? 'Signing in' : 'Sign in with Apple'}
            </button>
          )}
          {google && (
            <button type="button" className="primary" style={{ width: '100%', marginTop: apple ? 10 : 0 }} disabled={busy} onClick={() => void signIn('google')}>
              <GoogleLogo size={20} weight="bold" aria-hidden />
              {via === 'google' ? 'Signing in' : 'Sign in with Google'}
            </button>
          )}
          {(google || apple) && !withCode && (
            <button type="button" className="help" style={{ display: 'block', margin: '10px auto 0', padding: 8 }} onClick={() => setWithCode(true)}>Use a code from a computer instead</button>
          )}
          {withCode && <>
          <p className="help" style={{ paddingTop: google || apple ? 16 : 0, paddingBottom: 10 }}>On a computer, open Settings, Account, Link a phone, and type the code here.</p>
          <input className="field link-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} onKeyDown={(e) => e.key === 'Enter' && code.length === 8 && void link()} placeholder="Code" aria-label="Code from your computer" autoCapitalize="characters" autoCorrect="off" spellCheck={false} inputMode="text" enterKeyHint="go" />
          <div className="btn-row">
            <button type="button" className="btn white" disabled={code.length !== 8 || busy} onClick={() => void link()}>{busy ? 'Linking' : 'Link this phone'}</button>
          </div>
          </>}
          {error && <p className="error">{error}</p>}
        </>
      )}
    </section>
  )
}

// The clerk: ten free filings on Mayorly's key for a signed-in account, then a key of your own.
// The keys: with an account they come over from the computers on their own (the server
// keeps the vault's key); a key pasted here goes to them the same way.
function Clerk() {
  const { ai } = useClerk()
  const { account } = useAccount()
  const [pass, setPass] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<'pass' | 'key' | null>(null)
  const [withPass, setWithPass] = useState(false)
  const [ownOpen, setOwnOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!ai) return null
  const run = async (what: 'pass' | 'key', fn: () => Promise<void>) => {
    setBusy(what)
    setError(null)
    try {
      await fn()
      if (what === 'pass') setPass('')
      else setKey('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const phase = ai.sync.phase
  // The free uses lead; a key of your own is the way on, opened by a tap, never the first thing asked.
  const free = ai.free
  const left = free ? Math.max(0, free.limit - free.used) : 0
  const house = ai.reads?.kind === 'house' || !!ai.premium?.on
  const freeOn = !!free?.available && !ai.premium?.sells && !house
  const unlimited = !!free?.unlimited && !!free?.signedIn
  const ownKeys = ai.keys.length > 0 || ownOpen
  return (
    <section>
      <h2 className="section-title" data-setting="AI clerk, API key, keys, passphrase, Gemini, OpenAI, Anthropic, Claude, xAI, free">AI clerk <PremiumTag /></h2>
      <PremiumOnly part="clerk">
      <p className="help" style={{ paddingTop: 0, paddingBottom: 10 }}>The clerk files what you capture into the right ledger. A computer of yours that is signed in to Claude or ChatGPT does it on the plan you pay for: a line captured here waits in the tray until that computer hears of it, a second or two while Mayorly is open there. {house ? 'Mayorly\'s own AI reads it here at once, as part of Premium.' : web ? 'Away from a computer it takes a free filing; your keys never come into a browser.' : `${android ? 'This phone' : 'An iPhone'} cannot run their programs itself, so away from a computer it takes a free filing or a key.`}</p>
      {freeOn && ai.keys.length === 0 && (
        <div className="list" style={{ marginBottom: 10 }} data-setting="free AI uses">
          <div className="row">
            <span className="row-main">
              <span className="row-title num">{unlimited ? 'Unlimited filings' : !free?.signedIn ? '10 free filings' : left > 0 ? `${left} of ${free!.limit} free filings left` : 'Free filings used up'}</span>
              <span className="row-sub">{unlimited ? `On Mayorly${free?.admin ? ', as an admin' : ''}: ${free?.used ?? 0} filed so far.` : !free?.signedIn ? `${googleAvailable() ? 'Sign in above' : 'Link this phone above'} to use them. No key needed.` : left > 0 ? 'On Mayorly, nothing to set up.' : 'A computer of yours that is signed in to Claude or ChatGPT goes on filing.'}</span>
            </span>
          </div>
        </div>
      )}
      {!ownKeys && !web && (
        <button type="button" className="help" style={{ padding: '0 4px 12px' }} onClick={() => setOwnOpen(true)}>Use my own AI key</button>
      )}
      {ownKeys && !web && <>
      {!account && <p className="help" style={{ paddingTop: 0, paddingBottom: 10 }}>{googleAvailable() ? 'Sign in above' : 'Link this phone above'} and the AI keys from your computers come here on their own, or paste one here.</p>}
      {account && phase === 'on' && <p className="help" style={{ paddingTop: 0, paddingBottom: 10 }}>Keys sync with your computers through your account.</p>}
      {account && (phase === 'checking' || phase === 'none') && <p className="help" style={{ paddingTop: 0, paddingBottom: 10 }}>Checking for your keys</p>}
      {account && phase === 'locked' && (
        <>
          <p className="help" style={{ paddingTop: 0, paddingBottom: 10 }}>Your keys come here as soon as a computer that has them opens Mayorly. Nothing to type.</p>
          {!withPass ? (
            <button type="button" className="help" style={{ padding: '0 4px 12px' }} onClick={() => setWithPass(true)}>Use my old sync passphrase instead</button>
          ) : (
            <>
              <input className="field" type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Old sync passphrase" aria-label="Old sync passphrase" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" onKeyDown={(e) => e.key === 'Enter' && pass && void run('pass', () => unlockKeys(pass))} />
              <div className="btn-row" style={{ marginBottom: 12 }}>
                <button type="button" className="btn white" disabled={!pass || busy !== null} onClick={() => void run('pass', () => unlockKeys(pass))}>{busy === 'pass' ? 'Opening the keys' : 'Unlock'}</button>
              </div>
            </>
          )}
        </>
      )}
      {ai.keys.length > 0 && (
        <div className="list" style={{ marginBottom: 10 }}>
          {ai.keys.map((k) => (
            <div key={k.id} className="row">
              <span className="row-main">
                <span className="row-title">{ai.providers[k.provider]}, ending {k.keyHint}</span>
                <span className="row-sub" style={k.status === 'failing' ? { color: 'var(--danger)' } : undefined}>
                  {k.status === 'ok' ? `Files with ${k.preferredModel ?? k.defaultModel}` : k.status === 'checking' ? 'Checking on this phone' : k.lastError ?? 'Not working'}
                </span>
              </span>
              <button type="button" className="btn" style={{ height: 36, width: 36, padding: 0, justifyContent: 'center' }} aria-label={`Remove the ${ai.providers[k.provider]} key ending ${k.keyHint}`} onClick={() => removeKey(k.id)}><X size={16} /></button>
            </div>
          ))}
        </div>
      )}
      <input className="field" value={key} onChange={(e) => setKey(e.target.value.trim())} placeholder="Paste an API key" aria-label="API key" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done" onKeyDown={(e) => e.key === 'Enter' && key && void run('key', () => addKey(key))} />
      <div className="btn-row">
        <button type="button" className="btn" disabled={!key || busy !== null} onClick={() => void run('key', () => addKey(key))}>{busy === 'key' ? 'Checking the key' : 'Add key'}</button>
      </div>
      <p className="help">Gemini, OpenAI, Anthropic or xAI. The clerk uses the cheapest model that answers. Keys stay on your devices and go only to their provider.</p>
      </>}
      </PremiumOnly>
      {error && <p className="error">{error}</p>}
    </section>
  )
}

// The 20-20-20 eye break (eyes.ts): this iPhone's own switch. Force mode (force.ts) shows in the build that can cover apps.
function EyeBreaks() {
  const s = useMayorly()
  const force = useForce()
  const { eyes } = s.settings
  const forcing = force.available && eyes.on && eyes.force
  const next = nextForced(useNow(15_000))
  const covers =
    force.access === 'refused' ? "Screen Time is off for Mayorly, so nothing is covered. Allow it here, or in the iPhone's Settings, Screen Time." :
    force.access !== 'allowed' ? 'iOS asks for Screen Time first, then lists your apps by category: tick a whole one to take all of it.' :
    force.picked === 0 ? 'None yet, so nothing is covered. Tick a whole category to take all its apps at once.' :
    `${force.picked} picked${next === null ? '' : `, next at ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(next)}`}`
  return (
    <section>
      <h2 className="section-title" data-setting="Eye break, eyes, eye beside the tomato, stat, meter, bar, ring, 20-20-20, twenty, black screen, look away, eye strain, force mode, cover apps, screen time">Eye break</h2>
      <div className="list">
        <ScopedRow k="eyes.on" title="Rest my eyes" sub="Every 20 minutes, 20 seconds to look 20 feet away"><Toggle label="Rest my eyes" on={s.settings.eyes.on} onChange={setEyesOn} /></ScopedRow>
        {force.available && <ScopedRow k="eyes.force" title="Force mode" sub="Whatever you are doing: the apps you pick are covered"><Toggle label="Force mode" on={forcing} onChange={(on) => void setForce(on)} /></ScopedRow>}
        {forcing && (
          <div className="row">
            <div className="row-main">
              <span className="row-title">Apps it covers</span>
              <span className="row-sub wrap">{covers}</span>
            </div>
            <button type="button" className="btn" style={{ height: 36 }} disabled={force.busy} onClick={() => { tap(); void pickForced() }}>{force.access !== 'allowed' ? 'Allow' : force.picked ? 'Change' : 'Pick'}</button>
          </div>
        )}
      </div>
      {forcing && force.error && <p className="error">{force.error}</p>}
      {forcing ? <p className="help">Every 20 minutes by the clock, blocks or not, those apps are covered for 20 seconds, and with Mayorly open its screen goes black. Finish opens the app once the 20 seconds are over. What plays goes on playing: an iPhone lets no app mute it. The eye beside the tomato runs out by that clock.</p> : <p className="help">It counts in focus blocks {thisDevice} runs. The eye beside the tomato is how rested yours are: its bar runs out over the 20 minutes, and any rest fills it in 20 seconds. With Mayorly open the screen goes black; otherwise one notification says to look away and one when to look back.</p>}
    </section>
  )
}

/** What to say to Siri, and what it does. The longer ways: Pause Mayorly is one she knows too, but may take for music. */
const SAYINGS: [string, string][] = [
  ['Switch to the dishes in Mayorly', 'Any open task or couch item, by its name'],
  ['Switch back in Mayorly', 'To the task before'],
  ['Pause my task in Mayorly', 'Resume my task goes on with it'],
  ["What's on in Mayorly", 'The task, and how long is left'],
]
/** What to say once she listens for Mayorly: with an AI of theirs to read it, and without. */
const ASKING = { any: "Then say it your own way: I'm gonna cook now, that one's finished, add buy milk, move the dentist to Friday, what's left today", book: 'Then one of these: done, add buy milk, skip the rest, undo' }

// Siri (src/phone/siri.ts): she wants an app's name in what is said, unless a shortcut of your own has a name for it.
function Siri() {
  const { account } = useAccount()
  const { ai } = useClerk()
  const s = useMayorly()
  if (!siriAvailable()) return null
  const { any } = s.settings.voice
  const house = ai?.reads?.kind === 'house'
  const reads = !!ai && !ai.locked && (house || ai.keys.some((k) => k.status === 'ok'))
  return (
    <section>
      <h2 className="section-title" data-setting="Siri, voice, speech, say, speak, hands free, Hey Siri, shortcut, shortcuts, AirPods, own words, AI">Siri</h2>
      <div className="list">
        {[...SAYINGS, ['Ask Mayorly, or Talk to Mayorly', any && reads ? ASKING.any : ASKING.book]].map(([say, does]) => (
          <div className="row" key={say}>
            <span className="row-main">
              <span className="row-title" style={{ whiteSpace: 'normal' }}>{say}</span>
              <span className="row-sub" style={{ whiteSpace: 'normal' }}>{does}</span>
            </span>
          </div>
        ))}
        <div className="row">
          <span className="row-main">
            <span className="row-title" style={{ whiteSpace: 'normal' }}>A name of your own</span>
            <span className="row-sub" style={{ whiteSpace: 'normal' }}>Make a shortcut with Switch Task in it and call it Switch. Hey Siri, switch, and she asks which task.</span>
          </span>
          <button type="button" className="btn" style={{ height: 36 }} onClick={() => void openShortcuts()}>Shortcuts</button>
        </div>
        <SettingRow knob="voice.any" title="Let an AI work out what I mean" sub={ai?.locked ? 'The names above and the commands work without it' : any && !reads ? 'It needs Premium, or an AI key of yours that works, under AI clerk' : 'No words to learn after Ask Mayorly'}>
          <Toggle label="Let my AI work out what I mean" on={any} onChange={(on) => act({ type: 'settings/update', patch: { voice: { ...s.settings.voice, any: on } } })} />
        </SettingRow>
      </div>
      <p className="help">
        Hey Siri first, then one of these. {account ? 'Mayorly can stay closed and the iPhone locked.' : 'Signed in, Mayorly can stay closed and the iPhone locked; signed out, Siri opens it.'} If she does not catch the name, try Merely, Mayor Lee or Tomato for it: pause my task in Tomato.
      </p>
      {any && (reads || !!account) && (
        <p className="help">
          What is no command goes as text to {house ? "Mayorly's own AI, by way of its server" : 'the provider of your AI key'}, with the titles of your open tasks and couch items, the names of your chores and of this week's events and what is on the desk, and when you ask for more than the timer, the rest of what is in Mayorly, such as your calendar, notes and settings. A second one of yours gets it only if the first is slow or refuses. {account ? "With Mayorly open the iPhone sends it. Closed or locked, Mayorly's server does, with the key your account keeps for your devices, and forgets it within five minutes." : 'The iPhone sends it itself.'}
        </p>
      )}
    </section>
  )
}

// The chore list (core/chores.ts): what each rest asks for, one of these. Written here, on a computer or
// by an assistant with the connector; the list and how it is asked are the account's, the same everywhere.
/** Whether rests ask, and how one is picked. The list, and how often each comes up, is on the Ledgers tab's other side. */
function Chores({ open }: { open?: () => void }) {
  const s = useMayorly()
  const c = s.settings.chores
  const n = choresNow(s, Date.now()).length
  const set = (patch: Partial<S['chores']>) => act({ type: 'settings/update', patch: { chores: { ...c, ...patch } } })
  return (
    <section>
      <h2 className="section-title" data-setting="Chores, chore list, housework, cleaning, dishes, rest, prompt, routine, habit, every day, weekly, repeat, next chore, keep asking, overdue, missed, add up, accumulate, chore debt">Chores</h2>
      <div className="list">
        <ScopedRow k="chores" title="Ask for a chore on a rest" sub="One thing from the list when a rest starts" also="Which one goes with it; the list is always the same everywhere."><Toggle label="Ask for a chore on a rest" on={c.on} onChange={(on) => set({ on })} /></ScopedRow>
        {c.on && <label className="row"><span className="row-main"><span className="row-title">Then ask for the next one</span><span className="row-sub">Until the rest is over or the list is empty</span></span><Toggle label="Then ask for the next one" on={c.keep} onChange={(keep) => set({ keep })} /></label>}
      </div>
      <span className="label">Which one</span>
      <Seg label="Which chore a rest asks for" value={c.pick} options={[['order', 'In turn'], ['random', 'Random'], ['choose', 'I pick']]} onChange={(pick) => set({ pick })} />
      <p className="help">It shows on the Desk and in the notification at the end of a focus block. No coins. One you add while a rest is on is asked for in that rest. {n === 0 ? 'Nothing is on the list now, so rests ask for nothing.' : `${n} on the list now.`}</p>
      {open && <div className="btn-row" style={{ marginTop: 10 }}><button type="button" className="btn" onClick={() => { tap(); open() }}><Broom size={18} />Open the chores</button></div>}
    </section>
  )
}

/** What rings (core/reminders.ts): on this phone as notifications, on a computer as a card beside the tomato. */
function Reminders() {
  const s = useMayorly()
  const r = s.settings.reminders
  const set = (patch: Partial<S['reminders']>) => act({ type: 'settings/update', patch: { reminders: { ...r, ...patch } } })
  const lead = (title: string, sub: string, k: 'eventMin' | 'dueMin', now: string) => (
    <label className="row"><span className="row-main"><span className="row-title">{title}</span><span className="row-sub wrap">{sub}</span></span>
      <select className="field lead" aria-label={title} value={r[k] ?? 'never'} onChange={(ev) => set({ [k]: ev.target.value === 'never' ? null : Number(ev.target.value) })}>
        {leadsWith(r[k]).map((min) => <option key={min} value={min}>{leadWord(min, now).replace('minutes', 'min')}</option>)}
        <option value="never">Never</option>
      </select>
    </label>
  )
  const hours = [...new Set([360, 420, 480, 540, 600, ...(r.morningMin === null ? [] : [r.morningMin])])].sort((a, b) => a - b)
  return (
    <section>
      <h2 className="section-title" data-setting="Reminders, remind me, notification, alarm, ring, event, meeting, due, morning, before, ahead of time, heads up">Reminders</h2>
      <div className="list">
        <ScopedRow k="reminders" title="Ring for reminders, events and what is due" sub="Type it as you add a task: remind me to call the plumber at 5pm"><Toggle label="Ring for reminders" on={r.on} onChange={(on) => set({ on })} /></ScopedRow>
        {r.on && <>
          {lead('Before an event', 'Your own, and your outside calendars', 'eventMin', 'As it begins')}
          {lead('Before a task is due', 'One with a time to be done by', 'dueMin', 'At that time')}
          <label className="row"><span className="row-main"><span className="row-title">What the day holds</span><span className="row-sub wrap">Once in the morning; a reminder for a day rings then too</span></span>
            <select className="field lead" aria-label="What the day holds" value={r.morningMin ?? 'never'} onChange={(ev) => set({ morningMin: ev.target.value === 'never' ? null : Number(ev.target.value) })}>
              {hours.map((min) => <option key={min} value={min}>{dayTime(min, true)}</option>)}
              <option value="never">Never</option>
            </select>
          </label>
          <label className="row" data-setting="Ring again until I answer, snooze, nag, repeat, keep ringing"><span className="row-main"><span className="row-title">Ring again until I answer</span><span className="row-sub wrap">A task's reminder, three times more at most</span></span>
            <select className="field lead" aria-label="Ring again until I answer" value={r.again ?? 'never'} onChange={(ev) => set({ again: ev.target.value === 'never' ? null : Number(ev.target.value) })}>
              <option value="never">No</option>
              {againsWith(r.again).map((min) => <option key={min} value={min}>After {min} min</option>)}
            </select>
          </label>
        </>}
      </div>
      {r.on && <SilentRow what={`No reminder rings on ${thisDevice}. A computer that is on still does.`} />}
      {!web && <p className="help">From the lock screen, Done clears the task and In 10 minutes asks again.</p>}
    </section>
  )
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** Names as a sentence says them: A, B and C. */
const andList = (names: string[]) => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

// Birthdays from this iPhone's Contacts (birthdays.ts): the switch, what iOS said, and every device's
// birthdays in the account, which this phone's calendar and the Mac and Windows calendars show. The switch is this phone's own
// setting and goes through the app's dispatch, so it never claims the desk. Not in the browser build.
function Birthdays() {
  const s = useMayorly()
  const b = useBirthdays()
  const { account } = useAccount()
  if (!b.available) return null
  const on = s.settings.birthdays
  const self = deviceId()
  const mine = s.birthdays?.[self]?.people.length ?? 0
  const all = birthdayCount(s.birthdays)
  const where = b.access === 'limited' ? 'the contacts you shared' : "this iPhone's Contacts"
  let line = 'Checking Contacts'
  let danger = false
  let action: ReactNode = null
  if (b.error && b.access !== 'notDetermined' && b.access !== 'denied' && b.access !== 'restricted') {
    line = `Contacts could not be read: ${b.error}`
    danger = true
  } else if (b.access === 'authorized' || b.access === 'limited') {
    if (mine > 0) line = `${count(mine, 'birthday')} read from ${where}`
    else line = b.readAt === null ? `Reading ${where}` : `No birthdays in ${where}`
  } else if (b.access === 'notDetermined') {
    line = 'Not allowed yet'
    action = <button type="button" className="btn white" style={{ height: 36 }} disabled={b.asking} onClick={() => void allowContacts()}>{b.asking ? 'Asking' : 'Allow'}</button>
  } else if (b.access === 'denied') {
    line = "Contacts are off for Mayorly in the iPhone's Settings"
    action = <button type="button" className="btn" style={{ height: 36 }} onClick={openContactsSettings}>Open Settings</button>
  } else if (b.access === 'restricted') line = 'Contacts are restricted on this iPhone'
  else if (b.access === 'unknown') line = 'Contacts are not available on this iPhone'
  const names = [...new Set(all.from.map((f) => (f.device === self ? 'this iPhone' : f.from ?? 'another device')))]
  return (
    <section>
      <h2 className="section-title" data-setting="Birthdays, birthday, contacts, calendar">Birthdays</h2>
      <div className="list">
        <ScopedRow k="birthdays" title="Read this iPhone's Contacts" sub="Names and birthdays only, without the year" also="On a Mac it is that Mac's Contacts."><Toggle label="Read this iPhone's Contacts" on={on} onChange={setBirthdaysOn} /></ScopedRow>
        {on && (
          <div className="row">
            <span className="row-main">
              <span className="row-title" style={{ whiteSpace: 'normal', ...(danger ? { color: 'var(--danger)' } : {}) }}>{line}</span>
            </span>
            {action}
          </div>
        )}
      </div>
      <p className="help">
        {all.people === 0
          ? 'Birthdays from Contacts on your Mac or iPhone show on the calendar, here and in the Mac and Windows app.'
          : account
            ? `${count(all.people, 'birthday')} on the calendar, from ${andList(names)}.`
            : `${count(all.people, 'birthday')} on this iPhone's calendar.${accountsAvailable ? ' Sign in and the calendar of the Mac and Windows app shows them too.' : ''}`}
      </p>
    </section>
  )
}

function About() {
  const hasNews = useHasNews()
  const u = useUpdates()
  let line = ''
  if (u.phase === 'checking') line = 'Checking for an update'
  else if (u.phase === 'downloading') line = `Downloading ${u.version}`
  else if (u.phase === 'ready') line = `${u.version} is ready`
  else if (u.phase === 'current') line = 'Up to date'
  else if (u.phase === 'install') line = android ? `${u.version} needs a new Android app` : `${u.version} needs a new install from the computer`
  else if (u.phase === 'error') line = `Update failed: ${u.message}`
  return (
    <section>
      <h2 className="section-title" data-setting="This app, build, version, update">This app</h2>
      <div className="list">
        <div className="row">
          <span className="row-main">
            <span className="row-title num">Build {BUILD.version}, {BUILD.commit}</span>
            <span className="row-sub">{BUILD.builtAt ? `Built ${when(BUILD.builtAt)}` : 'Development'}{line ? `. ${line}` : ''}</span>
          </span>
          {native && (android && u.phase === 'install' && u.version ? (
            <a className="btn white" style={{ height: 36 }} href={apkOf(u.version)}>Download APK</a>
          ) : u.phase === 'ready' ? (
            <button type="button" className="btn white" style={{ height: 36 }} onClick={restartIntoUpdate}>Restart</button>
          ) : (
            <button type="button" className="btn" style={{ height: 36 }} aria-label="Check for an update" disabled={u.phase === 'checking' || u.phase === 'downloading'} onClick={() => void checkForUpdate()}><ArrowsClockwise size={16} /></button>
          ))}
        </div>
        <div className="row" data-setting="help, how to, what the words mean, glossary, tutorial, manual">
          <span className="row-main">
            <span className="row-title">Help</span>
            <span className="row-sub wrap">How things are done here, and what the words mean.</span>
          </span>
          <button type="button" className="btn" style={{ height: 36 }} aria-label="Help" onClick={() => { tap(); openHelp() }}><Question size={16} /></button>
        </div>
        {hasNews && (
          <div className="row" data-setting="what changed, what's new, notes, release notes, changelog">
            <span className="row-main">
              <span className="row-title">What changed</span>
              <span className="row-sub wrap">Comes up by itself, once, after an update that brings something new.</span>
            </span>
            <button type="button" className="btn" style={{ height: 36 }} aria-label="What changed" onClick={() => { tap(); openNews() }}><Sparkle size={16} /></button>
          </div>
        )}
        <div className="row" data-setting="feedback, bug, report, suggestion, help, contact">
          <span className="row-main">
            <span className="row-title">Send feedback</span>
            <span className="row-sub wrap">A bug, an idea, anything.{!android && ' A screenshot of the app offers itself too.'}</span>
          </span>
          <button type="button" className="btn" style={{ height: 36 }} aria-label="Send feedback" onClick={() => openFeedback()}><ChatCircleText size={16} /></button>
        </div>
        <a className="row" href={privacyAt(API_URL)} target="_blank" rel="noreferrer" data-setting="privacy, policy, data, what is kept, what is sent, who sees it, gdpr">
          <span className="row-main">
            <span className="row-title">Privacy</span>
            <span className="row-sub wrap">What Mayorly keeps, where, and who can see it.</span>
          </span>
          <ArrowSquareOut size={18} />
        </a>
      </div>
    </section>
  )
}

/** Delete account: a second tap confirms, as on the desktop. The phone keeps what is on it. */
function DeleteAccountRow() {
  const [confirm, yes, disarm] = useArm()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const press = async () => {
    if (!yes()) return
    setBusy(true)
    setErr(null)
    try {
      await deleteAccount()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      disarm()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="row" data-setting="delete account, remove account, close account">
      <span className="row-main">
        <span className="row-title">Delete account</span>
        <span className="row-sub" style={err ? { color: 'var(--danger)' } : undefined}>{err ?? 'Removes the account and its copy on the server. ' + (web ? 'This browser keeps its own.' : 'This phone keeps its own.')}</span>
      </span>
      <button type="button" className="btn" style={{ height: 36, color: 'var(--danger)' }} disabled={busy} data-armed={confirm || undefined} onClick={() => void press()}>
        {busy ? 'Deleting' : confirm ? 'Confirm' : 'Delete'}
      </button>
    </div>
  )
}
