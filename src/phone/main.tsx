import { startWatch } from './watch'
import { onGrant } from './channels'
import { StrictMode } from 'react'
import { IconContext } from '@phosphor-icons/react'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { PhoneEngine } from './engine'
import { freshAccount, onSessionToken, startAccount } from './account'
import { demoClerk, startClerk } from './ai'
import { startBirthdays } from './birthdays'
import { startDates } from './dates'
import { siriAvailable } from './sirihere'
import { startEyes } from './eyes'
import { demoForce, onForce, startForce } from './force'
import { startNews } from './news'
import { startWelcome } from './welcome'
import { startAlarms } from './notify'
import { answered, startRings } from './rings'
import { startGuests } from './share'
import { startWidgets } from './shared'
import { startWays } from './ways'
import { isParked, readAddress, startWeb, takeTab, unpark } from './web'
import { showDesk } from './live'
import { onAgain, startPocket } from './pocket'
import { listenForScreenshots, startFeedback } from './feedback'
import { afterEvents } from './feel'
import { startJuice } from './juice'
import { startLinks } from './links'
import { setSoundEnabled, warmAudio } from '../renderer/src/lib/sfx'
import { Capacitor } from '@capacitor/core'
import { native, platformName, web } from './platform'
import { keepSafeArea } from './safearea'
import { setEngine } from './store'
import { startFiles } from './files'
import { drawn } from './drawn'
import { applyTextSize } from './textsize'
import { keepLook } from './look'
import { SaveTrouble } from './savefile'
import { applyStagedAtLaunch, checkForUpdate, markBooted } from './updater'
import { App } from './ui/App'
import { Boundary } from './ui/Boundary'
import { Elsewhere, NoStart, SaveStopped } from './ui/Stopped'
import './phone.css'
import './lists.css'
import './dayrun.css'
import './sections.css'
import './web.css'
import './spread.css'
import './light.css'
import './bigtext.css'

const root = createRoot(document.getElementById('root')!)
applyTextSize()
keepLook()

async function boot() {
  // A bundle downloaded last session goes in first; the page reloads into it.
  if (applyStagedAtLaunch()) return
  // Before anything is drawn: the room the clock and the home bar take, whether WebKit said or not.
  if (platformName === 'ios') keepSafeArea()
  if (platformName === 'android') {
    document.documentElement.classList.add('android')
    const reveal = () => requestAnimationFrame(() => {
      const field = document.activeElement
      if (field?.matches('input, textarea, [contenteditable=true]')) field.scrollIntoView({ block: 'nearest' })
    })
    window.addEventListener('resize', reveal)
    window.visualViewport?.addEventListener('resize', reveal)
    document.addEventListener('focusin', reveal)
  }
  // One line in the device log saying what this bundle can reach natively, for diagnosing an install.
  if (isParked()) return root.render(<Elsewhere here={unpark} />)
  readAddress()
  // The preview's sample data writes nothing, so any number of those.
  if (web && !new URLSearchParams(location.search).has('demo')) await takeTab()
  if (native) console.log('[phone] native plugins', JSON.stringify(((window as { Capacitor?: { PluginHeaders?: { name: string }[] } }).Capacitor?.PluginHeaders ?? []).map((h) => h.name)), 'AuthSession', Capacitor.isPluginAvailable('AuthSession'))
  await start()
}

