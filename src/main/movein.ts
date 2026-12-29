import { parentPort, workerData } from 'node:worker_threads'
import { readHere } from './otherapps'

const { id, device, here } = workerData
parentPort!.postMessage(readHere(id, device, here))
