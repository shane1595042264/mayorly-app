import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowSquareOut, ArrowsClockwise, Check, FlagPennant, Hourglass, TrendDown, TrendUp, type Icon } from '@phosphor-icons/react'
import type { MayorlyState, VoiceSettings } from '@core/index'
import { standsWords } from '../../../shared/ai/round'
import { modelName } from '../../../shared/ask'
import { howLong, paceOf, paceWords, resetWords, skydiveOf, USAGE_NAME, whenOf, type Limit, type Pace, type PlanUsage, type UsageId, type UsageView } from '../../../shared/usage'
import { bridge } from '../bridge'
import { requestSettings } from '../lib/deckTab'
import { IS_MAC } from '../lib/keys'
import { useListKeys } from '../lib/listkeys'
import { PLAN_LOOK } from '../lib/planLook'
import { sfx } from '../lib/sound'
import { tip } from '../lib/tips'
import { useWho } from '../lib/useWho'
import { dispatch, useNow } from '../store'
import { AskerMark } from './Askers'
import { Check as Box } from './SettingsParts'

// What is left of the AI plans (MAYOR-122): a card a plan, a bar a limit, and in the bar a flag where one should be by now to
// use all of it. A plan by the month is no credit that keeps, so what matters is what goes unused before the reset, and the
// words say that. One colour a plan, always beside its name; the bar's own words are in ink. How the figures are read and
// what they come to: shared/usage.ts.

const LOGIN = 'claude auth login'
const pct = (x: number) => `${Math.round(x)}%`

export function AiTab({ s }: { s: MayorlyState }) {
  const [v, setV] = useState<UsageView | null>(null)
  const now = useNow(15_000)
  const b = bridge.usage
  useEffect(() => {
    if (!b) return
    let on = true
    const off = b.onView((x) => on && setV(x))
    void b.get().then((x) => on && setV((had) => had ?? x))
    void b.look()
    // What was read goes stale while somebody looks at it, too.
    const timer = setInterval(() => void b.look(), 60_000)
    return () => {
      on = false
      off()
      clearInterval(timer)
    }
  }, [])
  const again = () => {
    sfx.tick()
    void b?.look(true)
  }
  const plan = (id: UsageId) => v?.plans.find((p) => p.id === id)
  const gpt = plan('chatgpt')
  const ids = ['claude', 'chatgpt', ...(gpt?.is === 'missing' ? [] : ['skydive']), 'gemini']
  const { sel } = useListKeys(ids, ({ action, id }) => {
    if (action === 'list.refresh') again()
    else if (action === 'list.go' && id) b?.open(id === 'skydive' ? 'chatgpt' : (id as UsageId))
    else return false
    return true
  }, true, { spatial: true })
  if (!v) return <div className="ai" />

  const card = (id: UsageId) => {
    const p = plan(id)!
    return <PlanCard key={id} p={p} now={now} busy={v.reading.includes(id)} selected={sel === id} again={again} open={() => b?.open(id)} />
  }
  return (
    <div className="ai">
      <header className="ai-head">
        <Next plans={v.plans} now={now} />
        <button type="button" className="btn small" onClick={again} disabled={v.reading.length > 0} {...tip('list.refresh', 'read them all again')}>
          <ArrowsClockwise size={14} className={v.reading.length ? 'ai-turns' : ''} /> {v.reading.length ? 'Reading' : 'Read again'}
        </button>
      </header>
      <div className="ai-grid">
        {card('claude')}
        {card('chatgpt')}
        {gpt && gpt.is !== 'missing' && <SkydiveCard gpt={gpt} v={v} now={now} selected={sel === 'skydive'} />}
        {card('gemini')}
      </div>
      <Turns s={s} />
      <footer className="ai-foot">
        <span className="ai-means"><FlagPennant size={16} weight="fill" aria-hidden /> Where you should be by now to use all of it before the reset</span>
        <Box scope="unusedNotice" label="Tell me before a week resets with a good part unused" value={s.settings.unusedNotice} onChange={(unusedNotice) => dispatch({ type: 'settings/update', patch: { unusedNotice } })} />
      </footer>
    </div>
  )
}

