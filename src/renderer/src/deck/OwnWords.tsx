import { useEffect, useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import type { VoiceSettings, VoiceTrigger } from '@core/index'
import { comboOf } from '../../../shared/accelerator'
import { planTitle } from '../../../shared/usage'
import { pickOf, PLAN_BY, PLAN_NAME, routesOf, type PlanStatus } from '../../../shared/ai/plans'
import { somebody } from '../../../shared/ask'
import type { Bridge, VoiceStatus } from '../../../shared/bridge'
import { isEnter } from '../../../shared/ime'
import { wordsRefused } from '../../../shared/triggers'
import { isCommand, sayable } from '../../../shared/voice'
import { AskPick } from '../lib/AskPick'
import { usePremium } from '../lib/premium'
import { IS_MAC, IS_LINUX } from '../lib/keys'
import { useLeave } from '../lib/useLeave'
import { useWho } from '../lib/useWho'
import { bridge } from '../bridge'
import { Askers } from './Askers'
import { Check, Row, Seg } from './SettingsParts'
import { keysOf, Shortcut, useKeyboard } from './ShortcutBox'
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

/** `mine`: the shortcuts of Mayorly's own. */
export function OwnWords({ v, st, voice, set, again, mine }: { v: VoiceSettings; st: VoiceStatus; voice: NonNullable<Bridge['voice']>; set: SetVoice; again: () => void; mine: string[] }) {
  const all = IS_LINUX ? v.triggers.filter((t) => t.does === 'ask') : v.triggers
  const change = (id: string, patch: Partial<VoiceTrigger>) => set((v) => ({ triggers: v.triggers.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  const [fresh, setFresh] = useState<string | null>(null)
  const add = () => {
    const id = crypto.randomUUID()
    setFresh(id)
    set((v) => ({ triggers: [...v.triggers, { id, words: '', does: IS_LINUX ? 'ask' : 'keys', keys: '', enter: true }] }))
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
        desc={IS_LINUX ? 'These words ask your AI a question. Mayorly cannot press shortcuts or type in other apps on Linux.' : 'Say one of these first, and what you say after it leaves Mayorly: for your AI, or for another app by its shortcut.'}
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
      {all.some((t) => t.does === 'ask') && <Asking v={v} set={set} mine={mine} />}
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
        {!IS_LINUX && <label className="field">
          <span className="field-label caps">It</span>
          <select aria-label={`What "${t.words || 'these words'}" does`} value={t.does} onChange={(e) => change({ does: e.target.value as VoiceTrigger['does'] })}>
            {DOES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>}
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

const SCREENS: { id: VoiceSettings['askScreen']; label: string }[] = [{ id: 'off', label: 'No' }, { id: 'active', label: 'The one in use' }, { id: 'main', label: 'The main one' }]

/** Who answers, what that may do, and what is sent for it. */
function Asking({ v, set, mine }: { v: VoiceSettings; set: SetVoice; mine: string[] }) {
  const b = bridge.answers
  return b ? <AskingWith v={v} set={set} b={b} mine={mine} /> : null
}

function AskingWith({ v, set, b, mine }: { v: VoiceSettings; set: SetVoice; b: NonNullable<Bridge['answers']>; mine: string[] }) {
  const who = useWho(b, v.askers)
  const say = (words: string) => `"${v.phrase ? `${v.phrase}, ` : ''}${words}"`
  const turns = who ? who.round.filter((r) => r.on && r.is === 'ready') : []
  const { p } = usePremium()
  const by = who && (pickOf(v.askModel)?.by ?? (turns.length ? 'turns' : routesOf('', v.askWith, who.plans)[0].by))
  const elsewhere = by === 'turns' && turns.some((r) => !r.here)
  return (
    <Row
      title="Ask AI"
      desc={`Claude and ChatGPT answer in a window over what you are doing, which takes the keyboard from nothing. Skydive, Gemini and others are opened, and your question is typed there. Ask on, or say ${say('read it out loud')}, ${say('copy it')} or ${say('quit')}.`}
      setting="ask ai, question, answer, skydive, router, routing, auto route, take turns, session manager, which ai, model, subscription, plan, claude code, codex, side panel, sidebar, side browser, screenshot, picture of the screen, web search, look up, internet, claude, chatgpt, gemini, privacy, sent, no key"
    >
      {who && (
        <label className="field">
          <span className="field-label caps">Who answers</span>
          <AskPick who={{ ...who, pick: v.askModel, with: v.askWith }} onPick={(askModel) => set({ askModel })} />
        </label>
      )}
      {who && !v.askModel && <Askers v={v} set={set} who={who} mine={mine} />}
      {!v.askModel && <Seg knob="voice.askWith" label="Claude and ChatGPT take" value={v.askWith} options={[{ id: 'better', label: 'The better model' }, { id: 'quick', label: 'The quickest' }]} onChange={(askWith) => set({ askWith })} />}
      {who?.plans.map((p) => <Plan key={p.id} p={p} b={b} />)}
      <Seg knob="voice.askScreen" label="Send a picture of my screen" value={v.askScreen} options={SCREENS} onChange={(askScreen) => (set({ askScreen }), askScreen !== 'off' && b.letSee())} />
      {who && v.askScreen !== 'off' && who.sees === false && (
        <div className="voice-stands" role="status">
          <span>macOS lets Mayorly see no screen yet. Turn Mayorly on in System Settings, Privacy & Security, Screen & System Audio Recording.</span>
          <button type="button" className="btn primary" onClick={() => b.letSee()}>Open that page</button>
        </div>
      )}
      <Seg knob="voice.askPlace" label="The answer comes up" value={v.askPlace} options={[{ id: 'window', label: 'In a small box that grows' }, { id: 'panel', label: 'Down the side' }]} onChange={(askPlace) => set({ askPlace })} />
      <div className="checks">
        <Check knob="voice.askWeb" label="Let it look things up on the web" value={v.askWeb} onChange={(askWeb) => set({ askWeb })} />
      </div>
      <p className="field-help">
        {by === 'keys' ? (who!.keys.length ? 'Your AI key answers, which is paid by use. ' : who!.house ? `Mayorly's own AI answers. ${p?.via === 'trial' ? 'While you try it, it looks nothing up on the web. ' : ''}Sign in to one of those above, and it is asked first. ` : `Nobody can answer just now: sign in to one of those above${p?.sells && !p.on ? ', or get Premium' : ''}. `) : by === 'turns' ? 'Your plans answer, with no key. ' : by ? 'Your plan answers, with no key. ' : ''}
        Sent with it: your question, what you asked before in that window and what was answered, the day, the time and your time zone{v.askScreen === 'off' ? '' : ', and a picture of your screen as you ask, which is kept nowhere here'}. {elsewhere && 'What is typed into another app is the question alone. '}Nothing of your tasks.
      </p>
      <div className="form-actions">
        <button type="button" className="btn" disabled={!who || !somebody(who)} onClick={() => b.ask(SAMPLE[0].toUpperCase() + SAMPLE.slice(1))}>Try it</button>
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
