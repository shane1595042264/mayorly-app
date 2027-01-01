import { useEffect, useState, type CSSProperties } from 'react'
import { ArrowsClockwise, CaretRight, Check, Factory, Hourglass, Island, PawPrint, Play, Power, PushPin, Scales, Stop, Warning, X, type Icon } from '@phosphor-icons/react'
import type { MayorlyState, TeamAuto, TeamSettings, WorkMode } from '@core/index'
import { PLAN_IDS, PLAN_NAME, type PlanId } from '../../../shared/ai/plans'
import type { AskWho } from '../../../shared/ask'
import { LEADS, mates, modeSays, ROLE, wroteWords, type AiSession, type JobView, type LeadId, type Mate, type Stand, type TeamState, type TeamView } from '../../../shared/team'
import { isEnter } from '../../../shared/ime'
import { howLong, spentUntil, whenOf, type UsageView } from '../../../shared/usage'
import { teamBy, wolfOf } from '../../../shared/vacation'
import { bridge } from '../bridge'
import { Hint } from '../lib/Hint'
import { field } from '../lib/letters'
import { PLAN_LOOK } from '../lib/planLook'
import { PremiumNote, PremiumTag, usePremium } from '../lib/premium'
import { sfx } from '../lib/sound'
import { tip } from '../lib/tips'
import { useLeave } from '../lib/useLeave'
import { dispatch } from '../store'
import { SetUp } from './AiOrder'
import { AskerMark } from './Askers'
import { Check as Box, KeyMark } from './SettingsParts'

// The AI tab's lower half (MAYOR-138): orchestrator mode, where one AI plans and hands the work to the others, each on the
// plan the person pays for (shared/team.ts), what they are on now, and the conversations each has on this computer, a click
// away in its own app.

/** What main tells of it, read again while somebody looks. */
export function useTeam(): TeamView | null {
  const [v, setV] = useState<TeamView | null>(null)
  useEffect(() => {
    const b = bridge.team
    if (!b) return
    let on = true
    const off = b.onView((x) => on && setV(x))
    void b.get().then((x) => on && setV((had) => had ?? x))
    const look = () => void b.look().then((x) => on && setV(x))
    look()
    const timer = setInterval(look, 20_000)
    return () => {
      on = false
      off()
      clearInterval(timer)
    }
  }, [])
  return v
}

export function Team({ s, who, usage, v, now }: { s: MayorlyState; who: AskWho; usage: UsageView; v: TeamView; now: number }) {
  const { locked } = usePremium()
  // What was turned on stays so in the settings, for the day it is there again.
  const t = locked ? { ...s.settings.team, on: false } : s.settings.team
  const set = (patch: Partial<TeamSettings>) => {
    sfx.tick()
    dispatch({ type: 'settings/update', patch: { team: { ...t, ...patch } } })
  }
  const all = mates({ team: t, askers: s.settings.voice.askers, plans: who.plans, usage }, now)
  const lead = usage.plans.find((p) => p.id === t.lead)
  const spent = lead ? spentUntil(lead, now) : null
  const other = LEADS.find((id) => id !== t.lead)!
  return (
    <section className="ai-order ai-team" aria-label="Orchestrator mode">
      <header>
        <h3>Orchestrator mode <PremiumTag /></h3>
        <p>{t.on ? `Tell ${PLAN_NAME[t.lead]} what you want, in its own app. ${LEADS_BY[t.auto]}` : 'You talk to one AI. It plans, and the others do the work on the plans you pay for, so its own usage lasts.'}</p>
        {!locked && <Box scope="team" label={t.on ? 'On' : 'Off'} value={t.on} onChange={(on) => set({ on })} />}
      </header>
      {locked && <PremiumNote part="team" />}
      {t.on && (
        <>
          <div className="ai-lead">
            <span className="dim">Leads</span>
            <div className="seg" role="group" aria-label="Who leads">
              {LEADS.map((id) => <button key={id} type="button" className={id === t.lead ? 'on' : ''} aria-pressed={id === t.lead} onClick={() => id !== t.lead && set({ lead: id })}>{PLAN_NAME[id]}</button>)}
            </div>
            <Ready v={v} lead={t.lead} />
          </div>
          <Mode t={t} says={modeSays(t, all, wolfOf(t, usage, now), now)} set={(mode) => set(teamBy(t, mode))} />
          {spent !== null && (
            <p className="ai-picked"><Warning size={15} aria-hidden /> {PLAN_NAME[t.lead]} is at its limit until {whenOf(spent, now)}. <button type="button" className="btn small" onClick={() => set({ lead: other })}>Let {PLAN_NAME[other]} lead</button></p>
          )}
          <ul className="ai-mates">
            {all.map((m, i) => (
              <li key={m.id} className={m.can ? '' : 'is-off'}>
                <span className="mono num dim">{i + 1}</span>
                <AskerMark id={m.id} size={18} />
                <b>{PLAN_NAME[m.id]}</b>
                <Role key={`${m.id}:${t.roles[m.id]}`} id={m.id} value={t.roles[m.id]} set={(role) => set({ roles: { ...t.roles, [m.id]: role } })} />
                <Stands m={m} busy={v.jobs.some((j) => j.by === m.id && j.state === 'runs')} />
                {m.stand === 'away' ? who.plans.filter((p) => p.id === m.id).map((p) => <SetUp key={p.id} p={p} />)
                  : <Works m={m} t={t} set={(work) => set({ work: { ...t.work, [m.id]: work } })} />}
              </li>
            ))}
            {!all.length && <li className="dim">Nobody else is on in the list above, so it does all the work itself.</li>}
          </ul>
          <p className="ai-order-foot dim">The mode goes for everybody on Auto. Works and Off are your own word for one of them and count before it: picking a mode ends Works, while Off stays until you change it. Sessions that are open hear of a change at once.</p>
          <p className="ai-order-foot dim">Work goes to the one whose role fits, else down this list, and on to the next when a plan runs out. The mark of a plan is the flag on its bar: how much of the week is over.</p>
        </>
      )}
      {(t.on || v.jobs.length > 0) && <Jobs jobs={v.jobs} now={now} />}
    </section>
  )
}

