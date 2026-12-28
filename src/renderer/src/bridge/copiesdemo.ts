import type { MayorlyState } from '@core/index'
import { asBack, countOf, lookAt, type Copy } from '../../../shared/copies'
import type { Bridge } from '../../../shared/bridge'

/** The sample data's copies: the list as it was on the days before, so that Settings can show what one is. Nothing is written. */
export function demoCopies(state: () => MayorlyState, take: (s: MayorlyState) => void): NonNullable<Bridge['copies']> {
  const DAY = 86_400_000
  const first = state()
  const old: MayorlyState = { ...first, entries: [...first.entries.slice(2).map((e, i) => (i % 5 === 0 ? { ...e, doneAt: null } : e)), ...['Water the ferns', 'Buy stamps'].map((title, i) => ({ ...first.entries[0], id: `demo-copy-${i}`, title, doneAt: null }))] }
  const kept = new Map<string, { at: number; why: Copy['why']; s: MayorlyState }>()
  const now = Date.now()
  for (let d = 0; d < 6; d++) kept.set(`day-${d}`, { at: now - d * DAY - 3_600_000, why: 'day', s: d < 2 ? first : old })
  kept.set('sync', { at: now - DAY * 2.4, why: 'before-sync', s: old })
  const list = (from: Copy['from'], ids: string[]) => ids.map((id): Copy => ({ id, from, at: kept.get(id)!.at, why: kept.get(id)!.why, bytes: 184_000, ...(from === 'here' ? countOf(kept.get(id)!.s)! : { tasks: null, open: null }) })).sort((a, b) => b.at - a.at)
  for (let d = 1; d < 4; d++) kept.set(`account-${d}`, { at: now - d * DAY, why: 'day', s: old })
  return {
    list: async () => ({ here: list('here', [...kept.keys()].filter((k) => !k.startsWith('account'))), account: list('account', [...kept.keys()].filter((k) => k.startsWith('account'))) }),
    look: async (id) => lookAt(kept.get(id)!.s, state()),
    putBack: async (id) => {
      const [was, copy] = [`was-${kept.size}`, kept.get(id)!.s]
      kept.set(was, { at: Date.now(), why: 'before-restore', s: state() })
      take(asBack(copy, state(), Date.now()))
      return { tasks: copy.entries.length, was }
    },
  }
}
