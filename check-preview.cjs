const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:'msedge'})
 try{
  const page=await browser.newPage({viewport:{width:360,height:640}})
  page.setDefaultTimeout(9000)
  const errors=[]
  page.on('pageerror',()=>errors.push('browser error'))
  await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort())
  const snapshot=()=>page.waitForResponse(r=>r.url().includes('/api/live?')&&r.status()===200).then(r=>r.json())
  const first=snapshot()
  await page.goto('http://127.0.0.1:3207')
  const s=await first
  const l=q=>page.locator(q)
  const nav=i=>l('nav button').nth(i).click()
  assert(s.online,'Discord unavailable')
  await l('.metric').first().waitFor()
  assert.equal(await l('.metric b').first().innerText(),String(s.discord.length))
  assert.equal(await l('h1').innerText(),s.guildName)
  assert.equal(await l('.metric b').nth(1).innerText(),String(new Set(s.sessions.map(x=>x.discordUserId)).size))
  await nav(1)
  await l('.member-row').first().waitFor()
  assert.equal(await l('.member-row').count(),s.discord.length)
  await l('.member-row button').first().click()
  await l('dialog').waitFor()
  await page.keyboard.press('Escape')
  await l('.search input').fill('zzzz-unmatched-987654321')
  await l('.empty').waitFor()
  await l('.search input').fill('')
  await l('.segmented button').first().click()
  assert.equal(await l('.member-row').count(),s.members.length-s.discord.length)
  await nav(2)
  assert.equal(await l('.service').count(),2)
  assert.equal(await l('input[type=checkbox]').count(),0)
  await nav(3)
  await l('.chart,.panel .empty').first().waitFor()
  for(const [i,d] of [1,7,30,90].entries()){
   const response=snapshot()
   await l('.periods button').nth(i).click()
   const data=await response
   if(data.historyAvailable){
    assert.equal(data.activity.days,d)
    assert.equal(data.activity.step*data.activity.counts.length,d*86400000)
    if(data.activity.counts.every(n=>n===0))await page.getByText('Нет сообщений за выбранный период').waitFor()
   }
  }
  for(const [width,height] of [[320,350],[390,844],[740,320]]){
   await page.setViewportSize({width,height})
   for(let i=0;i<4;i++){
    await nav(i)
    assert(await l('.viewport').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
   }
  }
  assert.equal(errors.length,0)
  console.log('Live UI verified. Discord members:',s.discord.length,'Voice:',s.sessions.length,'Telegram chats:',s.members.length-s.discord.length)
 }finally{await browser.close()}
})().catch(err=>{console.error(err.name,err.stack.split('\n').filter(l=>l.includes('check-preview.cjs')).join(' '));process.exitCode=1})
