module.exports = [
  // MAYOR-10, 12, 14, 20, 30.
  { id: 5, name: 'The swap menu browses without changing the desk, digits pick tiles and 0 is the couch', async run(p) {
    await p.setup({type:'leisure/add',title:'Read chapter seven'}); await p.start('Send the invoice'); const before = (await p.state()).desk.block
    await p.press('Alt+t'); await p.until('swap menu shown', () => p.visible('.plus'))
    for (const key of ['ArrowLeft','ArrowRight','ArrowDown','ArrowUp']) { await p.press(key); p.check(JSON.stringify((await p.state()).desk.block) === JSON.stringify(before), 'browsing leaves desk alone', (await p.state()).desk.block) }
    await p.press('Escape'); await p.gone('.plus'); p.check(JSON.stringify((await p.state()).desk.block) === JSON.stringify(before), 'cancel leaves desk alone', (await p.state()).desk.block)
    await p.press('Alt+t'); await p.press('0'); await p.see('Read chapter seven','.plus'); await p.press('1'); await p.press('Escape'); await p.gone('.plus')
    await p.until('couch tile selected the couch item',async()=>(await p.state()).desk.block?.kind==='leisure')
  }},
  // MAYOR-16.
  { id: 6, name: 'The deck opens by its key, each numbered tab opens, and Escape closes its sheet before the deck', async run(p) {
    await p.deck(); const tabs = await p.read('Array.from(document.querySelectorAll(".tabs [role=tab]")).map(e=>({name:e.id.slice(4),n:e.querySelector(".tab-n").textContent}))')
    for (const tab of tabs) { await p.press(tab.n); await p.until(`${tab.name} selected`, () => p.read(`document.querySelector('.deck-body')?.dataset.tab === ${JSON.stringify(tab.name)}`)) }
    await p.deck('Flow'); await p.press('j'); await p.press('Space'); await p.until('task sheet shown', () => p.visible('.row-sheet'))
    await p.press('Escape'); await p.gone('.row-sheet'); p.check(await p.visible('.deck'), 'deck stays after sheet closes', await p.describe())
    await p.press('Escape'); await p.gone('.deck')
  }},
  { id: 18, name: 'Immersive opens, Space pauses and Escape leaves it', async run(p) {
    await p.start('Send the invoice'); await p.press('Alt+Shift+z'); await p.until('immersive shown', () => p.visible('.immersive'))
    await p.press('Space'); await p.until('Space paused desk', async () => (await p.state()).desk.status === 'paused')
    await p.press('Escape'); await p.gone('.immersive')
  }},
]
