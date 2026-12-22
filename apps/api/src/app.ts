import { permits, validateSecrets } from './security.js';
import 'dotenv/config';
import Fastify, { type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { PrismaClient, Platform, LinkStatus, BanScope } from '@prisma/client';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { z } from 'zod';

export async function createApp(db: PrismaClient, logger=true) {
const app = Fastify({ logger, bodyLimit: 2 * 1024 * 1024 });

const jwtSecret = process.env.JWT_SECRET ?? 'dev-only-change-this-secret-please-32';
const internalSecret = process.env.INTERNAL_API_SECRET ?? 'dev-internal-secret-change-this';
if (process.env.NODE_ENV === 'production') validateSecrets(jwtSecret, internalSecret);
await app.register(cors, { origin: process.env.APP_BASE_URL ?? true, credentials: true });
await app.register(jwt, { secret: jwtSecret });

type AuthUser = { userId: string; telegramId: string };
async function authTelegram(req: FastifyRequest): Promise<AuthUser> {
  await req.jwtVerify();
  return req.user as AuthUser;
}
async function auth(req: FastifyRequest): Promise<AuthUser> {
  return authTelegram(req);
}
function verifyTelegramInitData(initData: string): Record<string,string> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('Telegram auth is not configured');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) throw new Error('Missing Telegram hash');
  params.delete('hash');
  const dataCheck = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');
  const secret = createHmac('sha256','WebAppData').update(token).digest();
  const calculated = createHmac('sha256',secret).update(dataCheck).digest('hex');
  const a = Buffer.from(calculated,'hex'); const b = Buffer.from(hash,'hex');
  if (a.length !== b.length || !timingSafeEqual(a,b)) throw new Error('Invalid Telegram initData');
  const authDate = Number(params.get('auth_date') ?? 0);
  if (!Number.isSafeInteger(authDate) || authDate > Date.now()/1000 + 60 || Date.now()/1000-authDate > 86400) throw new Error('Telegram initData expired');
  return Object.fromEntries(params.entries());
}
async function requirePermission(userId: string, permission: string) {
  if (permission === 'members.read') return;
  const roles = await db.userRole.findMany({ where: { userId }, include: { role: true } });
  if (!permits(roles, permission)) {
    throw Object.assign(new Error('Недостаточно прав'), { statusCode: 403 });
  }
}
function internal(req: FastifyRequest) {
  if (req.headers['x-internal-secret'] !== internalSecret) throw Object.assign(new Error('Unauthorized'),{statusCode:401});
}
app.setErrorHandler((error, _req, reply) => {
  if(logger)app.log.error(error);
  reply.status((error as {statusCode?:number}).statusCode ?? 400).send({error:error instanceof Error?error.message:'Internal error'});
});

