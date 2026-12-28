import { bare, fitted, isPicture, turnOf, typeOf } from '../../../shared/files'

// A picture made ready to be kept on a task: no side longer than two thousand points, the right way up, and nothing in
// it but the picture: not where or when it was taken, nor with what. And the small square of one that a list shows.

export interface Ready { bytes: Uint8Array; type: string; w?: number; h?: number }

const loose = (b: Uint8Array) => b as Uint8Array<ArrayBuffer>

function canvasOf(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  if (!g) throw new Error('no canvas')
  g.imageSmoothingQuality = 'high'
  return { c, g }
}
const written = async (c: HTMLCanvasElement, type: string, how?: number): Promise<{ bytes: Uint8Array; type: string } | null> => {
  const blob = await new Promise<Blob | null>((yes) => c.toBlob(yes, type, how))
  return blob && { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type }
}

function clear(g: CanvasRenderingContext2D, w: number, h: number): boolean {
  const { data } = g.getImageData(0, 0, w, h)
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true
  return false
}

/**
 * What of it is kept. A picture that has the size already, and stands the right way up, stays point for point as it is,
 * but for what is written beside it; any other is drawn anew. What this page cannot draw is a file, and stays as it is.
 */
export async function ready(said: string, given: Uint8Array): Promise<Ready> {
  const type = typeOf(said, given)
  // A photo of an iPhone may be of a kind only Apple's own page can draw; then it goes on as one everybody can.
  const other = type.startsWith('image/') && !isPicture({ type }) && !/svg/.test(type)
  if (!isPicture({ type }) && !other) return { bytes: given, type }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([loose(given)], { type }), { imageOrientation: 'from-image' })
  } catch {
    // Called a picture and broken: nothing to show, so it is only a file.
    return { bytes: given, type: isPicture({ type }) ? 'application/octet-stream' : type }
  }
  try {
    const is = { w: bitmap.width, h: bitmap.height }
    // One that moves would stand still if it were drawn.
    if (type === 'image/gif') return { bytes: given, type, ...is }
    const to = fitted(is.w, is.h)
    const plain = other || turnOf(given) !== 1 ? null : bare(given, type)
    if (plain && to.w === is.w && to.h === is.h) return { bytes: plain, type, ...is }
    const { c, g } = canvasOf(to.w, to.h)
    g.drawImage(bitmap, 0, 0, to.w, to.h)
    const through = type !== 'image/jpeg' && clear(g, to.w, to.h)
    // Safari writes no WebP and gives a PNG instead, which is as good.
    const small = await written(c, through ? 'image/webp' : 'image/jpeg', 0.88)
    if (!small) return plain ? { bytes: plain, type, ...is } : { bytes: given, type: 'application/octet-stream' }
    // Never bigger than it was: a drawing of a few colours is mostly smaller as it came.
    return plain && plain.length <= small.bytes.length ? { bytes: plain, type, ...is } : { ...small, ...to }
  } finally {
    bitmap.close()
  }
}

/** On the glass a square shows about 64 points, on a phone 76, each of up to three. */
const SQUARE = 208
const squares = new Map<string, Promise<string>>()
const SQUARES_MOST = 240

/** Its middle as a small square, as an address of its own that any page may show. Kept for this page, by its id. */
export function squareOf(id: string, type: string, read: () => Promise<Uint8Array>): Promise<string> {
  const has = squares.get(id)
  if (has) return has
  const made = (async () => {
    const bitmap = await createImageBitmap(new Blob([loose(await read())], { type }), { imageOrientation: 'from-image' })
    try {
      const side = Math.min(bitmap.width, bitmap.height)
      const to = Math.min(SQUARE, side)
      const { c, g } = canvasOf(to, to)
      g.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, to, to)
      return c.toDataURL(type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.8)
    } finally {
      bitmap.close()
    }
  })()
  made.catch(() => squares.delete(id))
  squares.set(id, made)
  if (squares.size > SQUARES_MOST) squares.delete(squares.keys().next().value!)
  return made
}

/** The whole of it, for the page to show. The desktop's page takes a picture from nowhere but out of itself (index.html). */
export const wholeOf = (type: string, bytes: Uint8Array): Promise<string> => new Promise((yes, no) => {
  const r = new FileReader()
  r.onload = () => yes(String(r.result))
  r.onerror = () => no(new Error('It could not be shown.'))
  r.readAsDataURL(new Blob([loose(bytes)], { type }))
})
