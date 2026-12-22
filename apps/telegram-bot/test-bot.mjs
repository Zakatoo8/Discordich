import { Agent } from 'node:https'
import { Bot, InlineKeyboard } from 'grammy'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { parse } from 'dotenv'

const config=parse(readFileSync(process.argv[2]||'.env.telegram-test'))
const owner=config.TELEGRAM_TEST_USER_ID
if((!config.TELEGRAM_TEST_TOKEN||!/^\d+$/.test(owner)))throw Error('Missing test bot credentials')

const proxy=config.TELEGRAM_PROXY||''
const agent=new Agent({keepAlive:true,proxyEnv:proxy?{HTTPS_PROXY:proxy,NO_PROXY:''}:undefined})
const bot=new Bot(config.TELEGRAM_TEST_TOKEN,{client:{timeoutSeconds:25,baseFetchConfig:{agent}}})
const db=new DatabaseSync('.telegram-test.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS welcome(chat TEXT PRIMARY KEY, message INTEGER NOT NULL)')
bot.use((ctx,next)=>ctx.chat?.type==='private'&&String(ctx.from?.id)===owner?next():undefined)
bot.command('start',async ctx=>{
 const chat=String(ctx.chat.id)
 const old=db.prepare('SELECT message FROM welcome WHERE chat=?').get(chat)
 const text='Добро пожаловать в Discordich! Список команд — /help.'
 const options={}
 if(config.TEST_APP_URL?.startsWith('https://'))options.reply_markup=new InlineKeyboard().webApp('Открыть Mini App',config.TEST_APP_URL)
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
bot.command('help',ctx=>ctx.reply('/start — приветствие\n/id — мой ID\n/help — команды'))

 bot.catch(()=>console.error('Command failed'))
 const status={state:'connecting',proxy:proxy?new URL(proxy).origin:null,lastAttempt:null,lastError:null,lastPoll:null,commands:0,replies:0,filtered:0}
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
