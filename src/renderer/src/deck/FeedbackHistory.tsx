import { useEffect, useRef, useState } from 'react'
import { ArrowClockwise, CaretDown, CheckCircle, Circle, CircleHalf, PaperPlaneTilt } from '@phosphor-icons/react'
import { agoLabel } from '../../../shared/ago'
import { feedbackGroups, feedbackLine, feedbackRest, type FeedbackHistory as History, type FeedbackState } from '../../../shared/feedback'
import { pendingLine, type PendingFeedback } from '../../../shared/outbox'
import { bridge } from '../bridge'
import { useAccount, useNow } from '../store'

// The Feedback card's other side (MAYOR-74): what you sent and where it stands, and everything the
// people who make Mayorly mean to do. Read when it opens and on Refresh, never by itself. The last
// answer is kept while the app runs, for the account it was read for only, and shown while the next
// one comes or when there is no network.

const ICONS: Record<FeedbackState | 'sent', typeof Circle> = { doing: CircleHalf, todo: Circle, done: CheckCircle, sent: PaperPlaneTilt }
/** Done tickets shown before Show all. */
const DONE_SHOWN = 8

let kept: { account: string; history: History } | null = null

/** `sent`: the ticket sent from this card, which one sent while the history shows makes it read again for. */
export function FeedbackHistory({ sent, openDraft }: { sent?: string; openDraft: (row: PendingFeedback) => void }) {
  const now = useNow(30_000)
  const account = useAccount()
  const [pending, setPending] = useState<PendingFeedback[]>([])
  const [history, setHistory] = useState<History | null>(kept && kept.account === account?.email ? kept.history : null)
  const [state, setState] = useState<{ reading: boolean; error?: string; ended?: boolean }>({ reading: true })
  const [only, setOnly] = useState<'all' | 'mine'>('all')
  const [allDone, setAllDone] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)

  const read = async () => {
    setState({ reading: true })
    const r = await bridge.feedbackHistory()
    if (r.ok) {
      kept = { account: account?.email ?? '', history: r.history }
      setHistory(r.history)
      setState({ reading: false })
      return
    }
    // Signed out: nothing of the account it was read for stays on the screen.
    if (r.ended) {
      kept = null
      setHistory(null)
    }
    setState({ reading: false, error: r.error, ended: r.ended })
  }
  useEffect(() => {
    void read()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.email, sent])
  // What is still on its way goes by itself meanwhile, so it is looked at again as the clock goes on.
  useEffect(() => void bridge.pendingFeedback().then(setPending, () => {}), [now, sent, state.reading])
  // The list takes the keys: the arrows, Page Down and Space scroll it.
  useEffect(() => list.current?.focus(), [])

  const groups = history ? feedbackGroups(history, only) : []
  const from = history?.at ? agoLabel(Date.parse(history.at), now) : null
  const n = history ? { all: history.mine.length + history.board.length, mine: history.mine.length } : null

  return (
    <>
      {/* A press up here leaves the keys with the list. */}
      <div className="feedback-bar" onMouseDown={(e) => e.preventDefault()}>
        <div className="seg" role="radiogroup" aria-label="Everything or only yours">
          {(['all', 'mine'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={only === v} className={only === v ? 'on' : ''} onClick={() => setOnly(v)}>
              {v === 'all' ? 'Everything' : 'Yours'}{n && <span className="mono num dim">{n[v]}</span>}
            </button>
          ))}
        </div>
        <span className="field-help feedback-read" role="status">
          {state.reading ? 'Reading' : state.error && from ? `${state.error} This is from ${from}.` : from ? `As of ${from}` : ''}
        </span>
        <button type="button" className={`icon-btn ${state.reading ? 'is-turning' : ''}`} aria-label="Refresh" title="Refresh" aria-disabled={state.reading} onClick={() => { if (!state.reading) void read() }}>
          <ArrowClockwise size={16} />
        </button>
      </div>
      <div className="feedback-list" ref={list} tabIndex={-1}>
        {pending.length > 0 && (
          <section className="feedback-group is-sent" aria-label="On its way">
            <h3 className="side-title caps">On its way <span className="mono num dim">{pending.length}</span></h3>
            <ol>
              {pending.map((x) => {
                const body = (
                  <>
                    <PaperPlaneTilt size={18} className="feedback-state" aria-hidden />
                    <span className="feedback-what">
                      <span className="feedback-title">{x.text.split('\n')[0]}</span>
                      <span className="feedback-line">{x.refused ? `Could not be filed: ${x.refused}` : pendingLine(x, now)}</span>
                    </span>
                  </>
                )
                return <li key={x.id}>{x.refused ? <button type="button" onClick={() => openDraft(x)}>{body}<span className="feedback-line">Open</span></button> : <div>{body}</div>}</li>
              })}
            </ol>
          </section>
        )}
        {!history && !state.reading && (
          <div className="feedback-none">
            <p>{state.error}</p>
            {state.ended ? <p className="dim small">Settings, Account signs you in. What you send while signed out cannot be followed here.</p> : <button type="button" className="btn" onClick={() => { list.current?.focus(); void read() }}>Try again</button>}
          </div>
        )}
        {history && !history.at && <p className="field-help">Where things stand could not be read just now.</p>}
        {history && groups.length === 0 && <p className="feedback-none dim">{only === 'mine' ? 'Nothing sent from this account yet.' : 'Nothing on the list.'}</p>}
        {groups.map((g) => {
          const Icon = ICONS[g.state ?? 'sent']
          const rows = g.state === 'done' && !allDone ? g.rows.slice(0, DONE_SHOWN) : g.rows
          return (
            <section key={g.title} className={`feedback-group is-${g.state ?? 'sent'}`} aria-label={g.title}>
              <h3 className="side-title caps">{g.title} <span className="mono num dim">{g.rows.length}</span></h3>
              <ol>
                {rows.map((x, i) => {
                  // Your own words past the title: a press shows them.
                  const more = x.mine ? feedbackRest(x) : null
                  const body = (
                    <>
                      <Icon size={18} weight={g.state === 'done' || g.state === 'doing' ? 'fill' : 'regular'} className="feedback-state" aria-hidden />
                      <span className="feedback-what">
                        <span className="feedback-title">{x.title}</span>
                        <span className="feedback-line">{feedbackLine(x, now)}</span>
                        {more && open === x.key && <span className="feedback-full">{more}</span>}
                      </span>
                      {more && <CaretDown size={14} className="feedback-caret" aria-hidden />}
                    </>
                  )
                  return (
                    <li key={x.key} className={x.mine ? 'is-mine' : ''} style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
                      {more ? <button type="button" aria-expanded={open === x.key} onClick={() => setOpen((o) => (o === x.key ? null : x.key))}>{body}</button> : <div>{body}</div>}
                    </li>
                  )
                })}
              </ol>
              {rows.length < g.rows.length && <button type="button" className="btn ghost" onClick={() => { list.current?.focus({ preventScroll: true }); setAllDone(true) }}>Show all {g.rows.length}</button>}
            </section>
          )
        })}
      </div>
    </>
  )
}
