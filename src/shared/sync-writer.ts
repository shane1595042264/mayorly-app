// Who wrote an account's document last, as the server keeps it beside the document: a device's sync name
// (`darwin-1a2b3c4d`, never the host name), or an AI agent through the connector, by the name it
// registered under. The connector writes it (server/src/connector/mcp.ts) and the sync loop reads it
// (sync-client.ts), so a switch Claude made says so on the computer. Pure, imported by both.

const AGENT = 'connector'

/** An agent's name as it may be shown: one line, no marks that could dress it up as something else, 40 characters. */
function nameOf(agent: string): string {
  return agent.replace(/[^\p{L}\p{N} .&'()+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim()
}

/** The writer's mark for an agent: `connector:Claude`, or `connector` for one with no name. */
export function writtenBy(agent: string): string {
  const name = nameOf(agent)
  return name ? `${AGENT}:${name}` : AGENT
}

/** The agent's name when an agent wrote the document last, null when a device did. */
export function agentWriter(writer: unknown): string | null {
  if (typeof writer !== 'string') return null
  if (writer === AGENT) return 'an AI agent'
  return writer.startsWith(`${AGENT}:`) ? nameOf(writer.slice(AGENT.length + 1)) || 'an AI agent' : null
}
