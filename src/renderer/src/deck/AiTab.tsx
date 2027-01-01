import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowSquareOut, ArrowsClockwise, Check, FlagPennant, Hourglass, Island, PawPrint, Power, TrendDown, TrendUp, type Icon } from '@phosphor-icons/react'
import type { MayorlyState, WorkMode } from '@core/index'
import type { PlanId } from '../../../shared/ai/plans'
import { somebody, type AskWho } from '../../../shared/ask'
import { APART, appApart, earlyWords, howLong, paceOf, paceWords, resetWords, skydiveOf, USAGE_NAME, whenOf, type Limit, type Pace, type PlanUsage, type UsageId, type UsageView } from '../../../shared/usage'
import { vacationIn, vacationSaid, wolfOf, type Vacation } from '../../../shared/vacation'
import { bridge } from '../bridge'
import { IS_MAC } from '../lib/keys'
import { takeAiCard } from '../lib/deckTab'
import { lettered } from '../lib/letters'
import { useListKeys } from '../lib/listkeys'
import { PLAN_LOOK } from '../lib/planLook'
import { sfx } from '../lib/sound'
import { tip } from '../lib/tips'
import { usePremium } from '../lib/premium'
import { useWho } from '../lib/useWho'
import { current, dispatch, useAi, useNow } from '../store'
import { AiOrder, askerRow, moveAsker, SetUp, turnAsker } from './AiOrder'
import { HouseKey, openHouseBilling, useHouseCosts } from './HouseKey'
import { Check as Box } from './SettingsParts'
import { openSession, sessionRow, Sessions, SessionsOf, sessionsShown, Team, useTeam } from './Team'

