import { useEffect, useState, type CSSProperties } from 'react'
import { PushPin } from '@phosphor-icons/react'
import { adminCosts, dollars, keyTrouble, sampleAdminCosts, shortDay, type AdminCosts, type KeyIs } from '../../shared/admin'
import { PROVIDER_LABEL } from '../../shared/ai/detect'
import type { AiJob, Away } from '../../shared/aireport'
import { PLAN_NAME } from '../../shared/ai/plans'
import { vacationSaid } from '../../shared/vacation'
import type { AiSession } from '../../shared/team'
import { APART, appApart, barWords, howLong, paceOf, paceWords, planBars, resetWords, USAGE_NAME, type Limit, type PlanBar, type PlanUsage } from '../../shared/usage'
import { HOUSE_LOOK, PLAN_LOOK } from '../../renderer/src/lib/planLook'
import { sessionToken } from '../account'
import { useClerk } from '../ai'
import { useAis } from '../ais'
import { API_URL, native } from '../platform'
import { useNow } from '../store'
import { Sheet } from './parts'

// What is left of the AI plans, on the phone (MAYOR-137): the bars that stand under the tomato on a computer, on the Desk,
// with what a pointer would say there written beside them, and a card a plan behind a tap. A phone cannot ask for the
// figures itself: they are what a computer of the account read last, so when that was is always said.

const pct = (x: number) => `${Math.round(x)}%`
const nameOf = (id: PlanBar['id']) => (id === 'skydive' ? 'Skydive' : USAGE_NAME[id])

/** A bar with a mark at each whole day before the reset and, in white, where one should be by now. */
function Bar({ bar }: { bar: PlanBar }) {
  const { pace, days, sky } = bar
  return (
    <span className="ais-track" aria-hidden>
      {sky && <i className="is-rest" style={{ width: `${pace.used}%` }} />}
      <i style={{ width: `${sky ? sky.took : pace.used}%` }} />
      {days.map((d) => <u key={d} style={{ left: `${d}%` }} />)}
      {pace.by !== null && <b style={{ left: `${pace.by}%` }} />}
    </span>
  )
}
const colorOf = (id: PlanBar['id']) => ({ '--plan': PLAN_LOOK[id].color, '--rest': PLAN_LOOK.chatgpt.color }) as CSSProperties
/** "in 3 d 5 h" is never broken over two lines. */
const whole = (t: string) => t.replace(/in \d.*$/, (m) => m.replace(/ /g, '\u00a0'))
const leftOf = (b: PlanBar) => (b.sky ? howLong(b.sky.leftMs) : pct(b.pace.left))

export function AiBars({ open, now }: { open: () => void; now: number }) {
  const { view } = useAis()
  const bars = planBars(view, now)
  if (!bars.length) return null
  return (
    <>
      <h2 className="section-title">AI plans</h2>
      <button type="button" className="ais-bars" onClick={open} aria-label={`AI plans. ${bars.map((b) => barWords(b, now)).join(' ')}`}>
        {bars.map((b) => {
          const { icon: Mark } = PLAN_LOOK[b.id]
          return (
            <span key={b.id} className="ais-line" style={colorOf(b.id)}>
              <Mark size={16} weight="fill" aria-hidden />
              <Bar bar={b} />
              <span className="ais-left num"><b>{leftOf(b)}</b>{b.pace.resetsAt !== null && <span>{howLong(b.pace.resetsAt - now)}</span>}</span>
            </span>
          )
        })}
        <span className="ais-key"><span>Left, and until the reset</span></span>
      </button>
    </>
  )
}

export function Ais({ onClose }: { onClose: () => void }) {
  const { view, from, asked, jobs, sessions, off } = useAis()
  const now = useNow(15_000)
  const bars = planBars(view, now)
  return (
    <Sheet title="AI plans" onClose={onClose}>
      <div className="ais">
        {bars.map((b) => <Card key={b.id} b={b} plan={view.plans.find((p) => p.id === (b.id === 'skydive' ? 'chatgpt' : b.id))!} off={off.find((x) => x.id === b.id && (x.until === null || x.until > now))} now={now} />)}
        {view.plans.filter((p) => p.is === 'out' || (p.is === 'failed' && !p.limits.length)).map((p) => <p key={p.id} className="help">{USAGE_NAME[p.id]} {p.is === 'out' ? 'is signed out on the computer' : 'could not be read'}.</p>)}
        <p className="help">
          {from ? `Read on ${from.name}${now - from.at < 60_000 ? ' just now' : `, ${howLong(now - from.at)} ago`}. White is where you should be by now to use all of it, and each mark is a day.`
            : asked ? 'A computer with Mayorly open and signed in reads what is left of your AI plans, and it shows here. None has yet.'
              : 'Asking your computers.'}
        </p>
        {jobs.length > 0 && <><h3 className="section-title">Handed over</h3><ul className="ais-list">{jobs.map((j) => <Job key={`${j.id}:${j.at}`} j={j} now={now} />)}</ul></>}
        {sessions.length > 0 && <><h3 className="section-title">Sessions</h3><ul className="ais-list">{sessions.map((x) => <Session key={`${x.by}:${x.id}`} x={x} now={now} />)}</ul></>}
        <HouseKeyCard />
      </div>
    </Sheet>
  )
}