app.get('/health', async()=>({status:'ok',service:'api',timestamp:new Date().toISOString()}));
app.get('/', async()=>({name:'Universal Platform API',version:'1.0.0',features:['identity','rbac','bridge','voice','games','ai']}));
app.post('/auth/telegram', async(req,reply)=>{
  const body=z.object({initData:z.string().min(1)}).parse(req.body);
  const data=verifyTelegramInitData(body.initData);
  const tg=JSON.parse(data.user ?? '{}') as {id?:number;first_name?:string;last_name?:string;username?:string;photo_url?:string};
  if(!tg.id) return reply.code(401).send({error:'Telegram user missing'});
  let link=await db.accountLink.findUnique({where:{platform_platformId:{platform:Platform.TELEGRAM,platformId:String(tg.id)}},include:{user:true}});
  const user=link?.user ?? await db.user.create({data:{displayName:[tg.first_name,tg.last_name].filter(Boolean).join(' ') || tg.username || 'Telegram user'}});
  if(!link) link=await db.accountLink.create({data:{userId:user.id,platform:Platform.TELEGRAM,platformId:String(tg.id),username:tg.username,status:LinkStatus.ACTIVE,linkedAt:new Date(),avatarUrl:tg.photo_url},include:{user:true}});
  const ownerIds=(process.env.OWNER_TELEGRAM_IDS??'').split(',').map(x=>x.trim()).filter(Boolean);
  if(ownerIds.includes(String(tg.id))){const ownerRole=await db.role.findUnique({where:{key:'owner'}});if(ownerRole&&!await db.userRole.findFirst({where:{userId:user.id,roleId:ownerRole.id,platform:null}}))await db.userRole.create({data:{userId:user.id,roleId:ownerRole.id,assignedBy:user.id}});}
  const bans=await db.ban.findMany({where:{userId:user.id,platform:Platform.TELEGRAM,revokedAt:null,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}});
  if(bans.some(b=>b.scope===BanScope.BOT_ONLY)) return reply.code(403).send({error:'Доступ к платформе заблокирован'});
  const token=app.jwt.sign({userId:user.id,telegramId:String(tg.id)},{expiresIn:'12h'});
  return {token,user:{id:user.id,name:user.displayName,telegramId:String(tg.id),discordLinked:!!(await db.accountLink.findFirst({where:{userId:user.id,platform:Platform.DISCORD,status:LinkStatus.ACTIVE}}))}};
});
app.post('/auth/discord/start', async(req,reply)=>{
  const u=await authTelegram(req); const state=app.jwt.sign({userId:u.userId,telegramId:u.telegramId,nonce:randomBytes(16).toString('hex')},{expiresIn:'10m'});
  const params=new URLSearchParams({client_id:process.env.DISCORD_CLIENT_ID??'',redirect_uri:`${process.env.APP_BASE_URL}/api/auth/discord/callback`,response_type:'code',scope:'identify',state});
  return {url:`https://discord.com/oauth2/authorize?${params}`};
});
app.get('/auth/discord/callback',async(req,reply)=>{
  const q=z.object({code:z.string(),state:z.string()}).parse(req.query);
  const state=app.jwt.verify(q.state) as {userId:string;telegramId:string;nonce:string};
  if(!process.env.DISCORD_CLIENT_ID||!process.env.DISCORD_CLIENT_SECRET)throw Object.assign(new Error('Discord OAuth не настроен: проверьте DISCORD_CLIENT_ID и DISCORD_CLIENT_SECRET.'),{statusCode:503});
  const tokenRes=await fetch('https://discord.com/api/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:process.env.DISCORD_CLIENT_ID??'',client_secret:process.env.DISCORD_CLIENT_SECRET??'',grant_type:'authorization_code',code:q.code,redirect_uri:`${process.env.APP_BASE_URL}/api/auth/discord/callback`})});
  if(!tokenRes.ok) throw new Error('Discord OAuth token exchange failed');
  const token=await tokenRes.json() as {access_token:string};
  const userRes=await fetch('https://discord.com/api/users/@me',{headers:{Authorization:`Bearer ${token.access_token}`}});
  if(!userRes.ok) throw new Error('Discord identity lookup failed');
  const d=await userRes.json() as {id:string;username:string;global_name?:string;avatar?:string};
  const telegramLink=await db.accountLink.findFirst({where:{userId:state.userId,platform:Platform.TELEGRAM,platformId:state.telegramId,status:LinkStatus.ACTIVE}});
  if(!telegramLink) throw Object.assign(new Error('Telegram-сессия не совпала. Откройте Mini App заново и пройдите регистрацию.'),{statusCode:401});
  const conflict=await db.accountLink.findFirst({where:{platform:Platform.DISCORD,platformId:d.id,status:LinkStatus.ACTIVE,userId:{not:state.userId}}});
  if(conflict) return reply.redirect(`${process.env.APP_BASE_URL}/?discord=conflict&reason=${encodeURIComponent('Этот Discord уже привязан к другому аккаунту')}`);
  const existingDiscord=await db.accountLink.findFirst({where:{platform:Platform.DISCORD,platformId:d.id,status:LinkStatus.ACTIVE,userId:state.userId}});
  if(existingDiscord) return reply.redirect(`${process.env.APP_BASE_URL}/?discord=linked`);
  await db.$transaction(async tx=>{
    const old=await tx.accountLink.findFirst({where:{userId:state.userId,platform:Platform.DISCORD}});
    if(old) await tx.accountLink.delete({where:{id:old.id}});
    await tx.accountLink.create({data:{userId:state.userId,platform:Platform.DISCORD,platformId:d.id,username:d.global_name??d.username,status:LinkStatus.ACTIVE,linkedAt:new Date(),avatarUrl:d.avatar?`https://cdn.discordapp.com/avatars/${d.id}/${d.avatar}.png`:null}});
    await tx.auditLog.create({data:{actorId:state.userId,targetId:state.userId,action:'ACCOUNT_LINKED',platform:Platform.DISCORD,metadata:{discordId:d.id}}});
  });
  return reply.redirect(`${process.env.APP_BASE_URL}/?discord=linked`);
});
app.get('/me',async req=>{const u=await authTelegram(req);return db.user.findUniqueOrThrow({where:{id:u.userId},include:{links:true,roles:{include:{role:true}},bans:true}});});
app.get('/members',async req=>{const u=await auth(req);await requirePermission(u.userId,'members.read');const q=(req.query as {q?:string}).q;return db.user.findMany({where:q?{OR:[{displayName:{contains:q,mode:'insensitive'}},{links:{some:{username:{contains:q,mode:'insensitive'}}}}]}:{},include:{links:true,roles:{include:{role:true}},bans:{where:{revokedAt:null,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}},take:100,orderBy:{createdAt:'desc'}});});
app.post('/members/:id/roles',async req=>{const u=await auth(req);await requirePermission(u.userId,'roles.assign');const {roleKey,platform:requestedPlatform}=z.object({roleKey:z.string(),platform:z.nativeEnum(Platform).optional()}).parse(req.body);const platform=requestedPlatform??Platform.TELEGRAM;const targetId=(req.params as {id:string}).id;const [role,actorRoles]=await Promise.all([db.role.findUniqueOrThrow({where:{key:roleKey}}),db.userRole.findMany({where:{userId:u.userId},include:{role:true}})]);const maxRank=Math.max(-1,...actorRoles.map(r=>r.role.rank));if(role.rank>=maxRank && !actorRoles.some(r=>r.role.key==='owner'))throw Object.assign(new Error('Нельзя назначить роль равную или выше собственной'),{statusCode:403});await db.userRole.upsert({where:{userId_roleId_platform:{userId:targetId,roleId:role.id,platform:platform??null}},update:{assignedBy:u.userId},create:{userId:targetId,roleId:role.id,platform:platform??null,assignedBy:u.userId}});await db.auditLog.create({data:{actorId:u.userId,targetId,action:'ROLE_ASSIGNED',platform:requestedPlatform,metadata:{roleKey,platform:requestedPlatform??'GLOBAL'}}});return {ok:true};});
app.post('/members/:id/bans',async req=>{const u=await auth(req);await requirePermission(u.userId,'bans.manage');const body=z.object({platform:z.nativeEnum(Platform),scope:z.nativeEnum(BanScope),reason:z.string().min(2),expiresAt:z.string().datetime().optional(),guildOrChatId:z.string().optional()}).parse(req.body);const targetId=(req.params as {id:string}).id;const ban=await db.ban.create({data:{userId:targetId,createdBy:u.userId,...body,expiresAt:body.expiresAt?new Date(body.expiresAt):null}});await db.auditLog.create({data:{actorId:u.userId,targetId,action:'BAN_CREATED',platform:body.platform,metadata:{scope:body.scope,reason:body.reason}}});return ban;});
app.delete('/bans/:id',async req=>{const u=await auth(req);await requirePermission(u.userId,'bans.manage');const id=(req.params as {id:string}).id;const ban=await db.ban.update({where:{id},data:{revokedAt:new Date()}});await db.auditLog.create({data:{actorId:u.userId,targetId:ban.userId,action:'BAN_REVOKED',platform:ban.platform}});return {ok:true};});
app.get('/voice/current',async req=>{const u=await auth(req);await requirePermission(u.userId,'members.read');const sessions=await db.voiceSession.findMany({where:{endedAt:null},orderBy:{startedAt:'asc'}});return sessions;});
app.get('/discord/members',async req=>{await auth(req);const guildId=(req.query as {guildId?:string}).guildId??process.env.DISCORD_GUILD_ID;if(!guildId)return [];return db.discordMember.findMany({where:{guildId},orderBy:{displayName:'asc'}});});
app.get('/voice/summary',async req=>{const u=await auth(req);await requirePermission(u.userId,'members.read');const days=Math.min(90,Math.max(1,Number((req.query as {days?:string}).days??7)));const from=new Date(Date.now()-days*86400000);const sessions=await db.voiceSession.findMany({where:{startedAt:{gte:from}},orderBy:{startedAt:'desc'},take:5000});const byUser=new Map<string,number>();for(const s of sessions){const secs=s.durationSeconds??Math.floor((Date.now()-s.startedAt.getTime())/1000);byUser.set(s.discordUserId,(byUser.get(s.discordUserId)??0)+secs);}const names=await db.discordMember.findMany({where:{discordUserId:{in:[...byUser.keys()]}},orderBy:{updatedAt:'desc'}});const nameById=new Map(names.map(n=>[n.discordUserId,n.displayName??n.username]));return {days,totalSessions:sessions.length,totalSeconds:[...byUser.values()].reduce((a,b)=>a+b,0),leaderboard:[...byUser].map(([discordUserId,seconds])=>({discordUserId,displayName:nameById.get(discordUserId)??discordUserId,seconds})).sort((a,b)=>b.seconds-a.seconds).slice(0,25),sessions};});
app.get('/games/summary',async req=>{const u=await auth(req);await requirePermission(u.userId,'members.read');const days=Math.min(90,Math.max(1,Number((req.query as {days?:string}).days??7)));const from=new Date(Date.now()-days*86400000);const rows=await db.gameActivity.findMany({where:{startedAt:{gte:from}},take:5000});const map=new Map<string,number>();for(const r of rows)map.set(r.gameName,(map.get(r.gameName)??0)+(r.durationSeconds??Math.floor((Date.now()-r.startedAt.getTime())/1000)));return {days,games:[...map].map(([gameName,seconds])=>({gameName,seconds})).sort((a,b)=>b.seconds-a.seconds)};});
app.get('/audit',async req=>{const u=await auth(req);await requirePermission(u.userId,'audit.read');return db.auditLog.findMany({orderBy:{createdAt:'desc'},take:200,include:{target:true}});});
app.get('/messages/activity',async req=>{
  const u=await auth(req);
  await requirePermission(u.userId,'members.read');
  const {days}=z.object({days:z.coerce.number().refine(d=>[1,7,30,90].includes(d))}).parse(req.query);
  const size=days===1?12:days===90?15:days;
  const end=Math.floor(Date.now()/60000)*60000;
  const start=end-days*86400000, step=(end-start)/size;
  const counts=await db.$transaction(Array.from({length:size},(_,i)=>
    db.chatMessage.count({where:{createdAt:{
      gte:new Date(start+i*step),lt:new Date(start+(i+1)*step)
    }}})
  ));
  return {days,counts,start,step};
});
app.get('/messages',async req=>{const u=await auth(req);await requirePermission(u.userId,'members.read');const q=req.query as {hours?:string;platform?:string};const hours=Math.min(168,Math.max(1,Number(q.hours??24)));return db.chatMessage.findMany({where:{createdAt:{gte:new Date(Date.now()-hours*3600000)},...(q.platform?{platform:q.platform==='TELEGRAM'?Platform.TELEGRAM:Platform.DISCORD}:{})},orderBy:{createdAt:'desc'},take:500});});
app.get('/bridge/config',async req=>{const u=await auth(req);await requirePermission(u.userId,'bridge.manage');return db.guildConfig.findMany({orderBy:{updatedAt:'desc'}});});
app.put('/bridge/config',async req=>{const u=await auth(req);await requirePermission(u.userId,'bridge.manage');const b=z.object({platform:z.nativeEnum(Platform),externalId:z.string(),bridgeEnabled:z.boolean(),telegramChatId:z.string().optional(),discordChannelId:z.string().optional()}).parse(req.body);const cfg=await db.guildConfig.upsert({where:{platform_externalId:{platform:b.platform,externalId:b.externalId}},update:b,create:b});await db.auditLog.create({data:{actorId:u.userId,action:'BRIDGE_CONFIG_UPDATED',platform:b.platform,metadata:b}});return cfg;});
app.post('/internal/discord-members',async req=>{internal(req);const b=z.object({guildId:z.string(),members:z.array(z.object({discordUserId:z.string(),username:z.string(),displayName:z.string().nullable().optional(),avatarUrl:z.string().nullable().optional()}))}).parse(req.body);await db.$transaction(b.members.map(m=>db.discordMember.upsert({where:{discordUserId_guildId:{discordUserId:m.discordUserId,guildId:b.guildId}},update:{username:m.username,displayName:m.displayName??null,avatarUrl:m.avatarUrl??null},create:{guildId:b.guildId,...m,displayName:m.displayName??null,avatarUrl:m.avatarUrl??null}})));return {ok:true,count:b.members.length};});
app.post('/internal/messages',async req=>{internal(req);const b=z.object({platform:z.nativeEnum(Platform),externalMessageId:z.string(),channelId:z.string(),channelName:z.string().optional(),authorName:z.string(),content:z.string(),createdAt:z.string().optional(),platformUserId:z.string().optional()}).parse(req.body);const link=b.platformUserId?await db.accountLink.findFirst({where:{platform:b.platform,platformId:b.platformUserId,status:LinkStatus.ACTIVE}}):null;const {platformUserId,...message}=b;return db.chatMessage.upsert({where:{platform_externalMessageId:{platform:b.platform,externalMessageId:b.externalMessageId}},update:{content:b.content},create:{...message,userId:link?.userId,createdAt:b.createdAt?new Date(b.createdAt):new Date()}});});
app.post('/internal/voice',async req=>{internal(req);const b=z.object({discordUserId:z.string(),guildId:z.string(),channelId:z.string().nullable(),eventType:z.enum(['JOIN','LEAVE','MOVE']),at:z.string().optional()}).parse(req.body);const link=await db.accountLink.findFirst({where:{platform:Platform.DISCORD,platformId:b.discordUserId,status:LinkStatus.ACTIVE}});const at=b.at?new Date(b.at):new Date();await db.voiceEvent.create({data:{userId:link?.userId,discordUserId:b.discordUserId,guildId:b.guildId,channelId:b.channelId,eventType:b.eventType,occurredAt:at}});if((b.eventType==='JOIN'||b.eventType==='MOVE')&&b.channelId){const active=await db.voiceSession.findFirst({where:{discordUserId:b.discordUserId,guildId:b.guildId,endedAt:null},orderBy:{startedAt:'desc'}});if(active&&active.channelId!==b.channelId){await db.voiceSession.update({where:{id:active.id},data:{endedAt:at,durationSeconds:Math.max(0,Math.floor((at.getTime()-active.startedAt.getTime())/1000))}});await db.voiceSession.create({data:{userId:link?.userId,discordUserId:b.discordUserId,guildId:b.guildId,channelId:b.channelId,startedAt:at}});}else if(!active){await db.voiceSession.create({data:{userId:link?.userId,discordUserId:b.discordUserId,guildId:b.guildId,channelId:b.channelId,startedAt:at}});}}else if(b.eventType==='LEAVE'){const s=await db.voiceSession.findFirst({where:{discordUserId:b.discordUserId,guildId:b.guildId,endedAt:null},orderBy:{startedAt:'desc'}});if(s){const durationSeconds=Math.max(0,Math.floor((at.getTime()-s.startedAt.getTime())/1000));await db.voiceSession.update({where:{id:s.id},data:{endedAt:at,durationSeconds}});}}return {ok:true};});
app.post('/internal/voice/reconcile',async req=>{internal(req);const b=z.object({guildId:z.string(),active:z.array(z.object({discordUserId:z.string(),channelId:z.string()}))}).parse(req.body);const now=new Date();const activeIds=b.active.map(x=>x.discordUserId);const open=await db.voiceSession.findMany({where:{guildId:b.guildId,endedAt:null}});for(const s of open){const current=b.active.find(x=>x.discordUserId===s.discordUserId);if(!current||current.channelId!==s.channelId){await db.voiceSession.update({where:{id:s.id},data:{endedAt:now,durationSeconds:Math.max(0,Math.floor((now.getTime()-s.startedAt.getTime())/1000))}});}}for(const item of b.active){const existing=open.find(s=>s.discordUserId===item.discordUserId&&s.channelId===item.channelId);if(!existing){const link=await db.accountLink.findFirst({where:{platform:Platform.DISCORD,platformId:item.discordUserId,status:LinkStatus.ACTIVE}});await db.voiceSession.create({data:{userId:link?.userId,discordUserId:item.discordUserId,guildId:b.guildId,channelId:item.channelId,startedAt:now}});}}return {ok:true,active:activeIds.length};});
app.post('/internal/games',async req=>{internal(req);const b=z.object({discordUserId:z.string(),guildId:z.string(),gameName:z.string().nullable()}).parse(req.body);const link=await db.accountLink.findFirst({where:{platform:Platform.DISCORD,platformId:b.discordUserId,status:LinkStatus.ACTIVE}});const active=await db.gameActivity.findFirst({where:{discordUserId:b.discordUserId,guildId:b.guildId,endedAt:null},orderBy:{startedAt:'desc'}});if(active&&active.gameName!==b.gameName){const secs=Math.floor((Date.now()-active.startedAt.getTime())/1000);await db.gameActivity.update({where:{id:active.id},data:{endedAt:new Date(),durationSeconds:secs}});}if(b.gameName&&(!active||active.gameName!==b.gameName))await db.gameActivity.create({data:{userId:link?.userId,discordUserId:b.discordUserId,guildId:b.guildId,gameName:b.gameName,startedAt:new Date()}});return {ok:true};});
app.post('/ai/summarize',async req=>{const u=await auth(req);await requirePermission(u.userId,'ai.summarize');if(!process.env.OPENAI_API_KEY)throw Object.assign(new Error('OPENAI_API_KEY не настроен'),{statusCode:503});const b=z.object({hours:z.number().min(1).max(168).default(24)}).parse(req.body??{});const since=new Date(Date.now()-b.hours*3600000);const messages=await db.chatMessage.findMany({where:{createdAt:{gte:since}},orderBy:{createdAt:'asc'},take:1000});const input=messages.map(m=>`[${m.platform} ${m.createdAt.toISOString()}] ${m.authorName}: ${m.content}`).join('\n').slice(0,100000);const r=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OPENAI_MODEL??'gpt-4.1-mini',messages:[{role:'system',content:'Сделай краткую структурированную сводку переписки на русском. Выдели темы, решения, задачи и вопросы без ответа. Не выдумывай факты.'},{role:'user',content:input||'За выбранный период сообщений нет.'}]})});if(!r.ok)throw new Error(`OpenAI API error: ${r.status}`);const data=await r.json() as {choices?:{message?:{content?:string}}[]};return {summary:data.choices?.[0]?.message?.content??'',messages:messages.length,from:since};});


return app;
}
