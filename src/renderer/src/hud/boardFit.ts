/** Room kept over and under voice's board for a pet in a corner. */
const PET = 120
/** The least room kept there, where the pet's would ask for too much. */
const EDGE = 24
/** No smaller than this for the pet's sake: a board is read from across the room. */
const LEAST = 0.8

/** What voice's board is drawn at, so that one `height` px tall fits a window `room` px high; never above its own size. */
export function boardFit(height: number, room: number): number {
  const clear = (room - 2 * PET) / height
  return Math.min(1, clear >= LEAST ? clear : (room - 2 * EDGE) / height)
}
