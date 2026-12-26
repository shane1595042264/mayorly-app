import { useEffect, useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import type { VoiceSettings, VoiceTrigger } from '@core/index'
import { acceleratorKey, comboOf, shortcutOf } from '../../../shared/accelerator'
import { planTitle } from '../../../shared/usage'
import { pickOf, PLAN_BY, PLAN_NAME, routesOf, type PlanStatus } from '../../../shared/ai/plans'
import { somebody, type AskWho } from '../../../shared/ask'
import type { Bridge, VoiceStatus } from '../../../shared/bridge'
import { isEnter } from '../../../shared/ime'
import { wordsRefused } from '../../../shared/triggers'
import { isCommand, sayable } from '../../../shared/voice'
import { AskPick } from '../lib/AskPick'
import { requestSettings } from '../lib/deckTab'
import { hotkeyLabel, IS_MAC, MODIFIER_KEYS, modifiersOf } from '../lib/keys'
import { useLeave } from '../lib/useLeave'
import { bridge } from '../bridge'
import { Check, Row, Seg } from './SettingsParts'
import type { SetVoice } from './VoiceArea'

// Settings, Voice: words of the person's own that reach outside Mayorly (MAYOR-89, shared/triggers.ts). "Ask AI" is the
// first of them; another presses a shortcut of another app, or presses it and types there what was said after the words.

const DOES: { id: VoiceTrigger['does']; label: string }[] = [
  { id: 'ask', label: 'Asks my AI' },
  { id: 'keys', label: 'Presses a shortcut' },
  { id: 'type', label: 'Presses a shortcut and types the rest there' },
]
/** As many as are kept (sanitiseVoice in the reducer). */
const MOST = 20
const SAMPLE = 'how far is the sun from Earth?'

/** Which letter each key has on the keyboard in use: one pressed on a German keyboard is shown as it is written there. */
function useKeyboard(): Map<string, string> | null {
  const [keys, setKeys] = useState<Map<string, string> | null>(null)
  useEffect(() => {
    const k = (navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<Map<string, string>> } }).keyboard
    k?.getLayoutMap?.().then(setKeys, () => {})
  }, [])
  return keys
}
const keysOf = (t: VoiceTrigger, keyboard: Map<string, string> | null): string => {
  const key = t.at && keyboard?.get(t.at)
  return hotkeyLabel(key && key !== '+' ? [...t.keys.split('+').slice(0, -1), key.toUpperCase()].join('+') : t.keys)
}

