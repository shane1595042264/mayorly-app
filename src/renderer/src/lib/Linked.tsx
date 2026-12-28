import { Fragment, type MouseEvent } from 'react'
import { ArrowSquareOut, EnvelopeSimple } from '@phosphor-icons/react'
import { linkName, linksIn, onlyLink, openable, piecesOf } from '../../../shared/links'
import '../styles/linked.css'

// Words somebody wrote, with the addresses in them to press: in a title, a note that is only read, a step. Made of elements,
// never of HTML, and nothing opens in the app itself: whoever starts the page says where a link goes (openLinksWith), the
// browser by way of the shell on a computer, Safari on the phone. A box one types in can hold no link, so what is in it
// stands under it (LinkStrip). The desktop and the phone alike, so it knows of no bridge.

/** Until somebody says so: in a browser a page beside this one, in Mayorly's own window nothing, or it would open in there. */
let opens = (href: string): void => {
  if (typeof window !== 'undefined' && !('mayorly' in window)) window.open(href, '_blank', 'noopener')
}
export const openLinksWith = (open: (href: string) => void): void => void (opens = open)
/** Opens it, if it is one that may be opened. False where it is not. */
export function openLink(raw: string): boolean {
  const href = openable(raw)
  if (href) opens(href)
  return !!href
}

function Address({ href, max, className }: { href: string; max: number; className?: string }) {
  const go = (e: MouseEvent) => {
    // The middle button too, which would open a window of the app's own.
    if (e.type === 'auxclick' && e.button !== 1) return
    e.preventDefault()
    // The row it is in is not what was pressed.
    e.stopPropagation()
    openLink(href)
  }
  return (
    <a className={className ?? 'linked'} href={href} title={href} rel="noreferrer noopener" draggable={false} onClick={go} onAuxClick={go}>
      {className && (href.startsWith('mailto:') ? <EnvelopeSimple size={13} aria-hidden /> : <ArrowSquareOut size={13} aria-hidden />)}
      {className ? <span>{linkName(href, max)}</span> : linkName(href, max)}
    </a>
  )
}

/** The words as they are, their addresses by site and page. `max`: how long one may be. */
export function Linked({ text, max = 60 }: { text: string; max?: number }) {
  // A title that is an address and nothing else, with a space behind it or not.
  const only = onlyLink(text)
  if (only) return <Address href={only} max={max} />
  return <>{piecesOf(text).map((p, i) => (p.t === 'link' ? <Address key={i} href={p.href} max={max} /> : <Fragment key={i}>{p.text}</Fragment>))}</>
}

/** The addresses in what a box holds, under it, each once. Nothing where there are none. */
export function LinkStrip({ of, most = 6 }: { of: (string | null | undefined)[]; most?: number }) {
  const all = linksIn(...of)
  if (!all.length) return null
  return (
    <p className="link-strip" role="group" aria-label={all.length === 1 ? 'The link in it' : 'The links in it'}>
      {all.slice(0, most).map((href) => <Address key={href} href={href} max={44} className="link-chip" />)}
      {all.length > most && <span className="link-more">and {all.length - most} more</span>}
    </p>
  )
}
