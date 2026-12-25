import { StrictMode } from 'react'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { StatusBar, Style } from '@capacitor/status-bar'
import { PhoneEngine } from './engine'
import { startAccount } from './account'
import { demoClerk, startClerk } from './ai'
import { startBirthdays } from './birthdays'
import { startSiri } from './siri'
import { startEyes } from './eyes'
import { demoForce, onForce, startForce } from './force'
import { startNews } from './news'
import { startAlarms } from './notify'
import { showDesk } from './live'
import { listenForScreenshots } from './feedback'
import { afterEvents } from './feel'
import { startJuice } from './juice'
import { setSoundEnabled, warmAudio } from '../renderer/src/lib/sfx'
import { Capacitor } from '@capacitor/core'
import { native, platformName } from './platform'
import { keepSafeArea } from './safearea'
import { setEngine } from './store'
import { applyStagedAtLaunch, checkForUpdate, markBooted } from './updater'
import { App } from './ui/App'
import './phone.css'

async function boot() {
  // A bundle downloaded last session goes in first; the page reloads into it.
  if (applyStagedAtLaunch()) return
  // Before anything is drawn: the room the clock and the home bar take, whether WebKit said or not.
  if (platformName === 'ios') keepSafeArea()
  // One line in the device log saying what this bundle can reach natively, for diagnosing an install.
  if (native) console.log('[phone] native plugins', JSON.stringify(((window as { Capacitor?: { PluginHeaders?: { name: string }[] } }).Capacitor?.PluginHeaders ?? []).map((h) => h.name)), 'AuthSession', Capacitor.isPluginAvailable('AuthSession'))
  const engine = await PhoneEngine.boot()
  setEngine(engine)
  if (native) void StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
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
  startAlarms(engine)
  startEyes(engine)
  void startForce(engine, engine.scratch && new URLSearchParams(location.search).has('force') ? demoForce() : undefined)
  listenForScreenshots()
  startJuice()
  void showDesk(engine.state, engine.deviceId)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </StrictMode>,
  )
  startNews(engine)
  await startAccount(engine)
  await startClerk(engine)
  // After the two: a command may need the account as it is by now, and the clerk.
  startSiri(engine)
  // After the account: iOS is asked for Contacts only while signed in.
  startBirthdays(engine)
  markBooted()
  void checkForUpdate()
}

void boot()
