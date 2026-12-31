export const MAX_CARDS = 12
const STRIP = 16

interface Card {
  index: number
  /** Centre of this card, measured from the middle of the window. */
  x: number
  width: number
}

// On very narrow windows send more to the pile so the newest still gets a whole key.
const capacity = (space: number) => Math.min(MAX_CARDS, 1 + Math.floor(Math.max(0, space - 52) / STRIP))

/** Widths in the order pressed. The pile peeks out to the left of the oldest visible card. */
export function hand(widths: readonly number[], room: number, tucked = false): { cards: Card[]; pile: number } {
  const space = Math.floor(room)
  if (!widths.length || space < 1) return { cards: [], pile: 0 }
  const pile = tucked || widths.length > capacity(space) ? Math.min(10, Math.max(0, space - STRIP)) : 0
  const span = space - pile
  const count = Math.min(widths.length, capacity(span))
  const start = widths.length - count
  const sizes = widths.slice(start).map((w) => Math.min(span, Math.max(STRIP, Math.round(w))))

  // Close the gaps first. Past that, share the spare room in proportion to the faces of the older cards.
  const gap = Math.min(9, 20 - count * 3)
  const extra = sizes.slice(0, -1).map((w) => Math.max(0, w + gap - STRIP))
  const available = span - STRIP * (count - 1)
  const newest = Math.min(sizes[count - 1], available)
  const share = Math.min(1, (available - newest) / Math.max(1, extra.reduce((sum, w) => sum + w, 0)))

  // Work back from the newest. A long chord must never stick out past the key which covers it.
  const cards = new Array<Card>(count)
  let left = 0
  let right = newest
  for (let i = count - 1; i >= 0; i--) {
    if (i < count - 1) left -= STRIP + extra[i] * share
    const x = Math.round(left)
    const width = Math.min(sizes[i], right - x)
    cards[i] = { index: start + i, x: x + width / 2, width }
    right = x + width - 4
  }
  const centre = (Math.round(left) - pile + newest) / 2
  for (const card of cards) card.x -= centre
  return { cards, pile }
}
