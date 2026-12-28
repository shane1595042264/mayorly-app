import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { aboutConnector, ASSISTANTS, connectorAt } from './connector'

describe('how an assistant gets in', () => {
  it('has the address the docs have, and that of the server it is told of', () => {
    expect(readFileSync('docs/connector.md', 'utf8')).toContain(`**Address:** \`${connectorAt()}\``)
    expect(connectorAt('https://api.example.com/')).toBe('https://api.example.com/mcp')
    expect(aboutConnector('https://api.example.com')).toBe('https://api.example.com/connector')
  })
  it('names the menus as the docs do', () => {
    const docs = readFileSync('docs/connector.md', 'utf8')
    for (const menu of ['Add custom connector', 'Add custom MCP server', 'Continue with Google', 'Read and change', 'Read only']) {
      expect(docs).toContain(menu)
      expect(JSON.stringify(ASSISTANTS)).toContain(menu)
    }
  })
})
