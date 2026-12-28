import { StrictMode, Suspense, lazy } from 'react'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { AnswerApp } from './hud/Answer'
import { CaptionApp } from './hud/Caption'
import { DrawerApp } from './hud/Drawer'
import { SwitchLogApp } from './hud/SwitchLog'
import { ChoreApp } from './hud/Chore'
import { ImmersiveApp } from './hud/Immersive'
import { EffectsApp } from './hud/Effects'
import { EyesApp } from './hud/Eyes'
import { ErrorBoundary } from './lib/ErrorBoundary'
import { openLinksWith } from './lib/Linked'
import { openLink } from './deck/cardParts'
import { wearOwnFont } from './lib/ownFont'
import './styles/base.css'
import './styles/hud.css'
import './styles/plus.css'
import './styles/deck.css'
import './styles/day.css'
import './styles/answer.css'
import './styles/ownfont.css'

// ?caption is the macOS caption window, ?effects its effects window, ?drawer its quick drawer
// ?switchlog its switch log, ?chore the chore a rest asks for, ?immersive the full screen timer on either desktop, ?answer
// the window with an AI's answer and ?eyes a black screen of the eye break: the same bundle, one job each, nothing else.
wearOwnFont()
openLinksWith(openLink)
const params = new URLSearchParams(location.search)
const caption = params.has('caption')
const effects = params.has('effects')
const drawer = params.has('drawer')
const switchlog = params.has('switchlog')
const chore = params.has('chore')
const immersive = params.has('immersive')
const eyes = params.has('eyes')
const answer = params.has('answer')
if (caption) document.body.classList.add('caption')
if (effects) document.body.classList.add('effects')
if (drawer) document.body.classList.add('drawer-page')
if (switchlog) document.body.classList.add('switchlog-page')
if (chore) document.body.classList.add('chore-page')
if (answer) document.body.classList.add('answer-page')
// ?art in the browser build (npm run web) is the art bench, the founder's sprites as they are saved.
// Development only and never under the shell, so the desktop app's bundle does not carry it.
const Bench = import.meta.env.DEV && !window.mayorly && params.has('art') ? lazy(() => import('./bench/Bench').then((m) => ({ default: m.Bench }))) : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>{Bench ? <Suspense fallback={null}><Bench /></Suspense> : caption ? <CaptionApp /> : effects ? <EffectsApp /> : drawer ? <DrawerApp /> : switchlog ? <SwitchLogApp /> : chore ? <ChoreApp /> : immersive ? <ImmersiveApp /> : answer ? <AnswerApp /> : eyes ? <EyesApp /> : <App />}</ErrorBoundary>
    </MotionConfig>
  </StrictMode>,
)
