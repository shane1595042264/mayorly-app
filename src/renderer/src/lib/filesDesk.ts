import { bridge } from '../bridge'
import { current, dispatch } from '../store'
import { filesWith } from './addFiles'

// On a computer the bytes of a file are the shell's to keep and to send, and what a task has is changed as anything else is.
filesWith({ here: bridge.files, act: dispatch, state: current, undo: (redo) => bridge.undo(redo) })

export { useFilesCaught, useHeldFiles } from './addFiles'
