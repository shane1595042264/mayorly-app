import { describe, expect, it } from 'vitest'
import { agentWriter, writtenBy } from './sync-writer'

describe('who wrote the document last', () => {
  it('names an agent, and nobody for a device', () => {
    expect(writtenBy('Claude')).toBe('connector:Claude')
    expect(agentWriter(writtenBy('Claude'))).toBe('Claude')
    expect(agentWriter('darwin-1a2b3c4d')).toBeNull()
    expect(agentWriter('phone')).toBeNull()
    expect(agentWriter(null)).toBeNull()
    expect(agentWriter(undefined)).toBeNull()
  })
  it('knows a document from before agents were named', () => {
    expect(agentWriter('connector')).toBe('an AI agent')
    expect(writtenBy('')).toBe('connector')
    expect(agentWriter(writtenBy('   '))).toBe('an AI agent')
  })
  it('keeps a name to one short plain line, whatever a client registered as', () => {
    expect(agentWriter(writtenBy('Claude\n<b>Code</b>\u202e'))).toBe('Claude b Code b')
    expect(agentWriter(writtenBy('x'.repeat(200)))).toHaveLength(40)
    expect(agentWriter(writtenBy("Pat's agent (v2.1)"))).toBe("Pat's agent (v2.1)")
  })
})
