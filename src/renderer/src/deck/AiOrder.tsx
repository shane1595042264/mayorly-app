import { useEffect, useState } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { ArrowsClockwise, CaretDown, CaretUp, DotsSixVertical, SignIn, DownloadSimple } from '@phosphor-icons/react'
import type { Asker, MayorlyState, VoiceSettings } from '@core/index'
import { PLAN_BY, type PlanId, type PlanStatus } from '../../../shared/ai/plans'
import { standsWords, type RoundRow } from '../../../shared/ai/round'
import { modelName, somebody, type AskWho } from '../../../shared/ask'
import { bridge } from '../bridge'
import { requestSettings } from '../lib/deckTab'
import { IS_MAC } from '../lib/keys'
import { sfx } from '../lib/sound'
import { dispatch, useNow } from '../store'
import { AskerMark } from './Askers'

// The person's AIs in their own order (MAYOR-130, shared/ai/round.ts): the first that can answers "ask AI", or they take
// turns. One that is not on this computer, or not signed in, has the button for that here: each is its maker's own program
// with its maker's own sign-in, on the plan they pay for already, so nobody needs a key.

export function AiOrder({ s, who }: { s: MayorlyState; who: AskWho }) {
  const v = s.settings.voice
  const now = useNow(15_000)
  const set = (patch: Partial<VoiceSettings>) => dispatch({ type: 'settings/update', patch: { voice: { ...v, ...patch } } })
  // While one is dragged the list is where the hand has it, and it is set once as it is let go.
  const [ids, setIds] = useState(() => v.askers.map((a) => a.id))
  const kept = v.askers.map((a) => a.id).join('\n')
  useEffect(() => setIds(kept.split('\n')), [kept])
  const put = (order: string[]) => {
    const askers = order.flatMap((id) => v.askers.find((a) => a.id === id) ?? [])
    if (askers.length === v.askers.length && askers.some((a, i) => a !== v.askers[i])) set({ askers })
  }
  const move = (id: string, by: -1 | 1) => {
    const at = ids.indexOf(id)
    const to = ids.slice()
    to.splice(at, 1)
    to.splice(at + by, 0, id)
    sfx.tick()
    put(to)
  }
  const next = who.round.find((r) => r.id === who.next)
  const none = !somebody(who) && !who.round.some((r) => r.is === 'ready')
  const turns = v.askBy === 'turns'
  return (
    <section className="ai-order" aria-label="Your AIs">
      <header>
        <h3>{none ? 'Sign in to an AI you pay for' : 'Your AIs'}</h3>
        <p>{none ? 'One is enough. It answers "ask AI" on that plan, and what is left of it shows on this page. No key needed.' : turns ? 'They take turns, and the one with the most left before its reset gets the most of them.' : 'The first that can answers "ask AI". One at its limit or signed out is passed over.'}</p>
        <div className="seg" role="group" aria-label="Who is asked">
          <button type="button" className={turns ? '' : 'on'} aria-pressed={!turns} onClick={() => set({ askBy: 'order' })}>In this order</button>
          <button type="button" className={turns ? 'on' : ''} aria-pressed={turns} onClick={() => set({ askBy: 'turns' })}>Take turns</button>
        </div>
      </header>
      {v.askModel && <p className="ai-picked">Every question goes to <b>{modelName(v.askModel.replace(/^\w+:/, ''))}</b>. <button type="button" className="btn small" onClick={() => set({ askModel: '' })}>Go by the list</button></p>}
      <Reorder.Group axis="y" values={ids} onReorder={setIds} as="ol" className={v.askModel ? 'is-off' : ''}>
        {ids.map((id, i) => {
          const a = v.askers.find((x) => x.id === id)
          return a && <Row key={id} a={a} n={turns ? null : i + 1} row={who.round.find((r) => r.id === id)} plan={who.plans.find((p) => p.id === id)} next={!v.askModel && next?.id === id} now={now}
            on={(on) => set({ askers: v.askers.map((x) => (x.id === id ? { ...x, on } : x)) })} drop={() => put(ids)} up={i > 0 ? () => move(id, -1) : undefined} down={i < ids.length - 1 ? () => move(id, 1) : undefined} />
        })}
      </Reorder.Group>
      <p className="ai-order-foot dim">Say "ask AI", or a name: "ask Gemini". <button type="button" className="btn small" onClick={() => requestSettings('voice')}>Models, shortcuts and more</button></p>
    </section>
  )
}

