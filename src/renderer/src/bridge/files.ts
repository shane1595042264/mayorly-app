import type { MayorlyState } from '@core/index'
import { KEEP_MAX, safeName, type FilesHere } from '../../../shared/files'
import { filesHere } from '../../../shared/filesync'
import { download, fileDb, fileMemory, webSha } from '../lib/filedb'

/** The files on tasks in the browser build: in the browser's own database, with no account to send them to. */
export function webFiles(state: () => MayorlyState, scratch: boolean): FilesHere {
  const { sync, here } = filesHere({ store: scratch ? fileMemory() : fileDb(), api: '', token: () => null, state, sha: webSha }, {
    most: KEEP_MAX.computer,
    save: async (f) => (download(safeName(f.name), await here.read(f.id), f.type), true),
  })
  if (!scratch) setTimeout(() => void sync.tidy().catch(() => {}), 60_000)
  return here
}
