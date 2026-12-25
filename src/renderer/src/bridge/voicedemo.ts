import type { Action, MayorlyState } from '@core/index'
import type { Bridge, Effect, VoiceBoard, VoiceLight, VoiceStatus } from '../../../shared/bridge'
import type { SwitchWhy } from '../../../shared/switchlog'
import { promptFor, stepsOf, systemFor } from '../../../shared/meaning'
import { makeVoice, wakeWords } from '../../../shared/voice'
import { boardOf, showing } from '../../../shared/voiceboard'
import { hotkeyLabel, IS_MAC } from '../lib/keys'
import type { demoAsks } from './askdemo'

// Voice in ?demo and ?fresh of the browser build: no microphone and no models, only what a line said would do.
// `__mayorly.voice('switch to the dishes')` hears one as a computer's microphone would hand it over, with the board,
// the pet's hop and Settings, Voice as they are in the app; what the app asks out loud is only marked there, in silence. A line to add goes in as Capture's would, by its prefix.
// `__mayorly.voice('learning shan bay', 'go 3')` plays the AI as well, which answers after a second what the second says;
// `__mayorly.voiceAsks('learning shan bay')` is what it would be told. A longer request has a second answer:
// `__mayorly.voice('the dishes are half an hour', 'more', { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 30 }] })`, a thing by its title in braces.

