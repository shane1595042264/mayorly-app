// The founder's sprites as the app ships them: every PNG in assets/art, copied from mayorly-assets by
// `npm run art` (scripts/art.mjs), found here by its slot id. One not drawn yet is undefined, and every
// caller then shows what it showed before: the plain tomato, a Phosphor icon. Hand-drawn only, and
// shown only at whole-number scales (lib/Pixel.tsx), so a pixel is always a square of pixels.

// In dev a PNG saved in Aseprite re-runs this module (Vite's HMR, through `npm run art -- --watch`),
// and Vite gives the changed file a fresh `?t=`, so every image fetches the new drawing without a
// reload. A build inlines or hashes them instead.
const files = import.meta.glob<string>('../assets/art/*.png', { eager: true, import: 'default' })
const urls = new Map<string, string>()
for (const [path, url] of Object.entries(files)) urls.set(path.slice(path.lastIndexOf('/') + 1, -'.png'.length), url)

/** A sprite's canvas: one frame's width and height, and how many frames are stacked top to bottom. */
export interface ArtSpec {
  w: number
  h: number
  frames: number
  /** How long each frame stays, in ms, where the strip has a time for each (`ms` in its slot in mayorly-assets). */
  ms?: number[]
}

const PET: ArtSpec = { w: 24, h: 24, frames: 1 }
const ICON: ArtSpec = { w: 16, h: 16, frames: 1 }
/** A strip of the pet, one 24x24 frame for each time given. */
const moves = (...ms: number[]): ArtSpec => ({ w: 24, h: 24, frames: ms.length, ms })
const RUN = moves(120, 120, 120, 120)

/** Every sprite the app knows, by its slot id in mayorly-assets, with its canvas (classes.json there). */
export const ART = {
  'icon.tomato': ICON,
  'icon.coin': ICON,
  'icon.coin.spin': { w: 16, h: 16, frames: 4 },
  'icon.clerk': ICON,
  'icon.couch': ICON,
  'icon.market': ICON,
  'icon.stamp': ICON,
  'icon.letter': ICON,
  'icon.eye': ICON,
  'icon.eye.low': ICON,
  'icon.eye.due': ICON,
  'icon.eye.rest': ICON,
  'icon.ledger.open': ICON,
  'icon.ledger.closed': ICON,
  'icon.ledger.locked': ICON,
  'pet.tomato.work': moves(500, 500),
  'pet.tomato.rest': PET,
  'pet.tomato.couch': PET,
  'pet.tomato.hold': PET,
  'pet.tomato.gaming': PET,
  'pet.tomato.idle': moves(2010, 990, 1260, 2340),
  'pet.tomato.work.loop': moves(180, 180, 180, 280),
  'pet.tomato.ready': moves(225, 225, 225, 335),
  'pet.tomato.hold.loop': moves(225, 225, 225, 335),
  'pet.tomato.rest.loop': moves(420, 420, 420, 600),
  'pet.tomato.far': moves(500, 500, 500, 800),
  'pet.tomato.couch.loop': moves(300, 300, 300, 500),
  'pet.tomato.gaming.loop': moves(200, 200, 200, 300),
  'pet.tomato.look': moves(350, 350, 350, 350, 350, 350, 350, 350),
  'pet.tomato.held': moves(500, 500),
  'pet.tomato.run.right': RUN,
  'pet.tomato.run.left': RUN,
  'pet.tomato.run.up': RUN,
  'pet.tomato.run.down': RUN,
  'pet.tomato.run.up_right': RUN,
  'pet.tomato.run.up_left': RUN,
  'pet.tomato.run.down_right': RUN,
  'pet.tomato.run.down_left': RUN,
  'pet.tomato.wave': moves(140, 140, 140, 280),
  'pet.tomato.cheer': moves(175, 175, 175, 315),
  'pet.tomato.think': moves(225, 225, 225, 355),
  'pet.tomato.oops': moves(280, 280, 280, 380),
  'prop1x1.mailtray': ICON,
  'prop2x2.desk.idle': { w: 32, h: 32, frames: 1 },
  'prop2x2.desk.working': { w: 32, h: 32, frames: 1 },
  'prop3x2.sofa': { w: 48, h: 32, frames: 1 },
  'prop2x4.bookshelf': { w: 32, h: 64, frames: 1 },
  'prop4x3.ledger.open': { w: 64, h: 48, frames: 1 },
  'char.clerk.stand': { w: 16, h: 32, frames: 1 },
  'tile.floor.wood': ICON,
  'tile.wall.plaster': ICON,
  'tile.terrain.grass_a': ICON,
  'tile.terrain.dirt_path': ICON,
  'ui9.panel.parchment': PET,
  'ui9.panel.wood': PET,
  'font.digits': { w: 72, h: 8, frames: 1 },
} satisfies Record<string, ArtSpec>

/** A sprite the app knows, or a ledger glyph drawn by the founder (`glyph.<Phosphor name, - as _>`). */
export type ArtId = keyof typeof ART | `glyph.${string}`

/** The URL of a drawn sprite, or undefined while it is not drawn. */
export function art(id: ArtId): string | undefined {
  return urls.get(id)
}

/** The canvas of a sprite: from the table, and 16x16 for a ledger glyph. */
export function specOf(id: ArtId): ArtSpec {
  return (ART as Record<string, ArtSpec>)[id] ?? ICON
}

/** The drawn sprite for a ledger's Phosphor glyph name, if the founder drew one. */
export const glyphArt = (name: string): ArtId => `glyph.${name.replace(/-/g, '_')}`