function HouseKeyCard() {
  const admin = !!useClerk().ai?.free?.admin
  const [costs, setCosts] = useState<AdminCosts | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!admin) return
    const params = !native ? new URLSearchParams(location.search) : null
    if (params?.has('demo') && params.has('admin')) {
      setCosts(sampleAdminCosts(Date.now(), 'on', (params.get('key') as KeyIs | null) ?? 'in'))
      setFailed(false)
      return
    }
    const token = sessionToken()
    if (!API_URL || !token) return
    let alive = true
    void adminCosts(API_URL, token).then(
      (c) => { if (alive) { setCosts(c); setFailed(false) } },
      () => { if (alive) setFailed(true) },
    )
    return () => { alive = false }
  }, [admin])

  if (!admin || (!costs && !failed)) return null
  const { icon: Mark, color } = HOUSE_LOOK
  const trouble = costs && keyTrouble(costs)
  return (
    <section className="ais-card" style={{ '--plan': color } as CSSProperties} aria-label="Mayorly's AI key">
      <h3><Mark size={20} weight="fill" aria-hidden />Mayorly's AI key{costs?.provider && <span>{PROVIDER_LABEL[costs.provider]}</span>}</h3>
      {failed && !costs && <p className="ais-say dim">Could not be read just now.</p>}
      {costs && costs.provider === null && <p className="ais-say">Mayorly has no AI of its own on this server.</p>}
      {trouble && <p className="ais-say">{trouble.why}{trouble.said && <span className="dim"> It says: {trouble.said}</span>}</p>}
      {costs && costs.provider !== null && (
        <>
          <p className="ais-big num"><b>{dollars(costs.total.micro)}</b> so far{costs.since ? `, since ${shortDay(costs.since)}` : ''}</p>
          <p className="ais-small num"><span>This month</span><span>{dollars(costs.month.micro)}</span></p>
          <p className="ais-small num"><span>Today</span><span>{dollars(costs.today.micro)}</span></p>
        </>
      )}
    </section>
  )
}

/** `off`: in the team on that computer it is given no work just now. */
function Card({ b, plan, off, now }: { b: PlanBar; plan: PlanUsage; off?: Away; now: number }) {
  const { icon: Mark } = PLAN_LOOK[b.id]
  const words = paceWords(b.pace, now)
  const main = plan.limits.find((l) => l.main)
  return (
    <section className="ais-card" style={colorOf(b.id)} aria-label={nameOf(b.id)}>
      <h3><Mark size={20} weight="fill" aria-hidden />{nameOf(b.id)}<span>{b.sky ? "shares ChatGPT's week" : plan.plan}</span></h3>
      <p className="ais-big num"><b>{leftOf(b)}</b> {b.sky ? 'left to talk' : `left of the ${main?.name.toLowerCase() ?? 'week'}`}</p>
      <Bar bar={b} />
      <p className="ais-say">{(!b.sky || b.sky.onMs >= 60_000) && <b>{words.short}. </b>}{whole(resetWords(b.pace, now))}.</p>
      {off && <p className="ais-say">{vacationSaid(off, now)}.</p>}
      {!b.sky && <p className="ais-say dim">{words.long}.</p>}
      {b.sky && <p className="ais-say dim">{barWords(b, now).split('. ').slice(1).join('. ')}</p>}
      {!b.sky && plan.limits.filter((l) => !l.main).map((l) => <Small key={l.id} l={l} now={now} />)}
      {!b.sky && appApart(plan) && <p className="ais-say dim">{APART}</p>}
    </section>
  )
}

const JOB: Record<AiJob['state'], string> = { runs: 'On it', done: 'Done', failed: 'Not done', stopped: 'Stopped' }
/** What the leading AI gave another one to do. */
function Job({ j, now }: { j: AiJob; now: number }) {
  const { icon: Mark } = PLAN_LOOK[j.by]
  return (
    <li style={colorOf(j.by)}>
      <Mark size={18} weight="fill" aria-hidden />
      <span><b>{j.title}</b><span>{PLAN_NAME[j.by]}{j.says ? `: ${j.says}` : ''}</span></span>
      <span className={j.state === 'runs' ? 'is-on' : ''}>{JOB[j.state]}<br />{j.state === 'runs' ? howLong(now - j.at) : `${howLong(now - (j.endedAt ?? j.at))} ago`}</span>
    </li>
  )
}
function Session({ x, now }: { x: AiSession; now: number }) {
  const { icon: Mark } = PLAN_LOOK[x.by]
  return (
    <li style={colorOf(x.by)}>
      <Mark size={18} weight="fill" aria-hidden />
      <span><b>{x.title}</b><span>{x.pinned && <PushPin size={12} weight="fill" aria-hidden={false} role="img" aria-label="Pinned" />} {x.folder}</span></span>
      <span className={x.running ? 'is-on' : ''}>{x.running ? 'Running' : `${howLong(Math.max(60_000, now - x.at))} ago`}</span>
    </li>
  )
}

function Small({ l, now }: { l: Limit; now: number }) {
  const p = paceOf(l, now)
  return <p className="ais-small num"><span>{l.name}</span><span>{pct(p.left)} left{p.resetsAt === null ? '' : `, in ${howLong(p.resetsAt - now)}`}</span></p>
}
