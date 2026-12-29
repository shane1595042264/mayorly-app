import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { clockHere, type MayorlyState, type VoiceSettings, type VoiceTrigger } from '@core/index'
import type { Bridge, VoiceStatus } from '../../../shared/bridge'
import { isEnter } from '../../../shared/ime'
import { shutOut } from '../../../shared/triggers'
import { sayable, wakeWords } from '../../../shared/voice'
import { LINUX } from '../../../shared/linux'
import { hotkeyLabel, IS_MAC, IS_LINUX } from '../lib/keys'
import { tip } from '../lib/tips'
import { useLeave } from '../lib/useLeave'
import { current, dispatch } from '../store'
import { OwnWords } from './OwnWords'
import { Check, Row, Seg } from './SettingsParts'

// Settings, Voice (MAYOR-82, src/main/voice/service.ts): commands said out loud, whose they are, the microphone and
// when it rests. How it stands and what it heard come from the shell, the latter only while this page is looked at.

type Voice = NonNullable<Bridge['voice']>

const SYSTEM = IS_MAC ? 'macOS' : IS_LINUX ? 'Linux' : 'Windows'

/** What can be said, as it is said, what it does, and the same in other words. `key`: the one that switches back, as it is bound here. */
const sayings = (key: string): [string, string, string][] => [
  ['Switch', `back to the task before${key ? `, as ${key} does` : ''}`, 'swap the task, the other one, take me back'],
  ['Switch to the dishes', 'any open task or couch item, by its name or a part of it', "okay, dishes; I'm gonna wash up now"],
  ['The second one', 'when several fit, numbered on the screen', 'oh go to that, the one for work'],
  ['Pause, Resume, Skip the rest', 'the timer', "one sec, someone's at the door; I'm back"],
  ['Done', 'clears what is on the desk', "that one's finished, check it off"],
  ['Add buy eggs', 'a line, as in Capture', 'I need to buy eggs, note to self'],
  ["What's on", 'the task and how it stands', 'how long do I have, what was I doing'],
  ['Undo', 'takes back the last thing it did', 'oh no, not that one'],
  ['Increase my pet size', 'one step bigger each time; make my pet smaller goes the other way', "the tomato is tiny, I can't see it from here"],
  ['Shut up', 'it stops talking, and its question stays on the screen; shut up forever, and it never asks out loud again', "I don't want to hear you any more"],
  ['Go to sleep, Wake up', 'it stops hearing commands, and hears them again', 'stop listening for a while'],
]

/** What an AI of theirs has to read: an example of each kind, and what else is of it. */
const REQUESTS: [string, string][] = [
  ['Move the dentist to Friday at three', 'your events, days off, and what is planned'],
  ['The report is due tomorrow, and it takes two hours', 'tasks and lists: their day, length, name, notes and checklist; new ones, finished ones, and back out of the trash'],
  ['Make my blocks 45 minutes', 'most settings: not AI keys, new outside calendars, birthdays, words of your own and what answers them, or which microphone it uses'],
  ["What's left today?", 'an answer: your tasks, your week, your coins, your settings'],
  ['Buy the sushi', 'the market, the couch list, chores, supersets, daily tasks and filing rules'],
  ['Tell the people who make you that the tomato is too small', 'feedback; it reads it back and sends it when you say yes'],
]

const SURE: { id: VoiceSettings['sure']; label: string; says: string }[] = [
  { id: 'eager', label: 'Eager', says: 'Hears nearly everything you say to it. Now and then it takes a few words of talk for a command: say undo.' },
  { id: 'steady', label: 'Steady', says: 'Lets go of what it is less sure of, so from another room it may need to hear you twice.' },
  { id: 'careful', label: 'Careful', says: 'Acts only on what it heard clearly, and asks before it does what your AI made of other words.' },
]

const PLAYING: { id: VoiceSettings['playing']; label: string; says: string }[] = [
  { id: 'rest', label: 'Rest', says: 'Rests until it stops, or until you say wake up, a little louder than what plays. Into headphones, it listens on.' },
  { id: 'wake', label: 'Until wake up', says: 'Rests until you say wake up, also once it has stopped. Into headphones, it listens on.' },
  { id: 'listen', label: 'Listen on', says: 'What is said in a stream may be taken for something you said.' },
]

