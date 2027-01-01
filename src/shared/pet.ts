// Where the pet, its caption and the quick drawer sit, in one place for both desktops.
//
// On a Mac the shell turns these rectangles into windows: the pet window, the caption's
// click-through window and the drawer's window. On Windows the overlay already covers the
// work area, so the page draws the same rectangles inside it. Either way the tomato, the
// line above it and the drawer land in the same spot relative to each other.
//
// Coordinates are whatever `area` is in: screen points in the shell, the overlay's own
// pixels in the page (an area at 0,0 the size of the window). The anchor is the tomato's
// bottom centre.

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type Side = 'left' | 'right'

/** The pet at HUD scale 1: the fixed-width sign column, the gap, the tomato, and the hop's headroom.
 * Matches `.pet-col`, `.pet` and `.pet-sprite` in hud.css. */
export const PET = { width: 140 + 10 + 48, height: 48 + 24 }
/** Two task lines at the design size (12px, line height 1.15): what grows when the pet's text setting does. */
export const TASK_LINES = 2 * 12 * 1.15
/**
 * The pet's own corner inside its box; matches `body.compact .pet-wrap` in hud.css. 12, not the 4 it
 * was: the founder's pet drawings are 24x24 at 3x round the 16x16 tomato, 12 px past it on every side,
 * and a Mac's window (or a Windows screen edge) cut what lay beyond 4.
 */
export const INSET = { x: 12, y: 12 }
/** The quick drawer's box, inset included; the drawer itself is 4px inside it. */
export const DRAWER = { width: 340, height: 440 }
/** The switch log's box, inset included, and the least height it shrinks to where the screen is short. */
export const LOG = { width: 380, height: 340, min: 150 }
/**
 * The chore a rest asks for, a card beside the pet, inset included, at the design text size: the height
 * of one chore whose name takes three lines (a shorter one leaves the room free on the side away from the
 * pet), and with a list to pick from the head, each row and how many show before it scrolls.
 */
export const CHORE = { width: 308, height: 148, head: 46, row: 36, rows: 5 }
/** The caption's box: generous, because it never takes the pointer; the text hugs the tomato's side. */
export const CAPTION = { width: 360, height: 40 }
/** The tomato sprite at scale 1. */
export const TOMATO = 48
/**
 * Stats of yours over the tomato, as a game shows a character's (hud/Stat.tsx; the eye break's is the only one so far):
 * how big one is, how far over the tomato the row stands, clear of its hop (15) and of whatever the founder drew it
 * wearing (12 past its box), what is between two, and over them to the top of the pet's box. All at HUD scale 1.
 */
export const STAT = { size: 36, over: 16, gap: 4, top: 2 }
/**
 * The bars of the AI plans under the pet, as wide as it is, one under the other (hud/PlanBars.tsx): how far under the tomato
 * they begin, clear of what the founder drew it with, how high a line is, and what is over the first and under the last. At
 * HUD scale 1.
 */
export const BARS = { gap: 6, row: 13, pad: 4 }
export const barsHeight = (lines: number): number => (lines ? lines * BARS.row + 2 * BARS.pad : 0)
/** How many lines stand there: a plan's bar each, and beside them, for an admin, what Mayorly's AI key has cost, which takes a line of its own only where there is no bar. */
export const linesUnder = (bars: number, cost: boolean): number => Math.max(bars, cost ? 1 : 0)
/** What the pet wears: stats over the tomato, so many bars under it. Its box has room for each only where it is there. */
export interface Worn { over?: boolean; under?: number }
/** From the tomato's foot to the foot of the pet's box, but for the inset, in whole pixels. */
export const petFoot = (scale: number, worn: Worn = {}): number => (worn.under ? Math.round((BARS.gap + barsHeight(worn.under)) * scale) : 0)
/** Where a new pet sits: this far in from the right of the work area and up from its bottom. */
const HOME = { right: 64, bottom: 28 }

const half = (scale: number) => (TOMATO / 2) * scale

/** A HUD scale the settings accept: 70% to 160%, in steps of 5. */
export const clampScale = (scale: number): number => Math.min(1.6, Math.max(0.7, Math.round(scale * 20) / 20))

