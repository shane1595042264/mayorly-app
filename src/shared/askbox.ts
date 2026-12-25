// Where the window with an AI's answer stands (MAYOR-89, main/answer.ts) and how big it is: by itself in the upper middle of
// the tomato's screen and as tall as what is in it, or where and as big as the person has made it. Pure.

export interface Box { x: number; y: number; width: number; height: number }
/** What a person made of it by hand; a height of their own stays, whatever the answer. */
export interface AskPlace { x: number; y: number; width: number | null; height: number | null }

export const ASK = { width: 560, least: { width: 380, height: 170 }, /** Of the screen's height, by itself at most. */ most: 0.7, top: 0.14, /** Left free around it. */ gap: 12 } as const

/** So much of its head has to be on a screen for it to be there. */
const HEAD = { width: 80, height: 30 }
const within = (x: number, least: number, most: number) => Math.round(Math.max(least, Math.min(most, x)))

/** `wants`: how tall what it shows is. `areas`: the screens as they are now; `home`: the tomato's. One put on a screen that is gone comes up on that. */
export function askBox(wants: number, text: number, place: AskPlace | null, areas: Box[], home: Box): Box {
  const w = place?.width ?? ASK.width * text
  const on = place && areas.find((a) => Math.min(place.x + w, a.x + a.width) - Math.max(place.x, a.x) >= HEAD.width && place.y >= a.y - 1 && place.y + HEAD.height <= a.y + a.height)
  const area = on || home
  const width = within(w, ASK.least.width, area.width - 2 * ASK.gap)
  const height = within(place?.height ?? Math.min(wants, area.height * ASK.most), ASK.least.height, area.height - 2 * ASK.gap)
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

/** What a person has made of it by hand: a box other than the one it was given. */
export function movedTo(given: Box, is: Box, before: AskPlace | null): AskPlace | null {
  const [moved, wider, taller] = [Math.abs(is.x - given.x) > 1 || Math.abs(is.y - given.y) > 1, Math.abs(is.width - given.width) > 1, Math.abs(is.height - given.height) > 1]
  return moved || wider || taller ? { x: is.x, y: is.y, width: wider ? is.width : before?.width ?? null, height: taller ? is.height : before?.height ?? null } : null
}
