import { cut } from './format'
import type { FlowOrder, FlowView, KeptView } from './model'

// Views of the flow kept under a name, as they are kept, whoever wrote them; what they show is shared/flowview.ts.

export const VIEW_NAME_MAX = 30
const WORDS_MAX = 80
const VIEWS: FlowView[] = ['all', 'today', 'coming', 'none', 'waiting']
const ORDERS: FlowOrder[] = ['yours', 'level', 'due', 'ledger', 'new', 'short']

export function cleanViews(raw: unknown): KeptView[] {
  const line = (v: unknown, most: number) => (typeof v === 'string' ? cut(v.replace(/\s+/g, ' ').trim(), most).trim() : '')
  const out: KeptView[] = []
  for (const x of Array.isArray(raw) ? raw.slice(0, 60) : []) {
    const v = (x && typeof x === 'object' ? x : {}) as Partial<KeptView>
    const name = line(v.name, VIEW_NAME_MAX)
    if (!name || out.some((o) => o.name.toLowerCase() === name.toLowerCase())) continue
    out.push({ name, words: line(v.words, WORDS_MAX), view: VIEWS.find((o) => o === v.view) ?? 'all', order: ORDERS.find((o) => o === v.order) ?? 'yours' })
  }
  return out.slice(0, 20)
}
