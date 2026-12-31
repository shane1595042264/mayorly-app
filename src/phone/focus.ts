import { sheetClosed, sheetCovers, sheetOpened } from './sheets'

// Where the page is being read or worked from, for whoever has it read out by VoiceOver or goes by keys: taken into
// a sheet as it comes up, and put back on what opened it as it goes, and onto the title of a page that slid in. A finger
// notices none of it.

const PRESSED = 'button, a, [role=button]'
/** What a press landed on last, and when. A tap gives a button no focus in WebKit, so nothing else says what opened a sheet. */
let pressed: HTMLElement | null = null
let pressedAt = 0
/** The last input was a key, so the ring that shows where one is belongs on the screen. */
let byKeys = false
/** What had the focus as the key that is down now went down. */
let downOn: EventTarget | null = null
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    pressed = (e.target as Element | null)?.closest?.<HTMLElement>(PRESSED) ?? null
    pressedAt = performance.now()
  }, true)
  document.addEventListener('keydown', (e) => {
    byKeys = true
    if (!e.repeat) downOn = e.target
  }, true)
  // An Enter that keeps a form closes its sheet while the key is still on its way, and the focus is back on what had opened
  // it: the browser would take that same Enter for a press there, and the form came up again, empty (MAYOR-186). So it
  // counts only where it went down, held down included.
  document.addEventListener('keypress', (e) => { if (e.key === 'Enter' && e.target !== downOn) e.preventDefault() }, true)
  document.addEventListener('pointerdown', () => { byKeys = false }, true)
}

const isField = (el: Element | null) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement

/** Focus on something, scrolling nothing. Without a key pressed it shows no ring; one made focusable for this is so until it is left. */
export function put(el: HTMLElement) {
  const lent = el.tabIndex < 0 && !el.hasAttribute('tabindex')
  if (lent) el.tabIndex = -1
  if (lent || !byKeys) el.dataset.led = ''
  el.addEventListener('blur', () => {
    delete el.dataset.led
    if (lent) el.removeAttribute('tabindex')
  }, { once: true })
  el.focus({ preventScroll: true })
}

/** Onto a page's title as the page slides in, or onto what had opened the one that left; never away from a field. */
export function landOn(el: HTMLElement | null | undefined) {
  if (el && !isField(document.activeElement)) put(el)
}

/**
 * Into `panel`, onto its `title`. Never away from a field: the keyboard is up for one on its way into the sheet
 * (App's `kbProxy`), and one in the sheet may have taken the cursor by itself. What comes back is the way out.
 */
export function focusInto(panel: HTMLElement, title: HTMLElement): () => void {
  const was = document.activeElement
  // Focus can be on a part of a button, which is no place to be put back on.
  const held = was instanceof HTMLElement && was !== document.body && !isField(was) ? (was.closest<HTMLElement>(PRESSED) ?? was) : null
  const from = held ?? (performance.now() - pressedAt < 1000 ? pressed : null)
  if (!isField(was) && !panel.contains(was)) put(title)
  return () => {
    const at = document.activeElement
    // Somebody went on somewhere else, a sheet that came up over this one included: they stay there.
    if (at && at !== document.body && !panel.contains(at)) return
    if (isField(at)) (at as HTMLElement).blur()
    if (from?.isConnected && !panel.contains(from)) put(from)
  }
}

/** A sheet comes up over the page, or over another one: on the stack, the focus in it, and nothing under it to be reached. `gone` as its exit begins. */
export function comeUp(panel: HTMLElement, title: HTMLElement): { id: symbol; gone: () => void } {
  const id = sheetOpened()
  const back = focusInto(panel, title)
  sheetCovers(id, panel.closest<HTMLElement>('body > *'))
  // A box under it had the cursor (a search whose result was tapped): out of reach now, so it is the sheet's turn.
  if (document.activeElement?.closest('[inert]')) put(title)
  return { id, gone: () => { sheetClosed(id); back() } }
}
