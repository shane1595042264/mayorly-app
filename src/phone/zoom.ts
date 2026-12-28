// A picture under two fingers: how large it is and how far it was moved from the middle of its frame. Pure, in points.

export interface Zoom { k: number; x: number; y: number }
export interface Point { x: number; y: number }
export const WHOLE: Zoom = { k: 1, x: 0, y: 0 }
export const MOST = 6

/** What was between the fingers stays between them. `from`: how it stood as they came down, there `d0` apart round `m0`. Points go from the frame's middle. */
export function pinched(from: Zoom, m0: Point, d0: number, m: Point, d: number): Zoom {
  // A little past both ends while the fingers are on it, so it is felt that there is an end.
  const k = Math.min(MOST * 1.3, Math.max(0.7, from.k * (d / Math.max(1, d0))))
  return { k, x: m.x - (m0.x - from.x) * (k / from.k), y: m.y - (m0.y - from.y) * (k / from.k) }
}

/** Where it comes to rest: never smaller than whole, and never with room beside it that it could fill. */
export function rested(z: Zoom, picture: { w: number; h: number }, frame: { w: number; h: number }): Zoom {
  const k = Math.min(MOST, Math.max(1, z.k))
  // Past an end it is brought back round the middle of the frame.
  const by = k / z.k
  const within = (at: number, size: number, room: number) => {
    const over = Math.max(0, (size * k - room) / 2)
    return Math.min(over, Math.max(-over, at * by)) + 0
  }
  return { k, x: within(z.x, picture.w, frame.w), y: within(z.y, picture.h, frame.h) }
}

/** A double tap: closer to what was tapped, or whole again. */
export const tapped = (z: Zoom, at: Point): Zoom => (z.k > 1.05 ? WHOLE : pinched(WHOLE, at, 1, at, 2.6))

/** What a finger that moved this far on a whole picture meant: the next one, the one before, or that it is enough. */
export function flicked(dx: number, dy: number): -1 | 1 | 'away' | null {
  if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.6) return dx < 0 ? 1 : -1
  return dy > 90 && dy > Math.abs(dx) * 1.6 ? 'away' : null
}