/**
 * The scale a resize drag has reached, from where it started and how far the pointer has gone.
 * The tomato grows around its bottom centre, so the handle on its inner top corner travels half
 * a tomato sideways and a whole tomato up per unit of scale; the pointer is projected on that line.
 */
export function dragScale(from: number, dx: number, dy: number, side: Side): number {
  const ux = ((side === 'right' ? -1 : 1) * TOMATO) / 2
  const uy = -TOMATO
  return clampScale(from + (dx * ux + dy * uy) / (ux * ux + uy * uy))
}

/** The edge the tomato is nearer: the sign's column hangs toward the centre. */
export function sideOf(area: Rect, a: Point): Side {
  return a.x < area.x + area.width / 2 ? 'left' : 'right'
}

/** A Windows taskbar's height at 100%, the strip an auto-hidden taskbar slides up into. */
export const TASKBAR = 48

/**
 * A first-run pet, in the bottom corner on this side. `reserve` keeps that much of the bottom
 * free: on Windows an auto-hidden taskbar leaves the work area the whole screen, then covers
 * the corner whenever it slides up.
 */
export function homeAnchor(area: Rect, scale: number, side: Side = 'right', reserve = 0): Point {
  const x = side === 'left' ? area.x + HOME.right + half(scale) : area.x + area.width - HOME.right - half(scale)
  return { x, y: area.y + area.height - HOME.bottom - reserve }
}

/** The tomato stays whole inside the area. */
export function clampAnchor(a: Point, area: Rect, scale: number): Point {
  const mx = INSET.x + half(scale)
  return {
    x: Math.min(Math.max(a.x, area.x + mx), area.x + area.width - mx),
    y: Math.min(Math.max(a.y, area.y + INSET.y + TOMATO * scale), area.y + area.height - INSET.y),
  }
}

/** The pet's height at this text size: two bigger task lines need the room, and so does a row of stats over the tomato. */
export function petHeight(text: number, stats = false): number {
  return Math.max(PET.height + Math.ceil(TASK_LINES * (text - 1)), stats ? TOMATO + STAT.over + STAT.size + STAT.top : 0)
}

/**
 * Windows: whether the pointer is on or close to the pet, so the shell feeds the page its moves.
 * `margin` is how close is close: enough for the page to see the pointer arrive and leave.
 */
export function nearPet(p: Point, a: Point, area: Rect, scale: number, text: number, margin: number, worn: Worn = {}): boolean {
  const b = petBox(a, area, scale, text, worn)
  return p.x >= b.x - margin && p.x < b.x + b.width + margin && p.y >= b.y - margin && p.y < b.y + b.height + margin
}

/** The pet's box (the Mac pet window), hung off the tomato on the side it favours, kept inside the area. */
export function petBox(a: Point, area: Rect, scale: number, text: number, worn: Worn = {}): Rect {
  const width = Math.ceil(PET.width * scale) + INSET.x * 2
  const foot = petFoot(scale, worn)
  const height = Math.ceil(petHeight(text, worn.over) * scale) + foot + INSET.y * 2
  const x = sideOf(area, a) === 'right' ? a.x + half(scale) + INSET.x - width : a.x - half(scale) - INSET.x
  const y = a.y + foot + INSET.y - height
  return {
    x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - width)),
    y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - height)),
    width,
    height,
  }
}

/**
 * Beside the stats, which stand over the tomato alone: the pet's box with them is higher there than anything in it.
 * On a Mac that box is a window, and what lies under this part of it is still to be clicked.
 */
export function besideStats(p: Point, box: Rect, side: Side, scale: number, text: number, worn: Worn = {}): boolean {
  const top = box.y + box.height - Math.ceil(petHeight(text) * scale) - petFoot(scale, worn) - INSET.y * 2
  const edge = INSET.x * 2 + TOMATO * scale
  if (p.y < box.y || p.y >= top || p.x < box.x || p.x >= box.x + box.width) return false
  return side === 'right' ? p.x < box.x + box.width - edge : p.x >= box.x + edge
}

/** The tomato as the pet's box actually holds it: the anchor after the box was kept inside the area. */
export function anchorInBox(box: Rect, side: Side, scale: number, worn: Worn = {}): Point {
  return {
    x: side === 'right' ? box.x + box.width - INSET.x - half(scale) : box.x + INSET.x + half(scale),
    y: box.y + box.height - INSET.y - petFoot(scale, worn),
  }
}

