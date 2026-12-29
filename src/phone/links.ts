import { keepDraft } from '../renderer/src/lib/useDraft'
import { android } from './android'
import { Phone } from './phone'
import { App as CapApp } from '@capacitor/app'
import { DECK_PLACE, PHONE_PLACE, parseLink, stepOfLink } from '../shared/deeplink'
import { openLinksWith } from '../renderer/src/lib/Linked'
import { captureLine, sweepTray } from './ai'
import { announce } from './feel'
import { native } from './platform'
import { opened, openedBy } from './shared'
import { act, current } from './store'
import { closeTask, openTask } from './taskacts'
import { showToast } from './toast'

// An address pressed on the phone, and a mayorly:// link from another app, a widget or a note: what one may do and what it
// comes to is in shared/deeplink.ts, the same as on a computer. Any other address opens in Safari, or in the mail.

/** A place of the app, or a sheet over it. */
export type Shown = (typeof PHONE_PLACE)[keyof typeof DECK_PLACE] | 'capture' | { ledger: string }
let show: ((what: Shown) => void) | null = null
let waits: Shown | null = null
/** App says how each is brought up; what is asked before it is there waits. */
export const onShown = (f: (what: Shown) => void): (() => void) => {
  show = f
  if (waits) f(waits)
  waits = null
  return () => void (show = null)
}
/** The sheet it was pressed in goes, or what it brings would stand behind it. */
const bring = (what: Shown) => {
  closeTask()
  if (show) show(what)
  else waits = what
}

export function follow(raw: string): void {
  const link = parseLink(raw)
  if (!link) return
  const step = stepOfLink(current(), link, Date.now(), () => crypto.randomUUID())
  if (step.do === 'no') return showToast(step.why)
  if (step.do === 'capture') return void captureLine(step.text)
  if (step.do === 'pause') return void act({ type: current().desk.status === 'running' ? 'desk/pause' : 'desk/resume' })
  if (step.do === 'add') {
    act(step.action)
    showToast(step.says)
    if (step.tray) void sweepTray()
    return
  }
  if (step.do === 'start') return step.action ? void act(step.action) : announce('start')
  if (step.do === 'openTask') return openTask(step.id)
  if (step.do === 'openLedger') return bring({ ledger: step.id })
  // The swap menu is the computer's.
  bring(step.do === 'show' ? (step.what === 'capture' ? 'capture' : 'desk') : PHONE_PLACE[step.place])
}

export function startLinks(): void {
  openLinksWith((href) => (href.startsWith('mayorly:') ? follow(href) : void window.open(href, '_blank', 'noopener')))
  if (android) {
    void Phone.addListener('share', ({ text }) => {
      keepDraft('capture', text)
      bring('capture')
    })
    void CapApp.addListener('appUrlOpen', ({ url }) => {
      const widget = /^mayorly:\/\/(desk|task\/[^/?#]+)$/i.test(url) && openedBy(url)
      if (widget) opened(widget)
      else follow(url)
    })
    return
  }
  // iOS holds an address back until somebody listens, so one that started Mayorly is heard too. A widget's is shared.ts's.
  if (native) void CapApp.addListener('appUrlOpen', ({ url }) => { if (!openedBy(url)) follow(url) })
}