/** `goOn`: the save did not open, and somebody who has been told goes on without it. */
async function start(goOn = false) {
  let engine: PhoneEngine
  try {
    engine = await PhoneEngine.boot(goOn)
  } catch (err) {
    if (!(err instanceof SaveTrouble)) throw err
    console.error('[phone] the save did not open:', err.kind, err.message)
    root.render(<SaveStopped trouble={err} goOn={() => { root.render(null); start(true).catch(stopped) }} />)
    return void checkForUpdate()
  }
  setEngine(engine)
  // Before anything is put into words: how a time is said here (shared/clock.ts), and again as the setting turns.
  startWays(engine)
  // The desk's own turns are heard and felt (feel.ts); what a person does is answered in store.act.
  engine.onEvents(afterEvents)
  // Followed as it changes: another device may turn it, where it is the same on all of them (core/scope.ts).
  setSoundEnabled(engine.state.settings.sound)
  engine.on((s) => setSoundEnabled(s.settings.sound))
  warmAudio()
  engine.on((s) => void showDesk(s, engine.deviceId))
  // ?demo and ?fresh in a browser: the console (and scripts/shot.cjs) can read and drive it, as on the desktop's web build.
  // `clerk` plays what the clerk does with no model: a line for the calendar that waits for its time, a word said.
  if (engine.scratch) Object.assign(window, { __mayorly: { state: () => engine.state, dispatch: (a: Parameters<typeof engine.act>[0]) => engine.act(a), clerk: demoClerk } })
  engine.start()
  onForce(() => void showDesk(engine.state, engine.deviceId))
  onAgain(() => void showDesk(engine.state, engine.deviceId, true))
  if (platformName === 'android') onGrant(() => void showDesk(engine.state, engine.deviceId, true))
  startAlarms(engine)
  startRings(engine)
  startGuests(engine)
  startWidgets(engine)
  startEyes(engine)
  void startForce(engine, engine.scratch && new URLSearchParams(location.search).has('force') ? demoForce() : undefined)
  listenForScreenshots()
  startJuice()
  void showDesk(engine.state, engine.deviceId)
  root.render(
    <StrictMode>
      <Boundary>
        <MotionConfig reducedMotion="user">
          {/* An icon says nothing that the words beside it, or the name of its button, do not. */}
          <IconContext.Provider value={{ color: 'currentColor', size: '1em', weight: 'regular', mirrored: false, 'aria-hidden': true }}>
            <App restored={engine.restored} />
          </IconContext.Provider>
        </MotionConfig>
      </Boundary>
    </StrictMode>,
  )
  try {
    startNews(engine)
    await startAccount(engine)
    startFeedback(engine)
    if (!engine.scratch) startWatch()
    // After the account: what was put on a task and has not gone up goes now.
    startFiles(engine)
    await startClerk(engine)
    // After the two: somebody signed in has an account to wait for, and the first task goes through capture.
    startWelcome(engine)
    // After the two: a command may need the account as it is by now, and the clerk. What she was given waits until it is
    // taken (siriTaker), so nothing is lost by the rest of her coming off the disk first.
    if (siriAvailable()) (await import('./siri')).startSiri(engine)
    // After the account: with somebody signed in the server hears where this phone is reached.
    startPocket(engine, { fresh: freshAccount, onToken: onSessionToken })
    // After the clerk too: a link may bring a line for it to file.
    startLinks()
    // After the account: iOS is asked for Contacts only while signed in.
    startBirthdays(engine)
    void startDates(engine)
    await startWeb(engine, (action, about) => answered(engine, action, about))
    // An update is kept once all of that has come up and the app has really drawn. A screen that broke never gets
    // here: the bundle is left at the next launch, or by hand before (ui/Boundary.tsx, which looks for a newer one).
    await drawn()
    markBooted()
    // For a look at an install, as above; scripts/small-open.sh waits for it.
    if (native) console.log('[phone] all up after', Math.round(performance.now()), 'ms,', document.visibilityState)
  } catch (err) {
    // The desk is on the screen and works; what did not come up may be mended by the next version.
    console.error('[phone] did not come up whole:', err)
  }
  void checkForUpdate()
}

/** Nothing is on the screen yet: it says so, rather than staying black, and looks for a version that mends it. */
function stopped(err: unknown) {
  console.error('[phone] did not start:', err)
  root.render(<NoStart error={err} />)
  void checkForUpdate()
}

boot().catch(stopped)
