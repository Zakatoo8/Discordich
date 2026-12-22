const {chromium}=require('playwright'),next=require('./apps/telegram-mini-app/node_modules/next'),http=require('http'),assert=require('assert')
;(async()=>{
 const app=next({dev:process.argv.includes('--dev'),dir:process.cwd()+'/apps/telegram-mini-app',hostname:'127.0.0.1',port:3218})
 await app.prepare()
 const server=http.createServer(app.getRequestHandler())
 await new Promise(r=>server.listen(3218,'127.0.0.1',r))
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
 const p=await browser.newPage({viewport:{width:390,height:844}})
 p.setDefaultTimeout(15000);p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 let puts=0;const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const data={'/auth/telegram':{token:'test'},'/me':{id:'demo',roles:[{role:{key:'admin',permissions:['bridge.manage']}}]},'/members':[{id:'1',links:[{platform:'TELEGRAM',username:'tanya',platformId:'32'}],roles:[],bans:[]}],'/discord/members':[{discordUserId:'4',username:'alex'}],'/voice/current':[{discordUserId:'4',channelId:'7'}],'/voice/summary':{totalSessions:1,leaderboard:[]},'/games/summary':{games:[]},'/messages':[{id:'1',authorName:'Татьяна',content:'Сегодня собираемся в восемь?',createdAt:new Date().toISOString()}],'/bridge/config':[]}
 await p.route('**/*',r=>{
 const url=new URL(r.request().url())
 if(url.hostname!=='127.0.0.1')return r.fulfill({body:'',contentType:'application/javascript'})
 if(url.pathname==='/api/messages/activity'){
 const days=Number(url.searchParams.get('days'))
 return r.fulfill({json:{days,start:Date.now()-days*86400000,step:86400000,counts:Array.from({length:days},(_,i)=>days===30?i:0)}})
 }
 if(r.request().method()==='PUT'){puts++;return r.fulfill({json:r.request().postDataJSON()})}
 if(url.pathname.startsWith('/api/'))return r.fulfill({json:data[url.pathname.slice(4)]??[]})
 return r.continue()
 })
 await p.addInitScript(()=>window.Telegram={WebApp:{initData:'test',ready(){},expand(){}}})
 await p.goto('http://127.0.0.1:3218')
 await p.locator('.activity').waitFor()
 for(let i=0;i<6;i++){
 await p.locator('.themes button').nth(i).click()
 await p.screenshot({path:'theme-'+i+'.png'})
 }
 await p.reload()
 await p.locator('main[data-theme="5"] .activity').waitFor()
 const click=async name=>p.getByRole('button',{name,exact:true}).click()
 const close=async()=>click('Закрыть')
 for(const v of ['Роли','Модерация']){await p.getByText(v,{exact:true}).click();await p.locator('dialog').waitFor();await close()}
 await click('Настроить шапку')
 await p.locator('form input:not([type])').fill('Discordich')
 await p.locator('input[type=file]').setInputFiles('theme-0.png')
 await p.locator('form img').waitFor()
 await click('Сохранить')
 await p.reload()
 await p.locator('h1:has-text("Discordich")').waitFor()
 await p.locator('.server-logo img').waitFor()
 await p.locator('nav button').nth(1).click()
 await click('+ Добавить');await close()
 await p.locator('[aria-label^="Меню Telegram"]').first().click();await close()
 await click('Модераторы');await p.locator('.empty').waitFor();await click('Все')
 await click('Discord');await p.locator('[aria-label^="Меню Discord"]').first().click();await close()
 await p.locator('nav button').nth(3).click()
 await p.getByText('Нет сообщений за выбранный период').waitFor()
 assert.equal(await p.locator('.panel svg').count(),0)
 await click('30 дней');await p.locator('.panel svg').waitFor()
 for(const width of [320,390,768]){
 await p.setViewportSize({width,height:810})
 for(const i of [0,1,2,3]){
 await p.locator('nav button').nth(i).click()
 if(i===1){await p.getByText('Discord',{exact:true}).click();await p.getByText('alex',{exact:true}).waitFor();await p.locator('input').fill('xyz');await p.locator('.empty').waitFor();await p.locator('input').fill('')}
 if(i===2){await click('Настроить интеграцию');assert.equal(await p.locator('input').count(),2);if(width===320){assert.equal(puts,0);await p.locator('input').first().click();await p.locator('dialog [role=status]').getByText('Настройка интеграции сохранена',{exact:true}).or(p.locator('dialog [role=status]').filter({hasText:'сохранена'})).first().waitFor();assert.equal(puts,1)}await close()}
 if(i===3)await p.getByText('90 дней',{exact:true}).click()
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+i)
 }}
 if(process.argv.includes('--dev'))console.log('Dev indicator:',await p.locator('nextjs-portal').allTextContents().then(a=>a.map(t=>t.slice(-80))))
 assert.deepEqual(errors,[])
 const sheet=await browser.newPage({viewport:{width:1210,height:1718}})
 const pics=Array.from({length:6},(_,i)=>'<img style="border-radius:22px" src="data:image/png;base64,'+require('fs').readFileSync('theme-'+i+'.png','base64')+'">')
 await sheet.setContent('<body style="background:#070813;margin:10px;display:grid;grid-template-columns:repeat(3,390px);gap:10px">'+pics.join(''))
 await sheet.screenshot({path:'themes.png'})
 console.log('UI OK')
 }finally{await browser.close();server.close();await app.close()}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})