function Ready({ v, lead }: { v: TeamView; lead: LeadId }) {
  if (v.ready === 'on') return <span className="ai-one-is is-ready"><Check size={14} weight="bold" aria-hidden /> {lead === 'claude' ? 'Ready. New Claude Code sessions lead by themselves; in one that is open already, type /orchestrate.' : 'Ready. New chats in the ChatGPT app lead by themselves.'}</span>
  if (typeof v.ready === 'object') return <span className="ai-one-is" role="alert">{v.ready.not} <button type="button" className="btn small" onClick={() => bridge.team?.again()}>Try again</button></span>
  return <span className="ai-one-is" role="status"><ArrowsClockwise size={14} className="ai-turns" aria-hidden /> Setting it up</span>
}

/** What the lead does in each mode, under the title. */
const LEADS_BY: Record<TeamAuto, string> = {
  balanced: 'It plans, hands the work to the others on their plans, and checks what comes back.',
  wolf: 'It does the work itself, and has the others help once it is past its mark.',
  sweatshop: 'It keeps everybody busy until every plan has run out, and checks what comes back.',
}
/** The three modes, and what each comes to; `who` leads. */
const AUTO: { id: TeamAuto; label: string; icon: Icon; says: (who: string) => string }[] = [
  { id: 'balanced', label: 'Balanced', icon: Scales, says: (who) => `${who} always works, up to its limit. The others work too while they are under their own mark, and rest once they are past it. All your plans get used, side by side.` },
  { id: 'wolf', label: 'Leader lone wolf', icon: PawPrint, says: (who) => `${who} works alone while it is under its mark, so as much of its plan is used as can be. Once it is past the mark the others help out, until the mark has caught up with ${who}.` },
  { id: 'sweatshop', label: 'Sweatshop', icon: Factory, says: (who) => `Nobody rests, whatever the marks say. Every AI gets work until its plan has run out, and then the next one goes on. Only one you turned off stays out. ${who} still plans and checks.` },
]
/** The mode, each explained as one points at it, and what it comes to just now. With everybody set by hand none is lit, and picking one, the same one too, has them go by it. */
function Mode({ t, says: { idle, says }, set }: { t: TeamSettings; says: { idle: boolean; says: string }; set: (mode: TeamAuto) => void }) {
  return (
    <div className="ai-lead">
      <span className="dim">Mode</span>
      <span className="ai-works">
        <span className="seg" role="radiogroup" aria-label="Mode" {...field('')}>
          {AUTO.map(({ id, label, icon: I, says: how }) => ({ id, label, I, how, is: t.auto === id && !idle })).map(({ id, label, I, how, is }) => (
            <Hint key={id} title={label} text={how(PLAN_NAME[t.lead])}>
              <button type="button" role="radio" aria-checked={is} className={is ? 'on' : ''} onClick={() => !is && set(id)}><I size={16} weight="fill" aria-hidden /> {label}</button>
            </Hint>
          ))}
        </span>
        <KeyMark knob="team.auto" />
      </span>
      {says && <span className="ai-one-is" role="status">{says}</span>}
    </div>
  )
}

