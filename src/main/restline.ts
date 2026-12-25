/**
 * The eye break, told to the pages of a browser at once (MAYOR-107): the extension asks with what it knows, and the
 * answer waits until that is no longer so, or for `holdMs`, after which it asks again. A few seconds of every break
 * would be gone if the page only heard of it the next time it spoke. A page that hears nothing any more, Mayorly being
 * gone, takes the break for over.
 */
export interface RestSaid {
  rest: boolean
  /** How long the screen has been black, in ms: a page that hears late does nothing. */
  since: number
}

export function restLine(holdMs = 20_000, clock: () => number = Date.now) {
  let at: number | null = null
  const waiting = new Set<() => void>()
  const said = (): RestSaid => ({ rest: at !== null, since: at === null ? 0 : clock() - at })
  return {
    set(on: boolean): void {
      if (on === (at !== null)) return
      at = on ? clock() : null
      for (const tell of [...waiting]) tell()
    },
    /** `was`: what that page knows. Gives back how to let go of it, for a page that went away. */
    ask(was: boolean, answer: (r: RestSaid) => void): () => void {
      if (was !== (at !== null)) {
        answer(said())
        return () => {}
      }
      const done = () => {
        clearTimeout(timer)
        waiting.delete(tell)
      }
      const tell = () => {
        done()
        answer(said())
      }
      const timer = setTimeout(tell, holdMs)
      waiting.add(tell)
      return done
    },
  }
}
export type RestLine = ReturnType<typeof restLine>
