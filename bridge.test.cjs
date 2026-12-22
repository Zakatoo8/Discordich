const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm')
const {createRequire}=require('node:module')
for(const name of ['telegram','discord']){
 test(name+' bridge respects route settings and channel',async()=>{
  const tg=name==='telegram'
  const file=require.resolve('./apps/'+name+'-bot/src/index.ts')
  const local=createRequire(file),handlers={},calls=[]
  let enabled=false
  class FakeBot {
   on(event,handler){handlers[event]=handler}
   once(){} command(name,callback){handlers[name]=callback} catch(){} start(){} login(){}
  }
  let welcome
  class MemoryDb {
   telegramWelcome={findUnique:()=>welcome,upsert:({create})=>{welcome=create}}
   accountLink={findFirst:()=>({userId:'a'})}
   ban={findFirst:()=>null}
   guildConfig={findFirst:({where})=>{
    assert.equal(where.platform,name.toUpperCase())
    return {bridgeEnabled:enabled}
   }}
  }
  const modules={
   'dotenv/config':{},
   '@prisma/client':{...local('@prisma/client'),PrismaClient:MemoryDb},
   [tg?'grammy':'discord.js']:tg?{...local('grammy'),Bot:FakeBot}:{...local('discord.js'),Client:FakeBot}
  }
  const env={TELEGRAM_BOT_TOKEN:'test',DISCORD_BOT_TOKEN:'test',TELEGRAM_CHAT_ID:'123',DISCORD_BRIDGE_CHANNEL_ID:'456'}
  const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  await vm.runInNewContext('(async()=>{'+source+'})()',{
   exports:{},require:key=>modules[key],process:{env,on(){}},AbortSignal,
   fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return {ok:true}}
  })
  if(tg){
   let replies=0,deletes=0,edits=0
   const ctx={from:{id:123,first_name:'A'},chat:{type:'private',id:123},
     deleteMessage:()=>deletes++,reply:(text,opts)=>{
       assert.equal(opts.reply_markup.inline_keyboard[0][0].web_app.url,'http://localhost:3000')
       return {message_id:++replies}
     },api:{editMessageText:(chat,id,text,opts)=>{
       assert.equal(chat,123);assert.equal(id,1)
       assert.ok(opts.reply_markup.inline_keyboard[0][0].web_app)
       edits++
       if(edits===2)throw {description:'Bad Request: message is not modified'}
       if(edits===3)throw {description:'Bad Request: message to edit not found'}
     }}}
   for(let i=0;i<3;i++)await handlers.start(ctx)
   assert.deepEqual([replies,deletes,edits],[1,2,2])
   await handlers.start(ctx)
   assert.deepEqual([replies,deletes,edits,welcome.messageId],[2,3,3,2])
  }
  const run=wrong=>tg?handlers['message:text']({from:{id:1,first_name:'test'},chat:{type:'group',id:wrong?0:123},message:{message_id:7,text:'sample',date:100}})
    :handlers[local('discord.js').Events.MessageCreate]({author:{id:'1',username:'test'},guild:{name:'sample'},channelId:wrong?'0':'456',channel:{},id:'7',content:'sample',createdAt:new Date()})
  await run(false)
  assert.equal(calls.length,1)
  assert.ok(calls[0].url.endsWith('/internal/messages'))
  enabled=true
  await run(true)
  assert.ok(calls.every(c=>c.url.endsWith('/internal/messages')))
  calls.length=0
  await run(false)
  assert.equal(calls.length,2)
  assert.ok(calls[0].url.endsWith('/internal/messages'))
  if(tg)assert.deepEqual(calls[1].body.allowed_mentions.parse,[])
  else assert.equal(calls[1].body.chat_id,'123')
 })
}