const STANDS: Record<Stand, Icon> = { works: Check, nonstop: Factory, waits: PawPrint, vacation: Island, limit: Hourglass, away: Warning }
/** Whether it is given work, and why not; `busy`: it is on something, which it does to the end whatever was said since. */
function Stands({ m, busy }: { m: Mate; busy: boolean }) {
  const off = m.stand === 'vacation' && m.mode === 'off'
  const I = off ? Power : STANDS[m.stand]
  const thin = off || m.stand === 'works'
  const [short, why] = m.can ? [m.mode === 'on' ? 'Works, set by you' : m.stand === 'nonstop' ? 'Works until it runs out' : 'Works', m.brief] : [off ? 'Off, set by you' : m.brief, busy ? 'Finishes what it is on first' : m.why]
  return <span className={`ai-stand is-${m.stand}`}><I size={16} weight={thin ? 'bold' : 'fill'} aria-hidden /><span><b>{short[0].toUpperCase()}{short.slice(1)}</b>{why && <span>{why}</span>}</span></span>
}
/** What one on Auto does in each mode. */
const BY_MODE: Record<TeamAuto, (who: string, lead: string) => string> = {
  balanced: (who) => `${who} works while it is under its mark, and rests once it is past it.`,
  wolf: (who, lead) => `${who} waits while ${lead} works alone. After that it works while it is under its own mark.`,
  sweatshop: (who) => `${who} works until its plan has run out.`,
}
const MODES: [WorkMode, string, (who: string, t: TeamSettings) => string][] = [
  ['auto', 'Auto', (who, t) => `Goes by the mode above. ${BY_MODE[t.auto](who, PLAN_NAME[t.lead])}`],
  ['on', 'Works', (who) => `${who} works until its plan has run out, whatever the mode says. Picking a mode ends that.`],
  ['off', 'Off', (who) => `${who} gets no work, whatever the mode says, until you press Auto or Works.`],
]
/** By the mode, or as somebody wants it now: one key goes from each to the next. */
function Works({ m, t, set }: { m: Mate; t: TeamSettings; set: (work: WorkMode) => void }) {
  const name = PLAN_NAME[m.id]
  return (
    <span className="ai-works">
      <span className="seg is-small" role="radiogroup" aria-label={`Whether ${name} is given work`} {...field('')}>
        {MODES.map(([id, label, how]) => (
          <Hint key={id} title={label} text={how(name, t)}>
            <button type="button" role="radio" aria-checked={m.mode === id} className={m.mode === id ? 'on' : ''} onClick={() => m.mode !== id && set(id)}>{label}</button>
          </Hint>
        ))}
      </span>
      <KeyMark knob={`team.work.${m.id}`} />
    </span>
  )
}

/** What one is for, in the person's words; kept as they leave it, or as it goes. */
function Role({ id, value, set }: { id: PlanId; value: string; set: (role: string) => void }) {
  const [text, setText] = useState(value)
  const keep = () => {
    if (text.trim() !== value) set(text.trim())
  }
  useLeave(keep)
  return <input {...field('')} value={text} maxLength={200} placeholder={ROLE[id]} aria-label={`What ${PLAN_NAME[id]} is for`} onChange={(e) => setText(e.target.value)} onBlur={keep} onKeyDown={(e) => isEnter(e) && e.currentTarget.blur()} />
}

const STATE: Record<TeamState, { icon: Icon; says: string }> = { runs: { icon: Play, says: 'On it' }, done: { icon: Check, says: 'Done' }, failed: { icon: X, says: 'Not done' }, stopped: { icon: Stop, says: 'Stopped' } }
const nameOf = (folder: string) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? ''