/**
 * The caption: just above the tomato, from its outer edge over the sign's column; below it when
 * the top is in the way. `below` (the schedule's line and a notice) tries under the tomato first
 * and goes over the whole pet, task lines included, when there is no room; `over` goes over the
 * whole pet first, and under the tomato when the top is in the way. What the pet
 * wears over or under it is kept clear of too.
 */
export function captionBox(a: Point, area: Rect, side: Side, scale: number, prefer: 'above' | 'below' | 'over' = 'above', text = 1, worn: Worn = {}): Rect & { below: boolean } {
  const box = 30
  const gap = 10
  const top = a.y - (TOMATO + (worn.over ? STAT.over + STAT.size : 0)) * scale
  const x = side === 'left' ? a.x - half(scale) - 4 : a.x + half(scale) + 4 - CAPTION.width
  const belowY = a.y + petFoot(scale, worn) + gap - (CAPTION.height - box) / 2
  // A line that waits under the tomato and finds no room there goes over the whole pet, task lines
  // included, rather than over the tomato where those lines are; a hover caption hugs the tomato.
  const aboveY = prefer === 'above'
    ? top - gap - box - (CAPTION.height - box) / 2
    : a.y - petHeight(text, worn.over) * scale - INSET.y - 2 - (CAPTION.height + box) / 2
  const below = prefer === 'below' ? belowY + CAPTION.height <= area.y + area.height || aboveY < area.y : aboveY < area.y
  const y = below ? belowY : aboveY
  return {
    x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - CAPTION.width)),
    y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - CAPTION.height)),
    ...CAPTION,
    below,
  }
}

/** The quick drawer: under the pet when there is room, over it otherwise, flush with the pet's outer side. */
export function drawerBox(pet: Rect, area: Rect, side: Side): Rect {
  const gap = 4
  const below = pet.y + pet.height + gap + DRAWER.height <= area.y + area.height
  const x = side === 'right' ? pet.x + pet.width - DRAWER.width : pet.x
  const y = below ? pet.y + pet.height + gap : pet.y - gap - DRAWER.height
  return {
    x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - DRAWER.width)),
    y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - DRAWER.height)),
    width: DRAWER.width,
    height: DRAWER.height,
  }
}

export type PanelWhere = 'below' | 'above' | 'beside'

/**
 * A panel hung off the pet (the switch log), always whole on the pet's screen: under the pet when
 * there is room, else over it, else beside it toward the screen's middle, else in the roomier of
 * under and over, shorter (down to `min`; the list inside scrolls). Flush with the pet's outer side.
 */
export function panelBox(pet: Rect, area: Rect, side: Side, size: { width: number; height: number; min?: number }): Rect & { where: PanelWhere } {
  const gap = 4
  const w = Math.min(size.width, area.width)
  const h = Math.min(size.height, area.height)
  const bottom = area.y + area.height
  const right = area.x + area.width
  const clampX = (x: number) => Math.round(Math.min(Math.max(x, area.x), right - w))
  const clampY = (y: number, height: number) => Math.round(Math.min(Math.max(y, area.y), bottom - height))
  const flushX = side === 'right' ? pet.x + pet.width - w : pet.x
  const roomBelow = bottom - (pet.y + pet.height + gap)
  const roomAbove = pet.y - gap - area.y
  if (roomBelow >= h) return { x: clampX(flushX), y: Math.round(pet.y + pet.height + gap), width: w, height: h, where: 'below' }
  if (roomAbove >= h) return { x: clampX(flushX), y: Math.round(pet.y - gap - h), width: w, height: h, where: 'above' }
  const besideX = side === 'right' ? pet.x - gap - w : pet.x + pet.width + gap
  if (besideX >= area.x && besideX + w <= right) return { x: Math.round(besideX), y: clampY(pet.y + pet.height - h, h), width: w, height: h, where: 'beside' }
  const min = Math.min(size.min ?? h, h)
  const down = roomBelow >= roomAbove
  const room = Math.max(min, Math.floor(Math.max(roomBelow, roomAbove)))
  const height = Math.min(h, room)
  return { x: clampX(flushX), y: clampY(down ? pet.y + pet.height + gap : pet.y - gap - height, height), width: w, height, where: down ? 'below' : 'above' }
}

