/**
 * The bell of the extension: it holds one question open, and hears as the desk has moved, so that its stream pages ask there
 * and then what is to be done, a few thousandths of a second later instead of at their next hello. It asks with the count it
 * knows; one that has moved on since is answered at once, so nothing that happens between two questions is missed. Another
 * Mayorly counts from elsewhere, so whoever knew the one before it hears at once as well: that is how a stream muted before
 * an update is heard again after it.
 */
export function bellLine(holdMs = 20_000, first = Date.now()) {
  let n = first
  const waiting = new Set<() => void>()
  return {
    ring(): void {
      n++
      for (const tell of [...waiting]) tell()
    },
    /** Gives back how to let go of one, for a browser that went away. */
    ask(knows: unknown, answer: (r: { n: number }) => void): () => void {
      if (knows !== n) {
        answer({ n })
        return () => {}
      }
      const done = () => {
        clearTimeout(timer)
        waiting.delete(tell)
      }
      const tell = () => {
        done()
        answer({ n })
      }
      const timer = setTimeout(tell, holdMs)
      waiting.add(tell)
      return done
    },
    /** Mayorly goes: nobody is left waiting. */
    end(): void {
      for (const tell of [...waiting]) tell()
    },
  }
}
export type BellLine = ReturnType<typeof bellLine>
