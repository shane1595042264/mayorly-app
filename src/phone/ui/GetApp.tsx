import { DownloadSimple, X } from '@phosphor-icons/react'
import { tap } from '../feel'
import { offered, useGetApp } from '../getapp'

/** Beside the gear, on a computer whose browser this is: Mayorly for its system, one press away. The x puts it away here. */
export function GetApp() {
  const { choice, dismissed, wide, dismiss } = useGetApp()
  if (!choice || !offered({ choice, dismissed, wide })) return null
  return (
    <span className="getapp">
      <a href={`/download/${choice.file}`} aria-label={`Download for ${choice.name}`} title={`Mayorly for ${choice.name}: the tomato in the corner of your screen, and keys that work in any app`}>
        <DownloadSimple size={16} aria-hidden /><span>Download<span className="getapp-os"> for {choice.name}</span></span>
      </a>
      <button type="button" aria-label="Put this away" title="Put this away. It stays in Settings." onClick={() => { tap(); dismiss() }}><X size={13} aria-hidden /></button>
    </span>
  )
}
