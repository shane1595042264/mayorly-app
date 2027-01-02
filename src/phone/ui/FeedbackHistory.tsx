import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowClockwise, CaretDown, CheckCircle, Circle, CircleHalf, PaperPlaneTilt } from '@phosphor-icons/react'
import { agoLabel } from '../../shared/ago'
import { feedbackGroups, feedbackLine, feedbackRest, type FeedbackHistory as History, type FeedbackState } from '../../shared/feedback'
import { useAccount } from '../account'
import { tap } from '../feel'
import { pendingLine } from '../../shared/outbox'
import { editFeedback, readFeedback, usePendingFeedback } from '../feedback'
import { useNow } from '../store'

// The feedback sheet's other side (MAYOR-74), as on the computers (deck/FeedbackHistory.tsx): what
// you sent and where it stands, and everything still to do. Read when it opens and on Refresh.

const ICONS: Record<FeedbackState | 'sent', typeof Circle> = { doing: CircleHalf, todo: Circle, done: CheckCircle, sent: PaperPlaneTilt }
/** Done tickets shown before Show all. */
const DONE_SHOWN = 6

let kept: { account: string; history: History } | null = null

/** A copy older than this says how old it is. */
const OLD_MS = 5 * 60_000

/** `sent`: the ticket sent from this sheet, which one sent while the history shows makes it read again for. */
export function FeedbackHistory({ sent }: { sent: string | null }) {
  const now = useNow(30_000)
  const { rows: pending, sending, retry } = usePendingFeedback()
  const { account } = useAccount()
  const email = account?.email ?? null
  const [history, setHistory] = useState<History | null>(kept && kept.account === email ? kept.history : null)
  const [state, setState] = useState<{ reading: boolean; error?: string; ended?: boolean }>({ reading: true })
  const [only, setOnly] = useState<'all' | 'mine'>('all')
  const [allDone, setAllDone] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  const read = async () => {
    setState({ reading: true })
    const r = await readFeedback()
    if (r.ok) {
      kept = { account: email ?? '', history: r.history }
      setHistory(r.history)
      setState({ reading: false })
      return
    }
    if (r.ended) {
      kept = null
      setHistory(null)
    }
    setState({ reading: false, error: r.error, ended: r.ended })
  }
  useEffect(() => {
    void read()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, sent])

  const groups = history ? feedbackGroups(history, only) : []
  const readAt = history?.at ? Date.parse(history.at) : null
  return (
    <>
      {pending.length > 0 && (
        <section aria-label="On its way">
          <h3 className="section-title">On its way</h3>
          <div className="list">
            {pending.map((x) => (
              <div key={x.id} className="row fb-row">
                <span className="row-main">
                  <span className="row-title fb-title">{x.text.split('\n')[0]}</span>
                  <span className="row-sub wrap">{x.refused ? `Could not be filed: ${x.refused}` : sending === x.id ? 'sending' : pendingLine(x, now)}</span>
                </span>
                {x.refused
                  ? <button type="button" className="btn" onClick={() => editFeedback(x.id)}>Open</button>
                  : <button type="button" className="btn" disabled={!!sending} onClick={retry}>Try now</button>}
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="fb-bar">
        <div className="fb-only" role="radiogroup" aria-label="Everything or only yours">
          {(['all', 'mine'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={only === v} onClick={() => { tap(); setOnly(v) }}>
              {v === 'all' ? 'Everything' : 'Yours'}{history && <b>{v === 'all' ? history.mine.length + history.board.length : history.mine.length}</b>}
            </button>
          ))}
        </div>
        <motion.button type="button" className="fb-refresh" aria-label="Refresh" disabled={state.reading} onClick={() => { tap(); void read() }} whileTap={{ scale: 0.88 }}>
          <motion.span animate={{ rotate: state.reading ? 360 : 0 }} transition={state.reading ? { repeat: Infinity, ease: 'linear', duration: 0.9 } : { duration: 0 }}><ArrowClockwise size={18} /></motion.span>
        </motion.button>
      </div>
      {!history && !state.reading && (
        <div className="empty fb-none">
          <p>{state.error}</p>
          {state.ended ? <p>Settings has the sign-in. What you send while signed out cannot be followed here.</p> : <button type="button" className="btn" onClick={() => { tap(); void read() }}>Try again</button>}
        </div>
      )}
      {!history && state.reading && <p className="help" role="status">Reading...</p>}
      {history && state.error && <p className="help" role="status">{state.error}{readAt ? ` This is from ${agoLabel(readAt, now)}.` : ''}</p>}
      {readAt && !state.error && now - readAt > OLD_MS && <p className="help">As of {agoLabel(readAt, now)}.</p>}
      {history && !state.error && !history.at && <p className="help">Where things stand could not be read just now.</p>}
      {history && groups.length === 0 && <p className="empty">{only === 'mine' ? 'Nothing sent from this account yet.' : 'Nothing on the list.'}</p>}
      {groups.map((g) => {
        const Icon = ICONS[g.state ?? 'sent']
        const rows = g.state === 'done' && !allDone ? g.rows.slice(0, DONE_SHOWN) : g.rows
        return (
          <section key={g.title} aria-label={g.title}>
            <h3 className="section-title">{g.title}, {g.rows.length}</h3>
            <div className="list">
              {rows.map((x) => {
                const more = x.mine ? feedbackRest(x) : null
                const body = (
                  <>
                    <span className={`glyph fb-state is-${g.state ?? 'sent'}`}><Icon size={20} weight={g.state === 'done' || g.state === 'doing' ? 'fill' : 'regular'} /></span>
                    <span className="row-main">
                      <span className="row-title fb-title">{x.title}</span>
                      <span className="row-sub wrap">{feedbackLine(x, now)}</span>
                      {more && open === x.key && <span className="fb-full">{more}</span>}
                    </span>
                    {more && <CaretDown size={14} className="fb-caret" aria-hidden />}
                  </>
                )
                return more
                  ? <button key={x.key} type="button" className="row fb-row" aria-expanded={open === x.key} onClick={() => { tap(); setOpen((o) => (o === x.key ? null : x.key)) }}>{body}</button>
                  : <div key={x.key} className="row fb-row">{body}</div>
              })}
            </div>
            {rows.length < g.rows.length && <button type="button" className="btn fb-more" onClick={() => { tap(); setAllDone(true) }}>Show all {g.rows.length}</button>}
          </section>
        )
      })}
    </>
  )
}