/** What it says of something it heard and did nothing with (service.ts). */
const NOT_DONE = new Set(['Its own voice', 'For the computer that asked', 'No command', 'Said to another assistant', 'Said in a call', 'Not your voice', 'Not for Mayorly', 'The AI did not answer', 'Let go', 'Talk, by the look of it'])

/** Whose AI reads what is said in other words, what is sent for it and what never is, as things stand. */
function reads(v: VoiceSettings, st: VoiceStatus): string {
  // Said on purpose, it goes there whatever is set here.
  const ask = v.triggers.find((t) => t.words && t.does === 'ask')
  const asked = ask ? `what you say after "${ask.words}"` : ''
  if (!v.any) return `Off, it knows only the short ones below, with any task by its name, and nothing of what it hears goes to an AI but a line you add, as if you had typed it${asked && `, and ${asked}`}.`
  const until = 'it knows only the short ones below, with any task by its name.'
  const but = asked && ` ${asked[0].toUpperCase()}${asked.slice(1)} goes to an AI all the same, in a call as well.`
  if (st.limited) return `Your AI keys are at their limit for the moment. Until that is over ${until}`
  if (!st.readers.length) return `It needs an AI of yours: sign in to Claude or ChatGPT on the AI tab, or add a key under Clerk, AI keys. Until then ${until}`
  if (st.blindToCalls && !v.anyInCalls) return `This computer does not tell Mayorly whether you are in a call${IS_MAC ? ', which a Mac does from macOS 14.2 on' : ''}, so nothing is sent and ${until} Turn on "Also while I am in a call" to have it all the same.${but}`
  const [first, ...more] = st.readers
  const others = !v.mine ? 'What others in the room say may be sent as well, since they may give it commands too.' : st.knows ? 'What anybody else says is never sent.' : 'Until it knows your voice, what others in the room say may be sent as well.'
  return `${first} reads it${more.length ? `, and when that one is slow ${more.join(' or ')}` : ''}. What may be meant for Mayorly is sent as text, with the titles of your open tasks and couch items, the names of your chores and of this week's events, what is on the desk and any question on the screen; when you ask for more than the timer, the rest of what is in Mayorly goes along, such as your calendar, notes and settings. Never the sound${v.anyInCalls ? '' : ', and nothing while this computer is in a call'}.${v.anyInCalls ? '' : but} ${others} Most of what a room says goes nowhere. With a key each reading costs you a small part of a cent; on a plan, a little of the plan.`
}

/** How it sounds when it asks, and where it never does. */
function asks(v: VoiceSettings, st: VoiceStatus, key: string): string {
  const again = `"${v.phrase ? `${v.phrase}, ` : ''}talk again"`
  if (!v.talk) return `Off, it only shows what it has to say, and listens as before. ${key ? `${key} turns it on again, and so does ${again}` : `${again[0]}${again[1].toUpperCase()}${again.slice(2)} turns it on`}.`
  if (st.blindToCalls) return `This computer does not tell Mayorly whether you are in a call${IS_MAC ? ', which a Mac does from macOS 14.2 on' : ''}, so it asks without a sound.`
  if (!st.speaks && st.phase === 'on') return 'This computer has given Mayorly no voice so far, so it asks without a sound.'
  const better = IS_MAC && st.speaks?.plain ? ' For a better one search System Settings for "System voice" and download an English voice marked Premium: it is taken by itself.' : ''
  return `It speaks with ${st.speaks?.name ? `${st.speaks.name}, ` : ''}a voice made on this computer, and never into a call on it.${better} "Shut up" stops it for now, and "narration off"${key ? ` or ${key}` : ''} turns this off.`
}

export type SetVoice = (patch: Partial<VoiceSettings> | ((v: VoiceSettings) => Partial<VoiceSettings>)) => void

/**
 * Changes them, on top of what was changed a moment ago and has not come back from the shell yet: a box that keeps its
 * words as it is left does so in the very click that turns something else on, and they all go in as one.
 */
