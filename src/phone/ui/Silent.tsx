import { android } from '../android'
import { Phone } from '../phone'
import { AnimatePresence, motion } from 'motion/react'
import { BellSlash, X } from '@phosphor-icons/react'
import { useAllowed, useSilent } from '../allowed'
import { openContactsSettings } from '../birthdays'
import { tap } from '../feel'
import { spring } from './motion'

// That iOS lets nothing of Mayorly ring, said where somebody counts on it: on the Desk under the block they have started,
// once, and in Settings for as long as it is so, each with the way to iOS's own settings.

/** Mayorly's page there, where Notifications are a tap away. */
const toSettings = () => {
  tap()
  if (android) void Phone.settings().catch(() => {})
  else openContactsSettings()
}

export function SilentNote({ sitting }: { sitting: string | null }) {
  const { show, away } = useSilent(sitting)
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div key="silent" className="silent" initial={{ opacity: 0, height: 0, marginTop: 0 }} animate={{ opacity: 1, height: 'auto', marginTop: 10 }} exit={{ opacity: 0, height: 0, marginTop: 0 }} transition={spring}>
          <div className="silent-in" role="status">
            <BellSlash size={20} />
            <p>Notifications are off for Mayorly, so nothing rings while the phone is locked.</p>
            <button type="button" className="btn" onClick={toSettings}>Open Settings</button>
            <button type="button" className="btn icon-btn" aria-label="Put this away" onClick={() => { tap(); away() }}><X size={16} /></button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** The same as a row over what it silences; nothing at all while iOS allows it, or has not been asked. */
export function SilentRow({ what }: { what: string }) {
  if (useAllowed() !== 'no') return null
  return (
    <div className="list silent-row">
      <div className="row">
        <BellSlash size={20} />
        <span className="row-main"><span className="row-title">Notifications are off for Mayorly</span><span className="row-sub wrap">{what}</span></span>
        <button type="button" className="btn" onClick={toSettings}>Open Settings</button>
      </div>
    </div>
  )
}
