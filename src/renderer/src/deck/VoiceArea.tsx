import { useEffect, useState, type ReactNode } from 'react'
import type { MayorlyState, VoiceSettings } from '@core/index'
import type { Bridge, VoiceStatus } from '../../../shared/bridge'
import { isEnter } from '../../../shared/ime'
import { sayable, wakeWords } from '../../../shared/voice'
import { hotkeyLabel, IS_MAC } from '../lib/keys'
import { useLeave } from '../lib/useLeave'
import { dispatch } from '../store'
import { Check, Row, Seg } from './SettingsParts'

// Settings, Voice (MAYOR-82, src/main/voice/service.ts): commands said out loud, whose they are, the microphone and
// when it rests. How it stands and what it heard come from the shell, the latter only while this page is looked at.

type Voice = NonNullable<Bridge['voice']>

const SYSTEM = IS_MAC ? 'macOS' : 'Windows'

/** What can be said, as it is said. `key`: the one that switches back, as it is bound here. */
const sayings = (key: string): [string, string][] => [
  ['Switch', `back to the task before${key ? `, as ${key} does` : ''}`],
  ['Switch to the dishes', 'any open task or couch item, by its name or a part of it'],
  ['The second one', 'when several fit, numbered on the screen'],
  ['Pause, Resume, Skip the rest', 'the timer'],
  ['Done', 'clears what is on the desk'],
  ['Add buy eggs', 'a line, as in Capture'],
  ["What's on", 'the task and how it stands'],
  ['Undo', 'takes back the last thing it did'],
  ['Go to sleep, Wake up', 'it stops hearing commands, and hears them again'],
]

const SURE: { id: VoiceSettings['sure']; label: string; says: string }[] = [
  { id: 'eager', label: 'Eager', says: 'Hears nearly everything you say to it. Now and then it takes a few words of talk for a command: say undo.' },
  { id: 'steady', label: 'Steady', says: 'Lets go of what it is less sure of, so from another room it may need to hear you twice.' },
  { id: 'careful', label: 'Careful', says: 'Acts only on what it heard clearly.' },
]

