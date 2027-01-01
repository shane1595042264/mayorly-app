module.exports=[
  // MAYOR-197, 201, 206. Mode groups carry the page's own letter hints.
  {id:20,name:'The AI team modes light by key, all Works lights none and explains why, picking a mode counts again',async run(p){
    const s=await p.state();await p.setup({type:'settings/update',patch:{team:{...s.settings.team,on:true}}});await p.deck('AI')
    const group='[role="radiogroup"][aria-label="Mode"]'
    await p.until('team mode key shown',()=>p.read(`!!document.querySelector('${group}')?.getAttribute('aria-keyshortcuts')`))
    const key=await p.read(`document.querySelector('${group}').getAttribute('aria-keyshortcuts')`)
    for(const [mode,title] of [['wolf','Leader lone wolf'],['sweatshop','Sweatshop'],['balanced','Balanced']]){
      await p.press(key);await p.until(`${mode} selected by its key`,async()=>(await p.state()).settings.team.auto===mode)
      await p.see(title,`${group} [aria-checked="true"]`)
    }
    const works='[role="radiogroup"][aria-label^="Whether"]'
    const keys=await p.read(`Array.from(document.querySelectorAll('${works}')).map(e=>e.getAttribute('aria-keyshortcuts'))`)
    p.check(keys.length>0,'demo teammates can take work',keys)
    for(const k of keys) await p.press(k)
    await p.until('no automatic mode lit after all available teammates set by hand',()=>p.read(`!document.querySelector('${group} [aria-checked="true"]')`))
    await p.see('set by you','.ai-team')
    await p.see('so no mode counts just now','.ai-team')
    await p.press(key);await p.until('picking a mode restores automatic work',async()=>{const s=await p.state();return s.settings.team.work.chatgpt==='auto'})
    await p.until('one mode lit again',()=>p.read(`document.querySelectorAll('${group} [aria-checked="true"]').length===1`))
  }},
]