/** `mine`: the shortcuts of Mayorly's own. */
export function OwnWords({ v, st, voice, set, again, mine }: { v: VoiceSettings; st: VoiceStatus; voice: NonNullable<Bridge['voice']>; set: SetVoice; again: () => void; mine: string[] }) {
  const all = v.triggers
  const change = (id: string, patch: Partial<VoiceTrigger>) => set((v) => ({ triggers: v.triggers.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  const [fresh, setFresh] = useState<string | null>(null)
  const add = () => {
    const id = crypto.randomUUID()
    setFresh(id)
    set((v) => ({ triggers: [...v.triggers, { id, words: '', does: 'keys', keys: '', enter: true }] }))
  }
  const presses = all.some((t) => t.does !== 'ask')
  // macOS tells nobody that Mayorly was let: looked at again while the question stands here.
  const waits = presses && st.presses === false
  useEffect(() => {
    if (!waits) return
    const t = setInterval(again, 1500)
    return () => clearInterval(t)
  }, [waits, again])
  return (
    <>
      <Row
        title="Words of your own"
        desc="Say one of these first, and what you say after it leaves Mayorly: for your AI, or for another app by its shortcut."
        setting="ask ai, trigger words, custom command, shortcut, keyboard, press keys, type, chatgpt, claude, gemini, siri, aside, popup, cursor, focus, autofocus, option space"
      >
        {all.length > 0 && (
          <ul className="own-words">
            {all.map((t) => <Own key={t.id} t={t} others={all.filter((o) => o.id !== t.id)} phrase={v.phrase} mine={mine} fresh={t.id === fresh} change={(p) => change(t.id, p)} remove={() => set((v) => ({ triggers: v.triggers.filter((o) => o.id !== t.id) }))} />)}
          </ul>
        )}
        {all.length < MOST ? (
          <div className="form-actions">
            <button type="button" className="btn" onClick={add}><Plus size={14} weight="bold" aria-hidden /> Add words</button>
          </div>
        ) : <p className="field-help">{MOST} at most.</p>}
        {waits && (
          <div className="voice-stands" role="status">
            <span>macOS lets Mayorly press no keys yet. Turn Mayorly on in System Settings, Privacy & Security, Accessibility.</span>
            <button type="button" className="btn primary" onClick={() => voice.letPress()}>Open Accessibility</button>
          </div>
        )}
        {presses && st.presses === null && <p className="field-help">This Mayorly cannot press keys in other apps: it came from the App Store.</p>}
      </Row>
      {all.some((t) => t.does === 'ask') && <Asking v={v} set={set} />}
    </>
  )
}

/** One of them: the words, what they do, and an example of it, or what it still needs. */
function Own({ t, others, phrase, mine, fresh, change, remove }: { t: VoiceTrigger; others: VoiceTrigger[]; phrase: string; mine: string[]; fresh: boolean; change: (p: Partial<VoiceTrigger>) => void; remove: () => void }) {
  const [text, setText] = useState(t.words)
  const [typing, setTyping] = useState(false)
  const shown = typing ? text : t.words
  // Full-width letters, as a Chinese or Japanese input method writes them, are letters.
  const written = (x: string) => x.normalize('NFKC').replace(/\s+/g, ' ').trim()
  const refused = (words: string) => (!sayable(words) ? { why: 'In English letters, a word or a few', soon: true } : wordsRefused(words, others, isCommand, phrase))
  /** Told once they have left the box, and what no more letters would change as soon as it is there. */
  const [left, setLeft] = useState<string | null>(null)
  const now = typing && written(text) && written(text) !== t.words ? refused(written(text)) : null
  const no = left ?? (now?.soon ? `${now.why}.` : null)
  const keep = () => {
    if (!typing) return
    setTyping(false)
    const words = written(text)
    if (words === t.words) return setLeft(null)
    const not = words ? refused(words) : null
    if (not) return setLeft(`${not.why}. ${t.words ? `Still "${t.words}"` : 'Say it another way'}.`)
    setLeft(null)
    change({ words })
  }
  useLeave(keep)
  const keyboard = useKeyboard()
  const words = phrase ? `${phrase}, ${t.words}` : t.words
  const keys = t.keys && keysOf(t, keyboard)
  // One of these opens a panel of Mayorly's, and what is said for another app has no place there.
  const ours = t.does === 'type' && !!t.keys && mine.some((k) => comboOf(k) === comboOf(t.keys))
  const says = {
    ask: `"${words}, ${SAMPLE}" and the answer comes up in a window.`,
    keys: `"${words}" presses ${keys}, in the app you are in or whichever has that shortcut.`,
    type: `"${words}, ${SAMPLE}" presses ${keys}, types the question where that leads${t.enter ? ' and sends it' : ''}.`,
  }[t.does]
  const needs = !t.words ? 'Does nothing until it has words.' : t.does !== 'ask' && !t.keys ? 'Does nothing until it has a shortcut.' : null
  return (
    <li className="own-word">
      <div className="own-word-main">
        <label className="field">
          <span className="field-label caps">When I say</span>
          <input
            autoFocus={fresh}
            value={shown}
            className={no ? 'invalid' : undefined}
            aria-invalid={!!no}
            placeholder="mute me"
            maxLength={40}
            onFocus={() => (setText(t.words), setTyping(true), setLeft(null))}
            onChange={(e) => (setText(e.target.value), setLeft(null))}
            onBlur={keep}
            onKeyDown={(e) => isEnter(e) && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <label className="field">
          <span className="field-label caps">It</span>
          <select aria-label={`What "${t.words || 'these words'}" does`} value={t.does} onChange={(e) => change({ does: e.target.value as VoiceTrigger['does'] })}>
            {DOES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <button type="button" className="icon-btn" aria-label={`Remove ${t.words || 'these words'}`} title="Remove" onClick={remove}><Trash size={15} /></button>
      </div>
      {no && <span className="field-error" role="alert">{no}</span>}
      {t.does !== 'ask' && (
        <div className="own-word-keys">
          <Shortcut label={keys} value={t.keys} onChange={(keys, at) => change({ keys, at })} />
          {t.does === 'type' && <Check label="Then press Enter" value={t.enter} onChange={(enter) => change({ enter })} />}
        </div>
      )}
      {t.does === 'type' && IS_MAC && <Check label="When I press it myself, put the cursor in the box" value={t.cursor !== false} onChange={(on) => change({ cursor: on ? undefined : false })} />}
      {ours ? <span className="field-error" role="alert">{keys} is Mayorly's own: nothing can be typed where it leads.</span>
        : needs ? <p className="field-help">{needs}{t.does !== 'ask' && !t.keys && ` One that opens another app does so here as well and never reaches the box: write it, as in ${IS_MAC ? 'option space' : 'alt space'}.`}</p>
          : <p className="field-help">{says}</p>}
    </li>
  )
}

/**
 * A shortcut of another app, pressed into the box or written there: one that app has taken for the whole computer, as
 * Option+Space is as often as not, opens it and never reaches a box.
 */
function Shortcut({ label, value, onChange }: { label: string; value: string; onChange: (keys: string, at?: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const [no, setNo] = useState(false)
  // Mayorly's own shortcuts reach the box as well, meanwhile.
  const [here, setHere] = useState(false)
  useEffect(() => {
    if (!here) return
    bridge.holdHotkeys?.(true)
    return () => bridge.holdHotkeys?.(false)
  }, [here])
  const keep = () => {
    setHere(false)
    if (text === null) return
    const is = text.trim() ? shortcutOf(text, IS_MAC) : ''
    if (is === null) return setNo(true)
    setText(null)
    setNo(false)
    if (is !== value) onChange(is)
  }
  useLeave(keep)
  return (
    <label className="field">
      <span className="field-label caps">Shortcut</span>
      <input
        className={`mono ${no ? 'invalid' : ''}`}
        aria-invalid={no}
        value={text ?? label}
        placeholder="Press or write it"
        maxLength={60}
        spellCheck={false}
        onFocus={(e) => (setHere(true), e.target.select())}
        onChange={(e) => (setText(e.target.value), setNo(false))}
        onBlur={keep}
        onKeyDown={(e) => {
          if (isEnter(e)) return (e.target as HTMLInputElement).blur()
          const n = e.nativeEvent
          if (MODIFIER_KEYS.has(n.key) || n.isComposing) return
          // One with Control, Option or Cmd is the shortcut itself, and so is an F key; copying and pasting go on as ever.
          const own = n.ctrlKey || n.altKey || n.metaKey
          if (!own && !/^F\d{1,2}$/.test(n.key)) return
          if ((IS_MAC ? n.metaKey && !n.ctrlKey : n.ctrlKey && !n.metaKey) && !n.altKey && !n.shiftKey && /^[acvxz]$/i.test(n.key)) return
          const key = acceleratorKey(n)
          if (!key) return
          e.preventDefault()
          e.stopPropagation()
          setText(null)
          setNo(false)
          const mods = modifiersOf(n)
          onChange(mods ? `${mods}+${key}` : key, n.code || undefined)
        }}
      />
      {no && <span className="field-error" role="alert">Write it as {IS_MAC ? 'option space or cmd shift M' : 'alt space or ctrl shift M'}.</span>}
    </label>
  )
}

/** Who may answer, as the shell has it, looked at anew as this opens and while macOS or a sign-in is waited for. */
function useWho(b: NonNullable<Bridge['answers']>): AskWho | null {
  const [who, setWho] = useState<AskWho | null>(null)
  useEffect(() => {
    void b.who().then((w) => setWho((now) => now ?? w))
    b.check(false)
    return b.onWho(setWho)
  }, [b])
  const waits = !!who && who.screen !== 'off' && who.sees === false
  useEffect(() => {
    if (!waits) return
    const t = setInterval(() => b.check(false), 2_000)
    return () => clearInterval(t)
  }, [b, waits])
  return who
}

const SCREENS: { id: VoiceSettings['askScreen']; label: string }[] = [{ id: 'off', label: 'No' }, { id: 'active', label: 'The one in use' }, { id: 'main', label: 'The main one' }]

/** Who answers, what that may do, and what is sent for it. */
function Asking({ v, set }: { v: VoiceSettings; set: SetVoice }) {
  const b = bridge.answers
  return b ? <AskingWith v={v} set={set} b={b} /> : null
}

function AskingWith({ v, set, b }: { v: VoiceSettings; set: SetVoice; b: NonNullable<Bridge['answers']> }) {
  const who = useWho(b)
  const say = (words: string) => `"${v.phrase ? `${v.phrase}, ` : ''}${words}"`
  const by = who && (pickOf(v.askModel)?.by ?? routesOf('', v.askWith, who.plans)[0].by)
  return (
    <Row
      title="Ask AI"
      desc={`The answer comes up over what you are doing and takes the keyboard from nothing. Ask on, or say ${say('read it out loud')}, ${say('copy it')} or ${say('quit')}.`}
      setting="ask ai, question, answer, model, subscription, plan, claude code, codex, side panel, sidebar, side browser, screenshot, picture of the screen, web search, look up, internet, claude, chatgpt, gemini, privacy, sent, no key"
    >
      {who && (
        <label className="field">
          <span className="field-label caps">Who answers</span>
          <AskPick who={{ ...who, pick: v.askModel, with: v.askWith }} onPick={(askModel) => set({ askModel })} />
        </label>
      )}
      {!v.askModel && <Seg label="Automatic takes" value={v.askWith} options={[{ id: 'better', label: 'The better model' }, { id: 'quick', label: 'The quickest' }]} onChange={(askWith) => set({ askWith })} />}
      {who?.plans.map((p) => <Plan key={p.id} p={p} b={b} />)}
      <Seg label="Send a picture of my screen" value={v.askScreen} options={SCREENS} onChange={(askScreen) => (set({ askScreen }), askScreen !== 'off' && b.letSee())} />
      {who && v.askScreen !== 'off' && who.sees === false && (
        <div className="voice-stands" role="status">
          <span>macOS lets Mayorly see no screen yet. Turn Mayorly on in System Settings, Privacy & Security, Screen & System Audio Recording.</span>
          <button type="button" className="btn primary" onClick={() => b.letSee()}>Open that page</button>
        </div>
      )}
      <Seg label="The answer comes up" value={v.askPlace} options={[{ id: 'side', label: 'Down the side' }, { id: 'window', label: 'In a window' }]} onChange={(askPlace) => set({ askPlace })} />
      <div className="checks">
        <Check label="Let it look things up on the web" value={v.askWeb} onChange={(askWeb) => set({ askWeb })} />
      </div>
      <p className="field-help">
        {by === 'keys' ? (who!.keys.length ? 'Your AI key answers, which is paid by use. ' : 'Nobody can answer yet: sign in to one of the two above, or add an AI key. ') : by ? 'Your plan answers, with no key. ' : ''}
        Sent with it: your question, what you asked before in that window and what was answered, the day, the time and your time zone{v.askScreen === 'off' ? '' : ', and a picture of your screen as you ask, which is kept nowhere here'}. Nothing of your tasks.
      </p>
      <div className="form-actions">
        <button type="button" className="btn" disabled={!who || !somebody(who)} onClick={() => b.ask(SAMPLE[0].toUpperCase() + SAMPLE.slice(1))}>Try it</button>
        {who && !who.keys.length && <button type="button" className="btn" onClick={() => requestSettings('clerk')}>Add an AI key</button>}
      </div>
    </Row>
  )
}

const LOGIN = 'claude auth login'
/** One of the plans: whether it can be asked, and what to do where it cannot. */
function Plan({ p, b }: { p: PlanStatus; b: NonNullable<Bridge['answers']> }) {
  const [copied, setCopied] = useState(false)
  const name = PLAN_NAME[p.id]
  // Its maker's word for the plan: "plus", "max".
  const kind = p.plan ? ` ${planTitle(p.id, p.plan) ?? `${p.plan[0].toUpperCase()}${p.plan.slice(1)}`}` : ''
  const again = <button type="button" className="btn" onClick={() => b.check(true)}>Look again</button>
  if (p.is === 'ready') return <p className="field-help"><b>{name}{kind}:</b> signed in, through {PLAN_BY[p.id]}.</p>
  if (p.is === 'unknown') return <p className="field-help"><b>{name}:</b> looking.</p>
  return (
    <div className="ask-plan">
      <p className="field-help">
        <b>{name}:</b>{' '}
        {p.id === 'chatgpt'
          ? p.is === 'missing' ? 'the ChatGPT app is not on this computer.' : 'open the ChatGPT app and sign in.'
          : p.is === 'missing' ? 'needs Claude Code, which goes by your Claude plan. It is not on this computer.' : <>Claude Code is not signed in. In {IS_MAC ? 'Terminal' : 'a terminal'}, run <code>{LOGIN}</code>.</>}
      </p>
      <div className="form-actions">
        {p.is === 'missing' ? <button type="button" className="btn" onClick={() => b.open(p.id === 'claude' ? 'https://claude.com/product/claude-code' : 'https://chatgpt.com/download')}>Get it</button>
          : p.id === 'claude' && <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(LOGIN).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy that'}</button>}
        {again}
      </div>
    </div>
  )
}
