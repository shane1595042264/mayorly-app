import type { MayorlyState } from '@core/index'
import type { AnswerBit } from '../../../shared/ai/answer'
import { makeAsks, type AskView } from '../../../shared/ask'
import type { Bridge } from '../../../shared/bridge'
import { machineZone } from '../../../shared/windows'

// Ask AI in ?demo and ?fresh of the browser build: no AI is asked. `__mayorly.voice('ask AI how far is the sun')` plays an
// answer as one would come in; `__mayorly.answers('About **8 minutes**.', { looks: true, sources: ['https://nasa.gov'] })`
// says what the next ones are, and `{ why: '...' }` that there is none, or that it broke off.

interface Played { looks?: boolean; sources?: string[]; why?: string; cut?: boolean; html?: string }

const SAMPLE = 'About **150 million km**, or 93 million miles. Light takes **8 minutes and 20 seconds** to get here.\n\nIt varies by about 5 million km over a year: nearest in early January, farthest in early July.'

export function demoAsks(state: () => MayorlyState): { bridge: NonNullable<Bridge['answers']>; ask: (words: string, or: string | null) => void; does: (what: 'close' | 'read' | 'copy') => string | null; at: () => number | null; answers: (text: string, how?: Played) => void } {
  const subs = new Set<(v: AskView) => void>()
  let text = SAMPLE
  let how: Played = { looks: true, sources: ['https://science.nasa.gov/sun/facts', 'https://www.esa.int/Science_Exploration'] }
  let reading: ReturnType<typeof setTimeout> | undefined
  let at = 0
  const asks = makeAsks({
    now: () => Date.now(),
    tz: () => state().settings.calendar.tz || machineZone(),
    how: () => ({ with: state().settings.voice.askWith, web: state().settings.voice.askWeb }),
    about: () => ({ canSay: state().settings.voice.on, keys: !how.why?.includes('no AI key'), text: state().settings.text.deck, sound: state().settings.sound }),
    async answer(_q, level, tell: (b: AnswerBit | { kind: 'by'; model: string }) => void, signal) {
      const model = level === 'quick' ? 'claude-haiku-5-5' : 'claude-sonnet-5-6'
      const [words, play] = [text, how]
      const wait = (ms: number) => new Promise<void>((yes, no) => {
        setTimeout(yes, ms)
        signal.addEventListener('abort', () => no(new Error('stopped')))
      })
      if (!play.why?.includes('no AI key')) tell({ kind: 'by', model })
      await wait(play.why && !words ? 300 : 700)
      if (play.looks) {
        tell({ kind: 'looks' })
        await wait(900)
      }
      for (const w of words.match(/\s*\S+/g) ?? []) {
        tell({ kind: 'text', text: w })
        await wait(26)
      }
      if (play.why) throw new Error(play.why)
      for (const url of play.sources ?? []) tell({ kind: 'source', url, title: '' })
      if (play.html) tell({ kind: 'shown', html: play.html })
      return { model, ms: 0, inputTokens: 0, outputTokens: 0, searches: play.looks ? 1 : 0, end: play.cut ? 'long' : 'whole' }
    },
    show: (v) => subs.forEach((f) => f(v)),
    done(pieces, said) {
      at = Date.now()
      if (said && state().settings.voice.speak && pieces.length) read(pieces)
    },
    log: () => {},
  })
  /** As if it were said. */
  function read(pieces: string[]) {
    clearTimeout(reading)
    asks.saying(true)
    reading = setTimeout(() => asks.saying(false), 62 * pieces.join(' ').length)
  }
  const hush = () => {
    clearTimeout(reading)
    at = Date.now()
    asks.saying(false)
  }
  const tell = () => subs.forEach((f) => f(asks.view()))
  const close = () => {
    hush()
    asks.clear()
    tell()
  }
  const copy = () => void navigator.clipboard?.writeText(asks.last()?.text ?? '').catch(() => {})
  return {
    ask: (words, or) => {
      hush()
      asks.ask(words, or, true)
    },
    does(what) {
      if (what === 'close') close()
      else if (!asks.last()) return 'There is no answer yet'
      else if (what === 'copy') copy()
      else read(asks.last()!.pieces)
      return what === 'copy' ? 'Copied the answer' : null
    },
    at: () => (asks.view().turns.length ? at : null),
    answers: (t, h = {}) => {
      text = t
      how = h
    },
    bridge: {
      get: async () => asks.view(),
      onView: (fn) => (subs.add(fn), () => void subs.delete(fn)),
      ask: (t) => {
        hush()
        asks.ask(t)
      },
      again: asks.again,
      stop: asks.stop,
      say: (on) => (on && asks.last() ? read(asks.last()!.pieces) : hush()),
      copy,
      open: (url) => void window.open(url, '_blank', 'noopener'),
      fit: () => {},
      keys: () => {},
      close,
    },
  }
}
