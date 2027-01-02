import { useState } from 'react'
import { aboutConnector, ASK_THEM, ASSISTANTS, connectorAt } from '../../../shared/connector'
import { openLink } from '../lib/Linked'
import { Row } from './SettingsParts'

/** Claude, ChatGPT and others let into Mayorly from outside (docs/connector.md): the address they ask for, and where it goes. */
export function ConnectorRow() {
  const at = connectorAt()
  const [copied, setCopied] = useState(false)
  const copy = () => void navigator.clipboard.writeText(at).then(() => {
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }, () => {})
  return (
    <Row
      title="Connect an assistant"
      desc="Claude, ChatGPT and others. Connected once, an assistant sees your list and changes it when you ask, on the web, on a computer and on a phone. It works on the account you are signed in to here."
      setting="connector, mcp, assistant, agent, plugin, claude, chatgpt, connect, address"
    >
      <div className="form-row">
        <label className="field grow"><span className="field-label caps">The address they ask for</span><input value={at} readOnly onFocus={(e) => e.currentTarget.select()} spellCheck={false} /></label>
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy address'}</button>
        <button type="button" className="btn ghost" onClick={() => openLink(aboutConnector())}>All it can do</button>
      </div>
      {ASSISTANTS.map((a) => (
        <div key={a.name} style={{ display: 'grid', gap: 4 }}>
          <span className="field-label caps">In {a.name}</span>
          <ol className="field-help" style={{ display: 'grid', gap: 4, margin: 0, paddingLeft: 20 }}>{a.steps.map((x) => <li key={x}>{x}</li>)}</ol>
        </div>
      ))}
      <p className="field-help">Then say, for example: {ASK_THEM.map((x) => `"${x}"`).join(', ')}.</p>
    </Row>
  )
}
