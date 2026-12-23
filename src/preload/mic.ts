import { contextBridge, ipcRenderer } from 'electron'
import { MIC_PORT, MIC_SAYS, type FromMic, type MicWant } from '../main/voice/wire'

// The microphone's page gets this and no more: the port its sound goes out on, and a word back about how it went.
ipcRenderer.on(MIC_PORT, (e, want: MicWant) => window.postMessage({ type: 'mic-port', want }, '*', e.ports))
contextBridge.exposeInMainWorld('mic', { says: (m: FromMic) => ipcRenderer.send(MIC_SAYS, m) })