function Row({ a, n, row, plan, next, now, on, drop, up, down }: { a: Asker; n: number | null; row?: RoundRow; plan?: PlanStatus; next: boolean; now: number; on: (on: boolean) => void; drop: () => void; up?: () => void; down?: () => void }) {
  const controls = useDragControls()
  const name = row?.name || a.name || 'An app with no name yet'
  // Gemini's app answers meanwhile, but in its own window.
  const app = !!plan && !!row && !row.here && row.is === 'ready'
  return (
    <Reorder.Item value={a.id} dragListener={false} dragControls={controls} onDragEnd={drop} as="li" className={`ai-one ${a.on ? '' : 'is-off'}`}>
      <span className="grip" aria-hidden onPointerDown={(e) => controls.start(e)} title="Drag it, or the arrows at the end of the row"><DotsSixVertical size={16} /></span>
      <span className="mono num dim ai-one-n">{n}</span>
      <label className="check">
        <input type="checkbox" checked={a.on} onChange={(e) => on(e.target.checked)} />
        <span className="check-box" aria-hidden />
        <AskerMark id={a.id} size={18} />
        <b>{name}</b>
      </label>
      <span className="ai-one-is">{next && <em>Next</em>}{row ? (app ? 'Answers in the Gemini app' : plan?.verify ? 'Google wants your account verified' : standsWords(row, now)) : ''}</span>
      {plan && <SetUp p={plan} app={app} />}
      <span className="ai-one-move">
        <button type="button" className="icon-btn" disabled={!up} onClick={up} aria-label={`Move ${name} up`} title="Up"><CaretUp size={14} weight="bold" /></button>
        <button type="button" className="icon-btn" disabled={!down} onClick={down} aria-label={`Move ${name} down`} title="Down"><CaretDown size={14} weight="bold" /></button>
      </span>
    </Reorder.Item>
  )
}

const GET: Record<PlanId, string> = { claude: 'Install Claude Code', chatgpt: 'Get the ChatGPT app', gemini: "Install Google's CLI" }

/** What is next for a plan that cannot be asked yet: to get its program, or to sign in, and what is going on with that. `app`: it can be asked in its app already. */
export function SetUp({ p, app = false }: { p: PlanStatus; app?: boolean }) {
  if (p.is === 'ready' || p.is === 'unknown') return null
  const go = () => {
    sfx.tick()
    bridge.answers?.setUp(p.id)
  }
  if (p.doing) return (
    <span className="ai-set-up" role="status">
      <ArrowsClockwise size={14} className="ai-turns" aria-hidden />
      {p.doing === 'verify' ? 'Finish it in your browser' : p.doing === 'signIn' ? 'Sign in in your browser' : p.id === 'chatgpt' ? 'Waiting for the app' : `${IS_MAC ? 'Terminal' : 'A terminal'} installs it`}
      <button type="button" className="btn small" onClick={go}>Again</button>
    </span>
  )
  if (p.verify) return <button type="button" className="btn small primary" onClick={go} title="Google asks for this once, on its own page in your browser, before its program may use your plan"><SignIn size={14} aria-hidden /> Verify with Google</button>
  return p.is === 'missing' ? (
    <button type="button" className="btn small" onClick={go} title={app ? `With ${PLAN_BY[p.id]} it answers in Mayorly's own window` : `${PLAN_BY[p.id]}, from its maker`}><DownloadSimple size={14} aria-hidden /> {GET[p.id]}</button>
  ) : (
    <button type="button" className="btn small primary" onClick={go} title={`Opens your browser, where you sign in to ${p.id === 'gemini' ? 'Google' : p.id === 'claude' ? 'Claude' : 'ChatGPT'}`}><SignIn size={14} aria-hidden /> Sign in</button>
  )
}
