module.exports = [
  // MAYOR-187. The desktop has Immersive darkness, not a theme switch.
  {id:16,name:'Settings search finds snooze, dark and sound, and a changed switch stays changed',async run(p){
    await p.deck('Settings')
    for(const [word,label] of [['snooze','Reminders'],['dark','Immersive'],['sound','Sound']]){
      await p.click('.settings-search input'); await p.replace(word)
      await p.until(`search finds ${label} for ${word}`,()=>p.read(`document.querySelector('.settings-search-results')?.innerText.toLowerCase().includes(${JSON.stringify(label.toLowerCase())})`))
    }
    await p.click('.settings-search input'); await p.replace('Sound cues'); await p.press('Enter'); await p.until('sound row revealed',()=>p.visible('.setting-flash'))
    // Its glow is gone after two seconds, sooner than a slow machine has come to it.
    await p.read(`document.querySelector('.setting-flash input[type="checkbox"]').setAttribute('data-found', 'sound')`)

    const before=(await p.state()).settings.sound;await p.click('[data-found="sound"]');await p.until('sound setting changed',async()=>(await p.state()).settings.sound!==before)
    await p.press('Alt+m');await p.until('deck closed',async()=>!await p.visible('.deck'));await p.deck('Settings');p.check((await p.state()).settings.sound!==before,'changed sound holds after reopen',(await p.state()).settings.sound); await p.until('reopened checkbox shows saved value',()=>p.read(`Array.from(document.querySelectorAll('label.check')).some(e=>e.textContent.trim()==='Sound cues' && e.querySelector('input').checked===${!before})`))
  }},
  {id:17,name:'Do anything sets a named choice, runs a command and answers a typed request',async run(p){
    const s=await p.state();await p.setup({type:'settings/update',patch:{hudSide:'right'}})
    await p.press('Alt+k');await p.until('palette input ready',()=>p.read('document.activeElement?.id==="palette-input"'));await p.replace('bottom left');await p.press('Enter');await p.until('named choice set',async()=>(await p.state()).settings.hudSide==='left')
    if(await p.visible('.palette')){await p.press('Escape');await p.gone('.palette')}
    await p.press('Alt+k');await p.until('palette input ready',()=>p.read('document.activeElement?.id==="palette-input"'));await p.replace('Open Flow');await p.press('Enter');await p.until('command opened Flow',()=>p.visible('.flow'));await p.gone('.palette')
    await p.press('Alt+k');await p.until('palette input ready',()=>p.read('document.activeElement?.id==="palette-input"'));await p.replace("what's on");await p.press('Enter');await p.until('typed request answered',()=>p.visible('.palette-told p'))
    await p.see('Fix the kitchen tap','.palette-told p'); await p.see('minutes left','.palette-told p')
  }},
]
