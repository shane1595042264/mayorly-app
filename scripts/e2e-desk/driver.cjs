const pause = (ms) => new Promise((ok) => setTimeout(ok, ms))
class Driver {
  constructor(win) {
    this.win = win; this.page = win.webContents; this.keys = []; this.errors = []; this.held = new Set()
    this.page.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) this.errors.push(e.message) })
    this.page.on('render-process-gone', (_e, d) => this.errors.push(`renderer gone: ${d.reason}`))
  }
  read(code) { return this.page.executeJavaScript(`(() => { ${code.startsWith('return ') ? code : `return (${code})`} })()`) }
  state() { return this.read('window.__mayorly.state()') }
  setup(action) { return this.read(`window.__mayorly.dispatch(${JSON.stringify(action)})`).then(() => this.frame()) }
  frame() { return this.read('new Promise(ok => requestAnimationFrame(() => ok(true)))') }
  async until(expected, fn, ms = 6000) {
    const start = Date.now(); let got
    do { got = await fn(); if (got) return got; await pause(20) } while (Date.now() - start < ms)
    const e = Error(expected); e.expected = expected; e.found = await this.describe(); throw e
  }
  check(ok, expected, found) { if (!ok) { const e = Error(expected); e.expected = expected; e.found = JSON.stringify(found); throw e } }
  async healthy() {
    this.check(!this.errors.length, 'no console error, uncaught exception or renderer crash', this.errors)
    this.check(!await this.read('!!document.querySelector(".broke") || document.body.innerText.includes("This part broke")'), 'no crash card', await this.describe())
  }
  async describe() { return this.read('JSON.stringify({screen: innerWidth + "x" + innerHeight + " at " + devicePixelRatio, text: document.body.innerText.slice(-1800), focus: document.activeElement?.outerHTML.slice(0,250), desk: window.__mayorly?.state().desk})') }
  async send(type, combo) {
    const parts = combo.split('+'); let key = parts.pop()
    const names = { Shift: 'shift', Alt: 'alt', Cmd: 'meta', Ctrl: 'control' }
    const modifiers = [...new Set([...this.held].map((k) => names[k]).filter(Boolean).concat(parts.map((k) => names[k])))]
    if (/^[A-Z]$/.test(key)) modifiers.push('shift')
    const code = { Space: 'Space', ArrowDown: 'Down', ArrowUp: 'Up', ArrowLeft: 'Left', ArrowRight: 'Right' }[key] || (/^[a-z]$/i.test(key) ? key.toUpperCase() : key)
    this.page.sendInputEvent({ type, keyCode: code, modifiers })
    if (type === 'keyDown' && (key.length === 1 || key === 'Enter' || key === 'Space') && !modifiers.some((x) => ['alt', 'meta', 'control'].includes(x))) this.page.sendInputEvent({ type: 'char', keyCode: key === 'Enter' ? '\r' : key === 'Space' ? ' ' : key, modifiers })
    await this.frame()
  }
  async press(key) {
    this.keys.push(key)
    await this.send('keyDown', key); await this.send('keyUp', key)
    // A combo releases its modifier as a person does, so Alt+Q commits the highlighted task.
    for (const mod of key.split('+').slice(0, -1).reverse()) if (!this.held.has(mod)) await this.send('keyUp', mod)
  }
  async hold(key) { this.keys.push(`hold ${key}`); this.held.add(key); await this.send('keyDown', key) }
  async release(key) { this.keys.push(`release ${key}`); this.held.delete(key); await this.send('keyUp', key) }
  async replace(text) { await this.press('End'); await this.press('Shift+Home'); await this.press('Backspace'); await this.type(text) }
  async type(text) { this.keys.push(`type ${JSON.stringify(text)}`); for (const c of text) { await this.send('keyDown', c); await this.send('keyUp', c) } }
  visible(selector) { return this.read(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(e => e.checkVisibility() && e.getBoundingClientRect().width > 0)`) }
  see(text, selector = 'body') { return this.until(`visible ${JSON.stringify(text)} in ${selector}`, () => this.read(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(e => e.checkVisibility() && e.innerText.includes(${JSON.stringify(text)}))`)) }
  gone(selector) { return this.until(`${selector} is gone`, async () => !await this.visible(selector)) }
  async click(selector) {
    this.keys.push(`click ${selector}`)
    const js = selector.startsWith('text=') ? `Array.from(document.querySelectorAll('button,[role="button"]')).find(e => e.checkVisibility() && e.textContent.trim() === ${JSON.stringify(selector.slice(5))})` : `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e => e.checkVisibility())`
    await this.until(`clickable ${selector}`, () => this.read(`!!(${js})`))
    let previous; await this.until(`stable ${selector}`, async () => {const rect=await this.read(`(() => { const e=${js}; e.scrollIntoView({block:'center',behavior:'instant'}); const r=e.getBoundingClientRect(); return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)] })()`); const stable=JSON.stringify(rect)===previous; previous=JSON.stringify(rect); return stable });
    // Where a person's click would land. Something else may lie over it, which then is what is wrong.
    const aim = () => this.read(`(() => { const e = ${js}; if (!e) return { over: 'it is gone' }; const r = e.getBoundingClientRect(); const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2); const hit = document.elementFromPoint(x, y); return { x, y, over: hit && (e.contains(hit) || hit.contains(e) || hit.closest('label')?.control === e) ? '' : hit ? hit.tagName.toLowerCase() + '.' + String(hit.className.baseVal ?? hit.className).split(' ').join('.') + ' "' + hit.textContent.slice(0, 40) + '"' : 'nothing, it is off the screen' } })()`)
    let at
    for (const end = Date.now() + 2000; (at = await aim()).over && Date.now() < end;) await pause(40)
    this.check(!at.over, `${selector} free to press`, `${at.over} lies over it at ${at.x}, ${at.y}`)
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) this.page.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 })
    await this.frame()
  }
  async deck(tab = 'Flow') {
    if (!await this.visible('.deck')) await this.press('Alt+m')
    await this.until('deck tabs visible', () => this.visible('.tabs'))
    const n = await this.read(`Array.from(document.querySelectorAll('.tabs [role="tab"]')).find(e=>e.textContent.includes(${JSON.stringify(tab)}))?.querySelector('.tab-n')?.textContent`)
    this.check(!!n, `a numbered ${tab} tab`, n); await this.press(n)
    await this.until(`${tab} tab selected`, () => this.read(`document.querySelector('.deck-body')?.dataset.tab === ${JSON.stringify(tab)}`))
  }
  async start(title) { await this.press('Alt+f'); await this.until('find cursor', () => this.read('document.activeElement?.tagName === "INPUT"')); await this.type(title); await this.press('Enter'); await this.until(`${title} on the desk`, async () => { const s = await this.state(); return s.entries.find(e => e.id === s.desk.block?.entryId)?.title.includes(title) }); await this.gone('.find'); }
  async past(kind, id, duration) {
    const s = await this.state(), end = await this.read('Date.now() - 10*86400000');
    const sittingId='desk-past-sitting-'+kind; s.sittings.push({id:sittingId,startedAt:end-duration,endedAt:end,tomatoMs:s.settings.focusMin*60000,focusMs:kind==='focus'?duration:0,tomatoes:0,tokens:0});
    s.segments.push({id: 'desk-past-'+kind, sittingId, kind, ledgerId: kind==='focus' ? s.entries.find(e=>e.id===id).ledgerId : null, entryId: kind==='focus' ? id : null, ...(kind==='leisure' ? {leisureId:id} : {}), start:end-duration, end, tomatoMs:s.settings.focusMin*60000});
    await this.setup({type:'sync/replace',state:s});
  }
  async picked() { return this.read('document.querySelector(".flow-list .is-selected")?.getAttribute("data-row")') }
}
module.exports = { Driver }
