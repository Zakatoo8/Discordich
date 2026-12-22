const {chromium}=require('playwright'),assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({channel:'msedge'})
try{
const p=await browser.newPage({viewport:{width:360,height:640},hasTouch:true})
p.setDefaultTimeout(4500)
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
await p.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort())
await p.goto('http://127.0.0.1:3207')
const l=s=>p.locator(s),nav=i=>l('nav button').nth(i).click()
await l('.demo').waitFor()
await l('.activity').first().waitFor()
for(let i=0;i<6;i++){
 await l('.themes button').nth(i).click()
 await l('main[data-theme="'+i+'"]').waitFor()
}
const gear=l('.icon-button')
await gear.focus()
await p.keyboard.press('Enter')
await l('dialog').waitFor()
await p.keyboard.press('Tab')
assert(await l('dialog input').first().evaluate(e=>e===document.activeElement))
await p.keyboard.press('Tab')
assert(await l('.upload input').evaluate(e=>e===document.activeElement))
await p.keyboard.press('Escape')
assert(await gear.evaluate(e=>e===document.activeElement))
await nav(3)
const graph=l('.graph')
await graph.waitFor()
for(const [i,n] of [12,7,30,15].entries()){
 await l('.periods button').nth(i).click()
 await l('.graph[aria-valuemax="'+n+'"]').waitFor()
 await graph.focus()
 await p.keyboard.press('Home')
 assert.equal(await graph.getAttribute('aria-valuenow'),'1')
 await p.keyboard.press('ArrowRight')
 assert.equal(await graph.getAttribute('aria-valuenow'),'2')
 await graph.tap({position:{x:1,y:20}})
 assert.equal(await graph.getAttribute('aria-valuenow'),'1')
 await graph.hover({position:{x:125,y:50}})
 assert(Number(await graph.getAttribute('aria-valuenow'))>1)
 assert.equal(await l('.graph i').count(),n)
 assert.equal(await l('.dates span').count(),4)
 if(i===1){await graph.evaluate(e=>e.scrollIntoView({block:'center'}));await p.screenshot({path:'stats-preview.png'})}
}
for(const [width,height] of [[320,350],[375,480],[740,320],[390,844]]){
 await p.setViewportSize({width,height})
 for(let i=0;i<4;i++){
 await nav(i)
 const last=l(['.activity','.member-row','.content button.primary','.two-col .panel'][i]).last()
 await last.waitFor()
 const info=await l('.viewport').evaluate(e=>{e.scrollTop=e.scrollHeight;return [e.clientWidth,e.scrollWidth]})
 assert(info[1]<=info[0]+1,'overflow '+width+' '+i+' '+info)
 const b=await last.boundingBox(),bar=await l('nav').boundingBox()
 assert(b.y+b.height<=bar.y+1,'overlap '+width+' '+i)
 if(i===1){await l('.member-row button').last().click();await l('dialog').waitFor();await p.keyboard.press('Escape')}
 if(i===2){await last.click();await l('dialog').waitFor();assert((await l('dialog').innerText()).includes('Демо'));await p.keyboard.press('Escape')}
 }
}
assert.deepEqual(errors,[])
console.log('OK')
}finally{await browser.close()}
})()
