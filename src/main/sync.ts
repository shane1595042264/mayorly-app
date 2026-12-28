import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { SyncStatus } from '../shared/bridge'
import { SyncClient } from '../shared/sync-client'
import type { Engine } from './engine'

// The desktop's side of the sync loop in src/shared/sync-client.ts, which the phone shares:
// a sha1 of what the state has to say, and the mark kept in the save itself.

export class Sync extends SyncClient {
  constructor(engine: Engine, apiUrl: string, dataDir: string, onStatus: (s: SyncStatus) => void, /** What this computer is called in the account's list of who is signed in. */ name?: string, /** Whether it has a network at all. */ online?: () => boolean) {
    // Where the mark was before it went into the save: that of a save an older app wrote last.
    const file = join(dataDir, 'sync.json')
    super(engine, apiUrl, {
      hash: (text) => createHash('sha1').update(text).digest('hex'),
      loadMark: () => (engine.mark !== undefined ? engine.mark : existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null),
      loadSave: () => engine.takeSave(),
      saveMark: (mark) => {
        engine.keep(mark)
        rmSync(file, { force: true })
      },
      newDevice: () => `${process.platform}-${randomUUID().slice(0, 8)}`,
      live: true,
      name,
      online,
    }, onStatus)
  }
}
