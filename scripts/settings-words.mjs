// Makes src/renderer/src/lib/settings-words.json, by which the search in Settings finds what is meant and not only what
// is written ("font size" is Text size): a vector for each word and piece of a word, from potion-base-4M of Minish Lab's
// Model2Vec (MIT, its notice in settings-words.LICENSE.txt), English alone and four bits a number, 1.7 MB where the
// model has 15. Nothing is asked of anybody as somebody searches.
//
//   curl -L -o model.safetensors https://huggingface.co/minishlab/potion-base-4M/resolve/main/model.safetensors
//   curl -L -o tokenizer.json https://huggingface.co/minishlab/potion-base-4M/resolve/main/tokenizer.json
//   node scripts/settings-words.mjs <the folder with both>
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const from = process.argv[2]
if (!from) throw new Error('Which folder has model.safetensors and tokenizer.json?')
const file = readFileSync(join(from, 'model.safetensors'))
const head = Number(file.readBigUInt64LE(0))
const { shape: [, dim], data_offsets: [a, b] } = Object.entries(JSON.parse(file.subarray(8, 8 + head).toString())).find(([k]) => k !== '__metadata__')[1]
const all = new Float32Array(file.buffer.slice(file.byteOffset + 8 + head + a, file.byteOffset + 8 + head + b))
const words = Object.entries(JSON.parse(readFileSync(join(from, 'tokenizer.json'), 'utf8')).model.vocab).filter(([w]) => /^(##)?[a-z0-9]+$/.test(w))

const scale = new Float32Array(words.length)
const table = Buffer.alloc((words.length * dim) / 2)
words.forEach(([, id], w) => {
  const row = all.subarray(id * dim, (id + 1) * dim)
  // -7 to 7, of the row's own biggest number.
  scale[w] = Math.max(...row.map(Math.abs)) / 7 || 1
  for (let i = 0; i < dim; i++) table[(w * dim + i) >> 1] |= (Math.round(row[i] / scale[w]) + 8) << (i % 2 ? 4 : 0)
})
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer', 'src', 'lib', 'settings-words.json')
writeFileSync(out, JSON.stringify({ from: 'minishlab/potion-base-4M, MIT', dim, words: words.map(([w]) => w).join(' '), scale: Buffer.from(scale.buffer).toString('base64'), table: table.toString('base64') }))
console.log(`${words.length} words of ${dim} numbers`)
