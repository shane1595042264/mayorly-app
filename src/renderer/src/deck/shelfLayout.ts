// Where things stand in the Shelf tab's scene (ShelfScene.tsx), in art pixels; the scene multiplies
// every number by its one whole scale. Pure, so the numbers are held to the founder's slot files in
// mayorly-assets by shelfLayout.test.ts.

export const TILE = 16

/** The scene: a wall of tile.wall.plaster four tiles tall over one row of tile.floor.wood. */
export const SCENE = { w: 112, h: 80, wall: 64 } as const

/** Furniture stands with its bottom edge here: four pixels into the floor, in front of the skirting. */
export const BASE = SCENE.wall + 4

export const SHELF = { w: 32, h: 64 } as const
export const DESK = { w: 32, h: 32 } as const
export const CLERK = { w: 16, h: 32 } as const
/** The sofa, which opens Leisure (prop3x2.sofa). */
export const SOFA = { w: 48, h: 32 } as const

/** The mail tray's canvas on the desk's: its bottom on the green top, at the end away from the lamp. */
export const TRAY_ON_DESK = { x: 16, y: -4 } as const

/**
 * The bookshelf's three bays as x, y, w, h on its 32x64 canvas (`bays.rects` in
 * slots/prop2x4.bookshelf.json). A shelf redrawn with its bays moved needs these moved too.
 */
export const BAYS = [
  [3, 7, 26, 15],
  [3, 24, 26, 15],
  [3, 41, 26, 15],
] as const
export const PER_BAY = 3

/**
 * The spine inside icon.ledger.closed and icon.ledger.locked: the opaque box of each PNG, measured
 * on 2026-11-23 with parsePNG from mayorly-assets/lib/validate.mjs. Both are x 5 to 10, y 1 to 13.
 */
export const SPINE = { x: 5, y: 1, w: 6, h: 13 } as const

/**
 * Ledger i's spine on the shelf canvas: standing on the floor of its bay, three to a bay, left to
 * right with even gaps, as the slot's sketch places them.
 */
export function spineAt(i: number): { x: number; y: number } {
  const [bx, by, bw, bh] = BAYS[Math.floor(i / PER_BAY)]
  const gap = Math.floor((bw - PER_BAY * SPINE.w) / (PER_BAY + 1))
  return { x: bx + gap + (i % PER_BAY) * (SPINE.w + gap), y: by + bh - SPINE.h }
}

/**
 * The wall tile is plaster with the skirting in its bottom rows, drawn to tile left to right only.
 * Its rows are laid this far apart, the bottom row painted over the one above it, so each row's
 * plaster covers the skirting of the row above and the skirting shows once, along the floor.
 */
export const WALL_STEP = 12

/** The tops of the wall's rows of tiles, bottom row first (it paints on top), up past the scene's top. */
export function wallRows(wall: number = SCENE.wall): number[] {
  const rows: number[] = []
  for (let y = wall - TILE; ; y -= WALL_STEP) {
    rows.push(y)
    if (y <= 0) return rows
  }
}

/** Left edges of the clerk (when drawn), the shelf and the desk, the group centred in the scene. */
export function placeFurniture(clerk: boolean): { clerk: number | null; shelf: number; desk: number } {
  const CLERK_GAP = 2
  const DESK_GAP = 6
  const w = (clerk ? CLERK.w + CLERK_GAP : 0) + SHELF.w + DESK_GAP + DESK.w
  const left = Math.floor((SCENE.w - w) / 2)
  const shelf = clerk ? left + CLERK.w + CLERK_GAP : left
  return { clerk: clerk ? left : null, shelf, desk: shelf + SHELF.w + DESK_GAP }
}

/**
 * A ledger off the shelf and lying open (prop4x3.ledger.open): its canvas, and the two pages the app
 * writes the ledger's words on as x, y, w, h (`bays.rects` in slots/prop4x3.ledger.open.json, held
 * to it by shelfLayout.test.ts). A book redrawn with its pages moved needs these moved too.
 */
export const OPEN = { w: 64, h: 48 } as const
export const PAGES = [
  [5, 6, 24, 33],
  [35, 6, 24, 33],
] as const

/**
 * The Shelf tab as one room: the founder's wall and floor across the whole tab, his bookshelf in
 * the middle, or as far left of it as the rest needs, with a spine for every ledger; the clerk
 * (once drawn), the sofa and his desk to its right, and on the wall to its left the ledger you point
 * at or pick, out of the shelf and lying open. All at one whole scale. Art numbers are art pixels;
 * the rest is screen pixels.
 */
