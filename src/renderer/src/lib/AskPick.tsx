import { PLAN_NAME, PLAN_BY, routesOf } from '../../../shared/ai/plans'
import { inWindow } from '../../../shared/ai/round'
import { modelName, type AskWho } from '../../../shared/ask'
import { HOUSE } from '../../../shared/premium'

// Who answers "ask AI" and with which model (MAYOR-101): the same choice in the window with the answer and in Settings.

/** What stands beside Automatic: that they take turns, or who is the first in their order. */
export function automatic(who: AskWho): string {
  const turns = who.round.filter((r) => r.on && r.is === 'ready')
  if (turns.length > 1 && who.by === 'turns') return 'they take turns'
  // In their order, the first that answers in the window.
  const at = turns.find((r) => r.here) ?? turns[0]
  if (at && (!at.here || turns.length > 1)) return at.name
  const [first] = routesOf('', who.with, who.plans, inWindow(turns))
  if (first.by === 'keys') return who.keys.length ? 'your AI keys' : who.house ? HOUSE : 'nobody yet'
  return who.plans.find((p) => p.id === first.by)?.models.find((m) => m.id === first.model)?.name ?? PLAN_NAME[first.by]
}

/** In a word or two, where there is room for no more. */
export function whoSaid(who: AskWho): string {
  if (!who.pick) return who.by === 'turns' && who.round.filter((r) => r.on && r.is === 'ready').length > 1 ? 'By turns' : automatic(who)
  const [by, ...id] = who.pick.split(':')
  return (by === 'keys' ? who.keys : who.plans.find((p) => p.id === by)?.models)?.find((m) => m.id === id.join(':'))?.name ?? modelName(id.join(':'))
}

export function AskPick({ who, onPick, ...rest }: { who: AskWho; onPick: (pick: string) => void; id?: string; className?: string; 'aria-label'?: string; title?: string }) {
  const ids = [...who.plans.flatMap((p) => p.models.map((m) => `${p.id}:${m.id}`)), ...who.keys.map((m) => `keys:${m.id}`)]
  return (
    <select {...rest} value={who.pick} onChange={(e) => onPick(e.target.value)}>
      <option value="">Automatic: {automatic(who)}</option>
      {/* One picked on a day it was there stays picked. */}
      {who.pick && !ids.includes(who.pick) && <option value={who.pick}>{modelName(who.pick.replace(/^\w+:/, ''))}</option>}
      {who.plans.filter((p) => p.models.length > 0).map((p) => (
        <optgroup key={p.id} label={p.is === 'ready' ? `Your ${PLAN_NAME[p.id]} plan` : `${PLAN_NAME[p.id]} plan: ${p.is === 'missing' ? `needs ${PLAN_BY[p.id]}` : p.is === 'out' ? 'not signed in' : 'not looked at yet'}`}>
          {p.models.map((m) => <option key={m.id} value={`${p.id}:${m.id}`} disabled={p.is !== 'ready' && who.pick !== `${p.id}:${m.id}`}>{m.name}</option>)}
        </optgroup>
      ))}
      {who.keys.length > 0 && (
        <optgroup label="Your AI keys, paid by use">
          {who.keys.map((m) => <option key={m.id} value={`keys:${m.id}`}>{m.name}</option>)}
        </optgroup>
      )}
    </select>
  )
}
