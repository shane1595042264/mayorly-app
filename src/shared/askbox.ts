// Where the window with an AI's answer stands (MAYOR-89, main/answer.ts) and how big it is: one line to write in, in the
// upper middle of the tomato's screen, which grows with the answer as it is written (MAYOR-146), or where and as wide as the
// person has made it. Or down the side of a screen, as a browser's own panel (MAYOR-101). Pure.

export interface Box { x: number; y: number; width: number; height: number }
/** What a person made of it by hand; a height of their own is how far it grows. */
export interface AskPlace { x: number; y: number; width: number | null; height: number | null }

export const ASK = { width: 600, /** The line to write in, alone. */ bar: 58, least: { width: 380, height: 48 }, /** Of the screen's height, by itself at most. */ most: 0.66, top: 0.18, /** Left free around it. */ gap: 12 } as const
/** It grows and shrinks in so long. */
export const GLIDE_MS = 150

/** So much of its head has to be on a screen for it to be there. */
const HEAD = { width: 80, height: 30 }
const within = (x: number, least: number, most: number) => Math.round(Math.max(least, Math.min(most, x)))

/** `wants`: how tall what it shows is. `areas`: the screens as they are now; `home`: the tomato's. One put on a screen that is gone comes up on that. */
export function askBox(wants: number, text: number, place: AskPlace | null, areas: Box[], home: Box): Box {
  const w = place?.width ?? ASK.width * text
  const on = place && areas.find((a) => Math.min(place.x + w, a.x + a.width) - Math.max(place.x, a.x) >= HEAD.width && place.y >= a.y - 1 && place.y + HEAD.height <= a.y + a.height)
  const area = on || home
  const width = within(w, ASK.least.width, area.width - 2 * ASK.gap)
  const height = within(Math.min(wants, place?.height ?? area.height * ASK.most), ASK.least.height, area.height - 2 * ASK.gap)
  if (!on) return { width, height, x: Math.round(area.x + (area.width - width) / 2), y: within(area.y + area.height * ASK.top, area.y + ASK.gap, area.y + area.height - height - ASK.gap) }
  // Where they put it; up a bit where the answer would run off the foot of the screen.
  return { width, height, x: Math.round(on === area ? place!.x : area.x), y: Math.max(area.y, Math.min(Math.round(place!.y), Math.round(area.y + area.height - height))) }
}

/** What was kept of it, as it can be read. */
export function askPlace(x: unknown): AskPlace | null {
  const p = x as Partial<AskPlace> | null
  const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  return p && typeof p === 'object' && n(p.x) && n(p.y) ? { x: p.x, y: p.y, width: n(p.width) ? p.width : null, height: n(p.height) ? p.height : null } : null
}

/** On its way from one box to another, `t` ms after it set out. */
export function glided(from: Box, to: Box, t: number): Box {
  const p = 1 - (1 - Math.max(0, Math.min(1, t / GLIDE_MS))) ** 3
  const at = (a: number, b: number) => Math.round(a + (b - a) * p)
  return { x: at(from.x, to.x), y: at(from.y, to.y), width: at(from.width, to.width), height: at(from.height, to.height) }
}

/** What a person has made of it by hand: a box other than the one it was given. `bar`: it is only the line, whose height is nobody's wish. */
export function movedTo(given: Box, is: Box, before: AskPlace | null, bar = false): AskPlace | null {
  const [moved, wider, taller] = [Math.abs(is.x - given.x) > 1 || Math.abs(is.y - given.y) > 1, Math.abs(is.width - given.width) > 1, !bar && Math.abs(is.height - given.height) > 1]
  return moved || wider || taller ? { x: is.x, y: is.y, width: wider ? is.width : before?.width ?? null, height: taller ? is.height : before?.height ?? null } : null
}

/** A panel down the side: which, on the screen that holds this point, and how wide a person has made it. */
export interface AskSide { side: 'left' | 'right'; x: number; y: number; width: number | null }
export const SIDE = { width: 430, least: 320, /** Of the screen's width. */ most: 0.6 } as const

const holds = (a: Box, x: number, y: number) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height

/** `free`: the side the tomato is not on. */
export function sideBox(text: number, place: AskSide | null, areas: Box[], home: Box, free: 'left' | 'right'): Box {
  const on = place && areas.find((a) => holds(a, place.x, place.y))
  const area = on || home
  const width = within(place?.width ?? SIDE.width * text, SIDE.least, area.width * SIDE.most)
  return { x: (on ? place!.side : free) === 'left' ? area.x : area.x + area.width - width, y: area.y, width, height: area.height }
}

/** Dragged somewhere, it goes to the nearer side of the screen it is on; dragged wider, it stays so. */
export function sidedTo(given: Box, is: Box, before: AskSide | null, areas: Box[], home: Box): AskSide | null {
  const [moved, wider] = [Math.abs(is.x - given.x) > 1 || Math.abs(is.y - given.y) > 1, Math.abs(is.width - given.width) > 1]
  if (!moved && !wider && Math.abs(is.height - given.height) <= 1) return null
  const width = wider ? is.width : before?.width ?? null
  // Its edge toward the middle was dragged, or either of them: it is where it was.
  const [x, y] = wider ? [given.x + given.width / 2, given.y + given.height / 2] : [is.x + is.width / 2, is.y + 15]
  const area = areas.find((a) => holds(a, x, y)) ?? areas.find((a) => holds(a, x, is.y + is.height / 2)) ?? home
  return { side: x < area.x + area.width / 2 ? 'left' : 'right', x: Math.round(area.x + area.width / 2), y: Math.round(area.y + area.height / 2), width }
}

export function askSide(x: unknown): AskSide | null {
  const p = (x as { side?: Partial<AskSide> } | null)?.side
  const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  return p && typeof p === 'object' && (p.side === 'left' || p.side === 'right') && n(p.x) && n(p.y) ? { side: p.side, x: p.x, y: p.y, width: n(p.width) ? p.width : null } : null
}
