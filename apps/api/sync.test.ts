import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import { createApp } from './src/app.js';

type Row = Record<string,unknown>;
function sessions(){
  const rows:Row[]=[];
  return {
    rows,
    findFirst:()=>rows.find(r=>!r.endedAt),
    findMany:()=>rows.filter(r=>!r.endedAt),
    create:({data}:{data:Row})=>rows.push({...data,id:rows.length}),
    update:({where,data}:{where:{id:number},data:Row})=>Object.assign(rows[where.id]!,data)
  };
}

async function fixture(t: import('node:test').TestContext, stamps=[Date.now()-15.25*86400000]){
  process.env.INTERNAL_API_SECRET='local-sync-test-internal-secret-only';
  process.env.JWT_SECRET='local-sync-test-unique-jwt-secret-only';
  const voiceSession=sessions(),gameActivity=sessions();
  const db={
    accountLink:{findFirst:()=>({userId:'linked'})},
    chatMessage:{count:({where}:{where:{createdAt:{gte:Date;lt:Date}}})=>{
      return stamps.filter(stamp=>where.createdAt.gte.getTime()<=stamp&&stamp<where.createdAt.lt.getTime()).length;
    },upsert:({create}:{create:Row})=>create},
    discordMember:{upsert:({create}:{create:Row})=>create},
    $transaction:async (ops:unknown[])=>Promise.all(ops),
    voiceEvent:{create:()=>({})},voiceSession,gameActivity
  };
  const app=await createApp(db as unknown as PrismaClient,false);
  t.after(()=>app.close());
  async function send(path:string,payload:Row){
    const res=await app.inject({method:'POST',url:'/internal/'+path,payload,
      headers:{'x-internal-secret':process.env.INTERNAL_API_SECRET!}});
    assert.equal(res.statusCode,200,res.body);
    return res.json();
  }
  return {app,send,voiceSession,gameActivity};
}

for(const platform of ['TELEGRAM','DISCORD']){
  test(platform+' message resolves the author and strips lookup fields',async t=>{
    const {send}=await fixture(t);
    const row=await send('messages',{platform,platformUserId:'42',externalMessageId:'101',channelId:'9',content:'test',authorName:'A'});
    assert.equal(row.userId,'linked');
    assert.equal(row.platform,platform);
    assert.equal('platformUserId' in row,false);
  });
}
const user={discordUserId:'42',guildId:'1'};
test('voice join, repeat, move, leave, reconcile after restart',async t=>{
  const {send,voiceSession:v}=await fixture(t);
  for(const [eventType,channelId,second] of [['JOIN','a',0],['JOIN','a',1],['MOVE','b',12],['MOVE','b',15],['LEAVE',null,30]] as const)
    await send('voice',{...user,eventType,channelId,at:new Date(second*1000).toISOString()});
  assert.deepEqual(v.rows.map(r=>r.durationSeconds),[12,18]);
  for(const active of [[{...user,channelId:'c'}],[]]){
    await send('voice/reconcile',{guildId:'1',active});
    assert.equal(v.findMany().length,active.length);
  }
});
test('game changes and repeated presence',async t=>{
  const {send,gameActivity:g}=await fixture(t);
  for(const gameName of ['A','A','B',null])await send('games',{...user,gameName});
  assert.deepEqual(g.rows.map(r=>r.gameName),['A','B']);
  assert.equal(g.findMany().length,0);
});
test('member sync and unauthenticated requests',async t=>{
  const {send,app}=await fixture(t);
  assert.equal((await send('discord-members',{guildId:'1',members:[{...user,username:'alex'}]})).count,1);
  assert.equal((await app.inject({method:'POST',url:'/internal/messages',payload:{}})).statusCode,401);
  assert.equal((await app.inject({url:'/members'})).statusCode,401);
});

test('message graph covers the selected interval',async t=>{
  const {app}=await fixture(t);
  const token=app.jwt.sign({userId:'test',telegramId:'123'});
  for(const days of [1,7,30,90]){
    const res=await app.inject({url:'/messages/activity?days='+days,headers:{authorization:'Bearer '+token}});
    assert.equal(res.statusCode,200);
    const {counts,start,step}=res.json();
    assert.equal(counts.length,days===1?12:days===90?15:days);
    assert.equal(step*counts.length,days*86400000);
    assert.ok(Math.abs(start+days*86400000-Date.now())<61000);
    assert.equal(counts.reduce((a:number,b:number)=>a+b,0),days>=30?1:0);
  }
});

test('adjacent windows count each boundary once and exclude the upper limit',async t=>{
  const end=Date.UTC(2026,11,22,10,0);
  t.mock.method(Date,'now',()=>end+15000);
  const day=86400000;
  const {app}=await fixture(t,[end-7*day-1,end-7*day,end-6*day-1,end-6*day,end-1,end,end+1]);
  const token=app.jwt.sign({userId:'test',telegramId:'123'});
  const res=await app.inject({url:'/messages/activity?days=7',headers:{authorization:'Bearer '+token}});
  assert.deepEqual(res.json(),{days:7,start:end-7*day,step:day,counts:[2,1,0,0,0,0,1]});
});
