const { Client, GatewayIntentBits:I, ActivityType, PermissionFlagsBits:P }=require('discord.js')
const { DatabaseSync }=require('node:sqlite')
const { parse }=require('dotenv')
const fs=require('node:fs'), https=require('node:https')
const env=file=>fs.existsSync(file)?parse(fs.readFileSync(file)):{}
const cfg={...env('.env'),...env('.env.telegram-test'),...env('.env.live'),...process.env}
const guildId=cfg.DISCORD_GUILD_ID
const client=new Client({intents:[I.Guilds,I.GuildMembers,I.GuildVoiceStates,I.GuildPresences],rest:{timeout:12000,retries:1}})
const db=new DatabaseSync('.discordich-live.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS spans(guild TEXT, kind TEXT, uid TEXT, item TEXT, start INTEGER, stop INTEGER); CREATE INDEX IF NOT EXISTS history ON spans(guild,stop)')
const insert=db.prepare('INSERT INTO spans VALUES(?,?,?,?,?,?)')
const extend=db.prepare('UPDATE spans SET stop=? WHERE rowid=?')
const active=new Map()
let guild,ready=false,chat=null,chatAt=0,history=null,historyAt=0,channelName=null
let gateway='Подключение к Discord',telegram='Проверка Telegram'
const connected=()=>!!(ready&&client.isReady()&&guild?.available)
function current(){
 return [...guild.voiceStates.cache.values()].filter(v=>v.channelId&&!v.member?.user.bot)
}
function sample(){
 if(!connected()){active.clear();return}
 const now=Date.now(),seen=new Set()
 function mark(kind,id,item){
  const key=JSON.stringify([kind,id,item])
  seen.add(key)
  if(!active.has(key))active.set(key,insert.run(guildId,kind,id,item,now,now).lastInsertRowid)
  else extend.run(now,active.get(key))
 }
 for(const v of current())mark('voice',v.id,v.channelId)
 for(const p of guild.presences.cache.values())if(!p.user?.bot)for(const a of p.activities)if(a.type===ActivityType.Playing)mark('game',p.userId,a.name)
 for(const [key,row] of active)if(!seen.has(key)){extend.run(now,row);active.delete(key)}
}
async function loadMembers(){
 ready=false
 guild=client.guilds.cache.get(guildId)
 if(!guild){gateway='Сервер Discord не найден';return}
 try{
  await guild.members.fetch({withPresences:true,time:20000})
  ready=true
  gateway='Подключён'
  sample()
  console.log('Discord gateway ready:',guild.memberCount)
 }catch{gateway='Не удалось обновить список участников'}
}
client.on('clientReady',loadMembers)
client.on('shardDisconnect',()=>{active.clear();gateway='Соединение прервано';ready=false})
client.on('shardResume',loadMembers)
client.on('error',()=>{gateway='Ошибка Discord'})
client.on('voiceStateUpdate',(_,v)=>{if(v.guild.id===guildId)sample()})
client.on('presenceUpdate',(_,p)=>{if(p.guild?.id===guildId)sample()})
function connect(){
 if(!cfg.DISCORD_BOT_TOKEN||!guildId){gateway='Нет настроек Discord';return}
 client.login(cfg.DISCORD_BOT_TOKEN).catch(()=>{gateway='Нет доступа к Discord';setTimeout(connect,60000)})
}
connect()
setInterval(sample,10000)
setInterval(()=>{if(!ready&&client.isReady())loadMembers()},60000)
async function syncHistory(){
 try{
  const c=guild?.channels.cache.get(cfg.DISCORD_BRIDGE_CHANNEL_ID)
  if(!connected()||!c?.isTextBased()||!c.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.ReadMessageHistory]))throw Error()
  channelName=c.name
  const rows=[],since=Date.now()-90*86400000
  let before
  for(let page=0;page<50;page++){
   const batch=await c.messages.fetch({limit:100,before,cache:false})
   for(const m of batch.values())if(m.createdTimestamp>=since)rows.push({id:m.id,platform:'DISCORD',createdAt:m.createdTimestamp,authorName:m.author.globalName||m.author.username,content:m.content||(m.attachments.size?'Вложение':'Текст недоступен')})
   if(batch.size<100||batch.last().createdTimestamp<since)break
   before=batch.last().id
   if(page===49)throw Error()
  }
  history=rows;historyAt=Date.now()
 }catch{history=null}
 setTimeout(syncHistory,ready?30000:5000)
}
syncHistory()
const token=cfg.TELEGRAM_TEST_TOKEN||cfg.TELEGRAM_BOT_TOKEN
const owner=cfg.TELEGRAM_TEST_USER_ID||cfg.OWNER_TELEGRAM_IDS?.split(',')[0]
const agent=new https.Agent({keepAlive:true,proxyEnv:cfg.TELEGRAM_PROXY?{HTTPS_PROXY:cfg.TELEGRAM_PROXY,NO_PROXY:''}:undefined})
async function syncTelegram(){
 if(!token||!owner){telegram='Нет настроек Telegram';return}
 try{
  const u=await new Promise((resolve,reject)=>{
   const req=https.get('https://api.telegram.org/bot'+token+'/getChat?chat_id='+encodeURIComponent(owner),{agent,signal:AbortSignal.timeout(12000)},res=>{
    let body=''
    res.on('data',c=>body+=c)
    res.on('end',()=>{try{const data=JSON.parse(body);if(!data.ok||String(data.result.id)!==owner)throw Error();resolve(data.result)}catch{reject(Error())}})
   })
   req.on('error',reject)
  })
  chat={id:'telegram:'+u.id,displayName:[u.first_name,u.last_name].filter(Boolean).join(' '),links:[{platform:'TELEGRAM',username:u.username||u.first_name,platformId:String(u.id)}],roles:[],bans:[]}
  chatAt=Date.now()
  telegram='Личный чат доступен'
 }catch{telegram='Telegram API недоступен';chat=null}
 setTimeout(syncTelegram,60000)
}
syncTelegram()
module.exports=function snapshot(days){
 const now=Date.now(),start=now-days*86400000
 const online=connected()
 const people=[],discord=[],sessions=[]
 if(online){
  for(const m of guild.members.cache.values()){
   const roles=m.roles.cache.filter(r=>r.id!==guildId).sort((a,b)=>b.position-a.position).map(r=>({role:{key:r.id,title:r.name}}))
   const bans=m.communicationDisabledUntilTimestamp>now?[{id:m.id,platform:'DISCORD',reason:'Тайм-аут до '+m.communicationDisabledUntil.toLocaleString('ru-RU')}]:[]
   people.push({id:m.id,displayName:m.displayName,links:[{platform:'DISCORD',platformId:m.id,username:m.user.username}],roles,bans})
   discord.push({guildId,discordUserId:m.id,displayName:m.displayName,username:m.user.username,bot:m.user.bot,online:!!m.presence&&!['offline','invisible'].includes(m.presence.status)})
  }
  discord.sort((a,b)=>Number(b.online)-Number(a.online)||a.displayName.localeCompare(b.displayName,'ru'))
  for(const v of current())sessions.push({discordUserId:v.id,channelId:v.channelId})
 }
 const rows=db.prepare('SELECT * FROM spans WHERE guild=? AND stop>=? AND start<=?').all(guildId||'',start,now)
 const voice=new Map(),games=new Map()
 for(const r of rows){
  const map=r.kind==='voice'?voice:games,key=r.kind==='voice'?r.uid:r.item
  map.set(key,(map.get(key)||0)+(Math.min(now,r.stop)-Math.max(start,r.start))/1000)
 }
 const order=(a,b)=>b.seconds-a.seconds
 const leaderboard=Array.from(voice,([discordUserId,seconds])=>({discordUserId,seconds,displayName:guild?.members.cache.get(discordUserId)?.displayName||discordUserId})).sort(order)
 const size=days===1?12:days===90?15:days,step=(now-start)/size,counts=Array(size).fill(0)
 const valid=online&&history!==null&&now-historyAt<90000
 const messages=valid?history.filter(m=>m.createdAt>=start&&m.createdAt<now):[]
 for(const m of messages)counts[Math.floor((m.createdAt-start)/step)]++
 return {updated:now,guildName:guild?.name,online,discordState:online?'Подключён':gateway,telegram,chatAt,channelName,historyAt,historyAvailable:valid,
   members:chat&&now-chatAt<120000?[...people,chat]:people,discord,sessions,messages:messages.slice(0,5),
   activity:valid?{days,counts,start,step}:null,voice:{leaderboard,totalSessions:rows.filter(r=>r.kind==='voice').length},
   games:Array.from(games,([gameName,seconds])=>({gameName,seconds})).sort(order)}
}
