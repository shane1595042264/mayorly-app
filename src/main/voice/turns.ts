import type { Ear, Id, MayorlyState } from '@core/index'

// Whose a command is when more than one computer in the room hears it (MAYOR-82). The one that runs the desk goes first
// and waits for nobody; any other, in the order of their ids, gives those before it a moment to say that they heard it
// (core/ears.ts). What counts is when that word reached this computer against when the last of the words was said here,
// both by this one's clock: no two clocks are compared, and an answer that came while this computer was still busy with
// what was said before is one as well.

/** How long each that goes first has, from when the words are in here. */
export const TURN_MS = 2_500
/** Nothing by now: the server is asked outright. News comes by itself, but not after ten times in a minute, nor where the request that brings it is cut off. */
export const ASK_MS = 1_200
/** Something plays out of another computer's speakers, by its own word, which it gives again before that is old. */
export const PLAYING_MS = 30 * 60_000
/** What another computer hears is for it alone while it does this, and for so long where it never says that it is done. */
const ALONE_MS = { learning: 5 * 60_000, talking: 60_000 } as const
type Alone = keyof typeof ALONE_MS
const alone = (x: Ear | undefined): Alone | null => (x?.as === 'learning' || x?.as === 'talking' ? x.as : null)

export interface Turns {
  /** Something changed: a word of another computer's may have come. */
  look(): void
  /** Another computer listens too, as far as is known here, and hears of what this one says. */
  others(): boolean
  /** Those whose turn comes before this one's. */
  before(): Id[]
  /**
   * What the first of these to answer made of what ended here at `since`; null when none has by `until`. `surely`: it
   * was a command, so one that says nothing did not hear it, and is not waited for the next time. Of what an AI had to
   * read each may think otherwise, and to say nothing is to say that it was talk.
   */
  heard(ids: Id[], since: number, until: number, surely: boolean): Promise<'took' | 'stranger' | null>
  /** Another computer was being taught a voice when these words ended, at `since`, or was asking something out loud: they are for that one, or its own. */
  alone(since: number): Alone | null
  /** Another computer rests because something plays out of its speakers. Its word may be a night old by its clock, where it went to sleep with that. */
  playing(): boolean
}

export function makeTurns(o: { id: Id; state(): MayorlyState; online(): boolean; ask(): void }): Turns {
  /** The last word of each other computer's, and when it came here. */
  const news = new Map<Id, Ear & { here: number }>()
  /** Those that gave no answer when it was their turn, and have said nothing since. */
  const mute = new Map<Id, number>()
  const waiting = new Set<() => void>()
  /** When it was last heard here that one was done with that. */
  const done = { learning: 0, talking: 0 }
  let ears: MayorlyState['ears'] | null = null

  const look = () => {
    const now = o.state().ears
    if (now === ears) return
    // What this launch found in its save is no news.
    const here = ears === null ? 0 : Date.now()
    ears = now
    for (const id of news.keys()) if (!now?.[id]) news.delete(id)
    for (const [id, x] of Object.entries(now ?? {})) {
      const was = news.get(id)
      if (id === o.id || was?.at === x.at) continue
      const it = alone(was)
      if (it && x.as !== it) done[it] = here
      news.set(id, { ...x, here })
    }
    for (const fn of [...waiting]) fn()
  }
  const listening = () => (look(), [...news].flatMap(([id, x]) => (x.on ? [id] : [])))

  return {
    look,
    others: () => o.online() && listening().length > 0,
    before() {
      const desk = o.state().desk.device?.id
      if (desk === o.id || !o.online()) return []
      return listening().filter((id) => (id === desk || id < o.id) && mute.get(id) !== news.get(id)!.at)
    },
    heard: (ids, since, until, surely) =>
      new Promise((resolve) => {
        const end = (is: 'took' | 'stranger' | null) => {
          waiting.delete(check)
          clearTimeout(late)
          clearTimeout(asks)
          resolve(is)
        }
        const check = () => {
          const those = ids.flatMap((id) => news.get(id) ?? []).filter((x) => x.on)
          const x = those.find((y) => y.here > since)
          // One that stopped listening meanwhile has nothing to answer.
          if (x || !those.length) end(x ? (x.as === 'stranger' ? 'stranger' : 'took') : null)
        }
        const late = setTimeout(() => {
          if (surely) for (const id of ids) mute.set(id, news.get(id)?.at ?? 0)
          end(null)
        }, Math.max(0, until - Date.now()))
        const asks = setTimeout(o.ask, Math.max(0, until - Date.now() - ids.length * TURN_MS + ASK_MS))
        waiting.add(check)
        check()
      }),
    playing: () => (look(), [...news.values()].some((x) => x.as === 'playing' && Date.now() - x.here < PLAYING_MS && Math.abs(Date.now() - x.at) < 2 * PLAYING_MS)),
    alone(since) {
      look()
      return (['learning', 'talking'] as const).find((it) => done[it] > since || [...news.values()].some((x) => x.as === it && Date.now() - x.here < ALONE_MS[it])) ?? null
    },
  }
}
