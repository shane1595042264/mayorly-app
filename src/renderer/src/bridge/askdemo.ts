import type { MayorlyState } from '@core/index'
import { CLAUDE_MODELS, codexModels, geminiModels, pickOf, PLAN_NAME, planUnknown, routesOf } from '../../../shared/ai/plans'
import { goRound, rowsOf } from '../../../shared/ai/round'
import { makeAsks, type AskView, type AskWho } from '../../../shared/ask'
import type { UsageView } from '../../../shared/usage'
import type { AskSet, Bridge } from '../../../shared/bridge'
import { machineZone } from '../../../shared/windows'

// Ask AI in ?demo and ?fresh of the browser build: no AI is asked. `__mayorly.voice('ask AI how far is the sun')` plays an
// answer as one would come in; `__mayorly.answers('About **8 minutes**.', { looks: true, sources: ['https://nasa.gov'] })`
// says what the next ones are, and `{ why: '...' }` that there is none, or that it broke off.

interface Played { looks?: boolean; sources?: string[]; why?: string; cut?: boolean; html?: string }

const SAMPLE = 'About **150 million km**, or 93 million miles. Light takes **8 minutes and 20 seconds** to get here.\n\nIt varies by about 5 million km over a year: nearest in early January, farthest in early July.'

export function demoAsks(state: () => MayorlyState, voiceSet: (patch: AskSet) => void, usage: () => UsageView | null): { stand: (x: object) => void; bridge: NonNullable<Bridge['answers']>; open(): void; ask: (words: string, or: string | null) => void; does: (what: 'close' | 'read' | 'copy') => string | null; at: () => number | null; answers: (text: string, how?: Played) => void } {
  const subs = new Set<(v: AskView) => void>()
  let text = SAMPLE
  let how: Played = { looks: true, sources: ['https://science.nasa.gov/sun/facts', 'https://www.esa.int/Science_Exploration'] }
  let reading: ReturnType<typeof setTimeout> | undefined
  let at = 0
  /** How the plans and the screen stand; `__mayorly.answerers({ claude: 'out' })` changes it. */
  let stands: { claude: AskWho['plans'][number]['is']; chatgpt: AskWho['plans'][number]['is']; gemini: AskWho['plans'][number]['is']; doing: AskWho['plans'][number]['doing']; keys: boolean; sees: boolean | null; verify?: boolean } = { claude: 'ready', chatgpt: 'ready', gemini: 'missing', doing: undefined, keys: true, sees: true }
  const whoSubs = new Set<(w: AskWho) => void>()
  function who(): AskWho {
    const v = state().settings.voice
    const plans = [
      { ...planUnknown('claude'), is: stands.claude, plan: 'max', models: CLAUDE_MODELS },
      { ...planUnknown('chatgpt'), is: stands.chatgpt, plan: 'plus', ...(stands.chatgpt === 'missing' ? {} : codexModels([{ id: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', isDefault: true }, { id: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol' }, { id: 'gpt-6-luna', displayName: 'GPT-6-Luna' }])) },
      { ...planUnknown('gemini'), is: stands.gemini, doing: stands.doing, verify: stands.verify, ...(stands.gemini === 'ready' ? geminiModels([{ id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' }]) : {}) },
    ]
    const round = rowsOf(v.askers, { plans, usage: usage(), apps: { skydive: true, gemini: true } }, Date.now())
    return {
      round, by: v.askBy, next: goRound(round, {}, null, v.askBy).order[0]?.id ?? null, plans,
      pick: v.askModel, with: v.askWith, screen: v.askScreen, sees: stands.sees, place: v.askPlace,
      keys: stands.keys ? [{ id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6' }, { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' }] : [],
    }
  }
  const asks = makeAsks({
    now: () => Date.now(),
    tz: () => state().settings.calendar.tz || machineZone(),
    how: () => ({ web: state().settings.voice.askWeb, screen: state().settings.voice.askScreen !== 'off' }),
    // No screen is looked at here.
    look: async () => (stands.sees === false ? 'macOS has not allowed Mayorly to see the screen' : { type: 'image/jpeg', data: '' }),
    about: () => ({ canSay: state().settings.voice.on, hears: state().settings.voice.on, who: who(), text: state().settings.text.deck, sound: state().settings.sound }),
    async answer(_q, tell, signal) {
      const w = who()
      const to = pickOf(w.pick) ?? routesOf('', w.with, w.plans)[0]
      const model = to.by === 'claude' ? `claude-${to.model}-5-6` : to.model ?? 'claude-sonnet-5-6'
      const by = to.by === 'keys' ? 'your API key' : `your ${PLAN_NAME[to.by]} plan`
      const [words, play] = [text, how]
      const wait = (ms: number) => new Promise<void>((yes, no) => {
        setTimeout(yes, ms)
        signal.addEventListener('abort', () => no(new Error('stopped')))
      })
      if (!play.why?.includes('no AI key')) tell({ kind: 'by', model, by })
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
  const tell = () => {
    subs.forEach((f) => f(asks.view()))
    whoSubs.forEach((f) => f(who()))
  }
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
    /** As its shortcut does. */
    open: () => void asks.open(new Promise((r) => setTimeout(() => r(stands.sees === false ? 'macOS has not allowed Mayorly to see the screen' : { type: 'image/jpeg', data: '' }), 400))),
    does(what) {
      if (what === 'close') close()
      else if (!asks.last()) return 'There is no answer yet'
      else if (what === 'copy') copy()
      else read(asks.last()!.pieces)
      return what === 'copy' ? 'Copied the answer' : null
    },
    at: () => (asks.view().turns.length ? at : null),
    stand(x) {
      stands = { ...stands, ...x }
      tell()
    },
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
      leave: asks.leave,
      writes: () => {},
      stop: asks.stop,
      say: (on) => (on && asks.last() ? read(asks.last()!.pieces) : hush()),
      copy,
      open: (url) => void window.open(url, '_blank', 'noopener'),
      fit: () => {},
      keys: () => {},
      who: async () => who(),
      onWho: (fn) => (whoSubs.add(fn), () => void whoSubs.delete(fn)),
      set(patch) {
        voiceSet(patch)
        tell()
      },
      check: tell,
      letSee() {
        stands = { ...stands, sees: true }
        tell()
      },
      setUp(id) {
        // As it goes on a computer: got, then signed in.
        if (id === 'gemini') stands = { ...stands, doing: stands.gemini === 'missing' ? 'install' : 'signIn' }
        tell()
        setTimeout(() => {
          stands = { ...stands, doing: undefined, [id]: stands[id] === 'missing' ? 'out' : 'ready' }
          tell()
        }, 1500)
      },
      close,
    },
  }
}
