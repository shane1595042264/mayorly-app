import { expect, it } from 'vitest'
import { isEnter } from './ime'

it('is Enter, but not the one that ends a Chinese or Japanese word', () => {
  const key = (key: string, keyCode: number, isComposing: boolean) => ({ key, keyCode, nativeEvent: { isComposing } })
  expect(isEnter(key('Enter', 13, false))).toBe(true)
  expect(isEnter(key('a', 65, false))).toBe(false)
  // Chromium sends it inside the composition, WebKit after it.
  expect(isEnter(key('Enter', 229, true))).toBe(false)
  expect(isEnter(key('Enter', 229, false))).toBe(false)
})
