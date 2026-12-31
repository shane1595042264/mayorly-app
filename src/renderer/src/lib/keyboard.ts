// A place is the whole pitch of a key, including its share of the gap on either side.
export interface KeyPlace {
  x: number
  y: number
  w: number
  h: number
}

interface Board {
  keys: ReadonlyMap<string, KeyPlace>
  width: number
  height: number
}

type Key = string | [code: string, width: number, height?: number]
const letters = (s: string) => [...s].map((ch) => 'Key' + ch)

function layout(mac: boolean): Board {
  const keys = new Map<string, KeyPlace>()
  function row(x: number, y: number, ...caps: Key[]) {
    for (const cap of caps) {
      const [code, w, h = 1] = typeof cap === 'string' ? [cap, 1] as const : cap
      if (keys.has(code)) throw new Error(`Two places for ${code}`)
      keys.set(code, { x, y, w, h })
      x += w
    }
  }

  const y = mac ? 1 : 1.5
  row(0, y, 'Backquote', ...[...'1234567890'].map((n) => 'Digit' + n), 'Minus', 'Equal', ['Backspace', 2])
  row(0, y + 1, ['Tab', 1.5], ...letters('QWERTYUIOP'), 'BracketLeft', 'BracketRight', ['Backslash', 1.5])
  row(0, y + 2, ['CapsLock', 1.75], ...letters('ASDFGHJKL'), 'Semicolon', 'Quote', ['Enter', 2.25])
  // Splitting the left Shift for ISO leaves every letter in the same place on ANSI.
  row(0, y + 3, ['ShiftLeft', 1.25], 'IntlBackslash', ...letters('ZXCVBNM'), 'Comma', 'Period', 'Slash', ['ShiftRight', 2.75])

  if (mac) {
    // Forward Delete (Fn with Backspace) gets a place of its own just above Backspace.
    row(0, 0, 'Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'Delete')
    row(0, 5, 'Fn', 'ControlLeft', 'AltLeft', ['MetaLeft', 1.25], ['Space', 5.5], ['MetaRight', 1.25], 'AltRight')
    row(13, 5, ['ArrowUp', 1, 0.5])
    row(12, 5.5, ['ArrowLeft', 1, 0.5], ['ArrowDown', 1, 0.5], ['ArrowRight', 1, 0.5])
    return { keys, width: 15, height: 6 }
  }

  row(0, 0, 'Escape')
  row(2, 0, 'F1', 'F2', 'F3', 'F4')
  row(6.5, 0, 'F5', 'F6', 'F7', 'F8')
  row(11, 0, 'F9', 'F10', 'F11', 'F12')
  row(0, 5.5, ['ControlLeft', 1.25], ['MetaLeft', 1.25], ['AltLeft', 1.25], ['Space', 6.25],
    ['AltRight', 1.25], ['MetaRight', 1.25], ['ContextMenu', 1.25], ['ControlRight', 1.25])

  row(15.25, 0, 'PrintScreen', 'ScrollLock', 'Pause')
  row(15.25, 1.5, 'Insert', 'Home', 'PageUp')
  row(15.25, 2.5, 'Delete', 'End', 'PageDown')
  row(16.25, 4.5, 'ArrowUp')
  row(15.25, 5.5, 'ArrowLeft', 'ArrowDown', 'ArrowRight')

  row(18.5, 1.5, 'NumLock', 'NumpadDivide', 'NumpadMultiply', 'NumpadSubtract')
  row(18.5, 2.5, 'Numpad7', 'Numpad8', 'Numpad9', ['NumpadAdd', 1, 2])
  row(18.5, 3.5, 'Numpad4', 'Numpad5', 'Numpad6')
  row(18.5, 4.5, 'Numpad1', 'Numpad2', 'Numpad3', ['NumpadEnter', 1, 2])
  row(18.5, 5.5, ['Numpad0', 2], 'NumpadDecimal')
  return { keys, width: 22.5, height: 6.5 }
}

const MAC = layout(true)
const PC = layout(false)
export const board = (mac: boolean): Board => mac ? MAC : PC

// The top right is free on both boards, even for a key with no code.
export function place(b: Board, code: string): KeyPlace {
  return b.keys.get(code) ?? { x: b.width - 1, y: 0, w: 1, h: 1 }
}

/** Nearest centres first, reaching across the half-key gap below the function row. */
export function neighbours(b: Board, code: string): KeyPlace[] {
  const key = place(b, code)
  const near: KeyPlace[] = []
  for (const p of b.keys.values()) {
    if (p === key || p.x > key.x + key.w || p.x + p.w < key.x || p.y > key.y + key.h + 0.5 || p.y + p.h + 0.5 < key.y) continue
    near.push(p)
  }
  const distance = (p: KeyPlace) => (p.x - key.x + (p.w - key.w) / 2) ** 2 + (p.y - key.y + (p.h - key.h) / 2) ** 2
  return near.sort((a, b) => distance(a) - distance(b)).slice(0, 8)
}

/** On a short display leave the bottom quarter for the hand and its number. */
export function fitBoard(b: Board, width: number, height: number) {
  const span = Math.min(1500, width * (width < height ? 0.92 : 0.78))
  const unit = Math.min(span / b.width, height * 0.6 / b.height)
  return { left: (width - b.width * unit) / 2, top: height * 0.44 - b.height * unit / 2, unit }
}
