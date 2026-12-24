// How far behind the microphone its page has fallen (MAYOR-94). The page plays nothing, so it goes by a clock of its own,
// which stands still for a moment whenever the computer hiccups and never makes that up, while the microphone goes on.
// What was heard meanwhile waits in the browser, ten pieces of it at most: on 2026-12-24 everything said was heard a sixth
// of a second later within the hour, and from then on each hiccup loses a piece of what is said. So the page begins anew
// at the same microphone once nobody is speaking (mic.ts). Pure.

/** So far behind, in ms, it is worth beginning anew, but not again for so long. */
export const BEHIND = 60
export const AGAIN = 60_000
/** Nothing has been louder than the room for so many windows, a second: what waits then can be let go of. */
export const STILL = 31
/** Both sides go in steps, 10 to 30 ms at once, so it takes so many looks: the least of them is what waits. */
const LOOKS = 8

export class Behind {
  private readonly last: number[] = []
  /** The least that ever waited: something always does. */
  private least = Infinity

  /** What the microphone has given so far and what the page has taken, in ms. Gives how far behind that is. */
  take(given: number, taken: number): number {
    this.last.push(given - taken)
    if (this.last.length < LOOKS) return 0
    if (this.last.length > LOOKS) this.last.shift()
    const now = Math.min(...this.last)
    this.least = Math.min(this.least, now)
    return now - this.least
  }
}
