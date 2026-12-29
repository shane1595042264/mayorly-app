import { csvOf } from './csv'
import { IMPORT_BYTES, IMPORT_TYPES, textOf, type ImportFile } from './index'
import { unescapeXml } from './local/common'

const broken = 'This archive could not be opened. Try the files inside it.'
const tooBig = 'The files expand to more than 64 MB or contain too many entries.'
interface Budget { bytes: number; entries: number }

// ZIP central directory (APPNOTE 4.3). Names are labels only. Nothing is extracted onto disk.
async function unpack(bytes: Uint8Array, budget: Budget, excel: boolean) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const short = (i: number) => view.getUint16(i, true)
  const long = (i: number) => view.getUint32(i, true)
  let end = bytes.length - 22
  while (end >= 0 && end >= bytes.length - 65557 && (long(end) !== 0x06054b50 || end + 22 + short(end + 20) !== bytes.length)) end--
  if (end < 0 || end < bytes.length - 65557 || short(end + 4)) throw Error(broken)
  const count = short(end + 10)
  if ((budget.entries -= count) < 0) throw Error(tooBig)
  const files = new Map<string, Uint8Array>()
  let at = long(end + 16)
  for (let n = 0; n < count; n++) {
    if (long(at) !== 0x02014b50) throw Error(broken)
    const size = long(at + 24), compressed = long(at + 20), method = short(at + 10)
    const offset = long(at + 42), length = short(at + 28), flags = short(at + 8)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length))
    at += 46 + length + short(at + 30) + short(at + 32)
    if (excel ? !/^xl\/(worksheets\/[^/]+|_rels\/workbook.xml.rels|sharedStrings.xml|styles.xml|workbook.xml)$/.test(name)
      : /(^|\/)(\.|__MACOSX)/.test(name) || !IMPORT_TYPES.includes(name.split('.').pop()!.toLowerCase())) continue
    if (flags & 1 || ![0, 8].includes(method) || long(offset) !== 0x04034b50) throw Error(broken)
    if ((budget.bytes -= size) < 0) throw Error(tooBig)
    const start = offset + 30 + short(offset + 26) + short(offset + 28)
    if (start + compressed > end) throw Error(broken)
    const data = bytes.subarray(start, start + compressed)
    if (method === 0) {
      if (compressed !== size) throw Error(broken)
      files.set(name, data)
      continue
    }
    const reader = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    const out = new Uint8Array(size)
    let pos = 0
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      if (pos + chunk.value.length > size) {
        await reader.cancel()
        throw Error(tooBig)
      }
      out.set(chunk.value, pos)
      pos += chunk.value.length
    }
    if (pos !== size) throw Error(broken)
    files.set(name, out)
  }
  return files
}

const attr = (s: string, name: string) => new RegExp(`\\b${name}=["']([^"']*)`).exec(s)?.[1] ?? ''
const strings = (s: string) => [...s.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join('')

// SpreadsheetML stores dates as days since the workbook epoch, distinguished from numbers by the cell style.
function sheet(files: Map<string, Uint8Array>) {
  const xml = (name: string) => new TextDecoder().decode(files.get('xl/' + name))
  const shared = [...xml('sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => strings(m[1]))
  const styles = xml('styles.xml')
  const formats = new Set([...styles.matchAll(/<numFmt\b[^>]+>/g)].flatMap(([tag]) =>
    /[yd]/i.test(attr(tag, 'formatCode').replace(/"[^"]*"|\[[^\]]*\]/g, '')) ? [attr(tag, 'numFmtId')] : []))
  const dates = [...(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '').matchAll(/<xf\b[^>]+>/g)].map(([tag]) => {
    const id = attr(tag, 'numFmtId')
    return formats.has(id) || (+id >= 14 && +id <= 17) || +id === 22 || (+id >= 27 && +id <= 36) || (+id >= 50 && +id <= 58)
  })
  const book = xml('workbook.xml')
  const epoch = /date1904="(1|true)"/.test(book) ? 24107 : 25569
  const rel = new Map([...xml('_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]+>/g)].map(([tag]) => [attr(tag, 'Id'), attr(tag, 'Target').replace(/^\/?xl\//, '')]))
  const sheets = [...book.matchAll(/<sheet\b[^>]+>/g)].map(([tag]) => rel.get(attr(tag, 'r:id')))
  const fallback = [...files.keys()].filter((s) => s.startsWith('xl/worksheets/')).sort().map((s) => s.slice(3))
  let cells = 0
  for (const path of new Set([...sheets, ...fallback])) {
    if (!path) continue
    const rows: string[][] = []
    for (const [, body] of xml(path).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row: string[] = []
      for (const [, attrs, content = ''] of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(attrs, 'r').replace(/\d/g, '')
        const col = ref ? [...ref].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length
        if (col < 0 || col >= 16384 || (cells += Math.max(1, col + 1 - row.length)) > 2000000) throw Error(tooBig)
        const type = attr(attrs, 't')
        let v = unescapeXml(/<v>([^<]*)<\/v>/.exec(content)?.[1] ?? '')
        if (type === 's') v = shared[+v] ?? ''
        else if (type === 'inlineStr') v = strings(content)
        else if (v && dates[+attr(attrs, 's')] && (!type || type === 'n')) {
          v = new Date(Math.round((+v - epoch) * 86400000)).toISOString().slice(0, +v % 1 ? 16 : 10)
        }
        row[col] = v
      }
      if (row.some(Boolean)) rows.push(row)
    }
    if (rows.length) return csvOf(rows)
  }
  throw Error('No rows were found in this spreadsheet.')
}

async function expand(name: string, bytes: Uint8Array, depth: number, budget: Budget): Promise<ImportFile[]> {
  const excel = /\.xlsx$/i.test(name)
  if (!excel && !/\.zip$/i.test(name) && !(bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4)) return [{ name, text: textOf(bytes) }]
  if (!excel && depth > 1) throw Error('Open the inner ZIP and choose its files.')
  const files = await unpack(bytes, budget, excel)
  if (excel) return [{ name: name.replace(/\.xlsx$/i, '.csv'), text: sheet(files) }]
  const result: ImportFile[] = []
  for (const [path, data] of files) {
    const base = path.split('/').pop()!.replace(/ [a-f0-9]{32}(?=\.)/i, '')
    for (const f of await expand(base, data, depth + 1, budget)) {
      if (/\.(md|markdown)$/i.test(f.name) && !/^\s*[-*+] \[[ xX]\]/m.test(f.text)) continue
      result.push(f)
    }
  }
  return result
}

/** Unpack the selection together, counting nested archives against the same size limit. */
export async function openFiles(picked: { name: string; size: number; arrayBuffer(): Promise<ArrayBufferLike> }[]) {
  const budget = { bytes: 2 * IMPORT_BYTES, entries: 10000 }
  const result: ImportFile[] = []
  for (const f of picked) {
    if (f.size > IMPORT_BYTES) throw Error(`${f.name} is too big to be a list of tasks.`)
    try {
      const files = await expand(f.name, new Uint8Array(await f.arrayBuffer()), 0, budget)
      result.push(...files)
    } catch (e) {
      if (e instanceof Error && /^(The files|Open the inner|No rows)/.test(e.message)) throw e
      throw Error(broken)
    }
  }
  if (picked.length && !result.length) throw Error('No task files were found inside.')
  return result
}