export function demoVoice(o: {
  state: () => MayorlyState
  dispatch: (a: Action, why?: SwitchWhy) => void
  effect: (e: Effect) => void
  say: (text: string) => void
  moment: (m: 'asleep' | 'awake') => boolean
  asks: ReturnType<typeof demoAsks>
}): { bridge: NonNullable<Bridge['voice']>; hear: (text: string, answer?: string, then?: object) => Promise<unknown>; asks: (text: string) => { system: string; prompt: string } | null; set: (s: Partial<VoiceStatus>) => void } {
  const lights = new Set<(l: VoiceLight) => void>()
  const statuses = new Set<(s: VoiceStatus) => void>()
  let heardAt = 0
  let thinking = false
  /** The AI's answer, for the one line it is given with. */
  let mind: string | null = null
  let second: object | null = null
  let now: VoiceStatus = { phase: 'on', why: null, part: 1, asleep: false, rests: null, speaks: { name: 'Samantha', plain: true }, mic: 'MacBook Pro Microphone', mics: ['MacBook Pro Microphone', 'AirPods Pro'], knows: 0, models: 'all', teaching: null, taught: null, readers: ['claude-haiku-5-5 (Anthropic Claude)'], answerers: { quick: ['claude-haiku-5-5 (Anthropic Claude)', 'gemini-3.5-flash-lite (Google Gemini)'], better: ['claude-sonnet-5-6 (Anthropic Claude)', 'gemini-3.8-flash (Google Gemini)'] }, presses: true, limited: false, blindToCalls: false, recent: [] }
  const light = (): VoiceLight => ({ deaf: now.asleep ? `Voice is asleep: say ${wakeWords(o.state().settings.voice.phrase)}` : null, heardAt, thinking })
  const status = (): VoiceStatus => (o.state().settings.voice.on || now.phase === 'unable' ? now : { ...now, phase: 'off', mic: null, mics: [], recent: [], teaching: null })
  const tell = () => {
    lights.forEach((f) => f(light()))
    statuses.forEach((f) => f(status()))
  }
  const set = (s: Partial<VoiceStatus>) => {
    now = { ...now, ...s }
    tell()
  }
  /** A question goes through its pieces as if it were said, and waits meanwhile. */
  let saying: ReturnType<typeof setTimeout> | undefined
  let asking: VoiceBoard | null = null
  const ask = (board: VoiceBoard, aloud: string[], i = 0) => {
    clearTimeout(saying)
    asking = board
    if (i >= aloud.length) return asked(false)
    voice.speaks(true)
    o.effect({ kind: 'voice', board: { ...board, until: Date.now() + 600_000, ms: 600_000, saying: i - 1 } })
    saying = setTimeout(() => ask(board, aloud, i + 1), 420 + 62 * aloud[i].length)
  }
  const turned = () => voice.state.asleep !== now.asleep && (set({ asleep: voice.state.asleep }), o.moment(voice.state.asleep ? 'asleep' : 'awake'))
  /** It is silent, and the time to answer runs. */
  const asked = (cut: boolean) => {
    clearTimeout(saying)
    if (!asking) return
    voice.speaks(false, cut)
    put({ ...asking, until: Date.now() + asking.ms })
    asking = null
  }
  let up: VoiceBoard | null = null
  let ends: ReturnType<typeof setTimeout> | undefined
  /** On the screen, and when its time is over that is said. */
  const put = (board: VoiceBoard | null) => {
    clearTimeout(ends)
    up = board
    o.effect({ kind: 'voice', board })
    if (board && board.kind !== 'line') ends = setTimeout(() => ((up = null), voice.late()), board.until - Date.now() + 60)
  }
  const voice = makeVoice({
    state: o.state,
    now: () => Date.now(),
    act: (actions, why) => actions.forEach((a) => o.dispatch(a, why)),
    capture: (line, landed, start) => {
      o.dispatch({ type: 'entry/capture', text: line, start })
      const made = o.state().entries.at(-1)
      if (made) landed([{ type: 'entry/delete', id: made.id }])
    },
    looking: (words) => o.effect({ kind: 'voice', board: boardOf(o.state(), Date.now(), 'line', `Looking for ${words}`) }),
    own: (said) => {
      if (said.trigger.does === 'ask') return o.asks.ask(said.words, said.or)
      o.say(`Pressed ${hotkeyLabel(said.trigger.keys)}${said.words ? `, and typed "${said.words}"` : ''}`)
    },
    window: (does) => ((says) => says && o.say(says))(o.asks.does(does)),
    options: () => ({ ...o.state().settings.voice, mac: IS_MAC, own: o.state().settings.voice.triggers, answer: o.asks.at(), ...(mind !== null && o.state().settings.voice.any ? { reads: () => 1 } : {}) }),
    understand: async (room) => {
      const said = mind ?? ''
      thinking = true
      tell()
      await new Promise((r) => setTimeout(r, 1000))
      thinking = false
      tell()
      return stepsOf(said, room)
    },
    more: async (q, read) => {
      const said = second
      await new Promise((r) => setTimeout(r, 1800))
      return said && read(JSON.stringify(said).replace(/\{([^{}"]+)\}/g, (_, t: string) => q.prompt.split('\n').find((l) => l.includes(` "${t}"`))?.split(' ')[0] ?? 'none'))
    },
    working: (on) => {
      thinking = on
      tell()
      // The question says that its answer is being read; when nothing came of that, it waits on.
      setTimeout(() => {
        const until = voice.state.window?.until ?? 0
        if (voice.reads && up) put({ ...up, busy: true, until })
        else if (up?.busy) put(until > Date.now() ? { ...up, busy: undefined, until } : null)
      })
    },
    tellMakers: async () => null,
    show: (r) => {
      if (r.kind === 'hush') return asked(true)
      const keeps = 'keeps' in r && !!r.keeps
      if (keeps) asked(true)
      clearTimeout(saying)
      asking = null
      const shown = showing(r, o.state(), Date.now(), o.state().settings.gaming)
      if (!shown) return
      heardAt = Date.now()
      const { board } = shown
      // The moment is said big in the middle of the screen: its words go beside the pet, as in the app.
      const line = turned() && board?.kind === 'line' ? board.says : undefined
      if (board && board.kind !== 'line' && o.state().settings.voice.talk) ask(board, shown.aloud)
      else if (!keeps) put(line ? null : board)
      if (line ?? shown.caption) o.say((line ?? shown.caption)!)
    },
  })
  const phrases = ['Switch to the dishes', 'Pause the timer', "What am I on", 'Take the second one', 'Go back to the last task', 'Skip the rest', 'Switch to the dishes', 'Pause the timer']
  const broken = () => (now.knows ? 'The lesson was broken off: voice knows you as before' : 'The lesson was broken off before voice knew you')
  const lesson = (step: number): VoiceStatus['teaching'] => (step < phrases.length ? { step, of: phrases.length, phrase: phrases[step], far: step > 5, heard: null, loud: 0.09 } : null)
  return {
    asks: (text) => {
      const was = mind
      mind = ''
      const r = voice.would(text)
      mind = was
      return r.kind === 'ask' ? { system: systemFor(r.room), prompt: promptFor(r.room) } : null
    },
    hear: async (text, answer, then) => {
      mind = answer ?? null
      second = then ?? null
      const r = await voice.hear(text)
      mind = null
      set({ asleep: voice.state.asleep, recent: [{ at: Date.now(), heard: text, did: 'says' in r && r.says ? r.says : r.kind === 'none' ? 'No command' : r.kind === 'hush' ? 'Quiet for now' : 'Done' }, ...now.recent].slice(0, 8) })
      return r
    },
    set,
    bridge: {
      get: async () => status(),
      onStatus: (fn) => (statuses.add(fn), () => void statuses.delete(fn)),
      watch: (on) => set(on ? {} : now.teaching ? { teaching: null, taught: broken() } : { taught: null }),
      retry: () => set({ phase: 'on', why: null }),
      teach: (on) => set(on ? { teaching: lesson(0), taught: null } : { teaching: null, taught: broken() }),
      skip: () => {
        const next = lesson((now.teaching?.step ?? 0) + 1)
        set({ teaching: next, knows: next ? now.knows : phrases.length, taught: next ? null : 'Voice knows you now' })
      },
      forget: (what) => set(what === 'voice' ? { knows: 0, taught: null } : { models: 'none' }),
      letPress: () => set({ presses: true }),
      getLight: async () => light(),
      onLight: (fn) => (lights.add(fn), () => void lights.delete(fn)),
    },
  }
}