/** The chore card's box: under the pet, over it or beside it, wherever it is whole. `choices`: a list to pick from, this long. */
export function choreBox(pet: Rect, area: Rect, side: Side, choices: number, text = 1): Rect & { where: PanelWhere } {
  const height = choices > 0 ? CHORE.head + CHORE.row * Math.min(choices, CHORE.rows) + 12 : CHORE.height
  return panelBox(pet, area, side, { width: Math.ceil(CHORE.width * text), height: Math.ceil(height * text), min: CHORE.height })
}

/**
 * Where a line about the desk goes (a notice, the schedule's): clear of the task's name, under the
 * tomato or over the whole pet, and clear of a panel open beside the pet. Over a card that stands on
 * the pet it goes on top of the card, since that one stays for the whole rest. Null: no room. `must`: then over the panel.
 */
export function lineBox(a: Point, area: Rect, side: Side, scale: number, text: number, panel: Rect | null, card = false, worn: Worn = {}, must = false): (Rect & { below: boolean }) | null {
  const tries = [captionBox(a, area, side, scale, 'below', text, worn), captionBox(a, area, side, scale, 'over', text, worn)]
  if (card && panel && panel.y - CAPTION.height >= area.y) tries.push({ ...tries[1], y: Math.round(panel.y - CAPTION.height), below: false })
  return tries.find((c) => !panel || !overlaps(c, panel)) ?? (must ? tries[1] : null)
}

/** Two boxes overlap. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** A corner of the area for the tomato: 1 top left, 2 top right, 3 bottom left, 4 bottom right. `reserve` as for `homeAnchor`. */
export function cornerAnchor(area: Rect, corner: 1 | 2 | 3 | 4, scale: number, reserve = 0): Point {
  const margin = 24
  const left = corner === 1 || corner === 3
  const top = corner === 1 || corner === 2
  return {
    x: left ? area.x + margin + half(scale) : area.x + area.width - margin - half(scale),
    y: top ? area.y + margin + TOMATO * scale : area.y + area.height - margin - reserve,
  }
}

// ---- the ways it looks and runs ----------------------------------------------------

/** The eight ways the tomato looks and runs, clockwise from straight up: the frames of pet.tomato.look in their order, and the runs by name. */
export const WAYS = ['up', 'up_right', 'right', 'down_right', 'down', 'down_left', 'left', 'up_left'] as const

/** How far off its middle a way is kept, in eighths of a turn: past half, or a hand near the line between two would have it flicker. */
const WAY_HOLD = 0.7

/** Which way (dx, dy) goes, by its place in WAYS; `was` stands until it is clearly another. */
export function wayOf(dx: number, dy: number, was: number | null = null): number {
  const turn = Math.atan2(dx, -dy) / (Math.PI / 4)
  if (was !== null && Math.abs(((turn - was + 12) % 8) - 4) < WAY_HOLD) return was
  return (Math.round(turn) + 8) % 8
}

/** The pointer this near the tomato's middle is looked at, but on the tomato itself, and until it has lain still this long. */
export const LOOK = { near: 170, over: 30, restMs: 2500 }

/** Which way the tomato (its bottom centre at `a`) looks to see the pointer, or null where it does not look. */
export function lookAt(p: Point, a: Point, scale: number, was: number | null = null): number | null {
  const dx = p.x - a.x
  const dy = p.y - (a.y - (TOMATO / 2) * scale)
  const d = Math.hypot(dx, dy)
  return d > LOOK.near + (TOMATO / 2) * (scale - 1) || d < LOOK.over * scale ? null : wayOf(dx, dy, was)
}

/** Carried this far it has gone some way; carried no further for this long it is only held. */
export const RUN = { stepPx: 8, stillMs: 180 }

/** Where a carried tomato last was, a step at a time, and which way that step went. */
export interface Carry extends Point {
  way: number | null
}

/** The next step of a tomato being carried, or the same one while it has not gone far enough to say. */
export function carryStep(c: Carry | null, p: Point): Carry {
  if (!c) return { x: p.x, y: p.y, way: null }
  const dx = p.x - c.x
  const dy = p.y - c.y
  return Math.hypot(dx, dy) < RUN.stepPx ? c : { x: p.x, y: p.y, way: wayOf(dx, dy, c.way) }
}