function Jobs({ jobs, now }: { jobs: JobView[]; now: number }) {
  const [more, setMore] = useState(false)
  const list = more ? jobs : jobs.slice(0, 5)
  if (!jobs.length) return <p className="ai-say dim">Nothing is handed over yet. What they are on shows here, and on your phone.</p>
  return (
    <div className="ai-jobs">
      <h4>What they are on</h4>
      <ul>{list.map((j) => <Job key={j.id} j={j} now={now} />)}</ul>
      {jobs.length > 5 && <button type="button" className="btn small" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${jobs.length}`}</button>}
    </div>
  )
}

function Job({ j, now }: { j: JobView; now: number }) {
  const { icon: I, says } = STATE[j.state]
  const runs = j.state === 'runs'
  const after = j.before.length ? `, after ${j.before.map((id) => PLAN_NAME[id]).join(' and ')}` : ''
  return (
    <li className={`ai-job is-${j.state}`} style={{ '--plan': PLAN_LOOK[j.by].color } as CSSProperties}>
      <details>
        <summary>
          <CaretRight size={13} weight="bold" className="ai-job-caret" aria-hidden />
          <AskerMark id={j.by} size={18} />
          <span className="ai-job-title"><b>{j.title}</b><span className="dim">{PLAN_NAME[j.by]}{j.model ? ` · ${j.modelName || j.model}` : ''}{after} · {nameOf(j.folder)}{runs ? (j.does ? ` · ${j.circles ? 'going in circles? ' : ''}${j.does}` : '') : j.changes ? '' : ' · only looks'}</span></span>
          <span className="ai-job-state"><I size={13} weight="bold" aria-hidden /> {says}{runs ? `, ${howLong(now - j.at)}` : j.state === 'done' && j.endedAt ? ` in ${howLong(j.endedAt - j.at)}` : ''}</span>
        </summary>
        <p className="ai-job-says">{runs ? j.does || 'Starting.' : [j.result || 'It said nothing.', j.state !== 'done' && j.wrote ? wroteWords(j.wrote) : '', j.notes ?? ''].filter(Boolean).join('\n')}</p>
      </details>
      {runs && <button type="button" className="btn small" onClick={() => bridge.team?.stop(j.id)}><Stop size={13} aria-hidden /> Stop</button>}
    </li>
  )
}

const SOME = 8
/** Those on the page: of one AI alone, and the first few until all are asked for. Its keys go down the same ones (AiTab.tsx). */
export function sessionsShown(v: TeamView, by: PlanId | null, more: boolean): { has: PlanId[]; only: PlanId | null; all: AiSession[]; some: AiSession[] } {
  const has = PLAN_IDS.filter((id) => v.sessions.some((x) => x.by === id))
  const only = by && has.includes(by) ? by : null
  const all = v.sessions.filter((x) => !only || x.by === only)
  return { has, only, all, some: more ? all : all.slice(0, SOME) }
}
export const sessionRow = (x: AiSession) => `session:${x.by}:${x.id}`
export const openSession = (x: AiSession) => { sfx.tick(); bridge.team?.open(x.by, x.id) }

/** `by`: only one AI's; a card's own button sets it. `sel`: the row the keys are on. */
export function Sessions({ v, now, by, setBy, more, setMore, sel }: { v: TeamView; now: number; by: PlanId | null; setBy: (by: PlanId | null) => void; more: boolean; setMore: (more: boolean) => void; sel: string | null }) {
  const { has, only, all, some } = sessionsShown(v, by, more)
  if (!v.sessions.length) return null
  return (
    <section className="ai-order ai-sessions" aria-label="Sessions">
      <header>
        <h3>Sessions</h3>
        <p>Pinned ones first, then the last two weeks. A click or Enter opens one in its own app.</p>
        {has.length > 1 && (
          <div className="seg" role="group" aria-label="Whose">
            <button type="button" className={only ? '' : 'on'} aria-pressed={!only} onClick={() => setBy(null)}>All</button>
            {has.map((id) => <button key={id} type="button" className={only === id ? 'on' : ''} aria-pressed={only === id} onClick={() => setBy(id)}>{PLAN_NAME[id]}</button>)}
          </div>
        )}
      </header>
      <ul>
        {some.map((x) => <Session key={sessionRow(x)} x={x} now={now} selected={sel === sessionRow(x)} />)}
      </ul>
      {all.length > SOME && <button type="button" className="btn small" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${all.length}`}</button>}
    </section>
  )
}

function Session({ x, now, selected }: { x: AiSession; now: number; selected: boolean }) {
  return (
    <li data-row={sessionRow(x)} className={selected ? 'is-selected' : ''}>
      <button type="button" className="ai-ses" onClick={() => openSession(x)} {...tip('list.go', 'open the session you are on; j and k pick it')} title={`Open it in ${x.by === 'claude' ? "Claude's app" : 'the ChatGPT app'}`}>
        <AskerMark id={x.by} size={18} />
        <span className="ai-ses-title">{x.title}</span>
        {x.pinned && <PushPin size={14} weight="fill" aria-label="Pinned" />}
        <span className="dim ai-ses-folder">{x.folder}</span>
        <span className={`ai-ses-at ${x.running ? 'is-on' : 'dim'}`}>{x.running ? 'Running' : now - x.at < 60_000 ? 'Just now' : `${howLong(now - x.at)} ago`}</span>
      </button>
    </li>
  )
}

/** On a plan's card: how many sessions it has here, and how many of them run. */
export function SessionsOf({ v, id, go }: { v: TeamView | null; id: PlanId; go: () => void }) {
  const mine = v?.sessions.filter((x) => x.by === id) ?? []
  const on = mine.filter((x) => x.running).length
  if (!mine.length) return null
  return <button type="button" className="btn small ai-has" onClick={go}>{mine.length} session{mine.length === 1 ? '' : 's'}{on ? `, ${on} running` : ''}</button>
}
