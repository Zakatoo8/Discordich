import { Agent } from 'node:https'
import { Bot, InlineKeyboard } from 'grammy'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { parse } from 'dotenv'

const local=process.argv.includes('--local')
const config=local?{}:parse(readFileSync(process.argv[2]||'.env.telegram-test'))
const owner=local?'123456':config.TELEGRAM_TEST_USER_ID
if(!local&&(!config.TELEGRAM_TEST_TOKEN||!/^\d+$/.test(owner)))throw Error('Missing test bot credentials')
const info={id:12345,is_bot:true,username:'discordich_demo_bot',first_name:'Discordich',can_join_groups:false,can_read_all_group_messages:false,supports_inline_queries:false}
const proxy='http://127.0.0.1:10809'
const agent=new Agent({keepAlive:true,proxyEnv:{HTTPS_PROXY:proxy,NO_PROXY:''}})
const bot=new Bot(local?'12345:local':config.TELEGRAM_TEST_TOKEN,local?{botInfo:info}:{client:{timeoutSeconds:25,baseFetchConfig:{agent}}})
const db=new DatabaseSync(local?':memory:':'.telegram-test.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS welcome(chat TEXT PRIMARY KEY, message INTEGER NOT NULL)')
bot.use((ctx,next)=>ctx.chat?.type==='private'&&String(ctx.from?.id)===owner?next():undefined)
bot.command('start',async ctx=>{
 const chat=String(ctx.chat.id)
 const old=db.prepare('SELECT message FROM welcome WHERE chat=?').get(chat)
 const text='Добро пожаловать в Discordich! Это тестовый бот. Список команд — /help.'
 const options={}
 if(local)options.reply_markup=new InlineKeyboard().url('Открыть Mini App','http://127.0.0.1:3207/')
 else if(config.TEST_APP_URL?.startsWith('https://'))options.reply_markup=new InlineKeyboard().webApp('Открыть Mini App',config.TEST_APP_URL)
 if(old){
  await ctx.deleteMessage().catch(()=>{})
  try{await ctx.api.editMessageText(ctx.chat.id,old.message,text,options);return}
  catch(e){
   if(/message is not modified/i.test(e.description))return
   if(!/message to edit not found|message can't be edited/i.test(e.description))throw e
  }
 }
 const sent=await ctx.reply(text,options)
 db.prepare('INSERT OR REPLACE INTO welcome VALUES (?,?)').run(chat,sent.message_id)
})
bot.command('id',ctx=>ctx.reply('Telegram ID: '+ctx.from.id))
bot.command('help',ctx=>ctx.reply('/start — открыть панель\n/id — мой ID\n/help — команды'))
if(!local){
 bot.catch(()=>console.error('Command failed'))
 const status={state:'connecting',proxy,lastAttempt:null,lastError:null,lastPoll:null,commands:0,replies:0,filtered:0}
 createServer((req,res)=>{
   res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
   res.end(JSON.stringify({...status,state:status.state==='online'&&Date.now()-status.lastPoll.getTime()>30000?'stale':status.state}))
 }).listen(3209,'127.0.0.1')
 bot.api.config.use(async(prev,method,payload,signal)=>{
   try{
     status.lastAttempt=new Date();const result=await prev(method,payload,signal)
     if(method==='getUpdates'&&result.ok){
       status.lastPoll=new Date()
       status.state='online';status.lastError=null
       for(const u of result.result){
         if(u.message?.chat.type==='private'&&String(u.message?.from?.id)===owner)status.commands++
         else status.filtered++
       }
     }
     if(result.ok&&['sendMessage','editMessageText'].includes(method))status.replies++
     return result
   }catch(e){status.state='retrying';status.lastError=e.error?.code||e.error_code||e.name;throw e}
 })
 for(;;){
   try{
     const hook=await bot.api.getWebhookInfo()
     if(hook.url){status.state='webhook active';break}
     await bot.start({timeout:5,allowed_updates:['message'],onStart:me=>console.log('@'+me.username)})
     break
   }catch(e){
     if([401,409].includes(e.error_code)){status.state='stopped '+e.error_code;break}
     status.state='retrying';status.lastError=e.error?.code||e.error_code||e.name
     await new Promise(r=>setTimeout(r,Math.max(5,e.parameters?.retry_after||0)*1000))
   }
 }
}else{
 let seq=0,queue=Promise.resolve()
 const messages=new Map()
 bot.api.config.use(async(_,method,p)=>{
  if(method==='deleteMessage'){messages.delete(p.message_id);return {ok:true,result:true}}
  if(!['sendMessage','editMessageText'].includes(method))throw Error('Network disabled')
  const message_id=p.message_id??++seq
  messages.set(message_id,{text:p.text,link:!!p.reply_markup})
  return {ok:true,result:{message_id}}
 })
 createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'")
  if(req.url==='/'&&req.method==='GET'){
   res.setHeader('Content-Type','text/html; charset=utf-8')
   return res.end(readFileSync(new URL('./test-chat.html',import.meta.url)))
  }
  if(req.method!=='POST'||req.headers.origin!=='http://127.0.0.1:3208'||!/^\/(start|help|id)$/.test(req.url)){res.writeHead(404);return res.end()}
  queue=queue.then(async()=>{
   const text=req.url,id=++seq
   messages.set(id,{text,user:true})
   await bot.handleUpdate({update_id:id,message:{message_id:id,date:Math.floor(Date.now()/1000),chat:{type:'private',id:+owner},from:{id:+owner,is_bot:false,first_name:'Тест'},text,entities:[{type:'bot_command',offset:0,length:text.length}]}})
   res.setHeader('Content-Type','application/json')
   res.end(JSON.stringify([...messages.values()].slice(-30)))
  }).catch(()=>{res.writeHead(500);res.end()})
 }).listen(3208,'127.0.0.1',()=>console.log('http://127.0.0.1:3208'))
}
