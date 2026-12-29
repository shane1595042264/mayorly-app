import { stepOf, valueOf, KNOBS, type Command, type Page, type Tab } from '../../../shared/commands'
import type { UiMode } from '../../../shared/bridge'
import { bridge } from '../bridge'
import { current } from '../store'
import { openLedger, requestDeckTab, requestFlowView, requestHeading, requestLedger, requestNews, requestSettings, requestShare } from './deckTab'
import { requestFeedback } from './feedback'
import { HERE } from './keyCapture'
import { keysFor } from './keymap'
import { openHelp, openImport, openWelcome } from './welcome'

// A thing out of the list of everything, done (shared/commands.ts). What is a page of the deck, or a line of the box
// itself, this page does; all else is the shell's, which has the shortcuts too and says on the pet what came of it.

/** A key as the page would hear it, by its name in the keymap ('n', 'H', '?', 'Shift+Enter'). */
export function keyEvent(name: string): KeyboardEvent {
  const parts = name.split('+')
  const key = parts.pop() || '+'
  const shift = parts.includes('Shift') || (key.length === 1 && key !== key.toLowerCase())
  return new KeyboardEvent('keydown', {
    key: key === 'Space' ? ' ' : key, bubbles: true, cancelable: true, shiftKey: shift,
    ctrlKey: parts.includes('Ctrl'), altKey: parts.includes('Alt'), metaKey: parts.includes('Cmd'),
  })
}

/** What shows that a page's other side is up already, where its key would turn it back. */
const THERE: Record<string, string> = { 'list.market': '.supersets, .market, .rec-back', 'list.history': '[aria-label="History"]', 'list.trash': '.flow-day', 'list.plan': '.day-run', 'list.close': '.day-run' }
/** A key of the deck, pressed as soon as its page is up. */
function press(tab: Tab, action: string) {
  const until = Date.now() + 2500
  const look = () => {
    const up = document.querySelector<HTMLElement>('.deck-body')?.dataset.tab === tab
    if (!up) return void (Date.now() < until && setTimeout(look, 30))
    // The page is drawn; its listeners come a moment after.
    setTimeout(() => {
      const st = current()
      if (st && !(THERE[action] && document.querySelector(THERE[action]))) window.dispatchEvent(keyEvent(keysFor(action, st.settings)[0]))
    }, 60)
  }
  look()
}

/** An area of Settings that came up has the keys on its name: the arrows go on along the others, Tab goes into it. */
function onArea(id: string) {
  const until = Date.now() + 2500
  const look = () => {
    const at = document.querySelector<HTMLElement>(`.settings [data-area-tab="${id}"].on`)
    if (at) setTimeout(() => at.focus({ preventScroll: true }), 60)
    else if (Date.now() < until) setTimeout(look, 30)
  }
  look()
}

function goTo(page: Page, open: (m: UiMode) => void) {
  if (page.card === 'feedback') requestFeedback()
  else if (page.card === 'news') requestNews()
  else if (page.area) requestSettings(page.area, page.title)
  else requestDeckTab(page.tab)
  open('deck')
  if (page.title === 'From another app') openImport()
  else if (page.card === 'help') openHelp()
  else if (page.card === 'welcome') openWelcome()
  else if (page.card === 'keymap') press(page.tab, 'deck.keymap')
  else if (page.press) press(page.tab, page.press)
  // A section by its name is gone to as a result of the search in Settings is (jumpTo), its first control under the keys.
  else if (page.area && !page.title && !page.card) onArea(page.area)
}

let wanted: string | null = null
/** The line the box opens on, once. */
export function takeWanted(): string | null {
  const w = wanted
  wanted = null
  return w
}

/** `open`: another panel comes up instead of the one that is. False where that was done, so the box need not close. */
export function run(id: string, value: unknown, open: (m: UiMode) => void): boolean {
  const s = current()
  // A new section goes into the ledger whose page is open, where one is.
  if (id === 'new:section') value ??= openLedger() ?? undefined
  const step = s && stepOf(s, id, HERE, Date.now(), value)
  if (!step) return true
  if (step.do === 'page') return goTo(step.page, open), false
  if (step.do === 'ledger' && step.section !== undefined) return requestHeading(step.id, step.section), open('deck'), false
  if (step.do === 'ledger') return (requestLedger(step.id), step.share && requestShare(step.id), open('deck')), false
  if (step.do === 'view') return requestFlowView(step.name), open('deck'), false
  if (step.do === 'ask') return (wanted = step.id), open('palette'), false
  bridge.run(id, value)
  return true
}

/** A setting's value here and now. */
export const valueNow = (c: Command) => (c.is ? valueOf(current()!.settings, c.id.slice(4), HERE) : undefined)
export const knobOf = (id: string) => (id.startsWith('set:') ? KNOBS[id.slice(4)] : undefined)
