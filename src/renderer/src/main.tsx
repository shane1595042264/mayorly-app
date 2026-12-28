import { StrictMode, type ComponentType } from 'react'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { wearOwnFont } from './lib/ownFont'
import './styles'

// One page for every window, by what its address asks for: ?caption is the macOS caption window, ?effects its effects
// window, ?drawer its quick drawer, ?switchlog its switch log, ?chore the chore a rest asks for, ?immersive the full screen
// timer on either desktop, ?answer the window with an AI's answer, ?eyes a black screen of the eye break, and nothing the
// HUD. Each window loads what it shows and nothing else (import(), below): a caption carried the whole deck once, three
// megabytes of it, in every window there is. Nothing that a page needs is to be imported at the top here.
type Page = [name: string, load: () => Promise<ComponentType>, body?: string]
const PAGES: Page[] = [
  // ?art in the browser build (npm run web) is the art bench, the founder's sprites as they are saved.
  // Development only and never under the shell, so the desktop app's bundle does not carry it.
  ...(import.meta.env.DEV && !window.mayorly ? [['art', () => import('./bench/Bench').then((m) => m.Bench)] as Page] : []),
  ['caption', () => import('./hud/Caption').then((m) => m.CaptionApp), 'caption'],
  ['effects', () => import('./hud/Effects').then((m) => m.EffectsApp), 'effects'],
  ['drawer', () => import('./hud/Drawer').then((m) => m.DrawerApp), 'drawer-page'],
  ['switchlog', () => import('./hud/SwitchLog').then((m) => m.SwitchLogApp), 'switchlog-page'],
  ['chore', () => import('./hud/Chore').then((m) => m.ChoreApp), 'chore-page'],
  ['immersive', () => import('./hud/Immersive').then((m) => m.ImmersiveApp)],
  ['answer', () => import('./hud/Answer').then((m) => m.AnswerApp), 'answer-page'],
  ['eyes', () => import('./hud/Eyes').then((m) => m.EyesApp)],
]
const HUD: Page = ['', () => import('./App').then((m) => m.App)]

async function open() {
  wearOwnFont()
  const params = new URLSearchParams(location.search)
  const [, load, body] = PAGES.find(([name]) => params.has(name)) ?? HUD
  if (body) document.body.classList.add(body)
  // Before any page: whatever it imports finds its bridge there (bridge/index.ts).
  // Asked again once it is loaded: built in one file (vite.web.config.ts) the bridge has made its own meanwhile, and two would be two accounts.
  if (!window.mayorly) {
    const { createWebBridge } = await import('./bridge/web')
    window.mayorly ??= createWebBridge()
  }
  const [Page, { ErrorBoundary }, { openLinksWith }] = await Promise.all([load(), import('./lib/ErrorBoundary'), import('./lib/Linked')])
  openLinksWith((href) => window.mayorly?.openLink(href))
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <MotionConfig reducedMotion="user">
        <ErrorBoundary><Page /></ErrorBoundary>
      </MotionConfig>
    </StrictMode>,
  )
}

open().catch((e: unknown) => window.mayorly?.log('error', `the page did not load: ${e instanceof Error ? e.message : String(e)}`))