function useVoice(): SetVoice {
  const sent = useRef<{ was: string; now: VoiceSettings } | null>(null)
  return useCallback((patch) => {
    const is = current()!.settings.voice
    const was = JSON.stringify(is)
    const from = sent.current && sent.current.was === was ? sent.current.now : is
    const now = { ...from, ...(typeof patch === 'function' ? patch(from) : patch) }
    sent.current = { was, now }
    void dispatch({ type: 'settings/update', patch: { voice: now } })
  }, [])
}

export function VoiceArea({ s, voice, open }: { s: MayorlyState; voice: Voice; open: boolean }) {
  const v = s.settings.voice
  const set = useVoice()
  const [st, setSt] = useState<VoiceStatus | null>(null)
  useEffect(() => {
    void voice.get().then(setSt)
    return voice.onStatus(setSt)
  }, [voice])
  // What it hears is told only while somebody looks at this page.
  useEffect(() => {
    if (!open) return
    voice.watch(true)
    return () => voice.watch(false)
  }, [open, voice])
  const again = useCallback(() => void voice.get().then(setSt), [voice])
  if (!st) return null
  const cannot = st.phase === 'unable'
  const any = v.any && st.readers.length > 0 && (v.anyInCalls || !st.blindToCalls)
  return (
    <>
      <Row
        title="Listen"
        desc={`It hears you all the time it is on, so the light that says the microphone is in use stays on, and it takes about 500 MB of memory: asleep too, since "wake up" has to be heard, but not while this computer is locked. No sound is kept or sent: it is turned into words on this computer, and what is not for Mayorly is dropped at once. A line you add goes to the clerk, as if you had typed it.`}
        setting="voice, speech, microphone, listen, talk, say, commands, hands free, speak, privacy"
      >
        <div className="checks">
          <Check knob="voice.on" label="Listen for commands on this computer" value={v.on} onChange={(on) => set({ on })} />
        </div>
        {(v.on || cannot) && <Stands st={st} voice={voice} phrase={v.phrase} />}
        {!v.on && !cannot && (
          <p className="field-help">
            {st.models === 'all' ? 'What it hears with is on this disk already, 163 MB. ' : st.models === 'some' ? 'Part of what it hears with is on this disk. ' : 'What it hears with comes down the first time you turn it on, 163 MB, and stays on this disk.'}
            {st.models !== 'none' && <button type="button" className="text-btn" onClick={() => voice.forget('models')}>Remove it</button>}
          </p>
        )}
      </Row>

      <Row
        premium="voice"
        title="In your own words"
        desc="No commands to learn. Say it as you would to somebody who sees your desk and your list: an AI of yours works out what you mean, in about a second."
        setting="any wording, ai, claude, gemini, chatgpt, semantic, natural, understand, meaning, privacy, sent"
      >
        <div className="checks">
          <Check knob="voice.any" label="Let my AI work out what I mean" value={v.any} onChange={(any) => set({ any })} />
          {v.any && IS_LINUX && <p className="field-help">Linux cannot tell when you are in a call. Allow this during calls only if you want speech sent to your AI at any time.</p>}
          {v.any && <Check knob="voice.anyInCalls" label="Also while I am in a call" value={v.anyInCalls} onChange={(anyInCalls) => set({ anyInCalls })} />}
        </div>
        <p className="field-help">{reads(v, st)}</p>
      </Row>

      <Row title="What you can say" desc={`These act at once, on this computer, with no AI and no internet; a line you add goes to the clerk, as if you had typed it.${any ? ' Anything else that means the same is for your AI.' : ''} Talk about a switch does nothing.`} setting="voice commands, switch, pause, resume, undo, done, what can I say">
        <dl className="sayings">
          {sayings(hotkeyLabel(s.settings.hotkeys.switch)).filter(([say]) => !IS_LINUX || say !== 'Shut up').map(([say, does, or]) => (
            <div key={say}>
              <dt>{say}</dt>
              <dd>
                {does}
                {any && <span className="sayings-or">or: {or}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </Row>

      {any && (
        <Row premium="voice" title="And everything else" desc="Change, add or ask, in whatever words come to you, several things at once too. Your AI reads these twice, so they take two to four seconds. The screen shows each change, and undo takes back what can be taken back." setting="longer requests, tasks, ledgers, calendar, settings by voice, feedback by voice, ask, questions">
          <dl className="sayings">
            {REQUESTS.map(([say, does]) => (
              <div key={say}>
                <dt>{say}</dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
        </Row>
      )}

      <OwnWords v={v} st={st} voice={voice} set={set} again={again} mine={[...Object.values(s.settings.hotkeys).filter(Boolean), ...s.recipes.flatMap((r) => (r.when.kind === 'key' ? [r.when.key] : []))]} />

      {IS_LINUX && !LINUX.narration ? <p className="field-help">Mayorly shows its answers on screen and cannot read them aloud on Linux.</p> : <Row title="Narration" desc="When it does not know which one you mean it asks out loud, and reads you the choices. Talk over it whenever you like: it stops and listens. From the next room, let it finish first." setting="narration, narrate, narrator, talk, speak, ask out loud, questions, voice, shut up, quiet, mute, answers, read aloud, interrupt">
        <div className="checks">
          <Check knob="voice.talk" label="Narration: ask its questions out loud" value={v.talk} onChange={(talk) => set({ talk })} tip={s.settings.hotkeys.voiceTalk ? tip('hotkey:voiceTalk') : undefined} />
          {v.talk && <Check knob="voice.speak" label="Narrate its answers too" value={v.speak} onChange={(speak) => set({ speak })} />}
        </div>
        <p className="field-help">{asks(v, st, hotkeyLabel(s.settings.hotkeys.voiceTalk))}</p>
      </Row>}

      <Row title="Your voice" desc="Until it knows your voice, anybody in the room can give it commands, and so can a TV." setting="only my voice, speaker, voice print, recognise me, teach, learn">
        <YourVoice v={v} st={st} voice={voice} set={set} />
      </Row>

      <Row title="How it acts" desc="As eager and as quiet as you want it." setting="ask before clearing, confirm, gaming mode, sensitivity, how sure, wake phrase, wake word">
        <div className="checks">
          <Check knob="voice.askBeforeClear" label="Ask for a yes before it clears a task" value={v.askBeforeClear} onChange={(askBeforeClear) => set({ askBeforeClear })} />
          <Check knob="voice.gaming" label="Listen in gaming mode too" value={v.gaming} onChange={(gaming) => set({ gaming })} />
        </div>
        <Seg knob="voice.sure" label="How sure before it acts" value={v.sure} options={SURE} onChange={(sure) => set({ sure })} />
        <p className="field-help">{SURE.find((x) => x.id === v.sure)!.says}</p>
        <Phrase value={v.phrase} own={v.triggers} onChange={(phrase) => set({ phrase })} />
      </Row>

      <Row title="Microphone" desc="Left alone, it listens with the one this computer uses, but not with a Bluetooth headset while there is another: what you play would sound like a phone call for as long as it listens." setting="microphone, input, device, headset, bluetooth, airpods, earbuds, echo, own sound">
        <label className="field">
          <span className="field-label caps">Input</span>
          <select value={v.mic} onChange={(e) => set({ mic: e.target.value })}>
            <option value="">Chosen for you{!v.mic && st.mic ? `: ${st.mic}` : ''}</option>
            {[...new Set([...st.mics, ...(v.mic ? [v.mic] : [])])].map((m) => <option key={m} value={m}>{m}{st.mics.length > 0 && !st.mics.includes(m) ? ' (not here now)' : ''}</option>)}
          </select>
          {st.mics.length === 0 && <span className="field-help">The list comes once it listens.</span>}
        </label>
        <div className="checks">
          <Check knob="voice.ownSound" label="Do not hear what this computer plays" value={v.ownSound ?? !IS_MAC} onChange={(ownSound) => set({ ownSound })} />
        </div>
        <p className="field-help">With it on, a stream or music out of this {IS_MAC ? 'Mac' : 'computer'}'s own speakers is easier told from you.{IS_MAC && ' macOS asks once whether Mayorly may record system audio; it is used for this alone and never kept.'} What Mayorly says itself is taken out while it talks, whatever this says.</p>
      </Row>

      <Row title="When it rests" desc="It never listens while the screen is locked. To keep hearing you from the kitchen it can keep the screen on." setting="battery, call, meeting, zoom, screen, sleep, lock, stream, film, movie, music, speakers, playing, mute">
        <div className="checks">
          <Check knob="voice.awake" label="Keep the screen on while it listens and is plugged in, for an hour after you were last here" value={v.awake} onChange={(awake) => set({ awake })} />
          <Check knob="voice.offOnBattery" label="Stop while this computer runs on its battery" value={v.offOnBattery} onChange={(offOnBattery) => set({ offOnBattery })} />
          {(!IS_LINUX || LINUX.calls) && <Check knob="voice.offInCalls" label={`Stop while you are in a call${IS_MAC ? ' (macOS 14.2 or later)' : ''}`} value={v.offInCalls} onChange={(offInCalls) => set({ offInCalls })} />}
        </div>
        {(!IS_LINUX || LINUX.playing) && <><Seg knob="voice.playing" label={`While a stream, a film or music plays${IS_MAC ? ' (macOS 14.2 or later)' : ''}`} value={v.playing} options={PLAYING} onChange={(playing) => set({ playing })} />
        <p className="field-help">{PLAYING.find((x) => x.id === v.playing)!.says}</p></>}
      </Row>

      <Row title="What it heard" desc="The last few things, to see what it makes of your words. Kept only while you look at this page." setting="heard, transcript, last command, test voice">
        {st.recent.length === 0 ? (
          <p className="field-help">{st.phase === 'on' ? 'Nothing yet. Say something.' : 'It is not listening.'}</p>
        ) : (
          <ul className="heard">
            {st.recent.map((r) => (
              <li key={`${r.at}${r.heard}`}>
                <span className="mono">{clockHere(r.at)}</span>
                <span className="heard-words">{r.heard}</span>
                <span className={NOT_DONE.has(r.did) || r.did.startsWith('Said while ') ? 'heard-none' : ''}>{r.did}</span>
              </li>
            ))}
          </ul>
        )}
      </Row>
    </>
  )
}

/** How it stands, and what a person can do about it. */
function Stands({ st, voice, phrase }: { st: VoiceStatus; voice: Voice; phrase: string }) {
  const act = (label: string, primary = false) => <button type="button" className={`btn ${primary ? 'primary' : ''}`} onClick={() => voice.retry()}>{label}</button>
  const line = (words: ReactNode, button?: ReactNode) => (
    <div className={`voice-stands ${st.phase === 'on' && !st.asleep ? 'is-on' : ''}`} role="status">
      <span>{words}</span>
      {button}
    </div>
  )
  switch (st.phase) {
    case 'on':
      return line(st.asleep ? `${st.rests === null ? 'Asleep' : st.rests ? `Resting while ${st.rests} plays` : 'Resting'}. Say ${wakeWords(phrase)}.` : `Listening${st.mic ? ` on ${st.mic}` : ''}.`)
    case 'unable':
      return line(`Voice cannot listen here: ${st.why}.`)
    case 'unasked':
      return line(`${SYSTEM} has not been asked for the microphone yet.`, act('Ask now', true))
    case 'refused':
      return line(`${SYSTEM} does not let Mayorly use the microphone. Turn Mayorly on in its settings${IS_MAC || IS_LINUX ? '' : ': Let desktop apps access your microphone'}, then come back here.`, act('Open the settings', true))
    case 'fetching':
      return (
        <div className="voice-stands" role="status">
          <span>Getting what it hears with: {Math.floor(st.part * 100)}%</span>
          <span className="voice-bar" aria-hidden><i style={{ transform: `scaleX(${st.part})` }} /></span>
        </div>
      )
    case 'starting':
      return line('Getting ready. A few seconds.')
    case 'resting':
      return line(`Not listening now: ${st.why}. It goes on by itself.`)
    case 'failed':
      return line(`Not listening: ${st.why}. It tries again by itself.`, act('Try now'))
    default:
      return null
  }
}

function YourVoice({ v, st, voice, set }: { v: VoiceSettings; st: VoiceStatus; voice: Voice; set: SetVoice }) {
  const t = st.teaching
  if (t) {
    return (
      <div className="teach">
        <span className="caps field-label">{t.far ? 'From across the room' : 'Say'} <span className="num">{t.step + 1} of {t.of}</span></span>
        <p className="teach-phrase">{t.phrase}</p>
        <span className="voice-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, t.loud * 6)})` }} /></span>
        {/* As big as the phrase: the last two are said from across the room. Empty: a sound it could make no words of. */}
        <p className="teach-again" role="status">{t.heard !== null && <><b>Once more.</b> {t.heard ? `That sounded like "${t.heard}".` : 'It could not make that out.'}</>}</p>
        <p className="field-help">{t.far ? 'Go to where you will talk to it from, and say it as you would there.' : 'In your usual voice.'}</p>
        <div className="form-actions">
          <button type="button" className="btn" onClick={() => voice.skip()}>Skip this one</button>
          <button type="button" className="btn ghost" onClick={() => voice.teach(false)}>Stop</button>
        </div>
      </div>
    )
  }
  const ready = st.phase === 'on'
  return (
    <>
      {st.knows > 0 && (
        <div className="checks">
          <Check knob="voice.mine" label="Take commands from my voice only" value={v.mine} onChange={(mine) => set({ mine })} />
          <p className="field-help">A TV, a stream and nearly everybody else go unheard. A voice much like yours may still get through.</p>
        </div>
      )}
      <div className="form-actions">
        <button type="button" className={`btn ${st.knows ? '' : 'primary'}`} disabled={!ready} onClick={() => voice.teach(true)}>{st.knows ? 'Teach it again' : 'Teach it my voice'}</button>
        {st.knows > 0 && <button type="button" className="btn ghost" onClick={() => voice.forget('voice')}>Forget my voice</button>}
      </div>
      {st.taught && <p className="voice-taught" role="status">{st.taught}.</p>}
      <p className="field-help">
        {st.knows > 0 ? ready ? 'It knows you, and learns how you sound here as you use it.' : `It knows you. Teach it again once it ${v.on ? 'listens' : 'is on'}.` : ready ? 'Eight short phrases, the last two from across the room. About a minute.' : v.on ? 'Once it listens.' : 'Turn it on first.'} What it keeps is a row of numbers, sealed on this computer, from which nobody can hear you.
      </p>
    </>
  )
}

const unheard = (phrase: string) => phrase.trim() !== '' && !sayable(phrase)

/** A name to call first, for who wants one. One it could never hear, such as a Chinese one, is not kept: the one before it stays. */
function Phrase({ value, own, onChange }: { value: string; own: readonly VoiceTrigger[]; onChange: (phrase: string) => void }) {
  const [text, setText] = useState(value)
  const [typing, setTyping] = useState(false)
  // Said until something else is typed, though the box shows the one before again once it is left.
  const [no, setNo] = useState(() => unheard(value))
  const shown = typing ? text : value
  const taken = shutOut(shown, own)
  const keep = () => {
    if (typing && !no && !taken && text.trim() !== value) onChange(text.trim())
    setTyping(false)
  }
  useLeave(keep)
  return (
    <label className="field">
      <span className="field-label caps">Wake phrase</span>
      <input
        value={shown}
        className={unheard(shown) || taken ? 'invalid' : undefined}
        aria-invalid={unheard(shown) || !!taken}
        placeholder="None"
        maxLength={40}
        onFocus={() => (setText(value), setTyping(true))}
        onChange={(e) => (setText(e.target.value), setNo(unheard(e.target.value)))}
        onBlur={keep}
        onKeyDown={(e) => isEnter(e) && !no && !taken && (e.target as HTMLInputElement).blur()}
      />
      {no ? <span className="field-error" role="alert">In English letters, a word or two.</span>
        : taken && <span className="field-error" role="alert">"{taken.words}" is among your own words: with this, it could not be heard any more.</span>}
      <span className="field-help">{value ? `A command counts only after "${value}".` : 'With one, such as Hey tomato, a command counts only after it. Without, it just listens.'}</span>
    </label>
  )
}
