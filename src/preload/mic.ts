import { contextBridge, ipcRenderer } from 'electron'
import { MIC_PORT, MIC_SAYS, MIC_TALK, type FromMic, type MicWant, type ToMic } from '../main/voice/wire'

// The microphone's page gets this and no more: the port its sound goes out on, what Mayorly says out loud, and a word
// back about how it went.
ipcRenderer.on(MIC_PORT, (e, want: MicWant) => window.postMessage({ type: 'mic-port', want }, '*', e.ports))
ipcRenderer.on(MIC_TALK, (_e, talk: ToMic) => window.postMessage({ type: 'mic-talk', talk }, '*'))
contextBridge.exposeInMainWorld('mic', { says: (m: FromMic) => ipcRenderer.send(MIC_SAYS, m) })
