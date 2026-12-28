// What an AI assistant needs to get into Mayorly (docs/connector.md), in the words both apps show it in (pure): the
// address, and three steps for each of the two that most people have.

/** Where the assistants knock. The phone knows the address of its server and gives it. */
export const connectorAt = (api = ''): string => `${(api || 'https://mayorly-api-production.up.railway.app').replace(/\/+$/, '')}/mcp`
/** The same for people: what it can do, in full. */
export const aboutConnector = (api = ''): string => connectorAt(api).replace(/\/mcp$/, '/connector')

/** What it is good for, in things to say. */
export const ASK_THEM = ['What is on my list today?', 'Add book the dentist to Home', 'Move the essay to Friday'] as const

export const ASSISTANTS: readonly { name: string; steps: readonly [string, string, string]; note: string }[] = [
  {
    name: 'Claude',
    steps: [
      'In Claude, open Settings, Connectors, then Add custom connector.',
      'Name it Mayorly, paste the address, and press Add. The advanced fields stay empty.',
      'Press Connect, choose Read and change or Read only, then Continue with Google, and pick the Google account you use here.',
    ],
    note: 'Set up once, it is there on the web, on your computer and in the phone app.',
  },
  {
    name: 'ChatGPT',
    steps: [
      'In ChatGPT, open Plugins in the sidebar, Add, then Add custom MCP server.',
      'Name it Mayorly, paste the address, leave Authentication on OAuth, tick the box about custom servers, and create it as a plugin.',
      'Sign in as it asks: choose Read and change or Read only, then Continue with Google, and pick the Google account you use here.',
    ],
    note: 'Easiest in a browser on a computer. ChatGPT moves these menus now and then.',
  },
]