export const ROOM = {
  /** Art pixels of wall between the tab's edges and the furniture. */
  margin: 3,
  /** Art pixels between the open ledger and the shelf, and between the shelf and what stands right of it. */
  gap: 4,
  /** The same two, closer together, before anything gets smaller or goes. */
  snug: { margin: 1, gap: 2 },
  /** Art pixels of floor below the furniture's bottom edge (the floor is one tile; furniture stands four into it). */
  below: TILE - 4,
  /** Art pixels of wall above the shelf at the least, and at the most when the tab is tall. */
  above: 4,
  aboveMax: 28,
  /** The scales tried, largest first; under the smallest the open ledger's pages are too small to read. */
  scales: [8, 7, 6, 5, 4],
} as const

export interface RoomLayout {
  /** Screen pixels per art pixel. */
  k: number
  /** Art pixels at the edges, and between the pieces. */
  margin: number
  gap: number
  /** The wall's height, in art pixels; the floor tile row lies under it. */
  wall: number
  /** The room's height in screen pixels. */
  height: number
  /** Left edges in screen pixels; the clerk is null when not drawn. */
  clerk: number | null
  shelf: number
  sofa: number
  /** Null where the tab is too narrow for it: the desk only shows something, the sofa opens it. */
  desk: number | null
  /** Tops in screen pixels; the sofa is as tall as the desk. */
  shelfTop: number
  deskTop: number
  /** The open ledger's top left corner, in screen pixels: on the wall left of the shelf, level with its middle. */
  book: { left: number; top: number }
  /** The wall left of the shelf, in screen pixels: where the edit form goes. */
  side: { left: number; width: number }
}

/**
 * The largest whole scale at which the room fits `width` by `height` screen pixels: the open ledger
 * whole on the wall left of the shelf, and the clerk, the sofa and the desk to its right, closer
 * together where that is one scale more. The desk goes only where the room would be three scales
 * smaller for it, or there would be none. Null when nothing fits (the tab then shows the small scene
 * over the cards).
 */
export function roomLayout(width: number, height: number, clerk: boolean): RoomLayout | null {
  const best = (desk: boolean) => {
    const [wide, snug] = [ROOM, ROOM.snug].map((air) => roomWith(width, height, clerk, desk, air))
    return snug && snug.k > (wide?.k ?? 0) ? snug : wide
  }
  const [all, without] = [best(true), best(false)]
  return all && all.k > (without?.k ?? 0) - 3 ? all : without
}

function roomWith(width: number, height: number, clerk: boolean, desk: boolean, { margin, gap }: { margin: number; gap: number }): RoomLayout | null {
  const clerkW = clerk ? CLERK.w + 2 : 0
  const onLeft = margin + OPEN.w + gap
  const onRight = clerkW + gap + SOFA.w + (desk ? gap + DESK.w : 0) + margin
  for (const k of ROOM.scales) {
    if ((ROOM.above + SHELF.h + ROOM.below) * k > height) continue
    if ((onLeft + SHELF.w + onRight) * k > width) continue
    const shelf = Math.max(onLeft * k, Math.min(Math.floor((width - SHELF.w * k) / 2), width - (SHELF.w + onRight) * k))
    const left = shelf - (margin + gap) * k
    const above = Math.min(ROOM.aboveMax, Math.max(ROOM.above, Math.floor(height / k) - SHELF.h - ROOM.below))
    const wall = above + SHELF.h - 4
    const base = wall + 4
    const shelfTop = (base - SHELF.h) * k
    const roomH = (wall + TILE) * k
    const bookTop = shelfTop + Math.floor(((SHELF.h - OPEN.h) * k) / 2)
    const deskAt = desk ? width - (margin + DESK.w) * k : null
    // The sofa in the middle of what is left between the shelf (or the clerk) and the desk.
    const from = shelf + (SHELF.w + clerkW + gap) * k
    const to = deskAt === null ? width - margin * k : deskAt - gap * k
    return {
      k,
      margin,
      gap,
      wall,
      height: roomH,
      clerk: clerk ? shelf + (SHELF.w + 2) * k : null,
      shelf,
      sofa: from + Math.floor((to - from - SOFA.w * k) / 2),
      desk: deskAt,
      shelfTop,
      deskTop: (base - DESK.h) * k,
      book: { left: margin * k + Math.floor((left - OPEN.w * k) / 2), top: Math.max(k, Math.min(roomH - (OPEN.h + 1) * k, bookTop)) },
      side: { left: margin * k, width: left },
    }
  }
  return null
}