// What is left of the AI plans (MAYOR-122): a card a plan, a bar a limit, and in the bar a flag where one should be by now to
// use all of it. A plan by the month is no credit that keeps, so what matters is what goes unused before the reset, and the
// words say that. One colour a plan, always beside its name; the bar's own words are in ink. How the figures are read and
// what they come to: shared/usage.ts.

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
    if (admin) void house.read()
  }
  const admin = !!useAi().free?.admin
  const house = useHouseCosts(admin)
  const who = useWho(bridge.answers, s.settings.voice.askers)
  const team = useTeam()
  const { locked } = usePremium()
  const [whose, setWhose] = useState<PlanId | null>(null)
  /** All of the sessions, and not only the first few. */
  const [more, setMore] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const sessionsOf = (id: PlanId) => {
    sfx.tick()
    setWhose(id)
    list.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  // Signed in from this page: what is left of it is read there and then.
  const ready = who?.plans.filter((p) => p.is === 'ready').map((p) => p.id).join()
  useEffect(() => void (ready && b?.look()), [ready])
  const plan = (id: UsageId) => v?.plans.find((p) => p.id === id)
  const gpt = plan('chatgpt')
  // The cards, the AIs in their order, and the sessions, as they stand on the page.
  const askers = who ? s.settings.voice.askers.map((a) => a.id) : []
  const sessions = team ? sessionsShown(team, whose, more).some : []
  const { sel, setSel } = useListKeys(['claude', 'chatgpt', ...(gpt?.is === 'missing' ? [] : ['skydive']), 'gemini', ...(admin ? ['house'] : []), ...askers.map(askerRow), ...sessions.map(sessionRow)], ({ action, id }) => {
    const asker = askers.find((x) => askerRow(x) === id)
    const session = sessions.find((x) => sessionRow(x) === id)
    if (action === 'list.refresh') again()
    else if (asker && (action === 'list.moveDown' || action === 'list.moveUp')) moveAsker(s, asker, action === 'list.moveDown' ? 1 : -1)
    else if (asker && action === 'list.cues') turnAsker(s, asker)
    // Whatever it takes for this one to answer: its program, or the sign-in.
    else if (asker && action === 'list.go') { const p = who?.plans.find((x) => x.id === asker); if (p && p.is !== 'ready' && p.is !== 'unknown') bridge.answers?.setUp(p.id) }
    else if (session && action === 'list.go') openSession(session)
    else if (id === 'house' && action === 'list.go') return openHouseBilling(house.costs)
    else if (action === 'list.go' && id) b?.open(id === 'skydive' ? 'chatgpt' : (id as UsageId))
    else return false
    return true
  }, true, { spatial: true })
  // Come here by a click under the tomato: the keys begin on what was clicked, once its card is there.
  useEffect(() => {
    const at = v && takeAiCard()
    if (at) setSel(at)
  }, [!v])
  if (!v) return <div className="ai" />

  const wolf = locked ? null : wolfOf(s.settings.team, v, now)
  const card = (id: UsageId) => {
    const p = plan(id)!
    return <PlanCard key={id} p={p} off={locked ? null : vacationIn(s.settings, id, v, now)} alone={!!wolf?.alone && wolf.lead === id} now={now} busy={v.reading.includes(id)} selected={sel === id} again={again} open={() => b?.open(id)} who={who} sessions={<SessionsOf v={team} id={id} go={() => sessionsOf(id)} />} />
  }
  // Nobody to ask yet: that comes first.
  const none = !!who && !somebody(who) && !who.round.some((r) => r.is === 'ready')
  return (
    <div className="ai" {...lettered(true, 'ai', ['list.left', 'list.right', 'list.top', 'list.bottom', 'list.moveUp', 'list.moveDown'])}>
      <header className="ai-head">
        <Next plans={v.plans} now={now} />
        <button type="button" className="btn small" onClick={again} disabled={v.reading.length > 0} {...tip('list.refresh', 'read them all again')}>
          <ArrowsClockwise size={14} className={v.reading.length ? 'ai-turns' : ''} /> {v.reading.length ? 'Reading' : 'Read again'}
        </button>
      </header>
      {none && <AiOrder s={s} who={who} sel={sel} />}
      <div className="ai-grid-wrap">
        <div className={`ai-grid ${admin ? 'has-house' : ''}`}>
          {card('claude')}
          {card('chatgpt')}
          {gpt && gpt.is !== 'missing' && <SkydiveCard gpt={gpt} v={v} now={now} selected={sel === 'skydive'} />}
          {card('gemini')}
          {admin && <HouseKey state={house} now={now} selected={sel === 'house'} />}
        </div>
      </div>
      <footer className="ai-foot">
        <span className="ai-means"><FlagPennant size={16} weight="fill" aria-hidden /> Where you should be by now to use all of it before the reset</span>
        <Box scope="unusedNotice" label="Tell me before a week resets with a good part unused" value={s.settings.unusedNotice} onChange={(unusedNotice) => dispatch({ type: 'settings/update', patch: { unusedNotice } })} />
        <Box scope="plansOnPhone" label="Show them on my phone too" value={s.settings.plansOnPhone} onChange={(plansOnPhone) => dispatch({ type: 'settings/update', patch: { plansOnPhone } })} />
        {s.settings.plansOnPhone && <p className="field-help">Signed in, this computer then puts the figures on Mayorly's server: how much of each plan is used and when it resets.</p>}
        {s.settings.plansOnPhone && <Box scope="titlesOnPhone" label="With the titles of my AI sessions" value={s.settings.titlesOnPhone} onChange={(titlesOnPhone) => dispatch({ type: 'settings/update', patch: { titlesOnPhone } })} />}
        {s.settings.plansOnPhone && s.settings.titlesOnPhone && <p className="field-help">With a phone or a browser signed in as well, the titles of your AI sessions on this computer and of the work they hand on go there too, with their folder's name and the first lines of each report. Nothing else that was said in them.</p>}
      </footer>
      {who && !none && <AiOrder s={s} who={who} sel={sel} />}
      {who && !none && team && <Team s={s} who={who} usage={v} v={team} now={now} />}
      {team && <div ref={list}><Sessions v={team} now={now} by={whose} setBy={setWhose} more={more} setMore={setMore} sel={sel} /></div>}
    </div>
  )
}

const weekOf = (p: PlanUsage) => p.limits.find((l) => l.main)
function setWork(id: PlanId, mode: WorkMode) {
  const team = current()?.settings.team
  if (!team) return
  sfx.tick()
  dispatch({ type: 'settings/update', patch: { team: { ...team, work: { ...team.work, [id]: mode } } } })
}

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

/** `off`: it is in the team and gets no work just now. `alone`: it leads, and works by itself for now. */
function PlanCard({ p, off, alone, now, busy, selected, again, open, who, sessions }: { p: PlanUsage; off: Vacation | null; alone: boolean; now: number; busy: boolean; selected: boolean; again: () => void; open: () => void; who: AskWho | null; sessions: ReactNode }) {
  const l = weekOf(p)
  const pace = l && paceOf(l, now)
  const old = p.at !== null && now - p.at > 45 * 60_000
  return (
    <Frame id={p.id} name={USAGE_NAME[p.id]} sub={p.plan} selected={selected} state={pace && <State p={pace} now={now} />}>
      {l && pace && (
        <>
          <Big value={pct(pace.left)} unit={`left of the ${l.name.toLowerCase()}`} aside={resetWords(pace, now)} />
          <Meter l={l} p={pace} now={now} what={`${USAGE_NAME[p.id]}, ${l.name}`} />
          {l.early && <p className="ai-early">{earlyWords(p.id, l, now)}</p>}
          {alone && <p className="ai-off"><PawPrint size={18} weight="fill" aria-hidden /> Works alone until it is past its mark</p>}
          {off && <p className="ai-off">{off.by === 'wolf' ? <PawPrint size={18} weight="fill" aria-hidden /> : off.by === 'hand' ? <Power size={18} weight="bold" aria-hidden /> : <Island size={18} weight="fill" aria-hidden />} {vacationSaid(off, now)} <button type="button" className="btn small" onClick={() => setWork(p.id as PlanId, off.by === 'hand' ? 'auto' : 'on')}>{off.by === 'hand' ? 'Back to auto' : 'Work anyway'}</button></p>}
          <p className="ai-say">{paceWords(pace, now).long}.</p>
          {p.limits.length > 1 && <ul className="ai-more">{p.limits.filter((x) => x !== l).map((x) => <Small key={x.id} l={x} now={now} of={p.id} />)}</ul>}
          {appApart(p) && <p className="ai-old dim">{APART}</p>}
        </>
      )}
      <Trouble p={p} busy={busy} again={again} open={open} who={who} />
      {old && <p className="ai-old dim">Read {howLong(now - p.at!)} ago.</p>}
      {sessions}
    </Frame>
  )
}

const Big = ({ value, unit, aside }: { value: string; unit: string; aside: string }) => (
  <p className="ai-big"><b>{value}</b> <span>{unit}</span> <span className="ai-reset">{aside}</span></p>
)

/** A limit beside the one that counts: its name, a thin bar, what is left and when it starts over. */
function Small({ l, now, of }: { l: Limit; now: number; of: UsageId }) {
  const p = paceOf(l, now)
  return (
    <li>
      <span className="ai-more-name">{l.name}</span>
      <Meter l={l} p={p} now={now} what={`${USAGE_NAME[of]}, ${l.name}`} thin />
      <span className="mono num">{pct(p.left)} left</span>
      <span className="dim">{p.resetsAt ? `in ${howLong(p.resetsAt - now)}` : 'not started'}</span>
      {l.early && <p className="ai-early">{earlyWords(of, l, now)}</p>}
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
    <Frame id="skydive" name="Skydive" sub="shares ChatGPT's week" selected={selected} state={p && x.leftMs !== null && (x.onMs === null || x.onMs >= 60_000) && <State p={p} now={now} />}>
      {l && p && x.leftMs !== null ? (
        <>
          <Big value={howLong(x.leftMs)} unit="left to talk" aside={resetWords(p, now)} />
          <Meter l={l} p={p} now={now} what="Skydive, in the week it shares with ChatGPT" part={x.took ?? undefined} />
          {l.early && <p className="ai-early">{earlyWords(gpt.id, l, now)}</p>}
          <p className="ai-say">{x.aDayMs !== null ? `${howLong(x.aDayMs)} a day uses it all.` : p.left > 0 ? `${howLong(x.leftMs)} of it before the reset uses it all.` : 'All used.'}</p>
          <ul className="ai-legend">
            {x.onMs !== null && <li><i className="is-part" /> {x.onMs < 60_000 ? 'Skydive: not used since the reset' : `Skydive, on for ${howLong(x.onMs)} on this ${IS_MAC ? 'Mac' : 'computer'}${x.took ? `: about ${pct(x.took)}` : ''}`}</li>}
            <li><i className="is-rest" /> {x.onMs === null ? 'All that ChatGPT did' : 'ChatGPT Work and Codex'}: {x.onMs === null ? pct(p.used) : `about ${pct(p.used - (x.took ?? 0))}`}</li>
          </ul>
          <p className="ai-old dim">By the {howLong(x.weekMs!)} a week OpenAI gives for {gpt.plan}. It counts while Skydive listens, in silence too.</p>
        </>
      ) : <p className="ai-say">{!l ? 'It draws on ChatGPT\'s week, which could not be read yet.' : `It draws on ChatGPT's week. OpenAI gives no hours of it for ${gpt.plan ? `ChatGPT ${gpt.plan}` : 'this plan'}.`}</p>}
    </Frame>
  )
}

/** Why a plan has no figures, or no new ones, and what to do about it. */
function Trouble({ p, busy, again, open, who }: { p: PlanUsage; busy: boolean; again: () => void; open: () => void; who: AskWho | null }) {
  const plan = who?.plans.find((x) => x.id === p.id)
  if (p.is === 'ready') return null
  if (p.is === 'unknown') return <p className="ai-say dim">{busy ? 'Reading it.' : 'Not read yet.'}</p>
  const says: ReactNode = p.is === 'failed' ? <>{p.id === 'gemini' && p.why === 'Aside is closed' ? 'Aside is closed. Without Google\'s program Gemini says this on its own page alone, which is read there.' : `Could not be read just now${p.why ? `: ${p.why}` : ''}.`}</>
    : p.id === 'claude' ? (p.is === 'out' ? 'Claude Code says this, and it is signed out.' : 'Claude Code says this, and it is not on this computer.')
      : p.id === 'chatgpt' ? (p.is === 'out' ? 'The ChatGPT app says this, and it is signed out.' : 'The ChatGPT app says this, and it is not on this computer.')
        : p.is !== 'out' ? 'Google\'s program says this, and it is not on this computer.' : plan?.is === 'missing' ? 'Sign in to Gemini in Aside, where its page is read.' : 'Google\'s program says this, and it is signed out.'
  return (
    <div className="ai-trouble">
      <p className="ai-say">{says}</p>
      <div className="form-actions">
        {plan && <SetUp p={plan} />}
        {p.is !== 'missing' && <button type="button" className="btn small" disabled={busy} onClick={again}>Read again</button>}
        <button type="button" className="btn small" onClick={open}><ArrowSquareOut size={14} /> Open its page</button>
      </div>
    </div>
  )
}
