import type { Entry, MayorlyState } from '@core/index'
import { dispatch } from '../store'

const COUCH = '@couch'

/** A row's ledger: the tray, each ledger by its code, and the couch, which makes the entry a couch item. */
export function LedgerSelect({ e, s }: { e: Entry; s: MayorlyState }) {
  return (
    <select
      className="code-select mono"
      value={e.ledgerId ?? ''}
      onChange={(ev) => {
        const v = ev.target.value
        if (v === COUCH) {
          // On the desk, the block goes to the couch on the same clock, as the clerk's move does.
          const onDesk = s.desk.block?.entryId === e.id && s.desk.status !== 'idle'
          dispatch({ type: 'entry/toLeisure', id: e.id, start: onDesk, log: `couch '${e.title.length > 40 ? e.title.slice(0, 39) + '…' : e.title}': moved by hand` })
        } else dispatch({ type: 'entry/update', id: e.id, patch: { ledgerId: v || null } })
      }}
      aria-label="Ledger"
    >
      <option value="">TRAY</option>
      {s.ledgers.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
      <option value={COUCH}>COUCH</option>
    </select>
  )
}
