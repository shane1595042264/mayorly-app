import { useEffect, useState } from 'react'
import type { AppInfo } from '../../../shared/bridge'
import { builtOn } from '../../../shared/build'
import { HELPERS, stopped, stoppedWords, type HelperView } from '../../../shared/helpers'
import { DOWNLOAD_PAGE, updateWords, wantsPage, type UpdateView } from '../../../shared/updateview'
import { privacyAt } from '../../../shared/words'
import { bridge } from '../bridge'
import { useNow } from '../store'
import { Row } from './SettingsParts'

// What Mayorly says about itself in Settings: which version this is and whether it is the newest, and which of the small
// programs beside it were given up. The words are shared/updateview.ts and shared/helpers.ts.

export function AboutRow({ info, openNotes }: { info: AppInfo; openNotes: () => void }) {
  const now = useNow(30_000)
  const [v, setV] = useState<UpdateView | null>(null)
  useEffect(() => {
    void bridge.updates?.get().then(setV)
    return bridge.updates?.onView(setV)
  }, [])
  const ready = v?.went === 'ready'
  return (
    <Row title="About this Mayorly" desc="Which version this is, whether there is a newer one, and what changed in it." setting="version, build, update, up to date, newest, upgrade, restart, what changed, release notes, privacy policy, about">
      <p className="field-help mono num build-line about-build">Mayorly {info.version}{info.arch ? `  ${info.arch}` : ''}  build {info.commit}  built {builtOn(info)}</p>
      {v && <p className={`about-newest ${v.went === 'failed' || v.went === 'held' ? 'is-wrong' : ready ? 'is-ready' : ''}`} role="status">{updateWords(v, now)}</p>}
      <div className="form-actions">
        {ready && <button type="button" className="btn primary" onClick={() => bridge.updates?.install()}>Restart into it</button>}
        {v && !v.off && !ready && <button type="button" className="btn" disabled={v.looking} onClick={() => void bridge.updates?.check().then(setV)}>Check now</button>}
        {v && wantsPage(v) && <button type="button" className="btn" onClick={() => bridge.openLink(DOWNLOAD_PAGE)}>Download page</button>}
        <button type="button" className="btn ghost" onClick={openNotes}>What changed</button>
        <button type="button" className="btn ghost" onClick={() => bridge.openLink(privacyAt())}>Privacy</button>
      </div>
    </Row>
  )
}

/** Only while one of them is given up: all of them running is nothing to read about. */
export function StoppedRow() {
  const now = useNow(30_000)
  const [all, setAll] = useState<HelperView[]>([])
  useEffect(() => {
    void bridge.helpers?.get().then(setAll)
    return bridge.helpers?.onView(setAll)
  }, [])
  const over = stopped(all)
  if (!over.length) return null
  return (
    <Row title="Parts that stopped" desc="Small programs that run beside Mayorly. One that falls over starts again by itself; one that fell too often is left alone for half an hour, or until the computer wakes." setting="helper, helpers, stopped, broken, not working, crashed, start again, processes">
      <ul className="stopped-parts">
        {over.map((h) => (
          <li key={h.id}>
            <div>
              <b>{HELPERS[h.id].name}</b>
              <p>{HELPERS[h.id].without}</p>
              <p className="field-help">{stoppedWords(h, now)}{h.why ? ` It said: ${h.why}` : ''}</p>
            </div>
            <button type="button" className="btn small" onClick={() => bridge.helpers?.again(h.id)} aria-label={`Start again: ${HELPERS[h.id].name}`}>Start again</button>
          </li>
        ))}
      </ul>
    </Row>
  )
}
