import { android } from '../android'
import { whenLabel } from '../../shared/capture'
import { useAccount } from '../account'
import { useMayorly } from '../store'
import { Sheet } from './parts'

/** The save was damaged, or gone, and this run began with a copy of it (savefile.ts): said once, as Mayorly opens. */
export function SaveNote({ copy, onClose }: { copy: { at: number; gone: boolean }; onClose: () => void }) {
  const { account } = useAccount()
  const s = useMayorly()
  const here = android ? 'this phone' : 'this iPhone'
  return (
    <Sheet title="Opened from a copy" short onClose={onClose}>
      <p className="note-text">The save on {here} was {copy.gone ? 'gone' : 'damaged'}, so Mayorly opened its copy from {whenLabel(copy.at, s.settings.calendar.tz)}.</p>
      <p className="note-text">{account ? 'What you did after that comes back from your account, as far as it had got there.' : `What you did on ${here} after that is not in it.`}{copy.gone ? '' : ' The damaged save stays here under another name.'}</p>
    </Sheet>
  )
}
