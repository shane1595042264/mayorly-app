import type { Pace } from './pace'

// The card with what changed, after an update. It comes over everything and takes the keyboard, and an update starts
// Mayorly in the middle of whatever somebody is doing: the rest of their sentence would go to Mayorly, and a Cmd+Q meant
// for the card, or for the app that was in front a moment ago, would end it. So it waits until their hands rest, and
// Cmd+Q puts away what came up by itself.

/** Nothing typed and nothing moved for this long is a rest. */
export const REST_MS = 3000
const LOOK_MS = 500

export function newsCard(o: {
  /** Nobody has seen it yet on this computer. */
  due(): boolean
  /** Nothing of Mayorly's is open, nothing runs that it would be in the way of. */
  free(): boolean
  /** How long nothing was touched, in ms. */
  idle(): number
  pace: Pick<Pace, 'poll' | 'away'>
}) {
  let itself = false
  return {
    /** True once it may come up by itself; false where there is nothing new, or somebody has opened it meanwhile. */
    time: () => new Promise<boolean>((done) => {
      let over = false
      let stop = () => {}
      const end = (may: boolean) => {
        over = true
        stop()
        if (may) itself = true
        done(may)
      }
      stop = o.pace.poll(() => {
        if (over) return
        if (!o.due()) end(false)
        else if (!o.pace.away() && o.free() && o.idle() >= REST_MS) end(true)
      }, () => (o.pace.away() ? null : LOOK_MS))
      if (over) stop()
    }),
    /** What is open came up by itself: nobody asked for it. */
    itself: () => itself,
    closed: () => void (itself = false),
  }
}