/** "Ask AI" goes round these AIs (MAYOR-125): which of them take turns, and whose turn is next. The rest is in Settings, Voice. */
function Turns({ s }: { s: MayorlyState }) {
  const v = s.settings.voice
  const who = useWho(bridge.answers, v.askers)
  if (!who || !v.triggers.some((t) => t.does === 'ask')) return null
  const set = (patch: Partial<VoiceSettings>) => dispatch({ type: 'settings/update', patch: { voice: { ...v, ...patch } } })
  const next = who.round.find((r) => r.id === who.next)
  return (
    <section className="ai-turn" aria-label="Ask AI">
      <p className="ai-turn-what"><b>Ask AI</b> {v.askModel ? <>goes to {modelName(v.askModel.replace(/^\w+:/, ''))} each time</> : 'goes round'}</p>
      {v.askModel ? <button type="button" className="btn small" onClick={() => set({ askModel: '' })}>Let them take turns</button> : (
        <>
          <div className="ai-turn-all">
            {who.round.filter((r) => r.name).map((r) => (
              <label key={r.id} className="check" title={standsWords(r, Date.now())}>
                <input type="checkbox" checked={r.on} onChange={(e) => set({ askers: v.askers.map((a) => (a.id === r.id ? { ...a, on: e.target.checked } : a)) })} />
                <span className="check-box" aria-hidden />
                <AskerMark id={r.id} />
                <span>{r.name}{(r.is !== 'ready' || r.until !== null) && <span className="dim">: {standsWords(r, Date.now()).toLowerCase()}</span>}</span>
              </label>
            ))}
          </div>
          <p className="ai-turn-next">{!v.on ? 'Turn on Voice to say it' : next ? <>Next: <b>{next.name}</b></> : 'None of them can be asked now'}</p>
        </>
      )}
      <button type="button" className="btn small" onClick={() => requestSettings('voice')}>More</button>
    </section>
  )
}

const weekOf = (p: PlanUsage) => p.limits.find((l) => l.main)

/** What to use first: the plan whose own limit resets next with something left in it. */
function Next({ plans, now }: { plans: PlanUsage[]; now: number }) {
  const [x] = plans.flatMap((p) => {
    const l = weekOf(p)
    const pace = l && paceOf(l, now)
    return pace?.resetsAt && pace.is !== 'full' ? [{ p, pace, at: pace.resetsAt }] : []
  }).sort((a, b) => a.at - b.at)
  if (!x) return <p className="ai-next dim">{plans.some((p) => p.limits.length) ? 'Nothing left to use before a reset.' : 'What is left of each plan shows here once it can be read.'}</p>
  return (
    <p className="ai-next">
      <span className="dim">Resets next:</span> <b>{USAGE_NAME[x.p.id]}</b>, {whenOf(x.at, now)}, <b>{pct(x.pace.left)}</b> still to use.
    </p>
  )
}

const STATE: Record<Pace['is'], Icon> = { full: Check, on: Check, ahead: TrendUp, behind: TrendDown, new: Hourglass, idle: Hourglass }

function State({ p, now }: { p: Pace; now: number }) {
  const I = STATE[p.is]
  return <span className={`ai-state is-${p.is}`}><I size={14} weight="bold" aria-hidden /> {paceWords(p, now).short}</span>
}

function Frame({ id, name, sub, state, selected, children }: { id: keyof typeof PLAN_LOOK; name: string; sub?: string | null; state?: ReactNode; selected: boolean; children: ReactNode }) {
  const { icon: I, color } = PLAN_LOOK[id]
  return (
    <section className={`ai-card ${selected ? 'sel' : ''}`} data-row={id} style={{ '--plan': color } as CSSProperties} aria-label={name}>
      <h3 className="ai-name"><I size={20} weight="fill" aria-hidden /> {name}{sub && <span className="ai-plan">{sub}</span>}{state}</h3>
      {children}
    </section>
  )
}

