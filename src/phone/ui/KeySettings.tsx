import { useSyncExternalStore } from 'react'
import { act, useMayorly } from '../store'
import { keysOn, onKeys, openKeys, setKeys } from '../webkeys'
import { Seg, SettingRow, Toggle } from './parts'

export default function KeySettings() {
  const on = useSyncExternalStore(onKeys, keysOn)
  const { tips } = useMayorly().settings
  const set = (patch: Partial<typeof tips>) => act({ type: 'settings/update', patch: { tips: { ...tips, ...patch } } })
  return (
    <>
      <div className="row setup-line" data-setting="Keys, keyboard shortcuts, hotkeys, key bindings">
        <button type="button" className="setup-open" onClick={openKeys}>
          <span className="row-main"><span className="row-title">Keys</span><span className="row-sub wrap">See all the keys</span></span>
        </button>
        <Toggle label="Keys" on={on} onChange={setKeys} />
      </div>
      <SettingRow title="Letters on the fields" words="hints, labels, which key"><Toggle label="Letters on the fields" on={tips.letters} onChange={(letters) => set({ letters })} /></SettingRow>
      <div className="row" data-setting="Numbers beside the rows, line numbers, relative numbers" style={{ display: 'grid' }}>
        <span className="row-title">Numbers beside the rows</span>
        <Seg label="Numbers beside the rows" value={tips.rows} options={[['keys', 'With the keys'], ['always', 'Always'], ['off', 'Never']]} onChange={(rows) => set({ rows })} />
      </div>
      <div className="row" data-setting="A number by itself, vim, count" style={{ display: 'grid' }}>
        <span className="row-title">A number by itself</span>
        <Seg label="A number by itself" value={tips.digits} options={[['tabs', 'Goes to a place'], ['rows', 'Is how far']]} onChange={(digits) => set({ digits })} />
      </div>
    </>
  )
}
