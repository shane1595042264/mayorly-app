// Mac browsers often say Intel on Apple silicon too. Use the architecture hint when it is available.
export function download(agent: string, architecture = '') {
  if (/Android|CrOS|iPhone|iPad|iPod|Mobile/i.test(agent)) return null
  if (/Windows/i.test(agent)) return { name: 'Windows', file: 'windows' }
  if (/Mac/i.test(agent)) return { name: 'Mac', file: architecture === 'x86' ? 'mac-intel' : 'mac' }
  if (/Linux/i.test(agent)) return { name: 'Linux', file: /arm|aarch64/i.test(architecture || agent) ? 'linux-arm' : 'linux' }
  return null
}