function PlanCard({ p, now, busy, selected, again, open }: { p: PlanUsage; now: number; busy: boolean; selected: boolean; again: () => void; open: () => void }) {
  const l = weekOf(p)
  const pace = l && paceOf(l, now)
  const old = p.at !== null && now - p.at > 45 * 60_000
  return (
    <Frame id={p.id} name={USAGE_NAME[p.id]} sub={p.plan} selected={selected} state={pace && <State p={pace} now={now} />}>
      {l && pace && (
        <>
          <Big value={pct(pace.left)} unit={`left of the ${l.name.toLowerCase()}`} aside={resetWords(pace, now)} />
          <Meter l={l} p={pace} now={now} what={`${USAGE_NAME[p.id]}, ${l.name}`} />
          <p className="ai-say">{paceWords(pace, now).long}.</p>
          {p.limits.length > 1 && <ul className="ai-more">{p.limits.filter((x) => x !== l).map((x) => <Small key={x.id} l={x} now={now} of={USAGE_NAME[p.id]} />)}</ul>}
        </>
      )}
      <Trouble p={p} busy={busy} again={again} open={open} />
      {old && <p className="ai-old dim">Read {howLong(now - p.at!)} ago.</p>}
    </Frame>
  )
}

const Big = ({ value, unit, aside }: { value: string; unit: string; aside: string }) => (
  <p className="ai-big"><b>{value}</b> <span>{unit}</span> <span className="ai-reset">{aside}</span></p>
)

/** A limit beside the one that counts: its name, a thin bar, what is left and when it starts over. */
function Small({ l, now, of }: { l: Limit; now: number; of: string }) {
  const p = paceOf(l, now)
  return (
    <li>
      <span className="ai-more-name">{l.name}</span>
      <Meter l={l} p={p} now={now} what={`${of}, ${l.name}`} thin />
      <span className="mono num">{pct(p.left)} left</span>
      <span className="dim">{p.resetsAt ? `in ${howLong(p.resetsAt - now)}` : 'not started'}</span>
    </li>
  )
}

/** The bar: what is used, the flag, and between the two what one is behind by. `part`: how much of what is used is Skydive's. */
function Meter({ l, p, now, what, thin, part }: { l: Limit; p: Pace; now: number; what: string; thin?: boolean; part?: number }) {
  const units = l.windowMs >= 2 * 86_400_000 ? Math.round(l.windowMs / 86_400_000) : Math.round(l.windowMs / 3_600_000)
  const gone = p.resetsAt === null ? null : l.windowMs - (p.resetsAt - now)
  const says = `${pct(p.used)} used${p.by === null ? '' : `, ${pct(p.by)} by now would use it all`}`
  return (
    <div className={`ai-meter ${thin ? 'is-thin' : ''}`}>
      <div className="ai-bar" role="meter" aria-label={what} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.used)} aria-valuetext={`${says}. ${resetWords(p, now)}.`}>
        {/* One notch a day, or an hour. */}
        {!thin && units < 32 && <span className="ai-notches" style={{ '--n': units } as CSSProperties} aria-hidden />}
        {!thin && p.is === 'behind' && <i className="ai-gap" style={{ left: `${p.used}%`, width: `${p.by! - p.used}%` }} />}
        <i className="ai-fill" style={{ width: `${p.used}%` }} />
        {part !== undefined && part > 0 && <i className="ai-part" style={{ width: `${part}%` }} />}
      </div>
      {p.by !== null && (
        <span className={`ai-flag ${p.by > 90 ? 'is-left' : ''}`} style={{ left: `${p.by}%` }} aria-hidden>
          {!thin && <FlagPennant size={18} weight="fill" />}
        </span>
      )}
      <span className="ai-tip mono num" aria-hidden>{pct(p.used)} used{gone !== null && <> · flag {pct(p.by!)} · {howLong(gone)} of {howLong(l.windowMs)} gone</>}</span>
    </div>
  )
}

