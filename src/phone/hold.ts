// A row carried to another place by the finger that held it, the part with no screen (ui/HoldList.tsx has the rest):
// which place it is over, how far the others make way for it, and where it comes to rest.

/** A row as it stood when it was lifted, in pixels from the top of its list. */
export interface Stood { top: number; height: number }

/** The place the lifted row is over: it takes another's once its own edge is past that one's middle, as on iOS. */
export function overAt(rows: Stood[], from: number, dy: number): number {
  const { top, height } = rows[from]
  let to = from
  for (let i = from + 1; i < rows.length && top + height + dy > rows[i].top + rows[i].height / 2; i++) to = i
  for (let i = from - 1; i >= 0 && top + dy < rows[i].top + rows[i].height / 2; i--) to = i
  return to
}

/** How far a row moves out of the way: by the room the lifted one took, with the gap that was beside it. */
export function wayOf(rows: Stood[], from: number, to: number, i: number): number {
  const gap = rows.length > 1 ? rows[1].top - rows[0].top - rows[0].height : 0
  const room = rows[from].height + gap
  if (i > from && i <= to) return -room
  if (i < from && i >= to) return room
  return 0
}

/** From where it stood to where it comes to rest: the foot of the place it takes on the way down, the head on the way up. */
export function restsAt(rows: Stood[], from: number, to: number): number {
  const [was, is] = [rows[from], rows[to]]
  if (to > from) return is.top + is.height - was.height - was.top
  return is.top - was.top
}

/** The rows as they stand with that one put down. */
export function movedTo(ids: string[], from: number, to: number): string[] {
  const rest = ids.filter((_, i) => i !== from)
  return [...rest.slice(0, to), ids[from], ...rest.slice(to)]
}

/** Pixels a frame the page goes along with a finger near its edges: faster the nearer, still in the middle. */
export function pace(y: number, top: number, bottom: number, edge = 96, most = 14): number {
  if (y < top + edge) return -Math.ceil(most * Math.min(1, (top + edge - y) / edge))
  if (y > bottom - edge) return Math.ceil(most * Math.min(1, (y - bottom + edge) / edge))
  return 0
}
