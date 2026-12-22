const fs=require('node:fs'),http=require('node:http')
const dir=__dirname+'/apps/telegram-mini-app/.next/'
process.chdir(__dirname)
const snapshot=require('./apps/discord-bot/live.cjs')
const host='127.0.0.1:3207'
http.createServer((req,res)=>{
 const send=(type,body,status=200)=>{
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'"})
  res.end(body)
 }
 if(req.headers.host!==host||req.method!=='GET')return send('text/plain','Forbidden',403)
 try{
  const url=new URL(req.url,'http://'+host),p=url.pathname
  if(p==='/')return send('text/html',fs.readFileSync(dir+'server/app/index.html','utf8').replaceAll('https://telegram.org/js/telegram-web-app.js','/local.js'))
  if(p==='/local.js')return send('text/javascript',"window.discordichLive=true;document.title='Discordich · Локальная панель'")
  if(/^\/_next\/static\/[\w./-]+$/.test(p)&&!p.includes('..')){
   const file=dir+p.slice(7)
   if(fs.existsSync(file))return send(p.endsWith('.css')?'text/css':'text/javascript',fs.readFileSync(file))
  }
  if(p==='/api/live'){
   if(req.headers['sec-fetch-site']!=='same-origin'||req.headers['x-discordich']!=='local')return send('text/plain','Forbidden',403)
   const d=Number(url.searchParams.get('days'))
   if(![1,7,30,90].includes(d))return send('text/plain','Invalid period',400)
   return send('application/json',JSON.stringify(snapshot(d)))
  }
  send('text/plain','Not found',404)
 }catch{send('text/plain','Unavailable',503)}
}).listen(3207,'127.0.0.1',()=>console.log('http://127.0.0.1:3207'))