function SkydiveCard({ gpt, v, now, selected }: { gpt: PlanUsage; v: UsageView; now: number; selected: boolean }) {
  const l = weekOf(gpt)
  const p = l && paceOf(l, now)
  const x = skydiveOf(gpt, v.spells, now)
  return (
    <Frame id="skydive" name="Skydive" sub="from ChatGPT's week" selected={selected} state={p && x.leftMs !== null && <State p={p} now={now} />}>
      {l && p && x.leftMs !== null ? (
        <>
          <Big value={howLong(x.leftMs)} unit="left to talk" aside={resetWords(p, now)} />
          <Meter l={l} p={p} now={now} what="Skydive, from ChatGPT's week" part={x.took ?? undefined} />
          <p className="ai-say">{x.aDayMs !== null ? `${howLong(x.aDayMs)} a day uses it all.` : p.left > 0 ? `${howLong(x.leftMs)} of it before the reset uses it all.` : 'All used.'}</p>
          <ul className="ai-legend">
            {x.onMs !== null && <li><i className="is-part" /> Skydive, on for {howLong(x.onMs)} on this {IS_MAC ? 'Mac' : 'computer'}{x.took ? `: about ${pct(x.took)}` : ''}</li>}
            <li><i className="is-rest" /> {x.onMs === null ? 'All that ChatGPT did' : 'ChatGPT Work and Codex'}: {x.onMs === null ? pct(p.used) : `about ${pct(p.used - (x.took ?? 0))}`}</li>
          </ul>
          <p className="ai-old dim">By the {howLong(x.weekMs!)} a week OpenAI gives for {gpt.plan}. It counts while Skydive listens, in silence too.</p>
        </>
      ) : <p className="ai-say">{!l ? 'It draws on ChatGPT\'s week, which could not be read yet.' : `It draws on ChatGPT's week. OpenAI gives no hours of it for ${gpt.plan ? `ChatGPT ${gpt.plan}` : 'this plan'}.`}</p>}
    </Frame>
  )
}

/** Why a plan has no figures, or no new ones, and what to do about it. */
function Trouble({ p, busy, again, open }: { p: PlanUsage; busy: boolean; again: () => void; open: () => void }) {
  const [copied, setCopied] = useState(false)
  if (p.is === 'ready') return null
  if (p.is === 'unknown') return <p className="ai-say dim">{busy ? 'Reading it.' : 'Not read yet.'}</p>
  const says: ReactNode = p.is === 'failed' ? <>{p.id === 'gemini' && p.why === 'Aside is closed' ? 'Aside is closed. Gemini says this on its own page alone, which is read there.' : `Could not be read just now${p.why ? `: ${p.why}` : ''}.`}</>
    : p.id === 'claude' ? (p.is === 'out' ? <>Claude Code is signed out. In {IS_MAC ? 'Terminal' : 'a terminal'}, run <code>{LOGIN}</code>, then read again.</> : 'Claude Code says this, and it is not on this computer.')
      : p.id === 'chatgpt' ? (p.is === 'out' ? 'Open the ChatGPT app and sign in.' : 'The ChatGPT app says this, and it is not on this computer.')
        : p.is === 'out' ? 'Sign in to Gemini in Aside, where its page is read.' : 'Gemini says this on its own page alone. It is read through Aside, which is not on this computer.'
  return (
    <div className="ai-trouble">
      <p className="ai-say">{says}</p>
      <div className="form-actions">
        {p.id === 'claude' && p.is === 'out' && <button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(LOGIN).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy that'}</button>}
        {p.is !== 'missing' && <button type="button" className="btn small" disabled={busy} onClick={again}>Read again</button>}
        <button type="button" className="btn small" onClick={open}><ArrowSquareOut size={14} /> Open its page</button>
      </div>
    </div>
  )
}
