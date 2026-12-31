import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Whose an Enter is. The browser itself was tried with the page (scripts/web-look.mjs does it on CI); this holds the rule.

const page = new EventTarget()
/** What a key's event says of itself, landing on `on`; true where the browser is kept from doing anything about it. */
function key(type: 'keydown' | 'keypress', on: string, o: { key?: string; repeat?: boolean } = {}) {
  const e = Object.assign(new Event(type, { cancelable: true }), { key: 'Enter', repeat: false, ...o })
  Object.defineProperty(e, 'target', { value: on })
  page.dispatchEvent(e)
  return e.defaultPrevented
}

beforeEach(async () => {
  vi.stubGlobal('document', page)
  await import('./focus')
})
afterEach(() => vi.unstubAllGlobals())

it('an Enter that closed its sheet is no press of what the focus goes back to', () => {
  key('keydown', 'the title of a new event')
  expect(key('keypress', 'the button that opened it')).toBe(true)
  // Held down a little longer, it comes again and again, and lands on that button from the start.
  key('keydown', 'the button that opened it', { repeat: true })
  expect(key('keypress', 'the button that opened it')).toBe(true)
  // The next one is meant for it.
  key('keydown', 'the button that opened it')
  expect(key('keypress', 'the button that opened it')).toBe(false)
})

it('leaves every other key alone, and an Enter where one is writing', () => {
  key('keydown', 'a note')
  expect(key('keypress', 'a note')).toBe(false)
  // A keyboard on the screen may not say which key it was before it is there.
  key('keydown', 'a note', { key: 'Unidentified' })
  expect(key('keypress', 'a note')).toBe(false)
  key('keydown', 'a row', { key: 'n' })
  expect(key('keypress', 'a box', { key: 'n' })).toBe(false)
})
