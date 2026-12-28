import { useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { BookmarkSimple, Plus, Trash } from '@phosphor-icons/react'
import { VIEW_NAME_MAX, type FlowOrder, type FlowView, type KeptView } from '@core/index'
import { FIND_HOW, FLOW_ORDERS, FLOW_VIEWS, nameFor, withoutView, withView, worthKeeping } from '../../shared/flowview'
import { captured, tap } from '../feel'
import { act, current, useMayorly } from '../store'
import { Sheet, useArm, useOpen } from './parts'

// Views of the flow kept under a name, the same ones the deck has: a row of them under the flow's sides. A tap shows
// one, a tap on the one that shows opens it to be changed.

export function FlowViews({ on, show }: { on: string | null; show: (name: string | null) => void }) {
  const s = useMayorly()
  const [open, edit, close] = useOpen<KeptView | 'new'>()
  return (
    <>
      <div className="flow-kept" role="group" aria-label="Views of your own">
        {s.settings.views.map((v) => (
          <button key={v.name} type="button" className={`btn flow-view ${v.name === on ? 'is-on' : ''}`} aria-pressed={v.name === on} onClick={() => { tap(); if (v.name === on) edit(v); else show(v.name) }}>
            <BookmarkSimple size={14} weight={v.name === on ? 'fill' : 'regular'} aria-hidden />{v.name}<span className="sr-only">{v.name === on ? ', tap to change it' : ''}</span>
          </button>
        ))}
        <button type="button" className="btn flow-view is-new" aria-label="New view" onClick={() => { tap(); edit('new') }}><Plus size={14} aria-hidden />{s.settings.views.length === 0 && 'View of your own'}</button>
      </div>
      <AnimatePresence>{open && <ViewSheet key={`view-${open.n}`} was={open.it === 'new' ? null : open.it} show={show} onClose={close} />}</AnimatePresence>
    </>
  )
}

function ViewSheet({ was, show, onClose }: { was: KeptView | null; show: (name: string | null) => void; onClose: () => void }) {
  const [words, setWords] = useState(was?.words ?? '')
  const [name, setName] = useState(was?.name ?? '')
  const [view, setView] = useState<FlowView>(was?.view ?? 'all')
  const [order, setOrder] = useState<FlowOrder>(was?.order ?? 'yours')
  const [confirm, yes] = useArm()
  const now = { words: words.trim(), view, order }
  const worth = worthKeeping(now) || !!name.trim()
  const over = useRef(false)
  // Done, a swipe down or a tap outside keeps it, where there is anything to keep.
  const close = () => {
    if (over.current) return
    over.current = true
    const called = name.trim() || nameFor(now)
    if (worth && !(was && was.name === called && was.words === now.words && was.view === view && was.order === order)) {
      const s = current()
      const rest = was && was.name.toLowerCase() !== called.toLowerCase() ? { settings: { ...s.settings, views: s.settings.views.map((v) => (v.name === was.name ? { ...v, name: called } : v)) } } : s
      const views = withView(rest, { name: called, ...now })
      captured()
      act({ type: 'settings/update', patch: { views } })
      show(views.find((v) => v.name.toLowerCase() === called.toLowerCase())?.name ?? null)
    }
    onClose()
  }
  return (
    <Sheet title={was ? 'View' : 'New view'} onClose={close}>
      <label className="label" htmlFor="vw">Only what has</label>
      <input id="vw" className="field" value={words} maxLength={80} onChange={(e) => setWords(e.target.value)} placeholder="#phone ~15" autoCapitalize="none" autoCorrect="off" />
      <p className="help">{FIND_HOW}</p>
      <label className="label" htmlFor="vv">Which tasks</label>
      <select id="vv" className="field" value={view} onChange={(e) => setView(e.target.value as FlowView)}>{FLOW_VIEWS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select>
      <label className="label" htmlFor="vo">Order</label>
      <select id="vo" className="field" value={order} onChange={(e) => setOrder(e.target.value as FlowOrder)}>{FLOW_ORDERS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
      <label className="label" htmlFor="vn">Name</label>
      <input id="vn" className="field" value={name} maxLength={VIEW_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder={worthKeeping(now) ? nameFor(now) : 'Quick calls'} />
      {was && (
        <div className="menu" style={{ marginTop: 16 }}>
          <button type="button" className="danger" data-armed={confirm || undefined} onClick={() => { if (!yes()) return; over.current = true; act({ type: 'settings/update', patch: { views: withoutView(current(), was.name) } }); show(null); onClose() }}>
            <Trash size={20} />{confirm ? 'Tap again' : 'Take this view away'}
          </button>
        </div>
      )}
    </Sheet>
  )
}