export function VoiceArea({ s, voice, open }: { s: MayorlyState; voice: Voice; open: boolean }) {
  const v = s.settings.voice
  const set = (patch: Partial<VoiceSettings>) => dispatch({ type: 'settings/update', patch: { voice: { ...s.settings.voice, ...patch } } })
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
  if (!st) return null
  const cannot = st.phase === 'unable'
  return (
    <>
      <Row
        title="Listen"
        desc={`It hears you all the time it is on, so the light that says the microphone is in use stays on, and it takes about half a gigabyte of memory. What it hears stays on this computer: no sound is kept or sent. Only a line you add, or a task's name it cannot find (with the titles of the tasks used lately), goes to the clerk, as if you had typed it.`}
        setting="voice, speech, microphone, listen, talk, say, commands, hands free, speak, privacy"
      >
        <div className="checks">
          <Check label="Listen for commands on this computer" value={v.on} onChange={(on) => set({ on })} />
        </div>
        {(v.on || cannot) && <Stands st={st} voice={voice} phrase={v.phrase} />}
        {!v.on && !cannot && (
          <p className="field-help">
            {st.models === 'all' ? 'What it hears with is on this disk already, 163 MB. ' : st.models === 'some' ? 'Part of what it hears with is on this disk. ' : 'What it hears with comes down the first time you turn it on, 163 MB, and stays on this disk.'}
            {st.models !== 'none' && <button type="button" className="text-btn" onClick={() => voice.forget('models')}>Remove it</button>}
          </p>
        )}
      </Row>

      <Row title="What you can say" desc="As short as this. It acts when you stop, and only when a command is all you said, so talk about a switch does nothing." setting="voice commands, switch, pause, resume, undo, done, what can I say">
        <dl className="sayings">
          {sayings(hotkeyLabel(s.settings.hotkeys.switch)).map(([say, does]) => (
            <div key={say}>
              <dt>{say}</dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      </Row>

      <Row title="Your voice" desc="Until it knows your voice, anybody in the room can give it commands, and so can a TV." setting="only my voice, speaker, voice print, recognise me, teach, learn">
        <YourVoice v={v} st={st} voice={voice} set={set} />
      </Row>

      <Row title="How it acts" desc="As eager and as quiet as you want it." setting="ask before clearing, confirm, say answers out loud, speak, gaming mode, sensitivity, how sure, wake phrase, wake word">
        <div className="checks">
          <Check label="Ask for a yes before it clears a task" value={v.askBeforeClear} onChange={(askBeforeClear) => set({ askBeforeClear })} />
          <Check label="Say its answers out loud" value={v.speak} onChange={(speak) => set({ speak })} />
          <Check label="Listen in gaming mode too" value={v.gaming} onChange={(gaming) => set({ gaming })} />
        </div>
        <Seg label="How sure before it acts" value={v.sure} options={SURE} onChange={(sure) => set({ sure })} />
        <p className="field-help">{SURE.find((x) => x.id === v.sure)!.says}</p>
        <Phrase value={v.phrase} onChange={(phrase) => set({ phrase })} />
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
          <Check label="Do not hear what this computer plays" value={v.ownSound ?? !IS_MAC} onChange={(ownSound) => set({ ownSound })} />
        </div>
        <p className="field-help">With it on, a stream or music out of this {IS_MAC ? 'Mac' : 'computer'}'s own speakers is easier told from you.{IS_MAC && ' macOS asks once whether Mayorly may record system audio; it is used for this alone and never kept.'}</p>
      </Row>

      <Row title="When it rests" desc="It never listens while the screen is locked. To keep hearing you from the kitchen it can keep the screen on." setting="battery, call, meeting, zoom, screen, sleep, lock">
        <div className="checks">
          <Check label="Keep the screen on while it listens and is plugged in, for an hour after you were last here" value={v.awake} onChange={(awake) => set({ awake })} />
          <Check label="Stop while this computer runs on its battery" value={v.offOnBattery} onChange={(offOnBattery) => set({ offOnBattery })} />
          <Check label={`Stop while you are in a call${IS_MAC ? ' (macOS 14.2 or later)' : ''}`} value={v.offInCalls} onChange={(offInCalls) => set({ offInCalls })} />
        </div>
      </Row>

      <Row title="What it heard" desc="The last few things, to see what it makes of your words. Kept only while you look at this page." setting="heard, transcript, last command, test voice">
        {st.recent.length === 0 ? (
          <p className="field-help">{st.phase === 'on' ? 'Nothing yet. Say something.' : 'It is not listening.'}</p>
        ) : (
          <ul className="heard">
            {st.recent.map((r) => (
              <li key={`${r.at}${r.heard}`}>
                <span className="mono">{new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                <span className="heard-words">{r.heard}</span>
                <span className={r.did === 'No command' || r.did === 'Said to another assistant' ? 'heard-none' : ''}>{r.did}</span>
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
      return line(st.asleep ? `Asleep. Say ${wakeWords(phrase)}.` : `Listening${st.mic ? ` on ${st.mic}` : ''}.`)
    case 'unable':
      return line(`Voice cannot listen here: ${st.why}.`)
    case 'unasked':
      return line(`${SYSTEM} has not been asked for the microphone yet.`, act('Ask now', true))
    case 'refused':
      return line(`${SYSTEM} does not let Mayorly use the microphone. Turn Mayorly on in its settings${IS_MAC ? '' : ': Let desktop apps access your microphone'}, then come back here.`, act('Open the settings', true))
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

function YourVoice({ v, st, voice, set }: { v: VoiceSettings; st: VoiceStatus; voice: Voice; set: (p: Partial<VoiceSettings>) => void }) {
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
          <Check label="Take commands from my voice only" value={v.mine} onChange={(mine) => set({ mine })} />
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
function Phrase({ value, onChange }: { value: string; onChange: (phrase: string) => void }) {
  const [text, setText] = useState(value)
  const [typing, setTyping] = useState(false)
  // Said until something else is typed, though the box shows the one before again once it is left.
  const [no, setNo] = useState(() => unheard(value))
  const shown = typing ? text : value
  const keep = () => {
    if (typing && !no && text.trim() !== value) onChange(text.trim())
    setTyping(false)
  }
  useLeave(keep)
  return (
    <label className="field">
      <span className="field-label caps">Wake phrase</span>
      <input
        value={shown}
        className={unheard(shown) ? 'invalid' : undefined}
        aria-invalid={unheard(shown)}
        placeholder="None"
        maxLength={40}
        onFocus={() => (setText(value), setTyping(true))}
        onChange={(e) => (setText(e.target.value), setNo(unheard(e.target.value)))}
        onBlur={keep}
        onKeyDown={(e) => isEnter(e) && !no && (e.target as HTMLInputElement).blur()}
      />
      {no && <span className="field-error" role="alert">In English letters, a word or two.</span>}
      <span className="field-help">{value ? `A command counts only after "${value}".` : 'With one, such as Hey tomato, a command counts only after it. Without, it just listens.'}</span>
    </label>
  )
}
