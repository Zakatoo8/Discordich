import 'dotenv/config';
import { Bot, InlineKeyboard } from 'grammy';
import { PrismaClient, Platform, LinkStatus } from '@prisma/client';
const token=process.env.TELEGRAM_BOT_TOKEN; if(!token) throw new Error('TELEGRAM_BOT_TOKEN is required');
const bot=new Bot(token); const db=new PrismaClient(); const api=process.env.API_BASE_URL??'http://localhost:3001'; const secret=process.env.INTERNAL_API_SECRET??''; const appUrl=process.env.APP_BASE_URL??'http://localhost:3000'; const bridgeChat=process.env.TELEGRAM_CHAT_ID;
const call=async(path:string,body:unknown)=>{const result=await fetch(`${api}${path}`,{method:'POST',headers:{'Content-Type':'application/json','x-internal-secret':secret},signal:AbortSignal.timeout(10000),body:JSON.stringify(body)});if(!result.ok)throw new Error('Internal API: '+result.status);};
bot.command('start',async ctx=>{const from=ctx.from;if(!from || ctx.chat.type!=='private')return;
 const chatId=String(ctx.chat.id);
 const previous=await db.telegramWelcome.findUnique({where:{chatId}});
 const name=[from.first_name,from.last_name].filter(Boolean).join(' ');let link=await db.accountLink.findFirst({where:{platform:Platform.TELEGRAM,platformId:String(from.id),status:LinkStatus.ACTIVE}});if(!link){const user=await db.user.create({data:{displayName:name||from.username||'Telegram user'}});link=await db.accountLink.create({data:{userId:user.id,platform:Platform.TELEGRAM,platformId:String(from.id),username:from.username,status:LinkStatus.ACTIVE,linkedAt:new Date()}});}const keyboard=new InlineKeyboard().webApp('Открыть Mini App',appUrl);const text=`Привет, ${name||'друг'}! Добро пожаловать в Universal Platform. Чтобы продолжить, открой Mini App и привяжи свой Discord-аккаунт.`;
 const options={reply_markup:keyboard};
 if(previous){
   try { await ctx.deleteMessage(); }
   catch { console.warn('Could not delete repeated start command'); }
   try {
     await ctx.api.editMessageText(ctx.chat.id,previous.messageId,text,options);
     return;
   } catch(error) {
     const description=String((error as {description?:string}).description??'');
     if(/message is not modified/i.test(description))return;
     if(!/message to edit not found|message can't be edited/i.test(description))throw error;
   }
 }
 const sent=await ctx.reply(text,options);
 const messageId=sent.message_id;
 await db.telegramWelcome.upsert({where:{chatId},create:{chatId,messageId},update:{messageId}});
});
bot.command('id',ctx=>ctx.reply(`Ваш Telegram ID: ${ctx.from?.id??'unknown'}\nChat ID: ${ctx.chat.id}`));
bot.command('help',ctx=>ctx.reply('/start — панель и регистрация\n/id — ваши ID\n/help — помощь\nСообщения в настроенной общей группе могут пересылаться в Discord.'));
bot.on('message:text',async ctx=>{
 const from=ctx.from;if(!from)return;
 if(ctx.chat.type==='private') return;
 if(!bridgeChat||String(ctx.chat.id)!==bridgeChat) return;
 const content=ctx.message.text; if(content.startsWith('[Discord]')) return;
 const link=await db.accountLink.findFirst({where:{platform:Platform.TELEGRAM,platformId:String(from.id),status:LinkStatus.ACTIVE}});
 const ban=link?await db.ban.findFirst({where:{userId:link.userId,platform:Platform.TELEGRAM,revokedAt:null,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}):null;
 if(!link){await ctx.reply('Сначала зарегистрируйтесь через /start.');return;}
 if(ban){await ctx.reply('У вас ограничен доступ к платформе.');return;}
 await call('/internal/messages',{platform:'TELEGRAM',externalMessageId:String(ctx.message.message_id),channelId:String(ctx.chat.id),channelName:ctx.chat.title??'Telegram',authorName:from.first_name,content,createdAt:new Date(ctx.message.date*1000).toISOString(),platformUserId:String(from.id)});
 const target=process.env.DISCORD_BRIDGE_CHANNEL_ID; const discordToken=process.env.DISCORD_BOT_TOKEN;
 if(target&&discordToken&&bridgeChat&&String(ctx.chat.id)===bridgeChat&&(await db.guildConfig.findFirst({where:{platform:Platform.TELEGRAM},orderBy:{updatedAt:'desc'}}))?.bridgeEnabled){
  const response=await fetch(`https://discord.com/api/v10/channels/${target}/messages`,{method:'POST',headers:{Authorization:`Bot ${discordToken}`,'Content-Type':'application/json'},body:JSON.stringify({allowed_mentions:{parse:[]},content:`**[Telegram] ${from.first_name}${from.username?` (@${from.username})`:''}:** ${content}`})});
  if(!response.ok) console.error('Telegram→Discord bridge failed',response.status,await response.text());
 }

});
bot.catch(err=>console.error('Telegram bot error',err));
await bot.start();
process.on('SIGINT',async()=>{await bot.stop();await db.$disconnect();process.exit(0)});
