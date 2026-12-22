const fs=require('fs'),http=require('http')
const dir=__dirname+'/apps/telegram-mini-app/.next/'
const html=fs.readFileSync(dir+'server/app/index.html','utf8').replaceAll('https://telegram.org/js/telegram-web-app.js','/demo.js')
const names=['Лера','Максим','Алиса','Денис','Соня','Роман','Лиза','Марк']
const members=names.map((displayName,i)=>({id:String(i),displayName,links:['TELEGRAM','DISCORD'].map((platform,k)=>({platform,username:['lera','max','alice','den','sonya','roman','liza','mark'][i]+(k?'_dc':''),platformId:String(1000+k*1000+i)})),roles:i===7?[]:[{role:{key:['admin','moderator','vip'][i]||'user',title:['Администратор','Модератор','VIP'][i]||'Участник'}}],bans:i===5?[{id:'1',reason:'Тестовое ограничение',platform:'TELEGRAM'}]:[]}))
const configs=new Map()
const end=Math.floor(Date.now()/60000)*60000
const events=Array.from({length:90*24},(_,i)=>Array.from({length:(i*13+Math.floor(i/24)*7)%17},(_,j)=>end-i*3600000-(j+1)*120000)).flat()
function activity(days){
 const size=days===1?12:days===90?15:days
 const start=end-days*86400000,step=(end-start)/size
 const counts=Array(size).fill(0)
 for(const t of events)if(t>=start&&t<end)counts[Math.floor((t-start)/step)]++
 return {days,start,step,counts}
}
http.createServer(async(req,res)=>{
 const send=(type,body,status=200)=>{res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'"});res.end(body)}
 const json=(v,status)=>send('application/json',JSON.stringify(v),status)
 try{
 const url=new URL(req.url,'http://127.0.0.1:3207'),p=url.pathname
 if(p==='/')return send('text/html',html)
 if(p==='/demo.js')return send('text/javascript',"window.Telegram={WebApp:{initData:'demo',ready(){},expand(){}}};document.title='Discordich · Локальное демо'")
 if(/^\/_next\/static\/[\w./-]+$/.test(p)&&!p.includes('..')){
 const file=dir+p.slice(7)
 if(fs.existsSync(file))return send(p.endsWith('.css')?'text/css':'text/javascript',fs.readFileSync(file))
 }
 const requested=Number(url.searchParams.get('days'));const days=[1,7,30,90].includes(requested)?requested:7
 if(p==='/api/bridge/config'){
 if(req.method==='PUT'){
 let raw='';for await(const part of req)raw+=part
 const cfg=JSON.parse(raw);configs.set(cfg.platform,cfg);return json(cfg)
 }
 return json([...configs.values()])
 }
 const messages=['Вечером собираемся в голосовом канале?','Да, буду к восьми!','Добавила расписание на выходные.','Кто идёт в команду?','Всем привет!'].map((content,i)=>({id:String(i),authorName:names[i],content,platform:i%2?'DISCORD':'TELEGRAM',createdAt:new Date(events[i]).toISOString()}))
 const data={
 '/api/auth/telegram':{token:'demo'},'/api/me':{demo:true,id:'local-preview',roles:[{role:{key:'admin',permissions:['bridge.manage']}}]},
 '/api/members':members,'/api/discord/members':members.map(m=>({guildId:'demo',discordUserId:m.links[1].platformId,username:m.links[1].username,displayName:m.displayName})),
 '/api/voice/current':members.slice(0,4).map((m,i)=>({discordUserId:m.links[1].platformId,channelId:String(i%2)})),
 '/api/voice/summary':{totalSessions:days*13,leaderboard:names.slice(0,4).map((displayName,i)=>({displayName,discordUserId:String(i+2000),seconds:(5-i)*days*780}))},
 '/api/games/summary':{games:['Minecraft','Dota 2','Valorant'].map((gameName,i)=>({gameName,seconds:(3-i)*days*4200}))},
 '/api/messages':messages,'/api/messages/activity':activity(days)
 }
 if(Object.hasOwn(data,p))return json(data[p])
 return json({error:'Недоступно в демо'},404)
 }catch{return json({error:'Ошибка демо'},400)}
}).listen(3207,'127.0.0.1',()=>console.log('http://127.0.0.1:3207'))
