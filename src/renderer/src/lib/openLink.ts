import { bridge } from '../bridge'
import { openLinksWith } from './Linked'

/** A page of the web, in the browser: the overlay is no place for one, and opens none. */
export function openLink(url: string) {
  if (bridge.answers) bridge.answers.open(url)
  else if (bridge.kind === 'web') window.open(url, '_blank', 'noopener')
}

// Whoever shows what somebody wrote imports this once, and its addresses go the same way (Linked.tsx).
openLinksWith(openLink)
